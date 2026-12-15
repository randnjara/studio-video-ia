"""Passerelle locale : imite l'API RunPod Serverless pour faire tourner les serveurs IA du studio sur un seul PC.

Le site appelle exactement les mêmes chemins que chez RunPod :
  POST /v2/{serveur}/run            {input, policy}            -> {id, status: IN_QUEUE}
  GET  /v2/{serveur}/status/{id}                               -> {id, status, output, error, executionTime, delayTime}
  POST /v2/{serveur}/cancel/{id}                               -> {id, status: CANCELLED}
  POST /v2/{serveur}/purge-queue                               -> {removed, status}
  GET  /v2/{serveur}/health                                    -> {jobs: {inQueue, inProgress}, workers: {...}}
protégés par « Authorization: Bearer <GPU_LOCAL_TOKEN> ».

Une seule carte graphique : une seule file d'attente globale, un travail à la fois, un seul conteneur en mémoire.
Quand le travail suivant demande une autre image Docker, le conteneur en cours est arrêté avant de lancer l'autre ;
il reste chaud quelques minutes après le dernier travail pour enchaîner un lot sans recharger les modèles.

Côté conteneur, hote_local.py demande les travaux à la passerelle (chemins /interne/...), envoie la progression et le
résultat. L'état des travaux est gardé dans SQLite : il survit à un redémarrage du PC.

Lancement : python passerelle.py   (réglages dans passerelle.env, à côté de ce fichier, hors du dépôt Git)
"""

import urllib.parse
import urllib.request
import json
import logging
import os
import sqlite3
import subprocess
import threading
import time
import uuid
from contextlib import closing
from logging.handlers import RotatingFileHandler

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import Response

ICI = os.path.dirname(os.path.abspath(__file__))


def lire_env(chemin):
    """Réglages KEY=valeur du fichier passerelle.env (jamais commité : voir passerelle.env.example)."""
    if os.path.isfile(chemin):
        with open(chemin, encoding="utf-8") as f:
            for ligne in f:
                ligne = ligne.strip()
                if ligne and not ligne.startswith("#") and "=" in ligne:
                    cle, valeur = ligne.split("=", 1)
                    os.environ.setdefault(cle.strip(), valeur.strip())


lire_env(os.path.join(ICI, "passerelle.env"))

JETON = os.environ.get("GPU_LOCAL_TOKEN", "")
PORT = int(os.environ.get("PASSERELLE_PORT", "8000"))
DOSSIER_DONNEES = os.environ.get("PASSERELLE_DONNEES", os.path.join(os.path.expanduser("~"), "serveur-ia-local"))
DOCKER = os.environ.get("DOCKER", r"C:\Program Files\Docker\Docker\resources\bin\docker.exe")
VOLUME_MODELES = os.environ.get("VOLUME_MODELES", "hf-cache")
# Adresse de la passerelle vue depuis un conteneur Docker Desktop
URL_INTERNE = os.environ.get("PASSERELLE_URL_INTERNE", f"http://host.docker.internal:{PORT}")
GARDER_CHAUD_S = int(os.environ.get("GARDER_CHAUD_S", "300"))
TTL_DEFAUT_MS = 3 * 60 * 60 * 1000
EXECUTION_DEFAUT_MS = 20 * 60 * 1000
SIMULATION = os.environ.get("PASSERELLE_SIMULATION") == "1"  # tests : pas de Docker, l'hôte est lancé à la main

# Groupe = une image Docker = un conteneur. Plusieurs noms de serveur partagent une image (modes du worker vidéo).
GROUPES = {
    "worker": os.environ.get("IMAGE_WORKER", "ghcr.io/randnjara/studio-video-ia-worker:v13"),
    "lipsync": os.environ.get("IMAGE_LIPSYNC", "ghcr.io/randnjara/studio-video-ia-worker:lipsync-v5"),
    "voix": os.environ.get("IMAGE_VOIX", "ghcr.io/randnjara/studio-video-ia-voix:v6"),
    "musique": os.environ.get("IMAGE_MUSIQUE", "ghcr.io/randnjara/studio-video-ia-musique:v1"),
    # Vidéo qui parle en une passe (LongCat-Video-Avatar 1.5) : corps, visage et bouche depuis la photo et la voix
    "longcat": os.environ.get("IMAGE_LONGCAT", "ghcr.io/randnjara/studio-video-ia-worker:longcat-v2"),
    # Vidéo d'action avec son (LTX-2.3, Lightricks), ajoutée à côté de Wan : image construite sur ce PC (worker-ltx/)
    "ltx": os.environ.get("IMAGE_LTX", "studio-ltx:v1"),
}
SERVEURS = {
    "local-video": {"groupe": "worker", "mode": None},
    "local-photo": {"groupe": "worker", "mode": "image"},
    "local-vace": {"groupe": "worker", "mode": "vace"},
    "local-lipsync": {"groupe": "lipsync", "mode": None},
    "local-voix": {"groupe": "voix", "mode": None},
    "local-musique": {"groupe": "musique", "mode": None},
    "local-longcat": {"groupe": "longcat", "mode": None},
    "local-ltx": {"groupe": "ltx", "mode": None},
}
# Code des serveurs pris dans ce dépôt plutôt que dans l'image : les fichiers .py du dossier (sauf test_*) sont montés
# par-dessus /app, ce qui fait tourner tout de suite le code du dépôt (ex. MODE_LOCAL) sans republier d'image.
# CODE_DEPOT=aucun : seulement le code de l'image.
CODE_DEPOT = os.environ.get("CODE_DEPOT", os.path.dirname(ICI))
DOSSIERS_CODE = {"worker": "worker", "lipsync": "worker-lipsync", "voix": "worker-voix", "musique": "worker-musique", "longcat": "worker-longcat", "ltx": "worker-ltx"}

# Mémoire maximale d'un conteneur : LongCat a pris jusqu'à 25 Go du PC pendant son chargement, et la base du studio
# (même Docker) ne répondait plus. Plafonné, il s'arrête au lieu de bloquer les comptes et le site.
MEMOIRE_MAX = {"longcat": os.environ.get("MEMOIRE_LONGCAT", "32g")}


def montages_code(groupe):
    if CODE_DEPOT.lower() == "aucun":
        return []
    dossier = os.path.join(CODE_DEPOT, DOSSIERS_CODE[groupe])
    if not os.path.isdir(dossier):
        return []
    args = []
    for nom in sorted(os.listdir(dossier)):
        if nom.endswith(".py") and not nom.startswith("test_"):
            args += ["-v", f"{os.path.join(dossier, nom)}:/app/{nom}:ro"]
    return args


# Variables passées à chaque conteneur (mode carte 24/48 Go, cache des modèles…), réglables dans passerelle.env
ENV_CONTENEUR = [v for v in os.environ.get("ENV_CONTENEUR", "HF_HOME=/hf;CACHE_MODELES=/hf/hub;MODE_LOCAL=1").split(";") if v.strip()]

os.makedirs(DOSSIER_DONNEES, exist_ok=True)
BASE = os.path.join(DOSSIER_DONNEES, "travaux.sqlite")

journal = logging.getLogger("passerelle")
journal.setLevel(logging.INFO)
_fichier = RotatingFileHandler(os.path.join(DOSSIER_DONNEES, "passerelle.log"), maxBytes=5_000_000, backupCount=3, encoding="utf-8")
_fichier.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s", "%d/%m %H:%M:%S"))
journal.addHandler(_fichier)
journal.addHandler(logging.StreamHandler())

VERROU = threading.RLock()


def maintenant_ms():
    return int(time.time() * 1000)


def connexion():
    c = sqlite3.connect(BASE, timeout=30, check_same_thread=False)
    c.row_factory = sqlite3.Row
    return c


def conteneur_en_marche(groupe):
    if SIMULATION:
        return False
    try:
        r = subprocess.run([DOCKER, "inspect", "-f", "{{.State.Running}}", f"serveur-local-{groupe}"],
                           capture_output=True, text=True, creationflags=0x08000000, timeout=20)
        return r.returncode == 0 and r.stdout.strip() == "true"
    except Exception:
        return False


def initialiser_base():
    with closing(connexion()) as c, c:
        c.execute(
            """CREATE TABLE IF NOT EXISTS travaux (
                id TEXT PRIMARY KEY, serveur TEXT NOT NULL, groupe TEXT NOT NULL, statut TEXT NOT NULL,
                entree TEXT NOT NULL, police TEXT, sortie TEXT, erreur TEXT,
                cree_ms INTEGER NOT NULL, debut_ms INTEGER, fin_ms INTEGER, essais INTEGER NOT NULL DEFAULT 0)"""
        )
        c.execute("CREATE INDEX IF NOT EXISTS travaux_statut ON travaux(statut, cree_ms)")
        # Travaux coupés par un redémarrage du PC : remis en file une fois, ensuite marqués échoués
        for t in c.execute("SELECT id, essais, groupe FROM travaux WHERE statut='IN_PROGRESS'").fetchall():
            # Passerelle seule relancée : le conteneur calcule toujours ce travail, il le rendra
            if conteneur_en_marche(t["groupe"]):
                journal.info(f"Travail {t['id']} toujours en calcul dans le conteneur {t['groupe']}")
                continue
            if t["essais"] < 2:
                c.execute("UPDATE travaux SET statut='IN_QUEUE', debut_ms=NULL, sortie=NULL WHERE id=?", (t["id"],))
                journal.info(f"Travail {t['id']} remis en file après un redémarrage")
            else:
                c.execute(
                    "UPDATE travaux SET statut='FAILED', erreur=?, fin_ms=? WHERE id=?",
                    ("Coupé deux fois par un redémarrage du serveur local", maintenant_ms(), t["id"]),
                )


def en_runpod(t):
    """Une ligne de la base au format de réponse RunPod (/status, /run)."""
    sortie = json.loads(t["sortie"]) if t["sortie"] else None
    rep = {"id": t["id"], "status": t["statut"]}
    if sortie is not None:
        rep["output"] = sortie
    if t["erreur"]:
        rep["error"] = t["erreur"]
    if t["debut_ms"]:
        rep["delayTime"] = t["debut_ms"] - t["cree_ms"]
        rep["executionTime"] = (t["fin_ms"] or maintenant_ms()) - t["debut_ms"]
    return rep


def police(t, cle, defaut):
    try:
        return int((json.loads(t["police"] or "{}") or {}).get(cle) or defaut)
    except (TypeError, ValueError):
        return defaut


# ---------------------------------------------------------------- LM Studio en pause

# LM Studio garde ses modèles sur la carte (qwen3.8-27b : ≈ 24 Go sur 48). La vidéo et le lip-sync en ont besoin de 30
# à 36 Go : sans place, Windows déborde sur la mémoire du PC et le calcul devient très lent, ou s'arrête (« out of
# memory »). Avant ces conteneurs, les modèles chargés sont notés puis déchargés ; quand la carte est rendue (plus aucun
# travail), ils sont rechargés avec les mêmes réglages. LMSTUDIO_PAUSE=0 coupe ce partage.
LMSTUDIO_PAUSE = os.environ.get("LMSTUDIO_PAUSE", "1") != "0"
LMS = os.environ.get("LMS", os.path.join(os.path.expanduser("~"), ".lmstudio", "bin", "lms.exe"))
GROUPES_GOURMANDS = {g.strip() for g in os.environ.get("LMSTUDIO_PAUSE_GROUPES", "worker,lipsync,longcat,ltx").split(",") if g.strip()}
FICHIER_PAUSE = os.path.join(DOSSIER_DONNEES, "lmstudio-en-pause.json")


def _lms(*args, attendre=True):
    cmd = [LMS, *args]
    if not attendre:
        return subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=0x08000000)
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace",
                          creationflags=0x08000000, timeout=120)


# Mémoire de texte minimale de l'IA texte : la création rapide envoie une longue consigne (méthode) et Qwen réfléchit
# longuement. Après un redémarrage du PC, LM Studio rechargeait le modèle avec 8 192 jetons et la réponse sortait vide.
CONTEXTE_MIN = int(os.environ.get("CONTEXTE_MIN", "65536"))


def contexte_suffisant(modele):
    """Recharge le modèle de texte avec CONTEXTE_MIN jetons s'il a été chargé avec moins (une fois, ≈ 1 min)."""
    if SIMULATION or not os.path.isfile(LMS):
        return
    try:
        with urllib.request.urlopen(f"{LMSTUDIO_URL}/api/v0/models/{urllib.parse.quote(modele)}", timeout=10) as r:
            infos = json.load(r)
        charge = int(infos.get("loaded_context_length") or 0)
        if not charge or charge >= CONTEXTE_MIN:
            return
        journal.info(f"LM Studio : {modele} chargé avec {charge} jetons, rechargé avec {CONTEXTE_MIN}")
        _lms("unload", modele)
        r = _lms("load", modele, "--identifier", modele, "--gpu", "max", "-c", str(CONTEXTE_MIN), "-y")
        if r.returncode != 0:
            journal.warning(f"LM Studio non rechargé : {r.stderr.strip()[:200]}")
    except Exception as e:
        journal.warning(f"Mémoire de texte de LM Studio non vérifiée : {e}")


def lmstudio_pause(groupe):
    """Décharge les modèles de LM Studio avant un conteneur gourmand ; ils sont notés pour être rechargés ensuite."""
    if not LMSTUDIO_PAUSE or SIMULATION or groupe not in GROUPES_GOURMANDS or not os.path.isfile(LMS):
        return
    try:
        r = _lms("ps", "--json")
        charges = json.loads(r.stdout or "[]") if r.returncode == 0 else []
        modeles = [m for m in charges if isinstance(m, dict) and m.get("type", "llm") in ("llm", "embedding")
                   and m.get("modelKey")]
        if not modeles:
            return
        deja = []
        if os.path.isfile(FICHIER_PAUSE):
            with open(FICHIER_PAUSE, encoding="utf-8") as f:
                deja = json.load(f)
        notes = {m["identifier"]: m for m in deja if isinstance(m, dict) and m.get("identifier")}
        for m in modeles:
            notes[m.get("identifier") or m["modelKey"]] = {
                "identifier": m.get("identifier") or m["modelKey"], "modelKey": m["modelKey"],
                "contextLength": m.get("contextLength"), "parallel": m.get("parallel"), "ttlMs": m.get("ttlMs"),
            }
        with open(FICHIER_PAUSE, "w", encoding="utf-8") as f:
            json.dump(list(notes.values()), f)
        r = _lms("unload", "--all")
        journal.info(f"LM Studio en pause pour {groupe} : {', '.join(notes)} déchargé(s) ({'ok' if r.returncode == 0 else r.stderr.strip()[:200]})")
    except Exception as e:
        journal.warning(f"LM Studio non mis en pause : {e}")


def lmstudio_reprise():
    """Carte rendue : recharge les modèles de LM Studio déchargés par lmstudio_pause, avec leurs réglages."""
    if SIMULATION or not os.path.isfile(FICHIER_PAUSE):
        return
    try:
        with open(FICHIER_PAUSE, encoding="utf-8") as f:
            modeles = json.load(f)
        os.remove(FICHIER_PAUSE)
        for m in modeles:
            args = ["load", m["modelKey"], "--identifier", m["identifier"], "--gpu", "max", "-y"]
            if m.get("contextLength") or "embed" not in m["modelKey"]:
                minimum = 0 if "embed" in m["modelKey"] else CONTEXTE_MIN
                args += ["-c", str(max(int(m.get("contextLength") or 0), minimum))]
            if m.get("parallel"):
                args += ["--parallel", str(m["parallel"])]
            if m.get("ttlMs"):
                args += ["--ttl", str(int(m["ttlMs"]) // 1000)]
            _lms(*args, attendre=False)
        journal.info(f"LM Studio repris : {', '.join(m['identifier'] for m in modeles)} rechargé(s)")
    except Exception as e:
        journal.warning(f"LM Studio non repris : {e}")


# ---------------------------------------------------------------- conteneurs

class Conteneurs:
    """Un seul conteneur à la fois sur la carte. Rien n'est lancé en mode simulation (tests)."""

    def __init__(self):
        self.groupe = None
        self.nom = None
        self.dernier_travail = time.time()

    def docker(self, *args, attendre=True):
        cmd = [DOCKER, *args]
        if not attendre:
            return subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=0x08000000)
        return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=0x08000000)

    def en_marche(self):
        if SIMULATION or not self.nom:
            return SIMULATION and self.groupe is not None
        r = self.docker("inspect", "-f", "{{.State.Running}}", self.nom)
        return r.returncode == 0 and r.stdout.strip() == "true"

    def arreter(self, raison):
        if self.groupe is None:
            return
        journal.info(f"Arrêt du conteneur {self.groupe} ({raison})")
        if not SIMULATION and self.nom:
            self.docker("rm", "-f", self.nom)
        self.groupe, self.nom = None, None

    def reprendre(self):
        """Au démarrage de la passerelle : un conteneur laissé en marche (passerelle relancée) est repris tel quel, au
        lieu d'être recréé au travail suivant (le modèle resterait à recharger, plusieurs minutes)."""
        if SIMULATION:
            return
        for groupe in GROUPES:
            nom = f"serveur-local-{groupe}"
            r = self.docker("inspect", "-f", "{{.State.Running}}", nom)
            if r.returncode == 0 and r.stdout.strip() == "true":
                self.groupe, self.nom = groupe, nom
                journal.info(f"Conteneur {groupe} repris (déjà en marche)")
                return

    def demarrer(self, groupe):
        if self.groupe == groupe and self.en_marche():
            return
        self.arreter(f"changement vers {groupe}")
        lmstudio_pause(groupe)
        self.groupe = groupe
        self.dernier_travail = time.time()
        if SIMULATION:
            journal.info(f"[simulation] conteneur {groupe} considéré comme lancé")
            return
        self.nom = f"serveur-local-{groupe}"
        self.docker("rm", "-f", self.nom)
        args = [
            "run", "-d", "--name", self.nom, "--gpus", "all", "--shm-size", "16g",
            *(["--memory", MEMOIRE_MAX[groupe], "--memory-swap", MEMOIRE_MAX[groupe]] if groupe in MEMOIRE_MAX else []),
            "-v", f"{VOLUME_MODELES}:/hf",
            "-v", f"{ICI}:/hote:ro",
            *montages_code(groupe),
            "-e", f"PASSERELLE_URL={URL_INTERNE}", "-e", f"GPU_LOCAL_TOKEN={JETON}", "-e", f"GROUPE={groupe}",
            "-e", "PYTHONDONTWRITEBYTECODE=1",
        ]
        for v in ENV_CONTENEUR:
            args += ["-e", v.strip()]
        args += [GROUPES[groupe], "python3", "-u", "/hote/hote_local.py"]
        r = self.docker(*args)
        if r.returncode != 0:
            journal.error(f"Lancement du conteneur {groupe} impossible : {r.stderr.strip()[:300]}")
            self.groupe, self.nom = None, None
            raise RuntimeError(r.stderr.strip()[:300])
        journal.info(f"Conteneur {groupe} lancé ({GROUPES[groupe]})")


CONTENEURS = Conteneurs()


def orchestrateur():
    """Toutes les 2 s : délais (ttl, executionTimeout), choix du conteneur pour le prochain travail, mise en veille."""
    while True:
        try:
            with VERROU, closing(connexion()) as c, c:
                t_ms = maintenant_ms()
                for t in c.execute("SELECT * FROM travaux WHERE statut IN ('IN_QUEUE','IN_PROGRESS')").fetchall():
                    if t["statut"] == "IN_QUEUE" and t_ms - t["cree_ms"] > police(t, "ttl", TTL_DEFAUT_MS):
                        c.execute("UPDATE travaux SET statut='TIMED_OUT', erreur=?, fin_ms=? WHERE id=?",
                                  ("Resté trop longtemps dans la file (ttl)", t_ms, t["id"]))
                        journal.info(f"Travail {t['id']} abandonné (ttl)")
                    elif t["statut"] == "IN_PROGRESS" and t_ms - t["debut_ms"] > police(t, "executionTimeout", EXECUTION_DEFAUT_MS):
                        c.execute("UPDATE travaux SET statut='TIMED_OUT', erreur=?, fin_ms=? WHERE id=?",
                                  ("Calcul trop long (executionTimeout)", t_ms, t["id"]))
                        journal.info(f"Travail {t['id']} coupé (executionTimeout)")
                        CONTENEURS.arreter("calcul trop long")
                en_cours = c.execute("SELECT groupe FROM travaux WHERE statut='IN_PROGRESS' LIMIT 1").fetchone()
                suivant = c.execute("SELECT groupe FROM travaux WHERE statut='IN_QUEUE' ORDER BY cree_ms LIMIT 1").fetchone()
            if en_cours:
                CONTENEURS.dernier_travail = time.time()
            elif suivant:
                try:
                    CONTENEURS.demarrer(suivant["groupe"])
                except RuntimeError:
                    time.sleep(30)
            elif CONTENEURS.groupe and time.time() - CONTENEURS.dernier_travail > GARDER_CHAUD_S:
                CONTENEURS.arreter("aucun travail depuis quelques minutes")
                lmstudio_reprise()
            elif not CONTENEURS.groupe and os.path.isfile(FICHIER_PAUSE):
                # Passerelle relancée pendant une pause, ou conteneur arrêté autrement : la carte est libre
                lmstudio_reprise()
            elif CONTENEURS.groupe and not CONTENEURS.en_marche():
                journal.warning(f"Le conteneur {CONTENEURS.groupe} s'est arrêté tout seul")
                CONTENEURS.groupe, CONTENEURS.nom = None, None
        except Exception as e:
            journal.exception(f"Orchestrateur : {e}")
        time.sleep(2)


# Le studio n'avance sa file de vidéos que lorsqu'on lui demande des nouvelles : sans page ouverte (ou avec un onglet
# caché, dont le navigateur ralentit les minuteries), le PC restait sans travail entre deux plans. La passerelle le
# lui demande elle-même toutes les 15 s (adresse /api/file-locale du studio, même jeton). « aucun » coupe ce pilote.
STUDIO_URL = os.environ.get("STUDIO_URL", "https://studio-video-ia.randnjara.workers.dev").rstrip("/")
PILOTE_S = int(os.environ.get("PILOTE_S", "15"))


def pilote_file():
    import urllib.request

    dernier_message = None
    while True:
        try:
            requete = urllib.request.Request(
                f"{STUDIO_URL}/api/file-locale", method="POST", data=b"{}",
                headers={"Authorization": f"Bearer {JETON}", "Content-Type": "application/json",
                         # Cloudflare refuse (403) l'agent par défaut de Python
                         "User-Agent": "passerelle-studio-video-ia/1"},
            )
            with urllib.request.urlopen(requete, timeout=60) as r:
                corps = json.loads(r.read() or b"{}")
            message = None if corps.get("enCours", 0) == 0 else f"file du studio : {corps.get('restants')} vidéo(s) en cours"
        except Exception as e:
            message = f"file du studio injoignable : {str(e)[:200]}"
        # Seulement les changements, pour ne pas remplir le journal
        if message != dernier_message:
            if message:
                journal.info(f"Pilote : {message}")
            dernier_message = message
        time.sleep(PILOTE_S)


# ---------------------------------------------------------------- API

app = FastAPI(title="Passerelle IA locale", docs_url=None, redoc_url=None)


def autorise(authorization: str = Header(default="")):
    if not JETON or authorization != f"Bearer {JETON}":
        raise HTTPException(status_code=401, detail="Jeton manquant ou invalide")


def serveur_connu(serveur):
    if serveur not in SERVEURS:
        raise HTTPException(status_code=404, detail=f"Serveur inconnu : {serveur} (attendu : {', '.join(SERVEURS)})")
    return SERVEURS[serveur]


def lire_travail(c, serveur, id_):
    t = c.execute("SELECT * FROM travaux WHERE id=? AND serveur=?", (id_, serveur)).fetchone()
    if not t:
        raise HTTPException(status_code=404, detail="Travail introuvable")
    return t


@app.post("/v2/{serveur}/run", dependencies=[Depends(autorise)])
async def lancer(serveur: str, requete: Request):
    conf = serveur_connu(serveur)
    corps = await requete.json()
    entree = corps.get("input") or {}
    if conf["mode"] and not entree.get("mode"):
        entree["mode"] = conf["mode"]
    id_ = f"local-{uuid.uuid4()}"
    with VERROU, closing(connexion()) as c, c:
        c.execute(
            "INSERT INTO travaux (id, serveur, groupe, statut, entree, police, cree_ms) VALUES (?,?,?,?,?,?,?)",
            (id_, serveur, conf["groupe"], "IN_QUEUE", json.dumps(entree), json.dumps(corps.get("policy") or {}), maintenant_ms()),
        )
    journal.info(f"Nouveau travail {id_} pour {serveur}")
    return {"id": id_, "status": "IN_QUEUE"}


@app.get("/v2/{serveur}/status/{id_}", dependencies=[Depends(autorise)])
def etat(serveur: str, id_: str):
    serveur_connu(serveur)
    with closing(connexion()) as c:
        return en_runpod(lire_travail(c, serveur, id_))


@app.post("/v2/{serveur}/cancel/{id_}", dependencies=[Depends(autorise)])
def annuler(serveur: str, id_: str):
    serveur_connu(serveur)
    with VERROU, closing(connexion()) as c, c:
        t = lire_travail(c, serveur, id_)
        if t["statut"] in ("IN_QUEUE", "IN_PROGRESS"):
            c.execute("UPDATE travaux SET statut='CANCELLED', fin_ms=? WHERE id=?", (maintenant_ms(), id_))
            journal.info(f"Travail {id_} annulé")
            if t["statut"] == "IN_PROGRESS":
                # Le calcul en cours ne s'arrête qu'avec son conteneur
                CONTENEURS.arreter("annulation du travail en cours")
    return {"id": id_, "status": "CANCELLED"}


@app.post("/v2/{serveur}/purge-queue", dependencies=[Depends(autorise)])
def vider_file(serveur: str):
    serveur_connu(serveur)
    with VERROU, closing(connexion()) as c, c:
        n = c.execute("UPDATE travaux SET statut='CANCELLED', fin_ms=? WHERE serveur=? AND statut='IN_QUEUE'",
                      (maintenant_ms(), serveur)).rowcount
    journal.info(f"File de {serveur} vidée ({n} travaux)")
    return {"removed": n, "status": "completed"}


@app.get("/v2/{serveur}/health", dependencies=[Depends(autorise)])
def sante(serveur: str):
    conf = serveur_connu(serveur)
    with closing(connexion()) as c:
        file = c.execute("SELECT COUNT(*) FROM travaux WHERE serveur=? AND statut='IN_QUEUE'", (serveur,)).fetchone()[0]
        cours = c.execute("SELECT COUNT(*) FROM travaux WHERE serveur=? AND statut='IN_PROGRESS'", (serveur,)).fetchone()[0]
    chaud = CONTENEURS.groupe == conf["groupe"]
    return {
        "jobs": {"inQueue": file, "inProgress": cours},
        "workers": {"idle": int(chaud and not cours), "initializing": 0, "ready": int(chaud and not cours),
                    "running": int(chaud and bool(cours)), "throttled": 0, "unhealthy": 0},
    }


# ------------------------------------------------- chemins des conteneurs (hote_local.py)

@app.get("/interne/travail", dependencies=[Depends(autorise)])
def prochain_travail(groupe: str):
    """Donne le plus ancien travail en file du groupe, seulement si c'est bien son tour sur la carte."""
    with VERROU, closing(connexion()) as c, c:
        if c.execute("SELECT 1 FROM travaux WHERE statut='IN_PROGRESS' LIMIT 1").fetchone():
            return Response(status_code=204)
        t = c.execute("SELECT * FROM travaux WHERE statut='IN_QUEUE' ORDER BY cree_ms LIMIT 1").fetchone()
        if not t or t["groupe"] != groupe:
            return Response(status_code=204)
        c.execute("UPDATE travaux SET statut='IN_PROGRESS', debut_ms=?, essais=essais+1 WHERE id=?", (maintenant_ms(), t["id"]))
    CONTENEURS.dernier_travail = time.time()
    journal.info(f"Travail {t['id']} confié au conteneur {groupe}")
    return {"id": t["id"], "input": json.loads(t["entree"])}


@app.post("/interne/progression/{id_}", dependencies=[Depends(autorise)])
async def progression(id_: str, requete: Request):
    nouvelle = await requete.json()
    with VERROU, closing(connexion()) as c, c:
        c.execute("UPDATE travaux SET sortie=? WHERE id=? AND statut='IN_PROGRESS'", (json.dumps(nouvelle), id_))
    return {"ok": True}


@app.post("/interne/resultat/{id_}", dependencies=[Depends(autorise)])
async def resultat(id_: str, requete: Request):
    corps = await requete.json()
    with VERROU, closing(connexion()) as c, c:
        t = c.execute("SELECT statut FROM travaux WHERE id=?", (id_,)).fetchone()
        if not t or t["statut"] != "IN_PROGRESS":
            return {"ok": False, "raison": "travail annulé ou expiré"}
        if "erreur_hote" in corps:
            c.execute("UPDATE travaux SET statut='FAILED', erreur=?, fin_ms=? WHERE id=?",
                      (str(corps["erreur_hote"])[:2000], maintenant_ms(), id_))
        else:
            # Comme RunPod : un échec métier du handler ({"error": …}) reste COMPLETED, l'erreur dans output
            c.execute("UPDATE travaux SET statut='COMPLETED', sortie=?, fin_ms=? WHERE id=?",
                      (json.dumps(corps.get("output")), maintenant_ms(), id_))
    CONTENEURS.dernier_travail = time.time()
    journal.info(f"Travail {id_} terminé")
    return {"ok": True}


# ------------------------------------------------- texte (LM Studio)

# Le site demande parfois un texte à l'IA du PC (série : l'histoire découpée en vidéos qui s'enchaînent). LM Studio
# répond sur ce PC seulement ; la passerelle relaie. Pendant une vidéo ou un lip-sync, LM Studio est en pause (carte
# prise) : réponse 503, le site se débrouille sans lui.
LMSTUDIO_URL = os.environ.get("LMSTUDIO_URL", "http://127.0.0.1:1234").rstrip("/")


@app.post("/texte", dependencies=[Depends(autorise)])
async def texte(requete: Request):
    import re
    import urllib.request

    corps = await requete.json()
    if os.path.isfile(FICHIER_PAUSE) or CONTENEURS.groupe in GROUPES_GOURMANDS:
        # Carte gardée par un conteneur au repos (gardé chaud après une vidéo) : on le libère pour Qwen, sinon une
        # nouvelle création partait sans son texte (toute l'histoire dans une seule vidéo, 15/12/2026)
        with VERROU, closing(connexion()) as c:
            occupe = c.execute("SELECT 1 FROM travaux WHERE statut IN ('IN_QUEUE','IN_PROGRESS') LIMIT 1").fetchone()
        if occupe:
            raise HTTPException(status_code=503, detail="IA texte en pause (vidéo en cours)")
        import asyncio

        def liberer():
            CONTENEURS.arreter("IA texte demandée")
            lmstudio_reprise()
            for _ in range(90):
                try:
                    with urllib.request.urlopen(f"{LMSTUDIO_URL}/v1/models", timeout=5) as r:
                        if any("embed" not in m.get("id", "") for m in json.load(r).get("data", [])):
                            return
                except Exception:
                    pass
                time.sleep(2)

        await asyncio.to_thread(liberer)

    # Tableau des plans (« Remplir automatiquement ») : consigne longue et réponse longue, jusqu'à 20 minutes
    limite = max(1000, min(int(corps.get("limite") or 8000), 60000))
    delai = max(30, min(int(corps.get("delai") or 280), 1200))

    # Image jointe (photo de départ) : Qwen la regarde (fiche des vêtements et du lieu, voir decrireApparence)
    image = None
    if corps.get("image_url"):
        import base64
        try:
            # Nom de client : Cloudflare refuse le « Python-urllib » par défaut (403)
            demande_photo = urllib.request.Request(str(corps["image_url"]), headers={"User-Agent": "studio-video-ia-passerelle/1.0"})
            with urllib.request.urlopen(demande_photo, timeout=30) as r:
                image = "data:image/jpeg;base64," + base64.b64encode(r.read()).decode()
        except Exception as e:
            journal.warning(f"Photo pour l'IA texte illisible : {e}")
            raise HTTPException(status_code=502, detail=f"photo illisible : {e}")

    def demander():
        with urllib.request.urlopen(f"{LMSTUDIO_URL}/v1/models", timeout=10) as r:
            modeles = [m["id"] for m in json.load(r).get("data", []) if "embed" not in m.get("id", "")]
        if not modeles:
            raise RuntimeError("aucun modèle de texte chargé dans LM Studio")
        contexte_suffisant(modeles[0])
        def appel(jetons):
            donnees = json.dumps({
                "model": modeles[0],
                "messages": [{"role": "system", "content": str(corps.get("systeme") or "")[:limite]},
                             {"role": "user", "content": (
                                 [{"type": "text", "text": str(corps.get("demande") or "")[:limite] + "\n/no_think"},
                                  {"type": "image_url", "image_url": {"url": image}}]
                                 if image else str(corps.get("demande") or "")[:limite] + "\n/no_think")}],
                "temperature": float(corps.get("temperature") or 0.7),
                "max_tokens": jetons,
                # Réflexion coupée quand le modèle le permet (sinon ignoré)
                "chat_template_kwargs": {"enable_thinking": False},
            }).encode()
            req = urllib.request.Request(f"{LMSTUDIO_URL}/v1/chat/completions", data=donnees,
                                         headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=delai) as r:
                return json.load(r)["choices"][0]

        jetons = min(int(corps.get("max_tokens") or 3000), 32000)
        choix = appel(jetons)
        reponse = choix["message"].get("content") or ""
        # Longue consigne (création rapide avec sa méthode) : la réflexion prenait parfois toute la place et la réponse
        # sortait vide ; un second essai avec deux fois plus de place
        if not reponse.strip() and choix.get("finish_reason") == "length" and jetons < 32000:
            journal.info("Réflexion trop longue : second essai avec plus de place")
            choix = appel(min(jetons * 2, 32000))
            reponse = choix["message"].get("content") or ""
        if not reponse.strip():
            raise RuntimeError(f"réponse vide ({choix.get('finish_reason')}) : la réflexion a pris toute la place")
        return re.sub(r"<think>.*?</think>", "", reponse, flags=re.S).strip()

    try:
        import asyncio

        sortie = await asyncio.to_thread(demander)
    except Exception as e:
        journal.warning(f"Texte non écrit par LM Studio : {e}")
        raise HTTPException(status_code=503, detail=f"IA texte indisponible : {e}")
    journal.info(f"Texte écrit par LM Studio ({len(sortie)} caractères)")
    return {"texte": sortie}


def musique_du_film(consigne, duree, dossier):
    """Musique de fond faite sur mesure (serveur musique, ACE-Step) : un travail de la file comme les autres, attendu
    ici. Fichier MP3 dans le dossier du film, ou None (le film se fait alors sans musique)."""
    import base64

    id_ = f"local-{uuid.uuid4()}"
    entree = {"caption": consigne[:500], "duree": round(duree + 1.5, 1)}
    with VERROU, closing(connexion()) as c, c:
        c.execute(
            "INSERT INTO travaux (id, serveur, groupe, statut, entree, police, cree_ms) VALUES (?,?,?,?,?,?,?)",
            (id_, "local-musique", "musique", "IN_QUEUE", json.dumps(entree), json.dumps({"executionTimeout": 900000}), maintenant_ms()),
        )
    journal.info(f"Musique demandée pour le film ({id_}, {duree:.0f} s)")
    fin = time.time() + 3 * 60 * 60
    while time.time() < fin:
        time.sleep(3)
        with closing(connexion()) as c:
            t = c.execute("SELECT statut, sortie, erreur FROM travaux WHERE id=?", (id_,)).fetchone()
        if t["statut"] in ("IN_QUEUE", "IN_PROGRESS"):
            continue
        sortie = json.loads(t["sortie"]) if t["sortie"] else {}
        if t["statut"] != "COMPLETED" or not sortie.get("audio_b64"):
            journal.warning(f"Film sans musique : {t['erreur'] or sortie.get('error') or t['statut']}")
            return None
        chemin = os.path.join(dossier, "musique.mp3")
        with open(chemin, "wb") as f:
            f.write(base64.b64decode(sortie["audio_b64"]))
        return chemin
    journal.warning("Film sans musique : attente trop longue")
    return None


# Film fini (film.py) : les vidéos d'une création mises bout à bout avec leurs voix, sur le processeur (la carte
# graphique reste aux vidéos). Lancé en arrière-plan : le studio voit le film apparaître dans le stockage.
FILMS = {}


@app.post("/film", dependencies=[Depends(autorise)])
async def film(requete: Request):
    import film as assemblage

    corps = await requete.json()
    cle = str(corps.get("cle") or uuid.uuid4())
    if FILMS.get(cle) == "en_cours":
        return {"ok": True, "etat": "en_cours"}
    FILMS[cle] = "en_cours"

    def faire():
        debut = time.time()
        try:
            consigne = str(corps.get("musique") or "").strip()
            sur_mesure = (lambda d, dossier: musique_du_film(consigne, d, dossier)) if consigne else None
            duree = assemblage.film_depuis_liens(corps, sur_mesure)
            FILMS[cle] = "fini"
            journal.info(f"Film {cle} assemblé : {len(corps.get('videos') or [])} vidéo(s), {duree:.1f} s, en {time.time() - debut:.0f} s")
        except Exception as e:
            FILMS[cle] = f"erreur : {e}"
            journal.warning(f"Film {cle} non assemblé : {e}")

    threading.Thread(target=faire, daemon=True).start()
    return {"ok": True, "etat": "lance"}


@app.get("/sante")
def sante_simple():
    """Sans jeton : la passerelle répond-elle ? (aucune donnée sur les travaux)"""
    return {"ok": True}


initialiser_base()

if __name__ == "__main__":
    import uvicorn

    if not JETON or len(JETON) < 32:
        raise SystemExit("GPU_LOCAL_TOKEN manquant ou trop court (32 caractères au moins) : voir passerelle.env.example")
    CONTENEURS.reprendre()
    threading.Thread(target=orchestrateur, daemon=True).start()
    if STUDIO_URL.lower() != "aucun":
        threading.Thread(target=pilote_file, daemon=True).start()
    journal.info(f"Passerelle prête sur le port {PORT} (données : {DOSSIER_DONNEES})")
    uvicorn.run(app, host="0.0.0.0", port=PORT, log_level="warning")
