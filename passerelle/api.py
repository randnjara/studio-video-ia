"""API du studio pour les programmes de son propriétaire (docs/api.md) : /api/v1.

Un programme dépose une photo (et une voix), demande une vidéo, reçoit un numéro, puis vient chercher le résultat.
- Chaque programme a sa clé, créée et coupée dans la page « Accès API ». Seule son empreinte est gardée. Une clé ne voit
  que ses propres fichiers et vidéos, et n'ouvre rien d'autre dans la passerelle.
- Les demandes attendent ici et ne partent vers les moteurs que lorsque le studio n'a plus rien en cours, une à la fois :
  elles ne passent jamais devant une vidéo du studio.
- Aucune adresse internet n'est acceptée en entrée : seulement des fichiers déposés.
Tout est dans api.sqlite et le dossier api-fichiers ; rien n'y est effacé sans demande.
"""

import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import sqlite3
import threading
import time
import urllib.request
import uuid
from contextlib import closing

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import FileResponse

CALME_S = float(os.environ.get("API_CALME_S", "30"))  # le studio enchaîne ses plans : court silence avant de prendre la carte
PAS_S = float(os.environ.get("API_PAS_S", "3"))
DISQUE_MIN = 10 * 1024**3
FICHIER_MAX = 500 * 1024**2
POLICE = {"executionTimeout": 3 * 60 * 60 * 1000, "ttl": 24 * 60 * 60 * 1000}
FORMATS = ("16:9", "9:16", "1:1")
WAN_MAX_S = 5.5  # ce que Wan 2.2 tient en une seule vidéo
NEGATIF = ("slow motion, still picture, static, blurry, distorted hands, extra fingers, extra arms, extra legs, deformed face, changing face, "
           "changing clothes, duplicated person, flickering, text, subtitles, watermark, low quality")
_ID = re.compile(r"^[0-9a-f]{32}$")


def empreinte(cle):
    return hashlib.sha256(cle.encode()).hexdigest()


def genre_du_fichier(debut):
    """(genre, extension) d'après le contenu, jamais d'après le nom."""
    if debut[:3] == b"\xff\xd8\xff":
        return "image", "jpg"
    if debut[:8] == b"\x89PNG\r\n\x1a\n":
        return "image", "png"
    if debut[:4] == b"RIFF" and debut[8:12] == b"WEBP":
        return "image", "webp"
    if debut[:4] == b"RIFF" and debut[8:12] == b"WAVE":
        return "audio", "wav"
    if debut[:3] == b"ID3" or (len(debut) > 1 and debut[0] == 0xFF and debut[1] & 0xE0 == 0xE0):
        return "audio", "mp3"
    if debut[4:8] == b"ftyp" and debut[8:11] in (b"M4A", b"M4B"):
        return "audio", "m4a"
    return None


class Api:
    def __init__(self, jeton, url, url_interne, connexion_travaux, dossier, journal):
        self.jeton, self.url, self.url_interne, self.connexion_travaux, self.journal = jeton, url, url_interne, connexion_travaux, journal
        self.fichiers = os.path.join(dossier, "api-fichiers")
        self.base = os.path.join(dossier, "api.sqlite")
        self.verrou = threading.Lock()
        os.makedirs(self.fichiers, exist_ok=True)
        with closing(self.bdd()) as c, c:
            c.executescript(
                """CREATE TABLE IF NOT EXISTS cles (id TEXT PRIMARY KEY, nom TEXT NOT NULL, empreinte TEXT NOT NULL UNIQUE, cree REAL NOT NULL, dernier REAL, coupee REAL);
                CREATE TABLE IF NOT EXISTS fichiers (id TEXT PRIMARY KEY, cle_id TEXT NOT NULL, genre TEXT NOT NULL, ext TEXT NOT NULL, taille INTEGER NOT NULL, secret TEXT NOT NULL, cree REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS demandes (id TEXT PRIMARY KEY, cle_id TEXT NOT NULL, corps TEXT NOT NULL, statut TEXT NOT NULL, serveur TEXT NOT NULL, travail TEXT,
                    erreur TEXT, secret TEXT NOT NULL, cree REAL NOT NULL, fini REAL);"""
            )
            # Arrêt entre l'envoi et sa réponse : la demande repart
            c.execute("UPDATE demandes SET statut='attente' WHERE statut='envoi'")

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

    # ---------------------------------------------------------------- demandes

    def fichier(self, cle_id, id_, genre):
        f = isinstance(id_, str) and _ID.match(id_) and self.un("SELECT * FROM fichiers WHERE id=? AND cle_id=? AND genre=?", id_, cle_id, genre)
        if not f:
            raise HTTPException(status_code=400, detail=f"« {genre} » : numéro d'un fichier {genre} déposé avec POST /api/v1/fichiers attendu")
        return f

    def valider(self, cle_id, p):
        """La demande relue ; HTTPException 400 avec la raison."""
        def refus(raison):
            raise HTTPException(status_code=400, detail=raison)

        if not isinstance(p, dict):
            refus("Un objet JSON est attendu")
        inconnus = set(p) - {"type", "image", "audio", "texte", "format", "qualite", "duree", "graine"}
        if inconnus:
            refus(f"Champs inconnus : {', '.join(sorted(map(str, inconnus)))}")
        type_ = p.get("type")
        if type_ not in ("image-video", "lipsync"):
            refus("« type » : image-video ou lipsync")
        texte = p.get("texte") or ""
        if not isinstance(texte, str) or len(texte) > 20_000:
            refus("« texte » : du texte, 20 000 caractères au plus")
        r = {"type": type_, "texte": texte.strip(), "format": p.get("format") or "16:9", "qualite": p.get("qualite") or "haute",
             "image": self.fichier(cle_id, p.get("image"), "image")["id"]}
        if r["format"] not in FORMATS:
            refus(f"« format » : {', '.join(FORMATS)}")
        if r["qualite"] not in ("haute", "rapide"):
            refus("« qualite » : haute ou rapide")
        graine = p.get("graine")
        if graine is not None and (isinstance(graine, bool) or not isinstance(graine, int) or not 0 <= graine < 2**31):
            refus("« graine » : un nombre entier positif")
        r["graine"] = graine if graine is not None else secrets.randbelow(2**31)
        if type_ == "lipsync":
            if p.get("duree") is not None:
                refus("« duree » ne sert pas en lipsync : la vidéo dure autant que la voix")
            r["audio"] = self.fichier(cle_id, p.get("audio"), "audio")["id"]
        else:
            if p.get("audio") is not None:
                refus("« audio » ne sert qu'en lipsync")
            if not r["texte"]:
                refus("« texte » : dites ce qui doit bouger dans la vidéo")
            duree = p.get("duree", 5)
            if isinstance(duree, bool) or not isinstance(duree, (int, float)) or not 1 <= duree <= WAN_MAX_S:
                refus(f"« duree » : de 1 à {WAN_MAX_S} secondes, ce que le moteur fait en une vidéo")
            r["duree"] = duree
        return r

    def entree(self, d):
        """La demande dans les mots des moteurs, comme le studio l'envoie."""
        p = json.loads(d["corps"])

        def lien(id_):
            f = self.un("SELECT secret FROM fichiers WHERE id=?", id_)
            return f"{self.url_interne}/api/interne/fichier/{id_}?cle={f['secret']}"

        e = {"prompt": p["texte"], "image_url": lien(p["image"]), "format": p["format"], "seed": p["graine"], "video_path": f"api/{d['id']}.mp4",
             "upload_url": f"{self.url_interne}/api/interne/video/{d['id']}?cle={d['secret']}"}
        if p["qualite"] == "rapide":
            e["sans_finition"] = True
        if p["type"] == "lipsync":
            return e | {"mode": "lipsync", "audio_url": lien(p["audio"]), "avec_son": True, "garder_duree_source": True}
        return e | {"negative_prompt": NEGATIF, "resolution": "720p", "duration": p["duree"]}

    def appel(self, chemin, corps=None):
        """La passerelle elle-même : les travaux de l'API suivent exactement le chemin de ceux du studio."""
        r = urllib.request.Request(f"{self.url}{chemin}", data=None if corps is None else json.dumps(corps).encode(), method="GET" if corps is None else "POST",
                                   headers={"Authorization": f"Bearer {self.jeton}", "Content-Type": "application/json"})
        with urllib.request.urlopen(r, timeout=30) as rep:
            return json.loads(rep.read())

    def fini(self, d, statut, erreur=None):
        n = self.ecrire("UPDATE demandes SET statut=?, erreur=?, fini=? WHERE id=? AND statut IN ('attente','envoi','en_cours')", statut, erreur and str(erreur)[:400], time.time(), d["id"])
        if n:
            self.journal.info(f"API : vidéo {d['id'][:8]} {statut}")

    def carte_libre(self):
        with closing(self.connexion_travaux()) as c:
            r = c.execute("SELECT COALESCE(SUM(statut IN ('IN_QUEUE','IN_PROGRESS','FINITION')), 0) AS occupes, MAX(fin_ms) AS fin FROM travaux").fetchone()
        return not r["occupes"] and time.time() * 1000 - (r["fin"] or 0) >= CALME_S * 1000

    def mettre_au_format(self, d):
        """« rapide » saute la netteté, jamais le format du studio : 1080p, 30 images/s."""
        lien = f"{self.url_interne}/api/interne/video/{d['id']}?cle={d['secret']}"
        travail = self.appel("/v2/local-finition/run", {"input": {"fichier_url": lien, "upload_url": lien, "hauteur": 1080, "seedvr": False, "rife": True, "agrandir": True}, "policy": POLICE})["id"]
        self.ecrire("UPDATE demandes SET serveur='local-finition', travail=? WHERE id=?", travail, d["id"])

    def suivre(self, d):
        t = self.appel(f"/v2/{d['serveur']}/status/{d['travail']}")
        sortie = t.get("output") if isinstance(t.get("output"), dict) else {}
        if t["status"] == "COMPLETED":
            if sortie.get("error") and d["serveur"] != "local-finition":
                self.fini(d, "echec", sortie["error"])
            elif not os.path.isfile(self.chemin(d["id"], "mp4")):
                self.fini(d, "echec", "La vidéo calculée n'est pas arrivée")
            elif json.loads(d["corps"])["qualite"] == "rapide" and d["serveur"] != "local-finition":
                self.mettre_au_format(d)
            else:
                self.fini(d, "terminee")
        elif t["status"] in ("FAILED", "TIMED_OUT") and d["serveur"] == "local-finition":
            self.fini(d, "terminee")  # la vidéo du moteur est là : gardée telle quelle
        elif t["status"] in ("FAILED", "TIMED_OUT", "CANCELLED"):
            self.fini(d, "annulee" if t["status"] == "CANCELLED" else "echec", t.get("error"))
        return t, sortie

    def pas(self):
        with self.verrou:
            for d in self.tous("SELECT * FROM demandes WHERE statut='en_cours'"):
                self.suivre(d)
            if self.un("SELECT 1 FROM demandes WHERE statut='en_cours'"):
                return
            d = self.un("SELECT * FROM demandes WHERE statut='attente' ORDER BY cree LIMIT 1")
            if not d or not self.carte_libre():
                return
            self.ecrire("UPDATE demandes SET statut='envoi' WHERE id=?", d["id"])
            try:
                travail = self.appel(f"/v2/{d['serveur']}/run", {"input": self.entree(d), "policy": POLICE})["id"]
            except Exception:
                self.ecrire("UPDATE demandes SET statut='attente' WHERE id=?", d["id"])
                raise
            self.ecrire("UPDATE demandes SET statut='en_cours', travail=? WHERE id=?", travail, d["id"])

    def boucle(self):
        while True:
            try:
                self.pas()
            except Exception as e:  # une panne de l'API ne touche jamais le studio
                self.journal.warning(f"API : {type(e).__name__} {str(e)[:200]}")
            time.sleep(PAS_S)

    def etat(self, d):
        r = {"id": d["id"], "statut": d["statut"] if d["statut"] != "envoi" else "attente", "cree": int(d["cree"])}
        if d["statut"] == "attente":
            r["devant"] = self.un("SELECT COUNT(*) FROM demandes WHERE statut IN ('attente','envoi','en_cours') AND cree < ?", d["cree"])[0]
        elif d["statut"] == "en_cours":
            try:
                s = self.appel(f"/v2/{d['serveur']}/status/{d['travail']}").get("output") or {}
                r |= {"etape": s.get("etape"), "progression": s.get("pct")}
            except Exception:
                pass
        elif d["statut"] == "terminee":
            r["video"] = f"/api/v1/videos/{d['id']}/fichier"
        if d["erreur"]:
            r["erreur"] = d["erreur"]
        return r


def installer(app, autorise, api):
    v1 = APIRouter(prefix="/api/v1")

    def cle(authorization: str = Header(default="")):
        return api.cle_valide(authorization)

    def demande(cle_id, id_):
        d = _ID.match(id_) and api.un("SELECT * FROM demandes WHERE id=? AND cle_id=?", id_, cle_id)
        if not d:
            raise HTTPException(status_code=404, detail="Vidéo introuvable")
        return d

    async def recevoir(requete, chemin):
        """Corps de la requête écrit sur le disque. Renvoie (taille, premiers octets)."""
        part, taille, debut = f"{chemin}.{uuid.uuid4().hex}.part", 0, b""
        try:
            with open(part, "wb") as f:
                async for m in requete.stream():
                    taille += len(m)
                    if taille > FICHIER_MAX:
                        raise HTTPException(status_code=413, detail="Fichier trop gros")
                    debut = debut or b""
                    if len(debut) < 16:
                        debut += m[:16]
                    f.write(m)
                f.flush()
                os.fsync(f.fileno())
            os.replace(part, chemin)
        finally:
            if os.path.exists(part):
                os.remove(part)
        return taille, debut

    @v1.post("/fichiers", status_code=201)
    async def deposer(requete: Request, cle_id: str = Depends(cle)):
        if shutil.disk_usage(api.fichiers).free < DISQUE_MIN:
            raise HTTPException(status_code=507, detail="Le disque du PC est presque plein")
        id_ = uuid.uuid4().hex
        provisoire = api.chemin(id_, "tmp")
        taille, debut = await recevoir(requete, provisoire)
        g = genre_du_fichier(debut)
        if not g:
            os.remove(provisoire)
            raise HTTPException(status_code=415, detail="Fichier non reconnu : JPG, PNG, WEBP, MP3, WAV ou M4A, envoyé tel quel dans le corps de la requête")
        os.replace(provisoire, api.chemin(id_, g[1]))
        api.ecrire("INSERT INTO fichiers (id, cle_id, genre, ext, taille, secret, cree) VALUES (?,?,?,?,?,?,?)", id_, cle_id, g[0], g[1], taille, secrets.token_hex(16), time.time())
        return {"id": id_, "genre": g[0], "taille": taille}

    @v1.post("/videos", status_code=202)
    async def demander(requete: Request, cle_id: str = Depends(cle)):
        try:
            corps = await requete.json()
        except ValueError:
            raise HTTPException(status_code=400, detail="JSON illisible")
        p = api.valider(cle_id, corps)
        id_ = uuid.uuid4().hex
        api.ecrire("INSERT INTO demandes (id, cle_id, corps, statut, serveur, secret, cree) VALUES (?,?,?,?,?,?,?)", id_, cle_id, json.dumps(p), "attente",
                   "local-longcat" if p["type"] == "lipsync" else "local-video", secrets.token_hex(16), time.time())
        return api.etat(demande(cle_id, id_))

    @v1.get("/videos")
    def lister(cle_id: str = Depends(cle)):
        return {"videos": [api.etat(d) for d in api.tous("SELECT * FROM demandes WHERE cle_id=? ORDER BY cree DESC LIMIT 100", cle_id)]}

    @v1.get("/videos/{id_}")
    def suivi(id_: str, cle_id: str = Depends(cle)):
        return api.etat(demande(cle_id, id_))

    @v1.get("/videos/{id_}/fichier")
    def telecharger(id_: str, cle_id: str = Depends(cle)):
        d = demande(cle_id, id_)
        if d["statut"] != "terminee" or not os.path.isfile(api.chemin(d["id"], "mp4")):
            raise HTTPException(status_code=409, detail="La vidéo n'est pas prête")
        return FileResponse(api.chemin(d["id"], "mp4"), media_type="video/mp4", filename=f"{d['id']}.mp4")

    @v1.post("/videos/{id_}/annuler")
    def annuler(id_: str, cle_id: str = Depends(cle)):
        demande(cle_id, id_)
        with api.verrou:  # jamais pendant l'envoi : le calcul partirait quand même
            d = demande(cle_id, id_)
            if d["statut"] == "en_cours":
                api.appel(f"/v2/{d['serveur']}/cancel/{d['travail']}", {})
            api.fini(d, "annulee")
        return api.etat(demande(cle_id, id_))

    app.include_router(v1)

    # Moteurs : lisent les fichiers déposés et rendent la vidéo, chacun avec le secret de ce fichier
    @app.get("/api/interne/fichier/{id_}")
    def lire(id_: str, cle: str = ""):
        f = _ID.match(id_) and api.un("SELECT * FROM fichiers WHERE id=?", id_)
        if not f or not hmac.compare_digest(cle.encode(), f["secret"].encode()):
            raise HTTPException(status_code=403, detail="Refusé")
        return FileResponse(api.chemin(f["id"], f["ext"]))

    @app.put("/api/interne/video/{id_}")
    async def rendre(id_: str, requete: Request, cle: str = ""):
        d = _ID.match(id_) and api.un("SELECT * FROM demandes WHERE id=?", id_)
        if not d or not hmac.compare_digest(cle.encode(), d["secret"].encode()) or d["statut"] not in ("envoi", "en_cours"):
            raise HTTPException(status_code=403, detail="Refusé")
        await recevoir(requete, api.chemin(d["id"], "mp4"))
        return {"ok": True}

    @app.get("/api/interne/video/{id_}")
    def relire(id_: str, cle: str = ""):
        d = _ID.match(id_) and api.un("SELECT * FROM demandes WHERE id=?", id_)
        if not d or not hmac.compare_digest(cle.encode(), d["secret"].encode()):
            raise HTTPException(status_code=403, detail="Refusé")
        return FileResponse(api.chemin(d["id"], "mp4"), media_type="video/mp4")

    # Page « Accès API » du studio (jeton du studio)
    @app.get("/cles-api", dependencies=[Depends(autorise)])
    def cles():
        return {"cles": [dict(r) for r in api.tous(
            "SELECT c.id, c.nom, c.cree, c.dernier, c.coupee, (SELECT COUNT(*) FROM demandes d WHERE d.cle_id=c.id) AS videos, "
            "(SELECT COUNT(*) FROM demandes d WHERE d.cle_id=c.id AND d.statut IN ('attente','envoi','en_cours')) AS en_cours FROM cles c ORDER BY c.cree DESC")]}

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
