"""Passerelle locale : imite l'API RunPod Serverless pour faire tourner les serveurs IA du studio sur un seul PC.

Le site appelle exactement les mêmes chemins que chez RunPod :
  POST /v2/{serveur}/run            {input, policy}            -> {id, status: IN_QUEUE}
  GET  /v2/{serveur}/status/{id}                               -> {id, status, output, error, executionTime, delayTime}
  POST /v2/{serveur}/cancel/{id}                               -> {id, status: CANCELLED}
  POST /v2/{serveur}/purge-queue                               -> {removed, status}
  GET  /v2/{serveur}/health                                    -> {jobs: {inQueue, inProgress}, workers: {...}}
protégés par « Authorization: Bearer <GPU_LOCAL_TOKEN> ».

Une seule carte graphique, deux places (16/12) :
- une place « lourde » (vidéo, photo, lip-sync, LongCat, LTX) : un conteneur, un travail à la fois ;
- une place « légère » (voix, musique) : un petit conteneur qui tourne À CÔTÉ du lourd quand la place mesurée sur la
  carte le permet (pics notés dans vram-pics.json) ; sinon ils passent l'un après l'autre, comme avant.
Les travaux du moteur déjà chargé passent d'abord (par lots), tant qu'un travail d'un autre moteur n'attend pas depuis
plus de LOT_MAX_MIN minutes : moins de rechargements de modèles (plusieurs minutes chacun).
Un conteneur reste chaud quelques minutes après son dernier travail pour enchaîner sans recharger les modèles.

Côté conteneur, hote_local.py demande les travaux à la passerelle (chemins /interne/...), envoie la progression et le
résultat. L'état des travaux est gardé dans SQLite : il survit à un redémarrage du PC.

Lancement : python passerelle.py   (réglages dans passerelle.env, à côté de ce fichier, hors du dépôt Git)
"""

import urllib.parse
import urllib.request
import json
import logging
import os
import re
import sqlite3
import subprocess
import threading
import time
import uuid
import hashlib
import hmac
from contextlib import closing
from logging.handlers import RotatingFileHandler

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse, Response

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

import action_modeles  # noqa: E402
import api  # noqa: E402
import malgache  # noqa: E402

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
    # Finition de chaque vidéo finie (SeedVR2 : netteté ; RIFE : fluidité) : image construite sur ce PC (worker-finition/)
    "finition": os.environ.get("IMAGE_FINITION", "studio-finition:v1"),
    # Menu « Animation & Voix » : bouche refaite d'après la voix sur une vidéo Wan (LatentSync 1.6), image de ce PC (worker-latentsync/)
    "latentsync": os.environ.get("IMAGE_LATENTSYNC", "studio-latentsync:v1"),
    # Menu « Action & Combat Studio » : ComfyUI (Wan 2.2 T2V et Animate), image de ce PC (worker-comfyui/)
    "comfyui": os.environ.get("IMAGE_COMFYUI", "studio-comfyui:v1"),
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
    "local-finition": {"groupe": "finition", "mode": None},
    "local-latentsync": {"groupe": "latentsync", "mode": None},
    "local-action": {"groupe": "comfyui", "mode": None},
}
# Code des serveurs pris dans ce dépôt plutôt que dans l'image : les fichiers .py du dossier (sauf test_*) sont montés
# par-dessus /app, ce qui fait tourner tout de suite le code du dépôt (ex. MODE_LOCAL) sans republier d'image.
# CODE_DEPOT=aucun : seulement le code de l'image.
CODE_DEPOT = os.environ.get("CODE_DEPOT", os.path.dirname(ICI))
DOSSIERS_CODE = {"worker": "worker", "lipsync": "worker-lipsync", "voix": "worker-voix", "musique": "worker-musique", "longcat": "worker-longcat", "ltx": "worker-ltx", "finition": "worker-finition", "latentsync": "worker-latentsync", "comfyui": "worker-comfyui"}

# Mémoire maximale d'un conteneur : LongCat a pris jusqu'à 25 Go du PC pendant son chargement, et la base du studio
# (même Docker) ne répondait plus. Plafonné, il s'arrête au lieu de bloquer les comptes et le site.
MEMOIRE_MAX = {"longcat": os.environ.get("MEMOIRE_LONGCAT", "32g"), "latentsync": os.environ.get("MEMOIRE_LATENTSYNC", "28g"), "comfyui": os.environ.get("MEMOIRE_COMFYUI", "32g")}
# Modèle YOLO-pose (6,5 Mo, volume Docker) pour vérifier les coups de pied avant la finition (worker-finition/daka.py)
VOLUME_POSE = os.environ.get("VOLUME_POSE", "studio-pose")
MONTAGES_EN_PLUS = {"finition": ["-v", f"{VOLUME_POSE}:/pose:ro"]} if VOLUME_POSE.lower() != "aucun" else {}

# Place légère : la voix et la musique (quelques Go) n'arrêtent plus le gros moteur chargé (LTX arrêté pour 37 s de
# musique puis rechargé pendant plusieurs minutes, 16/12) : elles tournent à côté s'il reste la place, mesurée.
GROUPES_LEGERS = {g.strip() for g in os.environ.get("GROUPES_LEGERS", "voix,musique,finition").split(",") if g.strip()}
LOT_MAX_MS = int(float(os.environ.get("LOT_MAX_MIN", "20")) * 60_000)
MARGE_GO = float(os.environ.get("MARGE_VRAM_GO", "2"))
# Pic de mémoire de la carte encore jamais mesuré : on suppose le pire (lourd = toute la carte, donc pas côte à côte)
PIC_INCONNU_GO = {"lourd": float(os.environ.get("PIC_LOURD_INCONNU_GO", "46")), "leger": float(os.environ.get("PIC_LEGER_INCONNU_GO", "12"))}


def montages_code(groupe):
    if CODE_DEPOT.lower() == "aucun":
        return []
    dossier = os.path.join(CODE_DEPOT, DOSSIERS_CODE[groupe])
    if not os.path.isdir(dossier):
        return []
    args = []
    for nom in sorted(os.listdir(dossier)):
        if nom.endswith((".py", ".npz")) and not nom.startswith("test_"):
            args += ["-v", f"{os.path.join(dossier, nom)}:/app/{nom}:ro"]
    return args


# DNS des conteneurs : celui de Docker a lâché le 17/12 (16:37, internet du PC revenu) et six vidéos ont échoué sans
# joindre le stockage du studio. Serveurs publics en plus ; host.docker.internal (la passerelle) reste joignable.
DNS_CONTENEUR = [d.strip() for d in os.environ.get("DNS_CONTENEUR", "8.8.8.8,1.1.1.1").split(",") if d.strip() and d.strip() != "aucun"]


def options_reseau():
    if not DNS_CONTENEUR:
        return []
    return [a for d in DNS_CONTENEUR for a in ("--dns", d)] + ["--add-host", "host.docker.internal:host-gateway"]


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
MALGACHE = malgache.Base(DOSSIER_DONNEES)
MALGACHE_ACTIF = os.environ.get("MALGACHE", "1") != "0"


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


# Après une coupure (courant, Docker, internet), tout reprend seul : le travail coupé retourne dans la file, à sa place.
# Une limite quand même, pour un travail qui ferait tomber son conteneur à chaque fois.
ESSAIS_MAX = int(os.environ.get("ESSAIS_MAX", "6"))


def remettre_en_file(c, t, raison):
    """Travail coupé en plein calcul : il repart du début de sa vidéo ; les vidéos déjà finies sont gardées."""
    if t["essais"] < ESSAIS_MAX:
        c.execute("UPDATE travaux SET statut='IN_QUEUE', debut_ms=NULL, sortie=NULL WHERE id=?", (t["id"],))
        journal.info(f"Travail {t['id']} remis en file ({raison}, essai {t['essais']}/{ESSAIS_MAX})")
    else:
        c.execute("UPDATE travaux SET statut='FAILED', erreur=?, fin_ms=? WHERE id=?",
                  (f"Coupé {ESSAIS_MAX} fois de suite sur le serveur local", maintenant_ms(), t["id"]))


def conteneur_perdu(groupe):
    """Docker répond et dit que le conteneur ne tourne plus (Docker qui ne répond pas : on ne conclut rien)."""
    if SIMULATION:
        return False
    try:
        r = subprocess.run([DOCKER, "inspect", "-f", "{{.State.Running}}", f"serveur-local-{groupe}"],
                           capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=0x08000000, timeout=20)
    except Exception:
        return False
    return r.stdout.strip() == "false" if r.returncode == 0 else "no such" in r.stderr.lower()


def reprendre_perdus(c):
    """Conteneur tombé pendant un calcul, passerelle toujours là (Docker relancé, mémoire pleine) : le travail restait
    « en cours » jusqu'à sa limite de temps, sans personne pour le calculer."""
    for t in c.execute("SELECT id, essais, groupe FROM travaux WHERE statut='IN_PROGRESS'").fetchall():
        if conteneur_perdu(t["groupe"]):
            remettre_en_file(c, t, "conteneur arrêté")


def initialiser_base():
    with closing(connexion()) as c, c:
        c.execute(
            """CREATE TABLE IF NOT EXISTS travaux (
                id TEXT PRIMARY KEY, serveur TEXT NOT NULL, groupe TEXT NOT NULL, statut TEXT NOT NULL,
                entree TEXT NOT NULL, police TEXT, sortie TEXT, erreur TEXT,
                cree_ms INTEGER NOT NULL, debut_ms INTEGER, fin_ms INTEGER, essais INTEGER NOT NULL DEFAULT 0)"""
        )
        c.execute("CREATE INDEX IF NOT EXISTS travaux_statut ON travaux(statut, cree_ms)")
        # Travaux coupés par un redémarrage du PC : remis en file
        for t in c.execute("SELECT id, essais, groupe FROM travaux WHERE statut='IN_PROGRESS'").fetchall():
            # Passerelle seule relancée : le conteneur calcule toujours ce travail, il le rendra
            if conteneur_en_marche(t["groupe"]):
                journal.info(f"Travail {t['id']} toujours en calcul dans le conteneur {t['groupe']}")
                continue
            remettre_en_file(c, t, "redémarrage")
        # Le temps PC éteint ne compte pas dans l'attente maximale (ttl) : une nuit sans courant ne vide pas la file
        c.execute("UPDATE travaux SET entree=json_set(entree, '$._file_depuis', ?) WHERE statut='IN_QUEUE'", (maintenant_ms(),))


def en_runpod(t):
    """Une ligne de la base au format de réponse RunPod (/status, /run)."""
    sortie = json.loads(t["sortie"]) if t["sortie"] else None
    # Vidéo calculée, en finition (netteté, fluidité) : pour le studio, toujours en cours
    rep = {"id": t["id"], "status": "IN_PROGRESS" if t["statut"] == "FINITION" else t["statut"]}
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
GROUPES_GOURMANDS = {g.strip() for g in os.environ.get("LMSTUDIO_PAUSE_GROUPES", "worker,lipsync,longcat,ltx,finition,latentsync,comfyui").split(",") if g.strip()}
FICHIER_PAUSE = os.path.join(DOSSIER_DONNEES, "lmstudio-en-pause.json")


# Un seul chargement ou déchargement de Qwen à la fois : le 18/12/2026, deux demandes l'ont chargé et déchargé en même
# temps ; il a mis 5 min à revenir et 12 vidéos sont parties sans leur texte (la première figée)
VERROU_LMS = threading.RLock()
CHARGEMENT_MAX_S = 600


def _lms(*args):
    return subprocess.run([LMS, *args], capture_output=True, text=True, encoding="utf-8", errors="replace",
                          creationflags=0x08000000, timeout=CHARGEMENT_MAX_S if args[0] == "load" else 120)


# Mémoire de texte minimale de l'IA texte : la création rapide envoie une longue consigne (méthode) et Qwen réfléchit
# longuement. Après un redémarrage du PC, LM Studio rechargeait le modèle avec 8 192 jetons et la réponse sortait vide.
CONTEXTE_MIN = int(os.environ.get("CONTEXTE_MIN", "65536"))


def contexte_suffisant(modele):
    """Modèle de texte chargé avec CONTEXTE_MIN jetons au moins. Retiré de la carte, il est chargé ici : laissé à LM Studio,
    il reviendrait à la demande avec 8 192 jetons et refuserait la consigne."""
    with VERROU_LMS:
        # Un moteur vidéo vient de prendre la carte : charger Qwen à côté prenait 4 min et gênait les deux (18/12/2026)
        if CONTENEURS.groupe in GROUPES_GOURMANDS:
            raise CartePrise()
        if not SIMULATION and os.path.isfile(LMS):
            _contexte_suffisant(modele)


class CartePrise(Exception):
    pass


def _contexte_suffisant(modele):
    try:
        with urllib.request.urlopen(f"{LMSTUDIO_URL}/api/v0/models/{urllib.parse.quote(modele)}", timeout=10) as r:
            infos = json.load(r)
        charge = int(infos.get("loaded_context_length") or 0)
        if charge >= CONTEXTE_MIN or (not charge and infos.get("state") == "loaded"):
            return
        journal.info(f"LM Studio : {modele} chargé avec {charge} jetons, rechargé avec {CONTEXTE_MIN}")
        if charge:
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
    with VERROU_LMS:  # un chargement en cours finit d'abord, sinon Qwen arriverait sur la carte avec la vidéo
        _lmstudio_pause(groupe)


def _lmstudio_pause(groupe):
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
    except Exception as e:
        journal.warning(f"LM Studio non repris : {e}")
        return
    pris = threading.Event()
    threading.Thread(target=_recharger, args=(modeles, pris), daemon=True).start()
    pris.wait(5)  # le chargement a le verrou : la demande de texte qui suit l'attend au lieu d'en lancer un autre


def _recharger(modeles, pris):
    with VERROU_LMS:
        pris.set()
        _recharger_un_par_un(modeles)


def _recharger_un_par_un(modeles):
    try:
        for m in modeles:
            args = ["load", m["modelKey"], "--identifier", m["identifier"], "--gpu", "max", "-y"]
            if m.get("contextLength") or "embed" not in m["modelKey"]:
                minimum = 0 if "embed" in m["modelKey"] else CONTEXTE_MIN
                args += ["-c", str(max(int(m.get("contextLength") or 0), minimum))]
            if m.get("parallel"):
                args += ["--parallel", str(m["parallel"])]
            if m.get("ttlMs"):
                args += ["--ttl", str(int(m["ttlMs"]) // 1000)]
            r = _lms(*args)
            if r.returncode != 0:
                journal.warning(f"LM Studio : {m['identifier']} non rechargé : {r.stderr.strip()[:200]}")
        journal.info(f"LM Studio repris : {', '.join(m['identifier'] for m in modeles)} rechargé(s)")
    except Exception as e:
        journal.warning(f"LM Studio non repris : {e}")


# ---------------------------------------------------------------- conteneurs

class Conteneurs:
    """Un conteneur à la fois sur une place de la carte. Rien n'est lancé en mode simulation (tests)."""

    def __init__(self, place):
        self.place = place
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
        for groupe in [g for g in GROUPES if place(g) == self.place]:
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
        with VERROU_LMS:  # Qwen parti ET carte marquée prise, d'un seul tenant (voir contexte_suffisant)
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
            *options_reseau(),
            "-v", f"{VOLUME_MODELES}:/hf",
            "-v", f"{ICI}:/hote:ro",
            *montages_code(groupe),
            *MONTAGES_EN_PLUS.get(groupe, []),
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


CONTENEURS = Conteneurs("lourd")  # vidéo, photo, lip-sync…
LEGER = Conteneurs("leger")  # voix, musique : à côté du lourd quand la place le permet


def conteneur_de(groupe):
    return LEGER if place(groupe) == "leger" else CONTENEURS


def orchestrateur():
    """Toutes les 2 s : délais (ttl, executionTimeout), choix du conteneur pour le prochain travail, mise en veille."""
    dernier_releve = 0
    while True:
        try:
            with VERROU, closing(connexion()) as c, c:
                t_ms = maintenant_ms()
                reprendre_perdus(c)
                for t in c.execute("SELECT * FROM travaux WHERE statut IN ('IN_QUEUE','IN_PROGRESS')").fetchall():
                    if t["statut"] == "IN_QUEUE" and t_ms - max(t["cree_ms"], json.loads(t["entree"]).get("_file_depuis") or 0) > police(t, "ttl", TTL_DEFAUT_MS):
                        c.execute("UPDATE travaux SET statut='TIMED_OUT', erreur=?, fin_ms=? WHERE id=?",
                                  ("Resté trop longtemps dans la file (ttl)", t_ms, t["id"]))
                        journal.info(f"Travail {t['id']} abandonné (ttl)")
                    elif t["statut"] == "IN_PROGRESS" and t_ms - t["debut_ms"] > police(t, "executionTimeout", EXECUTION_DEFAUT_MS):
                        c.execute("UPDATE travaux SET statut='TIMED_OUT', erreur=?, fin_ms=? WHERE id=?",
                                  ("Calcul trop long (executionTimeout)", t_ms, t["id"]))
                        journal.info(f"Travail {t['id']} coupé (executionTimeout)")
                        conteneur_de(t["groupe"]).arreter("calcul trop long")
                (va_lourd, va_leger), cours, lourds, legers = tours(c, t_ms)
            maintenant = time.time()
            if "lourd" not in cours and va_lourd in GROUPES_GOURMANDS and texte_prioritaire():
                va_lourd = None  # l'IA texte finit d'abord ; la vidéo part juste après
            if maintenant - DERNIER_BALAYAGE[0] > 10:
                DERNIER_BALAYAGE[0] = maintenant
                balayer_finitions()
            if "lourd" in cours:
                CONTENEURS.dernier_travail = maintenant
            if "leger" in cours:
                LEGER.dernier_travail = maintenant
            # Pic de mémoire du moteur lourd seul sur la carte (IA texte en pause) : sert à savoir ce qui tient à côté
            # Relevé pendant tout le travail, retenu à sa fin seulement (au début du calcul, le modèle n'est pas encore
            # entièrement en mémoire : 20 Go relevés pour la photo, 47 Go à la fin, 16/12) ; faussé si un léger tourne à côté
            if "lourd" in cours and CONTENEURS.groupe and maintenant - dernier_releve > 5 and not SIMULATION:
                dernier_releve = maintenant
                g = CONTENEURS.groupe
                if LEGER.groupe:
                    RELEVES[g] = None
                elif g not in RELEVES or RELEVES[g] is not None:
                    RELEVES[g] = max(RELEVES.get(g) or 0, nvidia("memory.used") or 0)
            if va_lourd and not (CONTENEURS.groupe == va_lourd and CONTENEURS.en_marche()):
                if LEGER.groupe and "leger" not in cours and not ensemble_possible(va_lourd, {LEGER.groupe}):
                    LEGER.arreter(f"place pour {va_lourd}")
                if not LEGER.groupe or ensemble_possible(va_lourd, {LEGER.groupe}):
                    try:
                        CONTENEURS.demarrer(va_lourd)
                    except RuntimeError:
                        time.sleep(30)
            if va_leger and not (LEGER.groupe == va_leger and LEGER.en_marche()):
                if CONTENEURS.groupe and "lourd" not in cours and not ensemble_possible(CONTENEURS.groupe, {va_leger}):
                    CONTENEURS.arreter(f"place pour {va_leger}")
                if not CONTENEURS.groupe or ensemble_possible(CONTENEURS.groupe, {va_leger}):
                    try:
                        LEGER.demarrer(va_leger)
                    except RuntimeError:
                        time.sleep(30)
            for cont, file in ((CONTENEURS, lourds), (LEGER, legers)):
                if not cont.groupe or cont.place in cours:
                    continue
                if not any(g == cont.groupe for g, _ in file) and maintenant - cont.dernier_travail > GARDER_CHAUD_S:
                    cont.arreter("aucun travail depuis quelques minutes")
                elif not cont.en_marche():
                    journal.warning(f"Le conteneur {cont.groupe} s'est arrêté tout seul")
                    cont.groupe, cont.nom = None, None
            if not CONTENEURS.groupe and not lourds and os.path.isfile(FICHIER_PAUSE):
                # Carte rendue (ou passerelle relancée pendant une pause) : l'IA texte revient
                lmstudio_reprise()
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
    parties = malgache_du_travail(serveur, entree)
    if parties:
        entree["_malgache"] = parties
    with VERROU, closing(connexion()) as c, c:
        c.execute(
            "INSERT INTO travaux (id, serveur, groupe, statut, entree, police, cree_ms) VALUES (?,?,?,?,?,?,?)",
            (id_, serveur, conf["groupe"], "IN_QUEUE", json.dumps(entree), json.dumps(corps.get("policy") or {}), maintenant_ms()),
        )
    journal.info(f"Nouveau travail {id_} pour {serveur}")
    if parties:
        threading.Thread(target=comprendre_travail, args=(id_,), daemon=True).start()
    return {"id": id_, "status": "IN_QUEUE"}


# ------------------------------------------------- consignes en malgache (malgache.py), pour tous les moteurs

def malgache_du_travail(serveur, entree):
    try:
        return malgache.a_traduire(MALGACHE, serveur, entree) if MALGACHE_ACTIF else {}
    except Exception as e:  # une panne de cette couche ne bloque jamais une vidéo
        journal.warning(f"Malgache : {e}")
        return {}


def demander_texte(corps, encore=lambda: True, patience_s=600):
    """L'IA texte, dès que la carte est libre (elle passe avant la vidéo suivante). RuntimeError si elle ne répond pas."""
    import asyncio

    fin = None
    while encore():
        if carte_occupee():
            TEXTE_ATTENDU[0], fin = time.time() + 20, None
            time.sleep(1)
            continue
        fin = fin or time.time() + patience_s  # carte libre : l'attente est comptée
        try:
            return asyncio.run(texte_compte({**corps, "attendre": True}))["texte"]
        except HTTPException as e:
            if time.time() > fin or ("en pause" not in str(e.detail) and time.time() > fin - patience_s + 60):
                raise RuntimeError(str(e.detail))
            time.sleep(3)
    raise RuntimeError("demande annulée")


def comprendre_travail(id_):
    """La partie malgache de la consigne devient de l'anglais vérifié, puis le travail entre dans la file. Si l'IA texte ne
    répond pas, la consigne part telle qu'écrite."""
    with closing(connexion()) as c:
        t = c.execute("SELECT * FROM travaux WHERE id=?", (id_,)).fetchone()
    entree, serveur = json.loads(t["entree"]), t["serveur"]

    def encore():
        with closing(connexion()) as c:
            s = c.execute("SELECT statut FROM travaux WHERE id=?", (id_,)).fetchone()
        return bool(s) and s["statut"] == "IN_QUEUE"

    faits = {}
    for champ, (a, b) in entree["_malgache"].items():
        source, debut = entree[champ][a:b], time.time()
        try:
            deja = MALGACHE.lignes("SELECT anglais FROM demandes WHERE serveur=? AND source=? AND etat='compris' AND manque='' AND cree > (SELECT COALESCE(MAX(cree), 0) FROM corrections) ORDER BY id DESC LIMIT 1", serveur, source)
            r = {"en": deja[0]["anglais"], "fr": None, "manque": []} if deja else malgache.comprendre(MALGACHE, source, serveur, lambda corps: demander_texte(corps, encore))
        except Exception as e:
            journal.warning(f"Travail {id_} : malgache non compris ({str(e)[:160]}), consigne envoyée telle quelle")
            r = None
        if not encore():
            return
        if r:
            faits[champ] = entree[champ][:a] + r["en"] + entree[champ][b:]
        if not r or r["fr"] is not None:
            MALGACHE.ecrire("INSERT INTO demandes (serveur, source, anglais, francais, manque, etat, secondes, cree) VALUES (?,?,?,?,?,?,?,?)", serveur, source,
                            r and r["en"], r and r["fr"], "; ".join((r or {}).get("manque", []) + (r or {}).get("doutes", [])), "compris" if r else "echec", round(time.time() - debut, 1), time.time())
    with VERROU, closing(connexion()) as c, c:
        ligne = c.execute("SELECT entree FROM travaux WHERE id=? AND statut='IN_QUEUE'", (id_,)).fetchone()
        if ligne:
            neuve = json.loads(ligne["entree"])
            neuve.pop("_malgache", None)
            c.execute("UPDATE travaux SET entree=? WHERE id=?", (json.dumps(neuve | faits), id_))
    journal.info(f"Travail {id_} : consigne en malgache {'comprise' if faits else 'gardée telle quelle'}")


def reprendre_malgache():
    """Passerelle relancée pendant une compréhension : elle recommence."""
    with closing(connexion()) as c:
        ids = [r["id"] for r in c.execute("SELECT id FROM travaux WHERE statut='IN_QUEUE' AND json_extract(entree, '$._malgache') IS NOT NULL").fetchall()]
    for i in ids:
        threading.Thread(target=comprendre_travail, args=(i,), daemon=True).start()


@app.get("/malgache", dependencies=[Depends(autorise)])
def malgache_etat():
    return malgache.etat(MALGACHE) | {"mesure_en_cours": MESURE["cours"]}


MESURE = {"cours": False}


def mesurer_malgache():
    try:
        MALGACHE.ecrire("INSERT INTO essais (genre, resultat, cree) VALUES ('comprehension', ?, ?)", json.dumps(malgache.mesurer(MALGACHE, demander_texte), ensure_ascii=False), time.time())
    except Exception as e:
        journal.warning(f"Mesure du malgache : {e}")
    finally:
        MESURE["cours"] = False


@app.post("/malgache/{action}", dependencies=[Depends(autorise)])
async def malgache_action(action: str, requete: Request):
    import asyncio

    p = await requete.json()
    try:
        if action == "corriger":
            MALGACHE.corriger(p.get("mg", ""), p.get("sens", ""))
        elif action == "oublier":
            MALGACHE.ecrire("DELETE FROM corrections WHERE id=?", int(p["id"]))
        elif action == "oublier-note":
            MALGACHE.ecrire("DELETE FROM notes WHERE titre=?", str(p["titre"]))
        elif action == "importer":
            c, n = MALGACHE.importer(str(p.get("nom", "")), str(p.get("contenu", ""))[:5_000_000])
            return {"corrections": c, "notes": n}
        elif action == "moteur":
            serveur_connu(p.get("serveur"))
            MALGACHE.ecrire("INSERT INTO moteurs (serveur, actif) VALUES (?,?) ON CONFLICT(serveur) DO UPDATE SET actif=excluded.actif", p["serveur"], int(bool(p.get("actif"))))
        elif action == "mesurer":
            if not MESURE["cours"]:
                MESURE["cours"] = True
                threading.Thread(target=mesurer_malgache, daemon=True).start()
        elif action == "essayer":
            texte = str(p.get("texte", "")).strip()[:5000]
            if not texte:
                raise ValueError("Écrivez une phrase.")
            if carte_occupee():
                raise HTTPException(status_code=503, detail="Le PC calcule une vidéo : réessayez quand elle est finie.")
            r = await asyncio.wait_for(asyncio.to_thread(malgache.comprendre, MALGACHE, texte, str(p.get("serveur") or "local-video"), lambda c: demander_texte(c, patience_s=70)), 85)
            if not r:
                raise ValueError("L'IA texte n'a pas donné de réponse lisible. Réessayez.")
            return r | {"mots": [{"mg": m, "sens": s} for m, s, _ in malgache.reconnus(texte)], "malgache": any(malgache.est_malgache(x) for x in malgache.phrases(texte))}
        else:
            raise HTTPException(status_code=404, detail="Action inconnue")
    except (ValueError, KeyError) as e:
        raise HTTPException(status_code=400, detail=str(e))
    except (TimeoutError, asyncio.TimeoutError, RuntimeError):
        raise HTTPException(status_code=503, detail="L'IA texte se prépare : réessayez dans une minute.")
    return {"ok": True}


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
        if t["statut"] == "FINITION":
            c.execute("UPDATE travaux SET statut='CANCELLED', fin_ms=? WHERE id=?", (maintenant_ms(), id_))
            fin_id = json.loads(t["entree"]).get("_travail_finition")
            f = c.execute("SELECT statut FROM travaux WHERE id=?", (fin_id,)).fetchone()
            c.execute("UPDATE travaux SET statut='CANCELLED', fin_ms=? WHERE id=? AND statut IN ('IN_QUEUE','IN_PROGRESS')", (maintenant_ms(), fin_id))
            if f and f["statut"] == "IN_PROGRESS":
                # Sans cela, la carte continuait plusieurs minutes pour une vidéo annulée (18/12)
                conteneur_de("finition").arreter("annulation de la finition en cours")
            journal.info(f"Travail {id_} annulé pendant sa finition")
        elif t["statut"] in ("IN_QUEUE", "IN_PROGRESS"):
            c.execute("UPDATE travaux SET statut='CANCELLED', fin_ms=? WHERE id=?", (maintenant_ms(), id_))
            journal.info(f"Travail {id_} annulé")
            if t["statut"] == "IN_PROGRESS":
                # Le calcul en cours ne s'arrête qu'avec son conteneur
                conteneur_de(t["groupe"]).arreter("annulation du travail en cours")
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
    chaud = conteneur_de(conf["groupe"]).groupe == conf["groupe"]
    return {
        "jobs": {"inQueue": file, "inProgress": cours},
        "workers": {"idle": int(chaud and not cours), "initializing": 0, "ready": int(chaud and not cours),
                    "running": int(chaud and bool(cours)), "throttled": 0, "unhealthy": 0},
    }


# ------------------------------------------------- chemins des conteneurs (hote_local.py)

@app.get("/interne/travail", dependencies=[Depends(autorise)])
def prochain_travail(groupe: str):
    """Donne le plus ancien travail en file du groupe, seulement si c'est bien son tour sur la carte."""
    cont = conteneur_de(groupe)
    autre = LEGER if cont is CONTENEURS else CONTENEURS
    with VERROU, closing(connexion()) as c, c:
        (va_lourd, va_leger), _, _, _ = tours(c, maintenant_ms())
        if groupe not in (va_lourd, va_leger) or cont.groupe != groupe or (groupe in GROUPES_GOURMANDS and texte_prioritaire()):
            return Response(status_code=204)
        # L'autre place garde un moteur qui ne tient pas à côté : il sera arrêté par l'orchestrateur, on attend
        if autre.groupe and not ensemble_possible(*((groupe, {autre.groupe}) if cont is CONTENEURS else (autre.groupe, {groupe}))):
            return Response(status_code=204)
        t = c.execute("SELECT * FROM travaux WHERE statut='IN_QUEUE' AND groupe=? AND json_extract(entree, '$._malgache') IS NULL AND COALESCE(json_extract(entree, '$._pas_avant'), 0) <= ? "
                      "ORDER BY cree_ms LIMIT 1", (groupe, maintenant_ms())).fetchone()
        if not t:
            return Response(status_code=204)
        entree = json.loads(t["entree"])
        if liens_expires(entree):
            # Longue coupure : calculer pour un dépôt refusé ne sert à rien ; le studio renvoie le travail, liens neufs
            c.execute("UPDATE travaux SET statut='FAILED', erreur=?, fin_ms=? WHERE id=?", (LIENS_EXPIRES, maintenant_ms(), t["id"]))
            journal.info(f"Travail {t['id']} : liens expirés, le studio le renverra")
            return Response(status_code=204)
        c.execute("UPDATE travaux SET statut='IN_PROGRESS', debut_ms=?, essais=essais+1 WHERE id=?", (maintenant_ms(), t["id"]))
        if veut_finition(groupe, entree):
            # La vidéo du moteur passe par la passerelle (finition), puis part au studio à l'adresse d'origine
            if "_depot_final" not in entree:
                entree["_depot_final"], entree["_cle_video"] = entree["upload_url"], uuid.uuid4().hex
                c.execute("UPDATE travaux SET entree=? WHERE id=?", (json.dumps(entree), t["id"]))
            entree = {k: v for k, v in entree.items() if not k.startswith("_")} | {
                "upload_url": f"{URL_INTERNE}/interne/video/{t['id']}?cle={entree['_cle_video']}"}
        else:
            entree = {k: v for k, v in entree.items() if not k.startswith("_")}
    if stockage_local_pret():
        entree = par_stockage_local(entree, STOCKAGE_LOCAL)
    cont.dernier_travail = time.time()
    journal.info(f"Travail {t['id']} confié au conteneur {groupe}")
    return {"id": t["id"], "input": entree}


@app.post("/interne/progression/{id_}", dependencies=[Depends(autorise)])
async def progression(id_: str, requete: Request):
    nouvelle = await requete.json()
    with VERROU, closing(connexion()) as c, c:
        c.execute("UPDATE travaux SET sortie=? WHERE id=? AND statut='IN_PROGRESS'", (json.dumps(nouvelle), id_))
        t = c.execute("SELECT groupe, entree FROM travaux WHERE id=?", (id_,)).fetchone()
        if t and t["groupe"] == "finition":
            c.execute("UPDATE travaux SET sortie=? WHERE id=? AND statut='FINITION'",
                      (json.dumps(nouvelle), json.loads(t["entree"]).get("source")))
    return {"ok": True}


@app.post("/interne/resultat/{id_}", dependencies=[Depends(autorise)])
async def resultat(id_: str, requete: Request):
    corps = await requete.json()
    with VERROU, closing(connexion()) as c, c:
        t = c.execute("SELECT statut, groupe, entree FROM travaux WHERE id=?", (id_,)).fetchone()
        if t:
            noter_pic(t["groupe"], max(float(corps.get("vram_go") or 0), RELEVES.pop(t["groupe"], None) or 0))
        if not t or t["statut"] != "IN_PROGRESS":
            return {"ok": False, "raison": "travail annulé ou expiré"}
        entree = json.loads(t["entree"])
        sortie = corps.get("output")
        texte_erreur = corps.get("erreur_hote") or (sortie.get("error") if isinstance(sortie, dict) else None)
        if erreur_reseau(texte_erreur) and entree.get("_reprises_reseau", 0) < REPRISES_RESEAU:
            # Internet ou stockage du studio injoignable un moment : le travail repart seul un peu plus tard
            n = entree.get("_reprises_reseau", 0) + 1
            entree.update({"_reprises_reseau": n, "_pas_avant": maintenant_ms() + REPRISE_DELAI_MS * min(n, 5)})
            c.execute("UPDATE travaux SET statut='IN_QUEUE', entree=?, sortie=NULL, debut_ms=NULL, essais=MAX(essais-1, 0) WHERE id=?", (json.dumps(entree), id_))
            journal.warning(f"Travail {id_} : réseau coupé ({str(texte_erreur)[:120]}), reprise {n}/{REPRISES_RESEAU} dans {REPRISE_DELAI_MS * min(n, 5) // 1000} s")
            try:
                os.remove(fichier_video(id_))
            except OSError:
                pass
            return {"ok": True, "reprise": n}
        if "erreur_hote" in corps:
            c.execute("UPDATE travaux SET statut='FAILED', erreur=?, fin_ms=? WHERE id=?",
                      (str(corps["erreur_hote"])[:2000], maintenant_ms(), id_))
        elif (entree.get("_depot_final") and isinstance(sortie, dict) and sortie.get("video_path") and not sortie.get("error")
              and os.path.isfile(fichier_video(id_))):
            # Vidéo calculée : elle part en finition ; le studio la voit toujours « en cours »
            fin_id = f"local-{uuid.uuid4()}"
            r = reglages_finition()
            c.execute(
                "INSERT INTO travaux (id, serveur, groupe, statut, entree, police, cree_ms) VALUES (?,?,?,?,?,?,?)",
                (fin_id, "local-finition", "finition", "IN_QUEUE", json.dumps({
                    "source": id_, "fichier_url": f"{URL_INTERNE}/interne/video/{id_}", "upload_url": entree["_depot_final"],
                    "hauteur": r["hauteur"], "seedvr": r["seedvr"], "rife": r["rife"],
                    **({"daka": tireur_unique(entree.get("prompt"))} if t["groupe"] == "ltx" and not entree.get("_daka_refait")
                       and tireur_unique(entree.get("prompt")) else {})}),
                 json.dumps({"executionTimeout": 45 * 60 * 1000, "ttl": 6 * 60 * 60 * 1000}), maintenant_ms()),
            )
            entree.update({"_sortie_moteur": sortie, "_travail_finition": fin_id})
            c.execute("UPDATE travaux SET statut='FINITION', entree=?, sortie=?, fin_ms=NULL WHERE id=?",
                      (json.dumps(entree), json.dumps({"etape": "finition", "pct": 0, "message": "Finition : netteté et fluidité"}), id_))
            journal.info(f"Travail {id_} : vidéo calculée, finition demandée ({fin_id})")
        else:
            # Comme RunPod : un échec métier du handler ({"error": …}) reste COMPLETED, l'erreur dans output
            c.execute("UPDATE travaux SET statut='COMPLETED', sortie=?, fin_ms=? WHERE id=?",
                      (json.dumps(corps.get("output")), maintenant_ms(), id_))
    if t:
        conteneur_de(t["groupe"]).dernier_travail = time.time()
        if t["groupe"] == "finition":
            source = json.loads(t["entree"]).get("source")
            sortie = corps.get("output") if isinstance(corps.get("output"), dict) else {}
            erreur = corps.get("erreur_hote") or (None if sortie.get("ok") else sortie.get("error") or "finition sans résultat")
            if erreur is None and sortie.get("daka_diso") and refaire_daka(source, sortie.get("mesure")):
                pass
            else:
                threading.Thread(target=cloturer_finition, args=(source, sortie, erreur), daemon=True).start()
    journal.info(f"Travail {id_} terminé")
    return {"ok": True}


# ------------------------------------------------- coup de pied vérifié (YOLO-pose, worker-finition/daka.py)

# LTX fait souvent lever la jambe aux DEUX personnes sur un coup de pied (21/12/2026 : une graine sur trois juste, le
# texte n'y change rien). Quand le texte dit qu'une seule personne frappe du pied, la finition mesure les jambes ; si
# l'autre lève aussi la jambe, la vidéo est refaite une fois avec une autre graine. La seconde est gardée telle quelle.
_DU_PIED = re.compile(r"\b(?:kick\w*|soles?|stamps?|lifts? (?:his|her) (?:right |left |front |back )?(?:knee|leg))\b", re.I)
_QUI = re.compile(r"\bthe (?:[\w-]+ )?(?:man|woman|boy|girl|fighter)\b(?:,? in [^,.;]{1,60}?,?)? on the (left|right)\b", re.I)
_PIEDS_EN_L_AIR = re.compile(r"\b(?:sweep\w*|trips?|takedown|falls?|jumps?|leaps?|both feet|both (?:men|women|fighters) kick|flying|in the air)\b", re.I)
DAKA_GRAINE = 104729


def tireur_unique(prompt):
    """« left » ou « right » : la seule personne qui frappe du pied d'après le texte ; None sinon."""
    t = str(prompt or "").split("Live sound")[0]
    if _PIEDS_EN_L_AIR.search(t):
        return None
    cotes = {m.group(1).lower() for m in _QUI.finditer(t)}
    if cotes != {"left", "right"}:
        return None
    tireurs = set()
    for p in re.split(r"(?<=[.!?])\s+", t):
        if _DU_PIED.search(p):
            m = _QUI.search(p)
            if m:
                tireurs.add(m.group(1).lower())
    return tireurs.pop() if len(tireurs) == 1 else None


def refaire_daka(source, mesure=None):
    """Remet la vidéo en file avec une autre graine. Faux si elle a déjà été refaite ou n'attend plus sa finition."""
    with VERROU, closing(connexion()) as c, c:
        t = c.execute("SELECT entree FROM travaux WHERE id=? AND statut='FINITION'", (source,)).fetchone()
        if not t:
            return False
        entree = json.loads(t["entree"])
        if entree.get("_daka_refait"):
            return False
        for k in ("_sortie_moteur", "_travail_finition"):
            entree.pop(k, None)
        entree.update({"_daka_refait": 1, "seed": (int(entree.get("seed") or 0) + DAKA_GRAINE) % 2**31})
        c.execute("UPDATE travaux SET statut='IN_QUEUE', entree=?, sortie=?, debut_ms=NULL, fin_ms=NULL WHERE id=?",
                  (json.dumps(entree), json.dumps({"etape": "file", "pct": 0, "message": "Coup de pied refait"}), source))
    try:
        os.remove(fichier_video(source))
    except OSError:
        pass
    journal.info(f"Travail {source} : les deux lèvent la jambe ({mesure}), refait avec une autre graine")
    return True


# ------------------------------------------------- finition des vidéos (SeedVR2 + RIFE)

# Chaque vidéo finie d'un moteur (LTX, Wan, VACE, LongCat, lip-sync) passe par le serveur « finition » avant d'être
# déposée dans le studio : le moteur dépose sa vidéo ici (adresse remplacée dans prochain_travail), la finition la reprend,
# la rend plus nette (SeedVR2) et plus fluide (RIFE), puis la dépose à l'adresse d'origine du studio. Si la finition
# échoue, la vidéo d'origine est déposée telle quelle. Réglages : finition.json (actif, seedvr, rife, hauteur).
GROUPES_FINITION = {g.strip() for g in os.environ.get("GROUPES_FINITION", "worker,lipsync,longcat,ltx").split(",") if g.strip()}
FICHIER_FINITION = os.path.join(DOSSIER_DONNEES, "finition.json")
DOSSIER_VIDEOS = os.path.join(DOSSIER_DONNEES, "finition-videos")
os.makedirs(DOSSIER_VIDEOS, exist_ok=True)
DERNIER_BALAYAGE = [0.0]


def reglages_finition():
    r = {"actif": True, "seedvr": True, "rife": True, "hauteur": 1080}
    try:
        with open(FICHIER_FINITION, encoding="utf-8") as f:
            r.update(json.load(f))
    except FileNotFoundError:
        pass
    except Exception as e:
        journal.warning(f"finition.json illisible : {e}")
    return r


def veut_finition(groupe, entree):
    return (groupe in GROUPES_FINITION and entree.get("mode") != "image" and not entree.get("sans_finition") and bool(entree.get("upload_url"))
            and bool(entree.get("video_path")) and (bool(entree.get("_depot_final")) or reglages_finition()["actif"]))


def fichier_video(id_):
    return os.path.join(DOSSIER_VIDEOS, f"{id_}.mp4")


@app.put("/interne/video/{id_}")
async def recevoir_video(id_: str, requete: Request, cle: str = ""):
    """Dépôt de la vidéo brute par le moteur (même forme que le dépôt Supabase : PUT du fichier)."""
    with closing(connexion()) as c:
        t = c.execute("SELECT entree FROM travaux WHERE id=?", (id_,)).fetchone()
    attendue = json.loads(t["entree"]).get("_cle_video") if t else None
    if not attendue or not cle or not hmac.compare_digest(cle, attendue):
        raise HTTPException(status_code=403, detail="Dépôt refusé")
    part = fichier_video(id_) + ".part"
    with open(part, "wb") as f:
        async for morceau in requete.stream():
            f.write(morceau)
        # Vraiment sur le disque avant de la déclarer reçue : une coupure de courant laissait des fichiers troués
        f.flush()
        os.fsync(f.fileno())
    os.replace(part, fichier_video(id_))
    return {"Key": f"medias/{json.loads(t['entree']).get('video_path', '')}"}


@app.get("/interne/video/{id_}", dependencies=[Depends(autorise)])
def donner_video(id_: str):
    if not os.path.isfile(fichier_video(id_)):
        raise HTTPException(status_code=404, detail="Vidéo introuvable")
    return FileResponse(fichier_video(id_), media_type="video/mp4")


def deposer_brut(url, chemin):
    """Dépôt de la vidéo d'origine au studio (repli quand la finition n'a pas pu se faire)."""
    with open(chemin, "rb") as f:
        donnees = f.read()
    if stockage_local_pret():
        url = par_stockage_local(url, STOCKAGE_LOCAL_PC)
    req = urllib.request.Request(url, data=donnees, method="PUT", headers={"Content-Type": "video/mp4", "x-upsert": "true"})
    with urllib.request.urlopen(req, timeout=300) as r:
        return 200 <= r.status < 300


EN_CLOTURE = set()


def cloturer_finition(source, sortie_fin, erreur):
    """Fin de la finition d'une vidéo : la vidéo d'origine devient terminée pour le studio (repli si besoin)."""
    with VERROU:
        if source in EN_CLOTURE:
            return
        EN_CLOTURE.add(source)
    try:
        _cloturer(source, sortie_fin, erreur)
    finally:
        with VERROU:
            EN_CLOTURE.discard(source)


def _cloturer(source, sortie_fin, erreur):
    with VERROU, closing(connexion()) as c:
        t = c.execute("SELECT entree FROM travaux WHERE id=? AND statut='FINITION'", (source,)).fetchone()
    if not t:
        return
    entree = json.loads(t["entree"])
    sortie = dict(entree.get("_sortie_moteur") or {})
    if erreur is None:
        sortie["finition"] = (sortie_fin or {}).get("finition") or {"repli": (sortie_fin or {}).get("repli")}
    else:
        journal.warning(f"Finition de {source} impossible ({str(erreur)[:200]}) : vidéo d'origine déposée")
        try:
            if not deposer_brut(entree["_depot_final"], fichier_video(source)):
                raise RuntimeError("dépôt refusé")
            sortie["finition"] = {"repli": str(erreur)[:300]}
        except Exception as e:
            if liens_expires(entree, marge_s=0):
                sortie = {"error": LIENS_EXPIRES}
            elif erreur_reseau(f"{type(e).__name__} {e}") and os.path.isfile(fichier_video(source)):
                journal.warning(f"Dépôt de {source} : réseau coupé, nouvel essai bientôt")
                return  # la vidéo calculée est gardée ; balayer_finitions réessaie
            else:
                sortie = {"error": f"Finition et dépôt de la vidéo impossibles : {str(e)[:300]}"}
    with VERROU, closing(connexion()) as c, c:
        n = c.execute("UPDATE travaux SET statut='COMPLETED', sortie=?, fin_ms=? WHERE id=? AND statut='FINITION'",
                      (json.dumps(sortie), maintenant_ms(), source)).rowcount
    if n:
        journal.info(f"Travail {source} terminé (finition)")
    try:
        os.remove(fichier_video(source))
    except OSError:
        pass


def balayer_finitions():
    """Finitions coupées (délai, redémarrage, conteneur arrêté) : la vidéo d'origine est rendue quand même. Vidéos
    brutes oubliées depuis plus d'un jour : effacées."""
    with VERROU, closing(connexion()) as c:
        lignes = c.execute("SELECT s.id, f.statut AS fs, f.erreur AS fe FROM travaux s LEFT JOIN travaux f "
                           "ON f.id = json_extract(s.entree, '$._travail_finition') WHERE s.statut='FINITION'").fetchall()
    for l in lignes:
        if l["fs"] is None or l["fs"] in ("FAILED", "TIMED_OUT", "CANCELLED"):
            threading.Thread(target=cloturer_finition, args=(l["id"], None, l["fe"] or l["fs"] or "finition perdue"),
                             daemon=True).start()
    limite = time.time() - 24 * 3600
    gardees = {f"{l['id']}.mp4" for l in lignes}
    for nom in os.listdir(DOSSIER_VIDEOS):
        if nom in gardees:
            continue  # pas encore rendue au studio, même après plus d'un jour PC éteint
        chemin = os.path.join(DOSSIER_VIDEOS, nom)
        try:
            if os.path.getmtime(chemin) < limite:
                os.remove(chemin)
        except OSError:
            pass


# ------------------------------------------------- reprise après une coupure d'internet

REPRISES_RESEAU = int(os.environ.get("REPRISES_RESEAU", "30"))
REPRISE_DELAI_MS = int(float(os.environ.get("REPRISE_DELAI_S", "60")) * 1000)  # 1 min, puis 2… jusqu'à 5 entre deux reprises
_RESEAU = (
    "connectionerror", "nameresolution", "max retries exceeded", "temporary failure in name resolution", "getaddrinfo",
    "urlerror", "connection reset", "connection aborted", "connection refused", "remote end closed", "connecttimeout", "readtimeout",
    "timed out", "(502)", "(503)", "(504)", "(520)", "(521)", "(522)", "(523)", "(524)", "(530)",
)


# Le stockage du studio tourne sur ce PC : les moteurs le joignent directement, sans passer par internet et le tunnel.
# Une coupure d'internet n'arrête donc plus une vidéo commencée. S'il ne répond pas, l'adresse publique sert.
STOCKAGE_PUBLIC = os.environ.get("STOCKAGE_PUBLIC", "https://supabase.ampandrana-ai.app").rstrip("/")
STOCKAGE_LOCAL = os.environ.get("STOCKAGE_LOCAL", "http://host.docker.internal:8100").rstrip("/")  # vu des conteneurs
STOCKAGE_LOCAL_PC = os.environ.get("STOCKAGE_LOCAL_PC", "http://127.0.0.1:8100").rstrip("/")  # vu de la passerelle
LIENS_EXPIRES = "Liens expirés après une coupure : à renvoyer"  # texte reconnu par le studio (src/lib/reprise.ts)


def stockage_local_pret():
    if SIMULATION:
        return False
    try:
        with urllib.request.urlopen(f"{STOCKAGE_LOCAL_PC}/storage/v1/status", timeout=3) as r:
            return r.status == 200
    except Exception:
        return False


def par_stockage_local(valeur, base):
    """Les liens du stockage (aussi dans les listes et les répliques) passent à l'adresse locale ; le reste est inchangé."""
    if isinstance(valeur, str):
        return base + valeur[len(STOCKAGE_PUBLIC):] if valeur.startswith(STOCKAGE_PUBLIC + "/") else valeur
    if isinstance(valeur, list):
        return [par_stockage_local(v, base) for v in valeur]
    if isinstance(valeur, dict):
        return {k: par_stockage_local(v, base) for k, v in valeur.items()}
    return valeur


def fin_du_lien(url):
    """Heure de fin d'un lien signé du stockage (secondes), None si ce n'en est pas un."""
    import base64
    from urllib.parse import parse_qs, urlparse

    try:
        corps = parse_qs(urlparse(url).query)["token"][0].split(".")[1]
        return float(json.loads(base64.urlsafe_b64decode(corps + "=" * (-len(corps) % 4)))["exp"])
    except Exception:
        return None


def liens_expires(entree, marge_s=20 * 60):
    """Un lien à lire est mort, ou le lien de dépôt le sera avant la fin du calcul."""
    for cle, v in entree.items():
        depot = "upload" in cle or cle == "_depot_final"
        for url in v if isinstance(v, list) else [v]:
            fin = fin_du_lien(url) if isinstance(url, str) else None
            if fin is not None and fin < time.time() + (marge_s if depot else 60 if marge_s else 0) and (depot or marge_s):
                return True
    return False


def erreur_reseau(texte):
    """Erreur due au réseau (internet, tunnel, stockage du studio injoignable), et non au calcul lui-même."""
    t = str(texte or "").lower()
    return bool(t) and any(m in t for m in _RESEAU)


# ------------------------------------------------- texte (LM Studio)

# Le site demande parfois un texte à l'IA du PC (série : l'histoire découpée en vidéos qui s'enchaînent). LM Studio
# répond sur ce PC seulement ; la passerelle relaie. Pendant une vidéo ou un lip-sync, LM Studio est en pause (carte
# prise) : réponse 503, le site se débrouille sans lui.
LMSTUDIO_URL = os.environ.get("LMSTUDIO_URL", "http://127.0.0.1:1234").rstrip("/")


# IA texte et vidéos se partagent la carte : une réponse en cours n'est plus coupée (le modèle était déchargé en pleine
# phrase pour la vidéo suivante), et une demande qui attend passe avant la vidéo suivante, jamais pendant une vidéo.
TEXTES_EN_COURS = {}  # demande -> heure de début
TEXTE_ATTENDU = [0.0]  # une demande attend la carte jusqu'à cette heure
TEXTE_MAX_S = 300
TEXTE_ATTENTE_S = float(os.environ.get("TEXTE_ATTENTE_S", "80"))  # le tunnel Cloudflare coupe à 100 s


def texte_prioritaire():
    t = time.time()
    return TEXTE_ATTENDU[0] > t or any(t - d < TEXTE_MAX_S for d in list(TEXTES_EN_COURS.values()))


def carte_occupee():
    with VERROU, closing(connexion()) as c:
        lignes = c.execute("SELECT groupe FROM travaux WHERE statut='IN_PROGRESS'").fetchall()
    return any(l["groupe"] in GROUPES_GOURMANDS for l in lignes)


@app.post("/texte", dependencies=[Depends(autorise)])
async def texte(requete: Request):
    import asyncio

    corps = await requete.json()
    if not corps.get("attendre"):
        return await texte_compte(corps)
    # Studio : le tunnel coupe une réponse au-delà de 100 s. Le texte est préparé à part ; tant qu'il n'est pas prêt, le
    # studio reçoit « en pause » et redemande la même chose : il retrouve alors ce travail au lieu d'en relancer un.
    cle = hashlib.sha256(json.dumps(corps, sort_keys=True).encode()).hexdigest()
    for k in [k for k, s in TEXTES_SUIVIS.items() if time.time() - s["vu"] > 600 and s["tache"].done()]:
        TEXTES_SUIVIS.pop(k)
    suivi = TEXTES_SUIVIS.get(cle)
    if not suivi:
        suivi = TEXTES_SUIVIS[cle] = {"vu": time.time()}
        suivi["tache"] = asyncio.create_task(texte_suivi(corps, suivi))
    suivi["vu"] = time.time()
    await asyncio.wait({suivi["tache"]}, timeout=TEXTE_ATTENTE_S)
    suivi["vu"] = time.time()
    if not suivi["tache"].done():
        raise HTTPException(status_code=503, detail="IA texte en pause (texte en préparation)")
    TEXTES_SUIVIS.pop(cle, None)
    return suivi["tache"].result()


TEXTES_SUIVIS = {}  # empreinte de la demande -> {"tache", "vu" : dernière fois que le studio l'a demandée}


async def texte_suivi(corps, suivi):
    """Attend la carte tant que le studio redemande ce texte (il passe avant la vidéo suivante), puis l'écrit."""
    import asyncio

    while True:
        while await asyncio.to_thread(carte_occupee):
            if time.time() - suivi["vu"] > TEXTE_ATTENTE_S + 30:
                raise HTTPException(status_code=503, detail="IA texte en pause (demande abandonnée)")
            TEXTE_ATTENDU[0] = time.time() + 20  # gardé entre deux demandes du studio
            await asyncio.sleep(1)
        try:
            return await texte_compte(corps)
        except HTTPException as e:
            # Une vidéo a pris la carte juste avant : on attend sa fin, tant que le studio redemande
            if "en pause" not in str(e.detail) or time.time() - suivi["vu"] > TEXTE_ATTENTE_S + 30:
                raise
            await asyncio.sleep(2)


async def texte_compte(corps):
    if MALGACHE_ACTIF:
        try:
            corps = malgache.enrichir(MALGACHE, corps)
        except Exception as e:
            journal.warning(f"Malgache : {e}")
    cle = object()
    TEXTES_EN_COURS[cle] = time.time()
    try:
        return await ecrire_texte(corps)
    finally:
        TEXTES_EN_COURS.pop(cle, None)
        if corps.get("attendre"):
            TEXTE_ATTENDU[0] = time.time() + 15  # la photo décrite, le studio demande tout de suite les textes des vidéos


async def ecrire_texte(corps):
    import re
    import urllib.request

    if os.path.isfile(FICHIER_PAUSE) or CONTENEURS.groupe in GROUPES_GOURMANDS:
        # Carte gardée par un conteneur au repos (gardé chaud après une vidéo) : on le libère pour Qwen, sinon une
        # nouvelle création partait sans son texte (toute l'histoire dans une seule vidéo, 15/12/2026)
        with VERROU, closing(connexion()) as c:
            statuts = ("IN_PROGRESS",) if corps.get("attendre") else ("IN_QUEUE", "IN_PROGRESS")
            occupe = any(l["groupe"] in GROUPES_GOURMANDS for l in c.execute(
                f"SELECT groupe FROM travaux WHERE statut IN ({','.join('?' * len(statuts))})", statuts).fetchall())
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
                # Réflexion coupée : elle prenait plus de 2 min et le studio n'attendait plus la réponse (18/12/2026 :
                # seul « reasoning_effort » est écouté par LM Studio avec qwen3.8, les autres façons sont ignorées)
                "reasoning_effort": "none",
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
    except CartePrise:
        raise HTTPException(status_code=503, detail="IA texte en pause (vidéo en cours)")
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
    corps = await requete.json()
    cle = str(corps.get("cle") or uuid.uuid4())
    if FILMS.get(cle) == "en_cours":
        return {"ok": True, "etat": "en_cours"}
    FILMS[cle] = "en_cours"
    # Gardé sur le disque jusqu'à la fin : un film coupé par une panne est refait au démarrage (reprendre_films)
    with open(fichier_film(cle), "w", encoding="utf-8") as f:
        json.dump(corps, f)
    assembler_film(cle, corps)
    return {"ok": True, "etat": "lance"}


DOSSIER_FILMS = os.path.join(DOSSIER_DONNEES, "films-en-cours")
os.makedirs(DOSSIER_FILMS, exist_ok=True)


def fichier_film(cle):
    return os.path.join(DOSSIER_FILMS, "".join(x if x.isalnum() or x in "-_" else "_" for x in cle)[:120] + ".json")


def reprendre_films():
    for nom in os.listdir(DOSSIER_FILMS):
        chemin = os.path.join(DOSSIER_FILMS, nom)
        try:
            with open(chemin, encoding="utf-8") as f:
                corps = json.load(f)
            cle = str(corps["cle"])
        except Exception:
            os.remove(chemin)
            continue
        journal.info(f"Film {cle} repris après une coupure")
        FILMS[cle] = "en_cours"
        assembler_film(cle, corps)


def assembler_film(cle, corps):
    import film as assemblage

    def faire(reprise=0):
        debut = time.time()
        try:
            consigne = str(corps.get("musique") or "").strip()
            sur_mesure = (lambda d, dossier: musique_du_film(consigne, d, dossier)) if consigne else None
            duree = assemblage.film_depuis_liens(par_stockage_local(corps, STOCKAGE_LOCAL_PC) if stockage_local_pret() else corps, sur_mesure)
            FILMS[cle] = "fini"
            journal.info(f"Film {cle} assemblé : {len(corps.get('videos') or [])} vidéo(s), {duree:.1f} s, en {time.time() - debut:.0f} s")
        except Exception as e:
            if erreur_reseau(f"{type(e).__name__} {e}") and reprise < REPRISES_RESEAU:
                journal.warning(f"Film {cle} : réseau coupé, nouvel essai")
                time.sleep(REPRISE_DELAI_MS * min(reprise + 1, 5) / 1000)
                return faire(reprise + 1)
            FILMS[cle] = f"erreur : {e}"
            journal.warning(f"Film {cle} non assemblé : {e}")
        try:
            os.remove(fichier_film(cle))
        except OSError:
            pass

    threading.Thread(target=faire, daemon=True).start()


@app.get("/sante")
def sante_simple():
    """Sans jeton : la passerelle répond-elle ? (aucune donnée sur les travaux)"""
    return {"ok": True}


# ------------------------------------------------- suivi de la carte (page « Carte graphique » du studio)

DOSSIER_APPRENTISSAGE = os.environ.get("DOSSIER_APPRENTISSAGE", os.path.join(DOSSIER_DONNEES, "apprentissage"))
NOMS_MOTEURS = {
    "ltx": "LTX-2.3 — vidéo d'action avec son",
    "worker": "Wan 2.2 / VACE — vidéo, photo, gestes",
    "longcat": "LongCat — vidéo qui parle",
    "lipsync": "Lip-sync",
    "voix": "Voix",
    "musique": "Musique",
    "finition": "Finition — netteté (SeedVR2) et fluidité (RIFE)",
    "latentsync": "LatentSync — bouche d'après la voix",
    "comfyui": "ComfyUI — Wan 2.2 T2V et Animate (action)",
}


def _derniere_ligne(chemin, taille=4000):
    """Dernière ligne non vide d'un fichier texte (les barres de progression écrivent des \\r)."""
    try:
        with open(chemin, "rb") as f:
            f.seek(0, os.SEEK_END)
            f.seek(max(0, f.tell() - taille))
            texte = f.read().decode("utf-8", errors="replace")
        lignes = [l.strip() for l in texte.replace("\r", "\n").split("\n") if l.strip()]
        return lignes[-1][:240] if lignes else None
    except OSError:
        return None


def _nombre(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


# Menu « Action & Combat Studio » : modèles installés, téléchargement sur demande, mémoire vive et disque (action_modeles.py)
@app.get("/action", dependencies=[Depends(autorise)])
def action_etat():
    try:
        tailles, cours = ({}, False) if SIMULATION else (action_modeles.lire_volume(DOCKER, VOLUME_MODELES), action_modeles.en_marche(DOCKER))
        modeles = action_modeles.etat_modeles(tailles, cours)
    except Exception as e:
        journal.warning(f"Modèles d'action : {e}")
        modeles = None
    return {"modeles": modeles, "ram": action_modeles.memoire(), "disque": action_modeles.disque()}


def _sans_liens(x):
    """Sans les adresses signées : elles donnent accès aux fichiers."""
    if isinstance(x, dict):
        return {k: _sans_liens(v) for k, v in x.items() if not k.startswith("_")}
    if isinstance(x, list):
        return [_sans_liens(v) for v in x]
    return "(fichier du studio)" if isinstance(x, str) and re.match(r"https?://", x) else x


# Diagnostic : ce qu'un travail a réellement reçu (malgache déjà compris) et ce que le moteur a répondu
@app.get("/diagnostic/{id_}", dependencies=[Depends(autorise)])
def diagnostic(id_: str):
    with closing(connexion()) as c:
        t = c.execute("SELECT * FROM travaux WHERE id=?", (id_,)).fetchone()
    if not t:
        raise HTTPException(404, "Travail introuvable")
    return {"id": id_, "serveur": t["serveur"], "statut": t["statut"], "recu": _sans_liens(json.loads(t["entree"])), "rendu": _sans_liens(json.loads(t["sortie"])) if t["sortie"] else None,
            "calcul_s": round((t["fin_ms"] - t["debut_ms"]) / 1000, 1) if t["fin_ms"] and t["debut_ms"] else None}


@app.post("/action/{ordre}", dependencies=[Depends(autorise)])
async def action_ordre(ordre: str, requete: Request):
    import asyncio

    corps = await requete.json()
    if ordre not in ("installer", "arreter"):
        raise HTTPException(404, "Action inconnue.")
    if SIMULATION:
        raise HTTPException(503, "Pas de Docker ici.")
    if ordre == "arreter":
        await asyncio.to_thread(action_modeles.arreter, DOCKER)
    elif erreur := await asyncio.to_thread(action_modeles.installer, DOCKER, VOLUME_MODELES, journal, corps.get("modeles")):
        raise HTTPException(409, erreur)
    return await asyncio.to_thread(action_etat)


@app.get("/carte", dependencies=[Depends(autorise)])
def carte():
    """Qui utilise la carte maintenant : moteurs du studio, IA texte (LM Studio), apprentissage de nuit."""
    gpu = None
    if not SIMULATION:
        try:
            r = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.used,memory.total,utilization.gpu,temperature.gpu,"
                                "power.draw,power.limit", "--format=csv,noheader,nounits"], capture_output=True, text=True,
                               timeout=15, creationflags=0x08000000 if os.name == "nt" else 0)
            v = [x.strip() for x in r.stdout.strip().splitlines()[0].split(",")] if r.returncode == 0 else []
            if len(v) >= 7:
                gpu = {"nom": v[0], "utilise_go": round((_nombre(v[1]) or 0) / 1024, 1),
                       "total_go": round((_nombre(v[2]) or 0) / 1024, 1), "activite": _nombre(v[3]),
                       "temperature": _nombre(v[4]), "watts": _nombre(v[5]), "watts_max": _nombre(v[6])}
        except Exception:
            pass

    # Conteneurs en marche : moteurs du studio (serveur-local-*) et apprentissage (appr-*)
    en_marche = {}
    if not SIMULATION:
        try:
            r = subprocess.run([DOCKER, "ps", "--format", "{{.Names}}|{{.Status}}"], capture_output=True, text=True,
                               encoding="utf-8", errors="replace", timeout=15, creationflags=0x08000000)
            for ligne in r.stdout.splitlines():
                if "|" in ligne:
                    nom, statut = ligne.split("|", 1)
                    en_marche[nom.strip()] = statut.strip()
        except Exception:
            pass

    with closing(connexion()) as c:
        lignes = c.execute("SELECT groupe, statut, COUNT(*) n, MIN(COALESCE(debut_ms, cree_ms)) depuis FROM travaux "
                           "WHERE statut IN ('IN_QUEUE','IN_PROGRESS') GROUP BY groupe, statut").fetchall()
    compte = {(l["groupe"], l["statut"]): (l["n"], l["depuis"]) for l in lignes}
    moteurs = []
    for g in GROUPES:
        charge = f"serveur-local-{g}" in en_marche or (SIMULATION and g in (CONTENEURS.groupe, LEGER.groupe))
        cours, depuis = compte.get((g, "IN_PROGRESS"), (0, None))
        attente = compte.get((g, "IN_QUEUE"), (0, None))[0]
        etat = "calcule" if cours else ("attend" if attente else ("charge" if charge else "arrete"))
        moteurs.append({"groupe": g, "nom": NOMS_MOTEURS.get(g, g), "etat": etat, "en_cours": cours,
                        "en_attente": attente, "depuis_ms": depuis, "pic_go": PICS.get(g)})

    texte = {"modeles": [], "en_pause": os.path.isfile(FICHIER_PAUSE)}
    try:
        if not SIMULATION and os.path.isfile(LMS):
            r = _lms("ps", "--json")
            if r.returncode == 0:
                texte["modeles"] = [m.get("identifier") or m.get("modelKey") for m in json.loads(r.stdout or "[]")
                                    if isinstance(m, dict) and m.get("type", "llm") == "llm"]
    except Exception:
        pass

    appr = [{"nom": n, "statut": s} for n, s in en_marche.items() if n.startswith("appr-")]
    progression = None
    dossier_logs = os.path.join(DOSSIER_APPRENTISSAGE, "logs")
    if appr and os.path.isdir(dossier_logs):
        fichiers = [os.path.join(dossier_logs, f) for f in os.listdir(dossier_logs) if f.endswith(".log")]
        if fichiers:
            progression = _derniere_ligne(max(fichiers, key=os.path.getmtime))
    apprentissage = {"conteneurs": appr, "progression": progression,
                 "derniere_nouvelle": _derniere_ligne(os.path.join(DOSSIER_APPRENTISSAGE, "orchestrateur.log"))}

    alertes = []
    studio_actif = [m["nom"] for m in moteurs if m["etat"] in ("calcule", "charge")]
    if appr and studio_actif:
        alertes.append(f"Apprentissage et studio en même temps sur la carte : {', '.join(studio_actif)} + {appr[0]['nom']}")
    if appr and texte["modeles"]:
        alertes.append(f"Apprentissage et Qwen en même temps sur la carte ({', '.join(texte['modeles'])})")
    if gpu and gpu["total_go"] and gpu["utilise_go"] / gpu["total_go"] > 0.97:
        alertes.append("Mémoire de la carte presque pleine")
    return {"gpu": gpu, "moteurs": moteurs, "texte": texte, "apprentissage": apprentissage, "alertes": alertes,
            "heure_ms": maintenant_ms()}


# ------------------------------------------------- partage de la carte (deux places, lots)

def place(groupe):
    return "leger" if groupe in GROUPES_LEGERS else "lourd"


FICHIER_PICS = os.path.join(DOSSIER_DONNEES, "vram-pics.json")
RELEVES = {}  # groupe lourd -> plus haut relevé nvidia-smi du travail en cours (None : un léger tournait à côté)
PICS = {}
if os.path.isfile(FICHIER_PICS):
    try:
        with open(FICHIER_PICS, encoding="utf-8") as f:
            PICS.update({k: float(v) for k, v in json.load(f).items()})
    except Exception as e:
        journal.warning(f"vram-pics.json illisible : {e}")


def noter_pic(groupe, go):
    """Garde le plus haut pic de mémoire de carte vu pour ce groupe (Go)."""
    try:
        go = round(float(go), 1)
    except (TypeError, ValueError):
        return
    if go <= 0 or go <= PICS.get(groupe, 0) + 0.2:
        return
    PICS[groupe] = go
    journal.info(f"Pic de mémoire de la carte pour {groupe} : {go} Go")
    try:
        with open(FICHIER_PICS, "w", encoding="utf-8") as f:
            json.dump(PICS, f, indent=1)
    except OSError as e:
        journal.warning(f"vram-pics.json non écrit : {e}")


def besoin(groupe):
    return PICS.get(groupe) or PIC_INCONNU_GO[place(groupe)]


def nvidia(champ):
    """Valeur (Go) de nvidia-smi pour la carte 0, ou None."""
    try:
        r = subprocess.run(["nvidia-smi", f"--query-gpu={champ}", "--format=csv,noheader,nounits"], capture_output=True,
                           text=True, timeout=15, creationflags=0x08000000 if os.name == "nt" else 0)
        return float(r.stdout.split()[0]) / 1024 if r.returncode == 0 else None
    except Exception:
        return None


_CAPACITE = []


def capacite():
    if not _CAPACITE:
        _CAPACITE.append(float(os.environ.get("CAPACITE_VRAM_GO") or (None if SIMULATION else nvidia("memory.total")) or 48))
    return _CAPACITE[0]


def ensemble_possible(lourd, legers):
    """Le moteur lourd et ces moteurs légers tiennent-ils ensemble sur la carte (pics mesurés + marge) ?"""
    legers = [g for g in legers if g]
    if not lourd or not legers:
        return True
    return besoin(lourd) + max(besoin(g) for g in legers) + MARGE_GO <= capacite()


def groupe_suivant(file, charge, t_ms):
    """file : travaux lourds en attente [(groupe, cree_ms)], du plus ancien au plus récent. Renvoie (groupe, cree_ms)
    du prochain : le moteur déjà chargé garde la carte tant que le plus ancien travail d'un autre moteur attend depuis
    moins de LOT_MAX_MS ; sinon, le plus ancien travail passe."""
    if not file:
        return None, None
    if charge:
        du_charge = [t for t in file if t[0] == charge]
        autres = [t for t in file if t[0] != charge]
        if du_charge and (not autres or t_ms - autres[0][1] < LOT_MAX_MS):
            return du_charge[0]
    return file[0]


def decider(lourds, legers, cours, charge_lourd, charge_leger, t_ms):
    """Qui peut prendre un travail maintenant : (groupe lourd ou None, groupe léger ou None).
    lourds / legers : files [(groupe, cree_ms)] ; cours : places qui calculent ({"lourd", "leger"}) ;
    charge_* : groupe du conteneur chargé sur chaque place (ou None)."""
    gl, tl = groupe_suivant(lourds, charge_lourd, t_ms)
    gL, tL = legers[0] if legers else (None, None)
    va_lourd = gl if gl and "lourd" not in cours else None
    va_leger = gL if gL and "leger" not in cours else None
    # Lot en cours du moteur lourd déjà chargé : un léger qui ne tient pas à côté attend (jusqu'à LOT_MAX_MS)
    lot = gl is not None and gl == charge_lourd and gL is not None and t_ms - tL < LOT_MAX_MS
    if va_lourd and not ensemble_possible(gl, {charge_leger, gL}):
        if ("leger" in cours and not ensemble_possible(gl, {charge_leger})) or (gL and not ensemble_possible(gl, {gL}) and tL < tl and not lot):
            va_lourd = None
    voisin = charge_lourd or gl
    if va_leger and voisin and not ensemble_possible(voisin, {gL}):
        if "lourd" in cours or (gl and (tl <= tL or lot)):
            va_leger = None
    return va_lourd, va_leger


def tours(c, t_ms):
    file = c.execute("SELECT groupe, cree_ms FROM travaux WHERE statut='IN_QUEUE' AND json_extract(entree, '$._malgache') IS NULL ORDER BY cree_ms").fetchall()
    cours = {place(r["groupe"]) for r in c.execute("SELECT groupe FROM travaux WHERE statut='IN_PROGRESS'").fetchall()}
    lourds = [(r["groupe"], r["cree_ms"]) for r in file if place(r["groupe"]) == "lourd"]
    legers = [(r["groupe"], r["cree_ms"]) for r in file if place(r["groupe"]) == "leger"]
    return decider(lourds, legers, cours, CONTENEURS.groupe, LEGER.groupe, t_ms), cours, lourds, legers


initialiser_base()

# API des programmes du propriétaire du studio (api.py) : ajoutée à côté, le studio ne s'en sert pas
API = api.Api(JETON, f"http://127.0.0.1:{PORT}", URL_INTERNE, connexion, DOSSIER_DONNEES, journal)
api.installer(app, autorise, API)

if __name__ == "__main__":
    import uvicorn

    if not JETON or len(JETON) < 32:
        raise SystemExit("GPU_LOCAL_TOKEN manquant ou trop court (32 caractères au moins) : voir passerelle.env.example")
    CONTENEURS.reprendre()
    LEGER.reprendre()
    threading.Thread(target=orchestrateur, daemon=True).start()
    reprendre_films()
    reprendre_malgache()
    if STUDIO_URL.lower() != "aucun":
        threading.Thread(target=pilote_file, daemon=True).start()
    threading.Thread(target=API.boucle, daemon=True).start()
    journal.info(f"Passerelle prête sur le port {PORT} (données : {DOSSIER_DONNEES})")
    uvicorn.run(app, host="0.0.0.0", port=PORT, log_level="warning")
