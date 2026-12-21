"""Essai de la finition des vidéos (SeedVR2 + RIFE), sans Docker ni carte graphique.

Un faux moteur « ltx » dépose sa vidéo à la passerelle ; un faux serveur « finition » la reprend et la dépose dans un faux
stockage du studio. Vérifie : la vidéo reste « en cours » pendant la finition, la vidéo finie arrive au studio, et si la
finition casse, la vidéo d'origine arrive quand même.
Lancement : python passerelle/essais/test_finition.py
"""
import http.server
import os
import subprocess
import sys
import tempfile
import threading
import time

ICI = os.path.dirname(os.path.abspath(__file__))
PASSERELLE = os.path.dirname(ICI)
JETON = "essai-" + "x" * 40
PORT = int(os.environ.get("PORT_ESSAI", "8796"))
PORT_STUDIO = PORT + 1
os.environ.update(
    GPU_LOCAL_TOKEN=JETON, PASSERELLE_PORT=str(PORT), PASSERELLE_SIMULATION="1", GARDER_CHAUD_S="30", REPRISE_DELAI_S="1",
    PASSERELLE_DONNEES=tempfile.mkdtemp(prefix="passerelle-finition-"), PASSERELLE_URL_INTERNE=f"http://127.0.0.1:{PORT}",
)
sys.path.insert(0, PASSERELLE)

import requests  # noqa: E402
import uvicorn  # noqa: E402

import passerelle  # noqa: E402

DEPOTS = {}


class Stockage(http.server.BaseHTTPRequestHandler):
    def do_PUT(self):
        DEPOTS[self.path] = self.rfile.read(int(self.headers["Content-Length"]))
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"{}")

    def log_message(self, *a):
        pass


threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1", PORT_STUDIO), Stockage).serve_forever, daemon=True).start()
threading.Thread(target=passerelle.orchestrateur, daemon=True).start()
threading.Thread(target=lambda: uvicorn.run(passerelle.app, host="127.0.0.1", port=PORT, log_level="warning"), daemon=True).start()
time.sleep(1.5)

URL = f"http://127.0.0.1:{PORT}"
H = {"Authorization": f"Bearer {JETON}"}
echecs = []


def verifier(nom, condition, detail=""):
    print(("OK   " if condition else "ECHEC"), nom, detail)
    if not condition:
        echecs.append(nom)


def statut(id_):
    return requests.get(f"{URL}/v2/local-ltx/status/{id_}", headers=H).json()


def attendre(id_, statuts, delai=30):
    fin = time.time() + delai
    r = statut(id_)
    while time.time() < fin and r["status"] not in statuts:
        time.sleep(0.3)
        r = statut(id_)
    return r


hotes = []
for g in ("ltx", "finition"):
    env = dict(os.environ, PASSERELLE_URL=URL, GROUPE=g, HANDLER_DIR=os.path.join(ICI, "faux_video"),
               PYTHONPATH=os.path.join(ICI, "faux_handler"))
    hotes.append(subprocess.Popen([sys.executable, "-u", os.path.join(PASSERELLE, "hote_local.py")], env=env))
try:
    verifier("dépôt sans clé refusé", requests.put(f"{URL}/interne/video/local-x?cle=faux", data=b"x").status_code == 403)
    entree = {"video_path": "p/essais/a.mp4", "upload_url": f"http://127.0.0.1:{PORT_STUDIO}/depot/a", "contenu": "VIDEO-A"}
    r = requests.post(f"{URL}/v2/local-ltx/run", headers=H, json={"input": entree}).json()
    vu_finition = False
    fin = time.time() + 30
    while time.time() < fin:
        s = statut(r["id"])
        vu_finition |= s["status"] == "IN_PROGRESS" and (s.get("output") or {}).get("etape") == "finition"
        if s["status"] not in ("IN_QUEUE", "IN_PROGRESS"):
            break
        time.sleep(0.2)
    verifier("en cours (étape finition) pendant la finition", vu_finition)
    verifier("terminé avec la finition", s["status"] == "COMPLETED" and s["output"].get("video_path") == "p/essais/a.mp4"
             and s["output"].get("finition") == {"rife": True}, str(s))
    verifier("vidéo finie déposée au studio", DEPOTS.get("/depot/a") == b"VIDEO-A+FINI", str(DEPOTS))
    verifier("le moteur n'a jamais déposé au studio directement", list(DEPOTS) == ["/depot/a"])

    # Finition cassée : la vidéo d'origine arrive quand même
    entree = {"video_path": "p/essais/b.mp4", "upload_url": f"http://127.0.0.1:{PORT_STUDIO}/depot/b", "contenu": "ECHEC-B"}
    r = requests.post(f"{URL}/v2/local-ltx/run", headers=H, json={"input": entree}).json()
    s = attendre(r["id"], {"COMPLETED", "FAILED", "TIMED_OUT"})
    verifier("finition cassée : vidéo d'origine déposée", DEPOTS.get("/depot/b") == b"ECHEC-B", str(DEPOTS.get("/depot/b")))
    verifier("finition cassée : terminé avec repli", s["status"] == "COMPLETED" and "repli" in (s["output"].get("finition") or {}), str(s))

    # Coupure d'internet : le travail repart seul, puis la vidéo arrive (finition comprise)
    entree = {"video_path": "p/essais/r.mp4", "upload_url": f"http://127.0.0.1:{PORT_STUDIO}/depot/r", "contenu": "RESEAU-R"}
    r = requests.post(f"{URL}/v2/local-ltx/run", headers=H, json={"input": entree}).json()
    s = attendre(r["id"], {"COMPLETED", "FAILED"}, delai=40)
    verifier("coupure réseau : reprise automatique puis vidéo livrée", s["status"] == "COMPLETED" and DEPOTS.get("/depot/r") == b"RESEAU-R+FINI"
             and not s["output"].get("error"), str(s))
    verifier("erreur de calcul (pas réseau) : pas de reprise", not passerelle.erreur_reseau("CUDA out of memory"))

    # Coup de pied raté (les deux lèvent la jambe) : refait une fois avec une autre graine, puis fini normalement
    p_daka = ("The man on the left, in black long trousers, lifts his right knee high and drives his sole into the belly of the man "
              "on the right, in black shorts, a fast push kick. The man on the right steps back. Live sound: smack.")
    verifier("tireur : celui qui frappe du pied", passerelle.tireur_unique(p_daka) == "left")
    verifier("tireur : balayage, rien", passerelle.tireur_unique("The man on the right sweeps the leg of the man on the left, who falls.") is None)
    verifier("tireur : les deux frappent, rien", passerelle.tireur_unique(
        "The man on the left kicks the man on the right. The man on the right kicks the thigh of the man on the left.") is None)
    verifier("tireur : coup de poing, rien", passerelle.tireur_unique("The man on the left punches the man on the right on the jaw.") is None)
    entree = {"video_path": "p/essais/d.mp4", "upload_url": f"http://127.0.0.1:{PORT_STUDIO}/depot/d", "contenu": "DAKA-D",
              "prompt": p_daka, "seed": 0}
    r = requests.post(f"{URL}/v2/local-ltx/run", headers=H, json={"input": entree}).json()
    s = attendre(r["id"], {"COMPLETED", "FAILED"}, delai=40)
    verifier("coup de pied raté : refait avec une autre graine puis livré", s["status"] == "COMPLETED"
             and DEPOTS.get("/depot/d") == f"DAKA-D-{passerelle.DAKA_GRAINE}+FINI".encode(), f"{s} {DEPOTS.get('/depot/d')}")
    entree = {"video_path": "p/essais/e.mp4", "upload_url": f"http://127.0.0.1:{PORT_STUDIO}/depot/e", "contenu": "DAKA-E",
              "prompt": "The man on the left punches the man on the right on the jaw.", "seed": 0}
    r = requests.post(f"{URL}/v2/local-ltx/run", headers=H, json={"input": entree}).json()
    s = attendre(r["id"], {"COMPLETED", "FAILED"}, delai=30)
    verifier("sans coup de pied : pas de vérification, graine gardée", DEPOTS.get("/depot/e") == b"DAKA-E-0+FINI", str(DEPOTS.get("/depot/e")))

    # Finition coupée (réglage actif=false) : le moteur dépose directement au studio, comme avant
    with open(passerelle.FICHIER_FINITION, "w", encoding="utf-8") as f:
        f.write('{"actif": false}')
    entree = {"video_path": "p/essais/c.mp4", "upload_url": f"http://127.0.0.1:{PORT_STUDIO}/depot/c", "contenu": "VIDEO-C"}
    r = requests.post(f"{URL}/v2/local-ltx/run", headers=H, json={"input": entree}).json()
    s = attendre(r["id"], {"COMPLETED", "FAILED"})
    verifier("finition coupée : dépôt direct, sans finition", DEPOTS.get("/depot/c") == b"VIDEO-C" and "finition" not in s["output"], str(s))
    verifier("vidéos brutes effacées", os.listdir(passerelle.DOSSIER_VIDEOS) == [], str(os.listdir(passerelle.DOSSIER_VIDEOS)))

    # « Annuler » pendant la finition : la finition en cours s'arrête aussi, la carte est rendue
    with passerelle.closing(passerelle.connexion()) as c, c:
        for id_, serveur, groupe, st, e in (("x-src", "local-ltx", "ltx", "FINITION", '{"_travail_finition": "x-fin"}'),
                                            ("x-fin", "local-finition", "finition", "IN_PROGRESS", '{"source": "x-src"}')):
            c.execute("INSERT INTO travaux (id, serveur, groupe, statut, entree, police, cree_ms, debut_ms) VALUES (?,?,?,?,?,'{}',?,?)",
                      (id_, serveur, groupe, st, e, passerelle.maintenant_ms(), passerelle.maintenant_ms()))
    requests.post(f"{URL}/v2/local-ltx/cancel/x-src", headers=H)
    with passerelle.closing(passerelle.connexion()) as c:
        etats = [c.execute("SELECT statut FROM travaux WHERE id=?", (i,)).fetchone()[0] for i in ("x-src", "x-fin")]
    verifier("annuler pendant la finition : tout s'arrête", etats == ["CANCELLED", "CANCELLED"], str(etats))
finally:
    for h in hotes:
        h.kill()

print()
print("TOUT EST BON" if not echecs else f"{len(echecs)} ECHEC(S) : {echecs}")
sys.exit(1 if echecs else 0)
