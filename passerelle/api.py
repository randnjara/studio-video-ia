"""API du studio pour les programmes de son propriétaire (docs/api.md) : /api/v1.

Un programme dépose ses fichiers, demande une vidéo, reçoit un numéro, puis vient chercher le résultat.
- La demande est menée par les fonctions mêmes des menus du studio (api-studio/), jamais par un chemin à part : textes écrits
  par l'IA, choix du moteur, enchaînement, voix, bruitages, contrôles et finitions sont ceux du site.
- Chaque programme a sa clé, créée et coupée dans la page « Accès API ». Seule son empreinte est gardée. Une clé ne voit
  que ses propres fichiers et vidéos, et n'ouvre rien d'autre dans la passerelle.
- Une demande attend ici que le studio n'ait plus rien en cours ; elles partent une à la fois.
- Aucune adresse internet n'est acceptée en entrée : seulement des fichiers déposés.
Tout est dans api.sqlite et le dossier api-fichiers ; rien n'y est effacé sans demande.
"""

import hashlib
import json
import os
import re
import secrets
import shutil
import socket
import sqlite3
import subprocess
import threading
import time
import uuid
from contextlib import closing

import requests
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, StreamingResponse

import film

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CALME_S = float(os.environ.get("API_CALME_S", "30"))  # le studio enchaîne ses plans : court silence avant de prendre la carte
PAS_S = float(os.environ.get("API_PAS_S", "3"))
ETAT_S = float(os.environ.get("API_ETAT_S", "10"))
ATTENTE_IA_S = float(os.environ.get("API_ATTENTE_IA_S", "90"))
PREPARATION_MAX_S = 4 * 3600
DISQUE_MIN = 10 * 1024**3
FICHIER_MAX = 500 * 1024**2  # comme le stockage du studio
CORPS_MAX = 2 * 1024**2
SANS_FENETRE = getattr(subprocess, "CREATE_NO_WINDOW", 0)
ACTIFS = ("attente", "preparation", "en_cours")
# Pannes qui passent toutes seules : la demande repart, trois fois au plus
PASSAGER = re.compile(r"n'a pas répondu|ne répond pas|fetch failed|\bECONN|\bETIMEDOUT", re.I)
_ID = re.compile(r"^[0-9a-f]{32}$")
TYPES_RENDUS = {"mp4": "video/mp4", "webm": "video/webm", "mov": "video/quicktime", "wav": "audio/wav", "mp3": "audio/mpeg", "m4a": "audio/mp4", "ogg": "audio/ogg",
                "jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}


class Refus(Exception):
    """Ce que le programme doit corriger dans sa demande."""


def empreinte(cle):
    return hashlib.sha256(cle.encode()).hexdigest()


def genre_du_fichier(debut):
    """(genre, extension) d'après le contenu, jamais d'après le nom. genre None : son ou vidéo, à regarder de près."""
    if debut[:3] == b"\xff\xd8\xff":
        return "image", "jpg"
    if debut[:8] == b"\x89PNG\r\n\x1a\n":
        return "image", "png"
    if debut[:4] == b"RIFF" and debut[8:12] == b"WEBP":
        return "image", "webp"
    if debut[:4] == b"RIFF" and debut[8:12] == b"WAVE":
        return "audio", "wav"
    if debut[4:8] == b"ftyp":
        marque = debut[8:12]
        if marque[:3] in (b"M4A", b"M4B"):
            return "audio", "m4a"
        if marque in (b"heic", b"heix", b"mif1", b"msf1", b"avif"):
            return None
        return None, "mov" if marque == b"qt  " else "mp4"
    if debut[:4] == b"\x1aE\xdf\xa3":
        return None, "webm"
    if debut[:4] == b"OggS":
        return "audio", "ogg"
    if debut[:3] == b"ID3" or (len(debut) > 1 and debut[0] == 0xFF and debut[1] & 0xE0 == 0xE0):
        return "audio", "mp3"
    return None


def numeros(x):
    """Tous les numéros de fichiers et de vidéos cités dans une demande."""
    if isinstance(x, str):
        return {x} if _ID.match(x) else set()
    if isinstance(x, (list, dict)):
        return set().union(*(numeros(y) for y in (x.values() if isinstance(x, dict) else x))) if x else set()
    return set()


class Api:
    def __init__(self, connexion_travaux, dossier, films, journal):
        self.connexion_travaux, self.dossier, self.films, self.journal = connexion_travaux, dossier, films, journal
        self.fichiers = os.path.join(dossier, "api-fichiers")
        self.base = os.path.join(dossier, "api.sqlite")
        self.commande = json.loads(os.environ.get("API_STUDIO_COMMANDE") or "null") or [
            shutil.which("node") or r"C:\Program Files\nodejs\node.exe", "--no-warnings", os.path.join(RACINE, "api-studio", "lancer.mjs")]
        self.en_preparation = None  # (numéro de la demande, processus)
        self.lus = {}
        self._options = None
        os.makedirs(self.fichiers, exist_ok=True)
        with closing(self.bdd()) as c, c:
            c.executescript(
                """CREATE TABLE IF NOT EXISTS cles (id TEXT PRIMARY KEY, nom TEXT NOT NULL, empreinte TEXT NOT NULL UNIQUE, cree REAL NOT NULL, dernier REAL, coupee REAL);
                CREATE TABLE IF NOT EXISTS fichiers (id TEXT PRIMARY KEY, cle_id TEXT NOT NULL, genre TEXT NOT NULL, ext TEXT NOT NULL, taille INTEGER NOT NULL, secret TEXT NOT NULL, cree REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS videos (id TEXT PRIMARY KEY, cle_id TEXT NOT NULL, type TEXT NOT NULL, corps TEXT NOT NULL, statut TEXT NOT NULL, projet TEXT, phase TEXT, action TEXT,
                    etat TEXT NOT NULL DEFAULT '{}', essais INTEGER NOT NULL DEFAULT 0, pas_avant REAL NOT NULL DEFAULT 0, cree REAL NOT NULL, fini REAL);"""
            )
            colonnes = {r["name"] for r in c.execute("PRAGMA table_info(fichiers)")}
            for nom, genre in (("nom", "TEXT NOT NULL DEFAULT ''"), ("duree", "REAL NOT NULL DEFAULT 0")):
                if nom not in colonnes:
                    c.execute(f"ALTER TABLE fichiers ADD COLUMN {nom} {genre}")
            # Arrêt pendant un lancement : la demande repart à neuf (l'ancien projet va à la corbeille)
            c.execute("UPDATE videos SET statut='attente' WHERE statut='preparation'")

    def bdd(self):
        c = sqlite3.connect(self.base, timeout=30)
        c.row_factory = sqlite3.Row
        return c

    def un(self, sql, *v):
        with closing(self.bdd()) as c:
            return c.execute(sql, v).fetchone()

    def tous(self, sql, *v):
        with closing(self.bdd()) as c:
            return c.execute(sql, v).fetchall()

    def ecrire(self, sql, *v):
        with closing(self.bdd()) as c, c:
            return c.execute(sql, v).rowcount

    def chemin(self, id_, ext):
        return os.path.join(self.fichiers, f"{id_}.{ext}")

    # ---------------------------------------------------------------- clés

    def creer_cle(self, nom):
        cle = "studio_" + secrets.token_urlsafe(32)
        id_ = uuid.uuid4().hex
        self.ecrire("INSERT INTO cles (id, nom, empreinte, cree) VALUES (?,?,?,?)", id_, nom, empreinte(cle), time.time())
        self.journal.info(f"API : clé créée ({id_[:8]})")
        return {"id": id_, "nom": nom, "cle": cle}

    def cle_valide(self, authorization):
        m = re.match(r"^Bearer (studio_[\w-]{20,100})$", authorization or "")
        r = m and self.un("SELECT id, dernier FROM cles WHERE empreinte=? AND coupee IS NULL", empreinte(m.group(1)))
        if not r:
            raise HTTPException(status_code=401, detail="Clé manquante, inconnue ou coupée")
        if time.time() - (r["dernier"] or 0) > 60:
            self.ecrire("UPDATE cles SET dernier=? WHERE id=?", time.time(), r["id"])
        return r["id"]

    # ---------------------------------------------------------------- le studio

    def studio(self, ordre, suivre=None, pour=None, **corps):
        """Une commande exécutée par le code du studio (api-studio/lancer.mjs). Refus ou RuntimeError avec sa phrase."""
        env = {**os.environ, "FFMPEG": film.ffmpeg(), "API_DONNEES": self.dossier}
        p = subprocess.Popen(self.commande, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env, cwd=RACINE, creationflags=SANS_FENETRE)
        if pour:
            self.en_preparation = (pour, p)
        notes = []
        lecteur = threading.Thread(target=lambda: notes.extend(p.stderr.read()[-3000:].decode("utf-8", "replace").splitlines()), daemon=True)
        lecteur.start()
        limite = threading.Timer(PREPARATION_MAX_S if suivre else 120, p.kill)
        limite.start()
        fin = None
        try:
            try:
                p.stdin.write(json.dumps({"ordre": ordre, **corps}).encode())
                p.stdin.close()
            except OSError:
                pass  # déjà arrêté : la raison est lue plus bas
            for ligne in p.stdout:
                x = json.loads(ligne)
                if "ok" in x:
                    fin = x
                elif suivre:
                    suivre(x)
            p.wait()
        finally:
            limite.cancel()
            if p.poll() is None:
                p.kill()
            if pour:
                self.en_preparation = None
        if fin and fin["ok"]:
            return fin
        lecteur.join(2)
        if not fin or not fin.get("refus"):
            self.journal.warning(f"API : {ordre} : {(fin or {}).get('erreur') or 'arrêté'} {' | '.join(notes[-3:])[:600]}")
        raise (Refus if fin and fin.get("refus") else RuntimeError)((fin or {}).get("erreur") or "Le lancement a été interrompu.")

    def options(self):
        if not self._options:
            self._options = {k: v for k, v in self.studio("options").items() if k != "ok"}
        return self._options

    def cites(self, cle_id, corps):
        """Les fichiers et les vidéos cités, seulement ceux de cette clé."""
        fichiers, autres = {}, {}
        for id_ in numeros(corps):
            f = self.un("SELECT * FROM fichiers WHERE id=? AND cle_id=?", id_, cle_id)
            if f:
                fichiers[id_] = {"id": id_, "genre": f["genre"], "ext": f["ext"], "nom": f["nom"] or f"{f['genre']}.{f['ext']}", "duree": f["duree"], "chemin": self.chemin(id_, f["ext"])}
                continue
            d = self.un("SELECT * FROM videos WHERE id=? AND cle_id=? AND statut<>'supprimee'", id_, cle_id)
            if d:
                r = json.loads(d["etat"]).get("resultats") or []
                autres[id_] = {"type": d["type"], "projet": d["projet"], "statut": d["statut"], "principal": r[0]["chemin"] if r and d["statut"] == "terminee" else None}
        return {"fichiers": fichiers, "autres": autres}

    def base_de(self, d):
        corps = json.loads(d["corps"])
        return {"id": d["id"], "type": d["type"], "corps": corps, "projet": d["projet"], "phase": json.loads(d["phase"] or "{}"), "films": dict(self.films), **self.cites(d["cle_id"], corps)}

    # ---------------------------------------------------------------- file des demandes

    def changer(self, d, statut, depuis, **etat):
        """Change le statut si la demande n'a pas été annulée entre-temps."""
        fini = time.time() if statut in ("terminee", "echec", "annulee") else None
        n = self.ecrire(f"UPDATE videos SET statut=?, etat=?, fini=? WHERE id=? AND statut IN ({','.join('?' * len(depuis))})", statut, json.dumps(etat), fini, d["id"], *depuis)
        if n and statut != d["statut"]:
            self.journal.info(f"API : {d['type']} {d['id'][:8]} {statut}")
        return n

    def carte_libre(self):
        with closing(self.connexion_travaux()) as c:
            r = c.execute("SELECT COALESCE(SUM(statut IN ('IN_QUEUE','IN_PROGRESS','FINITION')), 0) AS occupes, MAX(fin_ms) AS fin FROM travaux").fetchone()
        return not r["occupes"] and time.time() * 1000 - (r["fin"] or 0) >= CALME_S * 1000

    def preparer(self, d, ordre, **corps):
        """Lancement, étape d'après ou retouche. L'IA du PC écrit les textes : cela peut durer plusieurs minutes."""
        if not self.changer(d, "preparation", (d["statut"],), **{**json.loads(d["etat"]), "etape": "Préparation", "progression": None, "erreur": None, "avertissement": None}):
            return
        deja = d["phase"] is not None

        def suivre(x):
            if x.get("projet"):
                self.ecrire("UPDATE videos SET projet=? WHERE id=?", x["projet"], d["id"])
            if x.get("etape"):
                e = json.loads(self.un("SELECT etat FROM videos WHERE id=?", d["id"])["etat"]) | {"etape": x["etape"]}
                self.ecrire("UPDATE videos SET etat=? WHERE id=? AND statut='preparation'", json.dumps(e), d["id"])

        erreur = None
        try:
            r = self.studio(ordre, suivre=suivre, pour=d["id"], **(self.base_de(d) | corps))
        except (Refus, RuntimeError) as e:
            r, erreur = {}, str(e)
        apres = self.un("SELECT * FROM videos WHERE id=?", d["id"])
        if apres["statut"] != "preparation":  # annulée ou supprimée pendant la préparation
            if apres["projet"]:
                self.studio("arreter", projet=apres["projet"], type=d["type"])
            return
        etat = json.loads(apres["etat"])
        if r.get("occupe"):
            if not deja:
                self.ecrire("UPDATE videos SET projet=NULL WHERE id=?", d["id"])
            self.changer(apres, "attente", ("preparation",), **etat | {"etape": "Le studio finit d'abord ses vidéos"})
            self.ecrire("UPDATE videos SET pas_avant=? WHERE id=?", time.time() + CALME_S, d["id"])
        elif not erreur:
            phase = r.get("phase") if r.get("phase") is not None else json.loads(d["phase"] or "{}")
            self.ecrire("UPDATE videos SET phase=?, action=NULL, essais=0 WHERE id=?", json.dumps(phase), d["id"])
            self.lus.pop(d["id"], None)
            self.changer(apres, "en_cours", ("preparation",), **etat | {"etape": "Dans la file"})
        elif deja and ordre == "agir":
            # Retouche refusée : la vidéo d'avant est toujours là, son état est relu
            self.ecrire("UPDATE videos SET action=NULL WHERE id=?", d["id"])
            self.changer(apres, "en_cours", ("preparation",), **etat | {"etape": None, "avertissement": erreur})
        elif PASSAGER.search(erreur) and d["essais"] < 3:
            self.ecrire("UPDATE videos SET essais=essais+1, pas_avant=? WHERE id=?", time.time() + ATTENTE_IA_S, d["id"])
            self.changer(apres, "en_cours" if deja else "attente", ("preparation",), **etat | {"etape": "Nouvel essai dans un instant"})
        else:
            if apres["projet"] and not deja:
                self.studio("arreter", projet=apres["projet"], type=d["type"])
            self.changer(apres, "echec", ("preparation",), **etat | {"erreur": erreur, "etape": None})

    def realisateur(self):
        """Les films longs sont menés par un programme à part (realisateur/), un seul à la fois : son port sert de verrou."""
        with socket.socket() as s:
            s.settimeout(1)
            if s.connect_ex(("127.0.0.1", 8011)) == 0:
                return
        self.journal.info("API : réalisateur des films longs lancé")
        subprocess.Popen([self.commande[0], "--no-warnings", os.path.join(RACINE, "realisateur", "realisateur.mjs")], cwd=RACINE, creationflags=SANS_FENETRE,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def suivre(self, d):
        if time.time() - self.lus.get(d["id"], 0) < ETAT_S:
            return
        self.lus[d["id"]] = time.time()
        r = self.studio("etat", **self.base_de(d))
        if r.get("phase") is not None and json.dumps(r["phase"]) != d["phase"]:
            self.ecrire("UPDATE videos SET phase=? WHERE id=?", json.dumps(r["phase"]), d["id"])
        if (r.get("phase") or {}).get("realisateur"):
            self.realisateur()
        garde = {k: v for k, v in json.loads(d["etat"]).items() if k == "avertissement" and v}
        self.changer(d, r["statut"], ("en_cours",), **garde | {k: r.get(k) for k in ("etape", "progression", "erreur", "resultats", "plans")})
        if r.get("suite") and d["pas_avant"] <= time.time():
            self.preparer(self.un("SELECT * FROM videos WHERE id=?", d["id"]), "suite")

    def pas(self):
        for d in self.tous("SELECT * FROM videos WHERE statut='en_cours'"):
            self.suivre(d)
        if self.un("SELECT 1 FROM videos WHERE statut='en_cours'"):
            return
        d = self.un("SELECT * FROM videos WHERE statut='attente' AND pas_avant<=? ORDER BY cree LIMIT 1", time.time())
        if not d or not self.carte_libre():
            return
        a = json.loads(d["action"]) if d["action"] else None
        if not a:
            self.preparer(d, "lancer", ancien=d["projet"])
        elif a["action"] == "valider":
            self.preparer(d, "suite")
        else:
            self.preparer(d, "agir", **a, **self.cites(d["cle_id"], a["valeurs"]))

    def boucle(self):
        while True:
            try:
                self.pas()
            except Exception as e:  # une panne de l'API ne touche jamais le studio
                self.journal.warning(f"API : {type(e).__name__} {str(e)[:200]}")
            time.sleep(PAS_S)

    def arreter(self, d, statut):
        """Annulée ou supprimée : tout ce qui est parti s'arrête."""
        if not self.changer(d, statut, (d["statut"],), **{**json.loads(d["etat"]), "etape": None}):
            raise HTTPException(status_code=409, detail="La demande vient de changer : réessayez")
        p = self.en_preparation
        if p and p[0] == d["id"]:
            p[1].kill()  # la boucle arrête ensuite ce qui était déjà parti
        if d["projet"]:
            self.studio("jeter" if statut == "supprimee" else "arreter", projet=d["projet"], type=d["type"])

    def etat(self, d):
        e = json.loads(d["etat"])
        r = {"id": d["id"], "type": d["type"], "statut": d["statut"], "cree": int(d["cree"])}
        if d["statut"] == "attente":
            r["devant"] = self.un("SELECT COUNT(*) FROM videos WHERE statut IN ('attente','preparation','en_cours') AND cree < ?", d["cree"])[0]
        for k in ("etape", "progression", "erreur", "avertissement", "plans"):
            if e.get(k) is not None:
                r[k] = e[k]
        if e.get("resultats"):
            r["resultats"] = [{"nom": x["nom"], "genre": x["genre"], "lien": f"/api/v1/videos/{d['id']}/resultats/{x['nom']}"} for x in e["resultats"]]
        if d["statut"] == "terminee":
            r["fichier"] = f"/api/v1/videos/{d['id']}/fichier"
        return r


def installer(app, autorise, api):
    v1 = APIRouter(prefix="/api/v1")

    def cle(authorization: str = Header(default="")):
        return api.cle_valide(authorization)

    def demande(cle_id, id_):
        d = _ID.match(id_) and api.un("SELECT * FROM videos WHERE id=? AND cle_id=? AND statut<>'supprimee'", id_, cle_id)
        if not d:
            raise HTTPException(status_code=404, detail="Vidéo introuvable")
        return d

    async def lire_corps(requete):
        brut = b""
        async for m in requete.stream():
            brut += m
            if len(brut) > CORPS_MAX:
                raise HTTPException(status_code=413, detail="Demande trop longue")
        try:
            corps = json.loads(brut or b"{}")
        except ValueError:
            raise HTTPException(status_code=400, detail="JSON illisible")
        if not isinstance(corps, dict):
            raise HTTPException(status_code=400, detail="Un objet JSON est attendu")
        return corps

    def studio(ordre, **corps):
        try:
            return api.studio(ordre, **corps)
        except Refus as e:
            raise HTTPException(status_code=400, detail=str(e))
        except RuntimeError as e:
            raise HTTPException(status_code=503, detail=f"Le studio ne répond pas : {e}")

    def place():
        if shutil.disk_usage(api.fichiers).free < DISQUE_MIN:
            raise HTTPException(status_code=507, detail="Le disque du PC est presque plein")

    async def recevoir(requete, chemin):
        """Corps de la requête écrit sur le disque. Renvoie (taille, premiers octets)."""
        taille, debut = 0, b""
        with open(chemin, "wb") as f:
            async for m in requete.stream():
                taille += len(m)
                if taille > FICHIER_MAX:
                    raise HTTPException(status_code=413, detail="Fichier trop gros : 500 Mo au plus")
                if len(debut) < 16:
                    debut += m[:16]
                f.write(m)
            f.flush()
            os.fsync(f.fileno())
        return taille, debut

    def reconnaitre(chemin, debut):
        g = genre_du_fichier(debut)
        if not g:
            raise HTTPException(status_code=415, detail="Fichier non reconnu : JPG, PNG, WEBP, MP3, WAV, M4A, OGG, MP4, MOV ou WEBM, envoyé tel quel dans le corps de la requête")
        genre, ext = g
        if genre == "image":
            return genre, ext, 0
        notes = subprocess.run([film.ffmpeg(), "-hide_banner", "-i", chemin], capture_output=True, text=True, errors="replace", creationflags=SANS_FENETRE).stderr
        if genre is None:
            genre = "video" if re.search(r"Stream #\S+.*Video:", notes) else "audio"
            if genre == "audio":
                ext = {"webm": "weba"}.get(ext, "m4a")
        if genre == "audio" and "Audio:" not in notes:
            raise HTTPException(status_code=415, detail="Son illisible")
        m = re.search(r"Duration:\s*(\d+):(\d+):([\d.]+)", notes)
        if m:
            return genre, ext, int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3])
        # Enregistrement de navigateur : la durée n'est pas écrite dans le fichier, il faut le lire en entier
        notes = subprocess.run([film.ffmpeg(), "-hide_banner", "-i", chemin, "-f", "null", "-"], capture_output=True, text=True, errors="replace", creationflags=SANS_FENETRE).stderr
        t = re.findall(r"time=(\d+):(\d+):([\d.]+)", notes)
        if not t:
            raise HTTPException(status_code=415, detail="Durée illisible")
        return genre, ext, int(t[-1][0]) * 3600 + int(t[-1][1]) * 60 + float(t[-1][2])

    @v1.get("/options")
    def options(cle_id: str = Depends(cle)):
        return api.options()

    @v1.get("/voix")
    def voix(cle_id: str = Depends(cle)):
        return {"voix": studio("voix")["voix"]}

    @v1.post("/fichiers", status_code=201)
    async def deposer(requete: Request, nom: str = "", cle_id: str = Depends(cle)):
        place()
        id_ = uuid.uuid4().hex
        provisoire = api.chemin(id_, "part")
        try:
            taille, debut = await recevoir(requete, provisoire)
            genre, ext, duree = await run_in_threadpool(reconnaitre, provisoire, debut)
            os.replace(provisoire, api.chemin(id_, ext))
        finally:
            if os.path.exists(provisoire):
                os.remove(provisoire)
        api.ecrire("INSERT INTO fichiers (id, cle_id, genre, ext, taille, secret, cree, nom, duree) VALUES (?,?,?,?,?,'',?,?,?)", id_, cle_id, genre, ext, taille, time.time(),
                   os.path.basename(nom.replace("\\", "/"))[:120], round(duree, 3))
        return {"id": id_, "genre": genre, "taille": taille, **({"duree": round(duree, 2)} if duree else {})}

    @v1.post("/videos", status_code=202)
    async def demander(requete: Request, cle_id: str = Depends(cle)):
        corps = await lire_corps(requete)
        place()
        type_ = corps.pop("type", None)
        if not isinstance(type_, str):
            raise HTTPException(status_code=400, detail="« type » manque (GET /api/v1/options)")

        def faire():
            studio("verifier", type=type_, corps=corps, **api.cites(cle_id, corps))
            id_ = uuid.uuid4().hex
            api.ecrire("INSERT INTO videos (id, cle_id, type, corps, statut, cree) VALUES (?,?,?,?,'attente',?)", id_, cle_id, type_, json.dumps(corps), time.time())
            return api.etat(demande(cle_id, id_))

        return await run_in_threadpool(faire)

    @v1.get("/videos")
    def lister(cle_id: str = Depends(cle)):
        return {"videos": [api.etat(d) for d in api.tous("SELECT * FROM videos WHERE cle_id=? AND statut<>'supprimee' ORDER BY cree DESC LIMIT 100", cle_id)]}

    @v1.get("/videos/{id_}")
    def suivi(id_: str, cle_id: str = Depends(cle)):
        return api.etat(demande(cle_id, id_))

    def envoyer(d, x, requete):
        ext = x["chemin"].rsplit(".", 1)[-1].lower()
        genre, nom = TYPES_RENDUS.get(ext, "application/octet-stream"), f"{x['nom']}.{ext}"
        if os.path.isabs(x["chemin"]):  # film long en pleine qualité, gardé sur le PC
            films = os.path.realpath(os.path.join(api.dossier, "films"))
            if os.path.commonpath([films, os.path.realpath(x["chemin"])]) != films or not os.path.isfile(x["chemin"]):
                raise HTTPException(status_code=404, detail="Fichier introuvable")
            return FileResponse(x["chemin"], media_type=genre, filename=nom)
        partie = {"Range": requete.headers["range"]} if "range" in requete.headers else {}
        r = requests.get(studio("lien", chemin=x["chemin"])["url"], headers=partie, stream=True, timeout=60)
        if r.status_code not in (200, 206):
            r.close()
            raise HTTPException(status_code=404 if r.status_code in (400, 404) else 502, detail="Fichier introuvable dans le studio")

        def morceaux():
            with r:
                yield from r.iter_content(1 << 18)

        gardes = {k: r.headers[k] for k in ("Content-Length", "Content-Range", "Accept-Ranges") if k in r.headers}
        return StreamingResponse(morceaux(), status_code=r.status_code, media_type=genre, headers={**gardes, "Content-Disposition": f'attachment; filename="{nom}"'})

    @v1.get("/videos/{id_}/fichier")
    def telecharger(id_: str, requete: Request, cle_id: str = Depends(cle)):
        d = demande(cle_id, id_)
        r = json.loads(d["etat"]).get("resultats")
        if d["statut"] != "terminee" or not r:
            raise HTTPException(status_code=409, detail="La vidéo n'est pas prête")
        return envoyer(d, r[0], requete)

    @v1.get("/videos/{id_}/resultats/{nom}")
    def resultat(id_: str, nom: str, requete: Request, cle_id: str = Depends(cle)):
        d = demande(cle_id, id_)
        x = next((x for x in json.loads(d["etat"]).get("resultats") or [] if x["nom"] == nom), None)
        if not x:
            raise HTTPException(status_code=404, detail="Résultat introuvable")
        return envoyer(d, x, requete)

    @v1.post("/videos/{id_}/annuler")
    def annuler(id_: str, cle_id: str = Depends(cle)):
        d = demande(cle_id, id_)
        if d["statut"] in (*ACTIFS, "a_valider"):
            api.arreter(d, "annulee")
        return api.etat(demande(cle_id, id_))

    @v1.delete("/videos/{id_}")
    def supprimer(id_: str, cle_id: str = Depends(cle)):
        api.arreter(demande(cle_id, id_), "supprimee")
        return {"ok": True}

    @v1.post("/videos/{id_}/{action}", status_code=202)
    async def agir(id_: str, action: str, requete: Request, cle_id: str = Depends(cle)):
        valeurs = await lire_corps(requete)

        def faire():
            d = demande(cle_id, id_)
            if d["statut"] in ACTIFS:
                raise HTTPException(status_code=409, detail="La vidéo est en cours : attendez sa fin, ou annulez-la")
            studio("verifier_action", type=d["type"], action=action, corps=valeurs, phase=json.loads(d["phase"] or "{}"), **api.cites(cle_id, valeurs))
            if action == "valider" and d["statut"] != "a_valider":
                raise HTTPException(status_code=409, detail="Il n'y a rien à valider")
            if d["phase"] is None and action != "reessayer":
                raise HTTPException(status_code=409, detail="Cette vidéo n'a pas pu être lancée : seule l'action « reessayer » est possible")
            # Jamais lancée : la demande entière repart
            suite = None if d["phase"] is None else json.dumps({"action": action, "valeurs": valeurs})
            if not api.ecrire("UPDATE videos SET statut='attente', action=?, essais=0, pas_avant=0, fini=NULL WHERE id=? AND statut=?", suite, d["id"], d["statut"]):
                raise HTTPException(status_code=409, detail="La demande vient de changer : réessayez")
            return api.etat(demande(cle_id, id_))

        return await run_in_threadpool(faire)

    app.include_router(v1)

    # Page « Accès API » du studio (jeton du studio)
    @app.get("/cles-api", dependencies=[Depends(autorise)])
    def cles():
        return {"cles": [dict(r) for r in api.tous(
            "SELECT c.id, c.nom, c.cree, c.dernier, c.coupee, (SELECT COUNT(*) FROM videos d WHERE d.cle_id=c.id) AS videos, "
            "(SELECT COUNT(*) FROM videos d WHERE d.cle_id=c.id AND d.statut IN ('attente','preparation','en_cours')) AS en_cours FROM cles c ORDER BY c.cree DESC")]}

    @app.post("/cles-api", dependencies=[Depends(autorise)])
    async def nouvelle(requete: Request):
        nom = str((await requete.json()).get("nom") or "").strip()[:80]
        if not nom:
            raise HTTPException(status_code=400, detail="Donnez un nom au programme")
        return api.creer_cle(nom)

    @app.post("/cles-api/{id_}/couper", dependencies=[Depends(autorise)])
    def couper(id_: str):
        if not api.ecrire("UPDATE cles SET coupee=? WHERE id=? AND coupee IS NULL", time.time(), id_):
            raise HTTPException(status_code=404, detail="Clé introuvable ou déjà coupée")
        api.journal.info(f"API : clé coupée ({id_[:8]})")
        return {"ok": True}
