"""Consigne malgache d'un travail : comprise avant d'entrer dans la file, pour n'importe quel moteur. Sans Docker ni IA.
Lancement : python passerelle/essais/test_malgache_file.py"""
import json, os, sys, tempfile, threading, time
ICI = os.path.dirname(os.path.abspath(__file__))
os.environ.update(GPU_LOCAL_TOKEN="essai-" + "x" * 40, PASSERELLE_SIMULATION="1", PASSERELLE_DONNEES=tempfile.mkdtemp(prefix="passerelle-mg-"))
sys.path.insert(0, os.path.dirname(ICI))
from fastapi.testclient import TestClient
import passerelle as p
c = TestClient(p.app, headers={"Authorization": "Bearer " + os.environ["GPU_LOCAL_TOKEN"]})
appels, ouvert = [], threading.Event()
def faux(corps, encore=lambda: True, patience_s=0):
    appels.append(corps)
    ouvert.wait(5)
    if "tapaka" in corps["demande"]:
        raise RuntimeError("panne")
    return json.dumps({"en": "She smiles and picks up the blue box.", "fr": "Elle sourit et prend la boîte bleue.", "doutes": []})
p.demander_texte = faux
def ok(nom, x, d=""):
    print("OK   " if x else "ECHEC", nom, d if not x else "")
    if not x: sys.exit(1)
def entree(i):
    with p.closing(p.connexion()) as cx:
        r = cx.execute("SELECT entree, statut FROM travaux WHERE id=?", (i,)).fetchone()
    return json.loads(r["entree"]), r["statut"]
def file():
    with p.closing(p.connexion()) as cx:
        return p.tours(cx, p.maintenant_ms())[2]
def pret(i):
    for _ in range(100):
        e, s = entree(i)
        if "_malgache" not in e: return e
        time.sleep(0.05)
lance = lambda s, e: c.post(f"/v2/{s}/run", json={"input": e}).json()["id"]
en = lance("local-ltx", {"prompt": "A woman smiles.", "seed": 1})
ok("consigne anglaise inchangée, tout de suite dans la file", entree(en)[0] == {"prompt": "A woman smiles.", "seed": 1} and len(file()) == 1)
mg = lance("local-ltx", {"prompt": "Mitsiky izy dia raiso ilay boaty manga. Same face throughout.", "seed": 2})
ok("consigne malgache : hors de la file tant qu'elle n'est pas comprise", len(file()) == 1 and c.get(f"/v2/local-ltx/status/{mg}").json()["status"] == "IN_QUEUE")
ouvert.set()
ok("anglais mis à sa place, le reste gardé", pret(mg) == {"prompt": "She smiles and picks up the blue box. Same face throughout.", "seed": 2}, entree(mg))
ok("puis dans la file", len(file()) == 2)
n = len(appels)
ok("même demande : pas recalculée", pret(lance("local-ltx", {"prompt": "Mitsiky izy dia raiso ilay boaty manga."}))["prompt"].startswith("She smiles") and len(appels) == n)
ok("IA texte en panne : consigne envoyée telle quelle", pret(lance("local-video", {"prompt": "Mitsiky izy fa tapaka ilay izy."}))["prompt"] == "Mitsiky izy fa tapaka ilay izy.")
v = lance("local-voix", {"texte": "Salama tompoko, tongasoa eto aminay."})
ok("texte à dire jamais traduit", entree(v)[0]["texte"].startswith("Salama") and "_malgache" not in entree(v)[0])
p.SERVEURS["local-nouveau"] = {"groupe": "worker", "mode": None}
ok("moteur ajouté plus tard : compris sans réglage", pret(lance("local-nouveau", {"prompt": "Mitsiky izy sady mandihy."}))["prompt"].startswith("She smiles"))
c.post("/malgache/moteur", json={"serveur": "local-longcat", "actif": False})
ok("moteur désactivé : consigne telle quelle", "_malgache" not in entree(lance("local-longcat", {"prompt": "Mitsiky izy sady miteny."}))[0])
ok("correction et état", c.post("/malgache/corriger", json={"mg": "somaro", "sens": "lèvres"}).json() == {"ok": True} and c.get("/malgache").json()["corrections"][0]["sens"] == "lèvres")
ok("correction vide refusée", c.post("/malgache/corriger", json={"mg": "", "sens": "x"}).status_code == 400)
ok("sans jeton : refusé", TestClient(p.app).get("/malgache").status_code == 401)
print("TOUT EST BON"); os._exit(0)
