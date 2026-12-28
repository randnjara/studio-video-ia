"""API /api/v1 sans Docker, sans base ni carte graphique. Le code du studio (api-studio/) est joué par ce même fichier,
relancé avec « --studio » : il lit une commande et répond comme lancer.mjs.
Lancement : python passerelle/essais/test_api.py
"""
import json
import os
import subprocess
import sys
import tempfile
import threading
import time

if "--studio" in sys.argv:
    c = json.loads(sys.stdin.buffer.read())
    dire = lambda **x: print(json.dumps(x), flush=True)
    jeu = os.environ["JEU"]
    lire_jeu = lambda n: open(os.path.join(jeu, n), encoding="utf-8").read() if os.path.exists(os.path.join(jeu, n)) else ""
    with open(os.path.join(jeu, "appels.txt"), "a", encoding="utf-8") as f:
        f.write(json.dumps(c) + "\n")
    o = c["ordre"]
    if o in ("verifier", "verifier_action") and c["corps"].get("texte") == "mauvais":
        dire(ok=False, erreur="« texte » : mauvais", refus=True)
    elif o == "lancer":
        if lire_jeu("occupe"):
            dire(ok=True, occupe=True)
        else:
            dire(projet="projet-" + c["id"][:4])
            dire(etape="L'IA écrit")
            if c["corps"].get("texte") == "long":
                time.sleep(20)
            if c["corps"].get("texte") == "panne":
                dire(ok=False, erreur="Photo illisible", refus=False)
            elif c["corps"].get("texte") == "ia absente" and lire_jeu("appels.txt").count('"lancer"') % 2:
                dire(ok=False, erreur="L'IA texte n'a pas répondu", refus=False)
            else:
                dire(ok=True, phase={"a": 1})
    elif o == "agir" and c["valeurs"].get("texte") == "impossible":
        dire(ok=False, erreur="Ce plan est trop long", refus=False)
    elif o == "etat":
        dire(ok=True, **json.loads(lire_jeu("etat") or '{"statut": "en_cours", "etape": "Vidéo 1 sur 2", "progression": 40, "resultats": []}'))
    elif o == "lien":
        dire(ok=True, url=os.environ["PASSERELLE_URL_INTERNE"] + "/faux-stockage/" + c["chemin"])
    elif o == "voix":
        dire(ok=True, voix=[{"id": "v"}])
    else:
        dire(ok=True, phase={"a": 2})
    sys.exit()

ICI = os.path.dirname(os.path.abspath(__file__))
JETON, PORT = "essai-" + "x" * 40, int(os.environ.get("PORT_ESSAI", "8799"))
URL = f"http://127.0.0.1:{PORT}"
os.environ.update(GPU_LOCAL_TOKEN=JETON, PASSERELLE_PORT=str(PORT), PASSERELLE_SIMULATION="1", PASSERELLE_URL_INTERNE=URL, API_CALME_S="0", API_PAS_S="0.1",
                  PASSERELLE_DONNEES=tempfile.mkdtemp(prefix="api-essai-"), STUDIO_URL="aucun",
                  API_ETAT_S="0", API_ATTENTE_IA_S="0", JEU=tempfile.mkdtemp(prefix="api-jeu-"), API_STUDIO_COMMANDE=json.dumps([sys.executable, os.path.abspath(__file__), "--studio"]))
sys.path.insert(0, os.path.dirname(ICI))
import requests  # noqa: E402
import uvicorn  # noqa: E402
import passerelle as P  # noqa: E402

P.MALGACHE_ACTIF = False
threading.Thread(target=lambda: uvicorn.run(P.app, host="127.0.0.1", port=PORT, log_level="warning"), daemon=True).start()
time.sleep(1.5)
S = {"Authorization": f"Bearer {JETON}"}
A = f"{URL}/api/v1"
JPG = b"\xff\xd8\xff" + b"p" * 500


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


jouer = lambda nom, x: open(os.path.join(os.environ["JEU"], nom), "w", encoding="utf-8").write(x)
appels = lambda o: [a for a in map(json.loads, open(os.path.join(os.environ["JEU"], "appels.txt"), encoding="utf-8")) if a["ordre"] == o]


@P.app.get("/faux-stockage/{chemin:path}")
def stockage(chemin: str, requete: P.Request):
    contenu = b"0123456789"
    if requete.headers.get("range") == "bytes=2-4":
        return P.Response(contenu[2:5], status_code=206, headers={"Content-Range": "bytes 2-4/10"})
    return P.Response(contenu, status_code=200 if chemin == "p/a.mp4" else 400)


def media(nom, *args):
    chemin = os.path.join(os.environ["JEU"], nom)
    subprocess.run([P.api.film.ffmpeg(), "-loglevel", "error", "-y", *args, chemin], check=True)
    return open(chemin, "rb").read()


SON, IMAGES = ["-f", "lavfi", "-i", "sine=300:d=2"], ["-f", "lavfi", "-i", "testsrc=s=64x64:d=2"]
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

# Dépôts : reconnus d'après leur contenu, avec leur durée
for mauvais in (b"<html>", b"", b"\x00\x00\x00\x18ftypheic" + b"x" * 50, b"RIFF\x00\x00\x00\x00WAVE" + b"v" * 50):
    egal(requests.post(f"{A}/fichiers", headers=H, data=mauvais).status_code, 415, str(mauvais[:12]))
deposer = lambda x, h=H, nom="": requests.post(f"{A}/fichiers", headers=h, params={"nom": nom}, data=x).json()
photo, voix = deposer(JPG), deposer(media("a.wav", *SON), nom="..\\x/feo.wav")
egal((photo["genre"], voix["genre"], voix["duree"], photo["taille"]), ("image", "audio", 2, len(JPG)))
egal(P.API.un("SELECT nom FROM fichiers WHERE id=?", voix["id"])[0], "feo.wav")
for nom, args, genre in (("a.mp3", SON, "audio"), ("a.ogg", SON, "audio"), ("a.m4a", SON, "audio"), ("b.mp4", [*SON, "-c:a", "aac"], "audio"), ("a.mp4", IMAGES, "video"), ("a.mov", IMAGES, "video"),
                         ("a.webm", [*SON, "-c:a", "libopus"], "audio"), ("sans-duree.webm", [*SON, "-c:a", "libopus", "-live", "1"], "audio")):
    d = deposer(media(nom, *args))
    assert d["genre"] == genre and 1.8 < d["duree"] < 2.3, (nom, d)
assert not [f for f in os.listdir(P.API.fichiers) if f.endswith(".part")]

# Demandes refusées avec la phrase du studio ; un autre programme ne peut pas citer nos fichiers
demander = lambda corps, h=H: requests.post(f"{A}/videos", headers=h, json=corps)
bonne = {"type": "creation", "images": [photo["id"]], "texte": "Mandeha izy"}
r = demander(bonne | {"texte": "mauvais"})
egal((r.status_code, r.json()["detail"]), (400, "« texte » : mauvais"))
egal(demander({"texte": "x"}).status_code, 400)
egal(requests.post(f"{A}/videos", headers=H, data="{").status_code, 400)
egal(requests.post(f"{A}/videos", headers=H, data="[1]").status_code, 400)
egal(requests.post(f"{A}/videos", headers=H, data=b" " * 3_000_000).status_code, 413)
demander(bonne | {"texte": "mauvais"}, H2)
egal(appels("verifier")[-1]["fichiers"], {}, "photo d'un autre programme")
egal(list(appels("verifier")[0]["fichiers"]), [photo["id"]])
egal(requests.get(f"{A}/voix", headers=H).json(), {"voix": [{"id": "v"}]})

# Le studio passe avant : la demande attend qu'il ait fini, puis une seule part à la fois
lire = lambda i, h=H: requests.get(f"{A}/videos/{i}", headers=h)
statut = lambda i, s: attendre(lambda: (x := lire(i).json())["statut"] == s and x)
agir = lambda i, a, corps=None, h=H: requests.post(f"{A}/videos/{i}/{a}", headers=h, json=corps or {})
studio = requests.post(f"{URL}/v2/local-video/run", headers=S, json={"input": {"prompt": "studio"}}).json()["id"]
threading.Thread(target=P.API.boucle, daemon=True).start()
v, v2 = demander(bonne).json()["id"], demander(bonne).json()["id"]
time.sleep(0.6)
egal((lire(v).json()["statut"], lire(v2).json()["devant"], len(appels("lancer"))), ("attente", 1, 0))
egal(lire(v, H2).status_code, 404)
jouer("occupe", "1")
bdd("UPDATE travaux SET statut='COMPLETED', fin_ms=1 WHERE id=?", studio)
attendre(lambda: os.path.exists(os.path.join(os.environ["JEU"], "appels.txt")) and appels("lancer"))
statut(v, "attente")
os.remove(os.path.join(os.environ["JEU"], "occupe"))
P.API.ecrire("UPDATE videos SET pas_avant=0")
r = attendre(lambda: (x := lire(v).json()).get("progression") == 40 and x)
egal((r["statut"], r["etape"], lire(v2).json()["statut"]), ("en_cours", "Vidéo 1 sur 2", "attente"))
egal(requests.get(f"{A}/videos/{v}/fichier", headers=H).status_code, 409)
egal(agir(v, "reessayer").status_code, 409, "déjà en cours")

# Annulation de celle qui attend ; fin de la première, résultats lus par morceaux
egal(agir(v2, "annuler", h=H2).status_code, 404)
egal(agir(v2, "annuler").json()["statut"], "annulee")
FINIE = {"statut": "terminee", "resultats": [{"nom": "film", "genre": "video", "chemin": "p/a.mp4"}, {"nom": "perdu", "genre": "video", "chemin": "p/b.mp4"}, {"nom": "dehors", "genre": "video", "chemin": P.API.base}]}
jouer("etat", json.dumps(FINIE))
r = statut(v, "terminee")
egal(requests.get(URL + r["fichier"], headers=H).content, b"0123456789")
p = requests.get(URL + r["resultats"][0]["lien"], headers={**H, "Range": "bytes=2-4"})
egal((p.status_code, p.content), (206, b"234"))
for nom in ("perdu", "dehors", "autre"):
    egal(requests.get(f"{A}/videos/{v}/resultats/{nom}", headers=H).status_code, 404, nom)
egal(requests.get(f"{A}/videos/{v}/fichier", headers=H2).status_code, 404)
assert "projet-" not in str(r) and "chemin" not in str(r)

# Retouche impossible : la vidéo reste, avec la raison ; validation sans rien à valider
egal(agir(v, "valider").status_code, 409)
egal(agir(v, "refaire", {"plan": 1, "texte": "mauvais"}).status_code, 400)
egal(agir(v, "refaire", {"plan": 1, "texte": "impossible"}).status_code, 202)
egal(attendre(lambda: (x := lire(v).json())["statut"] == "terminee" and x.get("avertissement")), "Ce plan est trop long")
agir(v, "refaire", {"plan": 1, "texte": "akaiky"})
attendre(lambda: (x := lire(v).json())["statut"] == "terminee" and not x.get("avertissement"))
egal(appels("agir")[-1]["valeurs"], {"plan": 1, "texte": "akaiky"})

# À valider : la vidéo attend l'accord, puis repart
jouer("etat", '{"statut": "a_valider", "resultats": []}')
w = demander(bonne).json()["id"]
statut(w, "a_valider")
jouer("etat", json.dumps(FINIE))
agir(w, "valider")
statut(w, "terminee")
egal(len(appels("suite")), 1)

# IA texte occupée : nouvel essai tout seul. Vraie panne : la raison arrive, et « reessayer » relance tout
egal(statut(demander(bonne | {"texte": "ia absente"}).json()["id"], "terminee")["statut"], "terminee")
x = demander(bonne | {"texte": "panne"}).json()["id"]
egal(statut(x, "echec")["erreur"], "Photo illisible")
egal(agir(x, "refaire", {"plan": 1}).status_code, 409)
n = len(appels("lancer"))
agir(x, "reessayer")
attendre(lambda: len(appels("lancer")) == n + 1)
statut(x, "echec")

# Annulée pendant la préparation : le programme du studio s'arrête, et ce qui était parti aussi
y = demander(bonne | {"texte": "long"}).json()["id"]
attendre(lambda: lire(y).json().get("etape") == "L'IA écrit")
p = P.API.en_preparation[1]
egal(agir(y, "annuler").json()["statut"], "annulee")
attendre(lambda: p.poll() is not None and appels("arreter")[-1]["projet"] == "projet-" + y[:4])
time.sleep(0.5)
egal(lire(y).json()["statut"], "annulee")
egal(requests.delete(f"{A}/videos/{y}", headers=H).status_code, 200)
egal((lire(y).status_code, appels("jeter")[-1]["projet"]), (404, "projet-" + y[:4]))

# Passerelle relancée pendant une préparation : la demande repart à neuf, l'ancien projet est donné au studio
P.API.ecrire("UPDATE videos SET statut='preparation', phase=NULL WHERE id=?", w)
P.api.Api(P.connexion, P.DOSSIER_DONNEES, P.FILMS, P.journal)
attendre(lambda: appels("lancer")[-1]["ancien"] == "projet-" + w[:4])
statut(w, "terminee")
egal(len(requests.get(f"{A}/videos", headers=H).json()["videos"]), 5)

# Clé coupée : plus rien ne passe, l'autre continue
egal(requests.post(f"{URL}/cles-api/{c1['id']}/couper", headers=S).status_code, 200)
egal(lire(v).status_code, 401)
egal(requests.get(f"{A}/videos", headers=H2).json(), {"videos": []})
print("api : ok", flush=True)
os._exit(0)
