"""Modèles du menu « Action & Combat Studio » : état affiché, téléchargement repris et vérifié, réponses de la passerelle.
Sans Docker ni Internet. Lancement : python passerelle/essais/test_action.py"""
import hashlib, http.server, os, sys, tempfile, threading
ICI = os.path.dirname(os.path.abspath(__file__))
os.environ.update(GPU_LOCAL_TOKEN="essai-" + "x" * 40, PASSERELLE_SIMULATION="1", PASSERELLE_DONNEES=tempfile.mkdtemp(prefix="passerelle-action-"))
sys.path.insert(0, os.path.dirname(ICI))
import action_modeles as m, action_telecharger as t
from fastapi.testclient import TestClient
import passerelle as p


def ok(nom, x, d=""):
    print("OK   " if x else "ECHEC", nom, "" if x else d)
    if not x: sys.exit(1)


nom = lambda k: f"{m.FICHIERS[k][0]}/{m.FICHIERS[k][1].rsplit('/', 1)[1]}"
t2v = next(x for x in m.MODELES if x["id"] == "t2v")["fichiers"]
tout = {nom(k): m.FICHIERS[k][2] for k in t2v}
e = {x["id"]: x for x in m.etat_modeles(tout | {nom("animate") + ".partiel": 5 * 10**9, "/hf/ltx-2.3": 1}, True)}
ok("complet : installé, plus en téléchargement", e["t2v"]["installe"] and not e["t2v"]["telecharge"])
ok("partiel : pas installé, progression réelle", not e["animate"]["installe"] and e["animate"]["telecharge"] and e["animate"]["recu_go"] == 12.0, e["animate"])
ok("autres moteurs seulement constatés", e["ltx"]["installe"] and not e["i2v"]["installe"] and not e["i2v"]["geres"])

d = os.urandom(9 << 20)
sha = hashlib.sha256(d).hexdigest()
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        g = self.headers.get("Range")
        k = int(g[6:-1]) if g and "tout" not in self.path else 0
        self.send_response(206 if k else 200); self.send_header("Content-Length", str(len(d) - k)); self.end_headers(); self.wfile.write(d[k:])
s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=s.serve_forever, daemon=True).start()
r = tempfile.mkdtemp()
os.makedirs(r + "/x")
for n in ("a", "tout"):
    with open(f"{r}/x/{n}.partiel", "wb") as f: f.write(d[: 5 << 20])
prendre = lambda n, h: t.prendre("x", f"http://127.0.0.1:{s.server_port}/{n}", len(d), h, r, 0)
ok("reprise au milieu", prendre("a", sha) == "OK a" and open(r + "/x/a", "rb").read() == d)
ok("site qui renvoie tout : repris du début", prendre("tout", sha) == "OK tout")
ok("déjà là : rien à faire", prendre("a", sha) == "DEJA a")
ok("empreinte fausse : refusé et effacé", prendre("b", "0").startswith("ECHEC") and os.listdir(r + "/x") == ["a", "tout"])

c = TestClient(p.app)
j = {"Authorization": "Bearer " + os.environ["GPU_LOCAL_TOKEN"]}
ok("sans jeton : refusé", c.get("/action").status_code in (401, 403) and c.post("/action/installer", json={}).status_code in (401, 403))
x = c.get("/action", headers=j).json()
ok("état : modèles, mémoire, disque", len(x["modeles"]) == 6 and x["disque"]["total_go"] > 0 and (os.name != "nt" or x["ram"]["total_go"] > 0), x)
ok("ordre inconnu : 404", c.post("/action/effacer", json={}, headers=j).status_code == 404)
