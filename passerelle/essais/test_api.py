"""API /api/v1 de bout en bout, sans Docker ni carte graphique : les moteurs sont joués par ce fichier.
Lancement : python passerelle/essais/test_api.py
"""
import os
import sys
import tempfile
import threading
import time

ICI = os.path.dirname(os.path.abspath(__file__))
JETON, PORT = "essai-" + "x" * 40, int(os.environ.get("PORT_ESSAI", "8799"))
URL = f"http://127.0.0.1:{PORT}"
os.environ.update(GPU_LOCAL_TOKEN=JETON, PASSERELLE_PORT=str(PORT), PASSERELLE_SIMULATION="1", PASSERELLE_URL_INTERNE=URL, API_CALME_S="0", API_PAS_S="0.1",
                  PASSERELLE_DONNEES=tempfile.mkdtemp(prefix="api-essai-"), STUDIO_URL="aucun")
sys.path.insert(0, os.path.dirname(ICI))
import requests  # noqa: E402
import uvicorn  # noqa: E402
import passerelle as P  # noqa: E402

P.MALGACHE_ACTIF = False
threading.Thread(target=lambda: uvicorn.run(P.app, host="127.0.0.1", port=PORT, log_level="warning"), daemon=True).start()
time.sleep(1.5)
S = {"Authorization": f"Bearer {JETON}"}
A = f"{URL}/api/v1"
JPG, WAV = b"\xff\xd8\xff" + b"p" * 500, b"RIFF\x00\x00\x00\x00WAVE" + b"v" * 500


def egal(a, b, quoi=""):
    assert a == b, f"{quoi} : {a} au lieu de {b}"


def cle(nom):
    r = requests.post(f"{URL}/cles-api", headers=S, json={"nom": nom}).json()
    return r, {"Authorization": f"Bearer {r['cle']}"}


def bdd(sql, *v):
    from contextlib import closing
    with closing(P.connexion()) as c, c:
        return [dict(r) for r in c.execute(sql, v).fetchall()]


def attendre(f):
    fin = time.time() + 10
    while time.time() < fin:
        r = f()
        if r:
            return r
        time.sleep(0.05)
    raise AssertionError("trop long")


travail = lambda statut: attendre(lambda: bdd("SELECT * FROM travaux WHERE statut=? ORDER BY cree_ms DESC LIMIT 1", statut))[0]
fin_travail = lambda t, sortie: bdd("UPDATE travaux SET statut='COMPLETED', sortie=?, fin_ms=1 WHERE id=?", P.json.dumps(sortie), t["id"])

# Clés : une clé de programme n'ouvre pas la passerelle, et le jeton du studio n'est pas une clé
c1, H = cle("Programme 1")
c2, H2 = cle("Programme 2")
egal(requests.get(f"{URL}/cles-api").status_code, 401)
egal(requests.get(f"{URL}/cles-api", headers=H).status_code, 401)
egal(requests.get(f"{URL}/carte", headers=H).status_code, 401)
egal(requests.post(f"{URL}/v2/local-video/run", headers=H, json={}).status_code, 401)
for h in ({}, S, {"Authorization": "Bearer studio_" + "a" * 43}):
    egal(requests.get(f"{A}/videos", headers=h).status_code, 401)
assert c1["cle"] not in str(requests.get(f"{URL}/cles-api", headers=S).json())
assert c1["cle"].encode() not in open(P.API.base, "rb").read()

# Dépôts
egal(requests.post(f"{A}/fichiers", headers=H, data=b"<html>").status_code, 415)
egal(requests.post(f"{A}/fichiers", headers=H, data=b"").status_code, 415)
photo = requests.post(f"{A}/fichiers", headers=H, data=JPG).json()
voix = requests.post(f"{A}/fichiers", headers=H, data=WAV).json()
egal((photo["genre"], voix["genre"], photo["taille"]), ("image", "audio", len(JPG)))
assert not [f for f in os.listdir(P.API.fichiers) if f.endswith((".part", ".tmp"))]

# Demandes refusées, avec la raison
bonne = {"type": "image-video", "image": photo["id"], "texte": "Mandeha izy"}
for change in ({"type": "x"}, {"image": voix["id"]}, {"image": "../x"}, {"image": "http://127.0.0.1/"}, {"texte": ""}, {"duree": 9}, {"duree": True}, {"format": "4:3"},
               {"graine": -1}, {"audio": voix["id"]}, {"upload_url": "http://x"}, {"type": "lipsync"}):
    r = requests.post(f"{A}/videos", headers=H, json=bonne | change)
    egal(r.status_code, 400, str(change))
    assert r.json()["detail"]
egal(requests.post(f"{A}/videos", headers=H, data="{").status_code, 400)
egal(requests.post(f"{A}/videos", headers=H2, json=bonne).status_code, 400, "photo d'un autre programme")

# Le studio passe avant : la demande attend qu'il ait fini
studio = requests.post(f"{URL}/v2/local-video/run", headers=S, json={"input": {"prompt": "studio"}}).json()["id"]
threading.Thread(target=P.API.boucle, daemon=True).start()
v = requests.post(f"{A}/videos", headers=H, json=bonne | {"graine": 7})
egal(v.status_code, 202)
v = v.json()["id"]
v2 = requests.post(f"{A}/videos", headers=H, json={"type": "lipsync", "image": photo["id"], "audio": voix["id"], "qualite": "rapide"}).json()["id"]
lire = lambda i, h=H: requests.get(f"{A}/videos/{i}", headers=h)
time.sleep(0.6)
egal((lire(v).json()["statut"], lire(v2).json()["devant"], len(bdd("SELECT id FROM travaux"))), ("attente", 1, 1))
egal(lire(v, H2).status_code, 404)
bdd("UPDATE travaux SET statut='COMPLETED', fin_ms=1 WHERE id=?", studio)

# Première vidéo : le moteur lit la photo, rend la vidéo ; la seconde attend son tour
t = travail("IN_QUEUE")
e = P.json.loads(t["entree"])
egal((t["serveur"], e["seed"], e["duration"], e["prompt"], "sans_finition" in e), ("local-video", 7, 5, "Mandeha izy", False))
egal(requests.get(e["image_url"]).content, JPG)
egal(requests.get(e["image_url"][:-3] + "zzz").status_code, 403)
egal(requests.put(e["upload_url"][:-3] + "zzz", data=b"x").status_code, 403)
assert P.veut_finition("worker", e) and not P.liens_expires(e)
bdd("UPDATE travaux SET statut='IN_PROGRESS', sortie=? WHERE id=?", '{"etape":"calcul","pct":40}', t["id"])
r = attendre(lambda: (x := lire(v).json()).get("progression") and x)
egal((r["statut"], r["etape"], r["progression"]), ("en_cours", "calcul", 40))
egal(requests.get(f"{A}/videos/{v}/fichier", headers=H).status_code, 409)
egal(lire(v2).json()["statut"], "attente")
egal(requests.put(e["upload_url"], data=b"MP4" * 1000).status_code, 200)
fin_travail(t, {"video_path": e["video_path"]})
attendre(lambda: lire(v).json()["statut"] == "terminee")
egal(requests.get(URL + lire(v).json()["video"], headers=H).content, b"MP4" * 1000)
egal(requests.get(f"{A}/videos/{v}/fichier", headers=H2).status_code, 404)
egal(requests.put(e["upload_url"], data=b"autre").status_code, 403, "vidéo finie")

# Lip-sync, puis annulation pendant le calcul
t = travail("IN_QUEUE")
e = P.json.loads(t["entree"])
egal((t["serveur"], e["mode"], e["avec_son"], e["sans_finition"]), ("local-longcat", "lipsync", True, True))
egal(requests.get(e["audio_url"]).content, WAV)
attendre(lambda: lire(v2).json()["statut"] == "en_cours")
egal(requests.post(f"{A}/videos/{v2}/annuler", headers=H2).status_code, 404)
egal(requests.post(f"{A}/videos/{v2}/annuler", headers=H).json()["statut"], "annulee")
egal(bdd("SELECT statut FROM travaux WHERE id=?", t["id"])[0]["statut"], "CANCELLED")

# « rapide » : la vidéo du moteur passe par la mise au format, et reste disponible si celle-ci échoue
for sortie, contenu in (({"ok": True}, b"FORMAT"), ({"error": "raté"}, b"BRUT")):
    v4 = requests.post(f"{A}/videos", headers=H, json=bonne | {"qualite": "rapide"}).json()["id"]
    t = travail("IN_QUEUE")
    requests.put(P.json.loads(t["entree"])["upload_url"], data=b"BRUT")
    fin_travail(t, {})
    t = travail("IN_QUEUE")
    e = P.json.loads(t["entree"])
    egal((t["serveur"], e["seedvr"], e["agrandir"], requests.get(e["fichier_url"]).content), ("local-finition", False, True, b"BRUT"))
    egal(requests.get(e["fichier_url"][:-3] + "zzz").status_code, 403)
    egal(lire(v4).json()["statut"], "en_cours")
    if "ok" in sortie:
        requests.put(e["upload_url"], data=b"FORMAT")
    fin_travail(t, sortie)
    attendre(lambda: lire(v4).json()["statut"] == "terminee")
    egal(requests.get(f"{A}/videos/{v4}/fichier", headers=H).content, contenu)

# Échec du moteur : la raison arrive au programme
v3 = requests.post(f"{A}/videos", headers=H, json=bonne).json()["id"]
fin_travail(travail("IN_QUEUE"), {"error": "photo illisible"})
r = attendre(lambda: (x := lire(v3).json())["statut"] == "echec" and x)
egal(r["erreur"], "photo illisible")
egal(len(requests.get(f"{A}/videos", headers=H).json()["videos"]), 5)

# Clé coupée : plus rien ne passe, l'autre continue
egal(requests.post(f"{URL}/cles-api/{c1['id']}/couper", headers=S).status_code, 200)
egal(lire(v).status_code, 401)
egal(requests.get(f"{A}/videos", headers=H2).json(), {"videos": []})
print("api : ok", flush=True)
os._exit(0)
