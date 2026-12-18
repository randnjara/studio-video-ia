"""Essai de la reprise après une coupure, sans Docker ni carte : la passerelle est tuée net en plein calcul (comme une
coupure de courant) puis relancée sur les mêmes données. Lancement : python passerelle/essais/test_reprise.py
"""
import base64
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import time

import requests

PORT, JETON, DONNEES = 8812, "essai-" + "x" * 40, tempfile.mkdtemp(prefix="passerelle-reprise-")
ICI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV = os.environ | {"GPU_LOCAL_TOKEN": JETON, "PASSERELLE_PORT": str(PORT), "PASSERELLE_SIMULATION": "1", "PASSERELLE_DONNEES": DONNEES,
                    "PASSERELLE_URL_INTERNE": f"http://127.0.0.1:{PORT}", "STUDIO_URL": "aucun", "REPRISE_DELAI_S": "0"}
URL, H = f"http://127.0.0.1:{PORT}", {"Authorization": f"Bearer {JETON}"}


def demarrer():
    p = subprocess.Popen([sys.executable, os.path.join(ICI, "passerelle.py")], env=ENV, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(60):
        try:
            if requests.get(f"{URL}/sante", timeout=1).ok:
                return p
        except requests.RequestException:
            time.sleep(0.3)
    raise SystemExit("passerelle non démarrée")


def base(sql, *v):
    c = sqlite3.connect(os.path.join(DONNEES, "travaux.sqlite"), timeout=20)
    c.row_factory = sqlite3.Row
    r = c.execute(sql, v).fetchall()
    c.commit()
    c.close()
    return r


def lien(dans_s):
    corps = base64.urlsafe_b64encode(json.dumps({"exp": time.time() + dans_s}).encode()).decode().rstrip("=")
    return f"https://supabase.ampandrana-ai.app/storage/v1/x?token=a.{corps}.b"


def lancer(**entree):
    return requests.post(f"{URL}/v2/local-ltx/run", headers=H, json={"input": entree, "policy": {"ttl": 3600_000}}).json()["id"]


def prendre(s=10):
    fin = time.time() + s
    while time.time() < fin:
        r = requests.get(f"{URL}/interne/travail?groupe=ltx", headers=H)
        if r.status_code == 200:
            return r.json()["id"]
        time.sleep(0.2)


def etat(id_):
    return requests.get(f"{URL}/v2/local-ltx/status/{id_}", headers=H).json()


def vrai(x, quoi):
    print("OK   " if x else "RATE ", quoi, flush=True)
    if not x:
        p.kill()
        raise SystemExit(1)


p = demarrer()
a, b = lancer(prompt="a", upload_url=lien(7200), image_url=lien(86400)), lancer(prompt="b")
for tour in range(3):
    vrai(prendre() == a, f"le travail a est pris (tour {tour + 1})")
    p.kill()  # coupure nette
    p.wait()
    base("UPDATE travaux SET cree_ms = cree_ms - 36000000")  # 10 h de plus sans courant, au-delà du ttl
    p = demarrer()
    vrai(etat(a)["status"] == "IN_QUEUE" and etat(b)["status"] == "IN_QUEUE", "après la coupure : tout est encore en file")
vrai(prendre() == a, "le travail coupé repasse en premier")
requests.post(f"{URL}/interne/resultat/{a}", headers=H, json={"output": {"error": "ConnectionError : Max retries exceeded"}})
essais = base("SELECT essais FROM travaux WHERE id=?", a)[0]["essais"]
vrai(etat(a)["status"] == "IN_QUEUE" and essais == 3, "internet coupé : repris sans user les essais")
vrai(prendre() == a, "repris")
requests.post(f"{URL}/interne/resultat/{a}", headers=H, json={"output": {"ok": True}})
vrai(etat(a)["status"] == "COMPLETED" and prendre() == b, "a fini, puis b")
requests.post(f"{URL}/interne/resultat/{b}", headers=H, json={"output": {"ok": True}})
vrai(etat(a)["status"] == "COMPLETED", "un travail fini reste fini")
c = lancer(prompt="c", upload_url=lien(-10))
vrai(prendre(4) is None and "Liens expirés" in etat(c).get("error", ""), "liens morts : renvoyé au studio, pas calculé pour rien")
film = os.path.join(DONNEES, "films-en-cours")
with open(os.path.join(film, "essai.json"), "w") as f:
    json.dump({"cle": "essai", "videos": []}, f)
p.kill()
p.wait()
p = demarrer()
time.sleep(3)
vrai(not os.listdir(film), "film coupé : repris au démarrage")
p.kill()

os.environ.update(ENV, PASSERELLE_DONNEES=tempfile.mkdtemp())
sys.path.insert(0, ICI)
import passerelle  # noqa: E402

u = "https://supabase.ampandrana-ai.app/storage/v1/o?token=1"
r = passerelle.par_stockage_local({"x": u, "l": [u, "http://autre/a"], "r": [{"reference_url": u}], "n": 3}, "http://pc")
vrai(r == {"x": "http://pc/storage/v1/o?token=1", "l": ["http://pc/storage/v1/o?token=1", "http://autre/a"],
           "r": [{"reference_url": "http://pc/storage/v1/o?token=1"}], "n": 3}, "liens du stockage passés en local")
print("TOUT EST BON")
