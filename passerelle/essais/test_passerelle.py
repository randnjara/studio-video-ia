"""Essai de bout en bout de la passerelle, sans Docker ni carte graphique.

La passerelle tourne en mode simulation (aucun conteneur lancé) ; hote_local.py tourne comme un vrai conteneur, mais
sur le PC, avec un faux handler (essais/faux_handler/handler.py) et un faux module runpod.
Lancement : python passerelle/essais/test_passerelle.py
"""

import os
import subprocess
import sys
import tempfile
import threading
import time

ICI = os.path.dirname(os.path.abspath(__file__))
PASSERELLE = os.path.dirname(ICI)
JETON = "essai-" + "x" * 40
PORT = int(os.environ.get("PORT_ESSAI", "8795"))
os.environ.update(
    GPU_LOCAL_TOKEN=JETON, PASSERELLE_PORT=str(PORT), PASSERELLE_SIMULATION="1",
    PASSERELLE_DONNEES=tempfile.mkdtemp(prefix="passerelle-essai-"), GARDER_CHAUD_S="2",
)
sys.path.insert(0, PASSERELLE)

import requests  # noqa: E402
import uvicorn  # noqa: E402

import passerelle  # noqa: E402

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


def attendre(serveur, id_, statuts, delai=20):
    fin = time.time() + delai
    while time.time() < fin:
        r = requests.get(f"{URL}/v2/{serveur}/status/{id_}", headers=H).json()
        if r["status"] in statuts:
            return r
        time.sleep(0.3)
    return r


verifier("jeton exigé", requests.get(f"{URL}/v2/local-voix/health").status_code == 401)
verifier("serveur inconnu refusé", requests.get(f"{URL}/v2/inconnu/health", headers=H).status_code == 404)

# Un hôte « voix » comme dans un conteneur, avec le faux handler
env = dict(os.environ, PASSERELLE_URL=URL, GROUPE="voix", HANDLER_DIR=os.path.join(ICI, "faux_handler"),
           PYTHONPATH=os.path.join(ICI, "faux_handler"))
hote = subprocess.Popen([sys.executable, "-u", os.path.join(PASSERELLE, "hote_local.py")], env=env)
try:
    r = requests.post(f"{URL}/v2/local-voix/run", headers=H, json={"input": {"texte": "salama", "duree": 1.5}, "policy": {"ttl": 60000}}).json()
    verifier("/run répond IN_QUEUE", r.get("status") == "IN_QUEUE" and r["id"].startswith("local-"), str(r))
    pendant = attendre("local-voix", r["id"], {"IN_PROGRESS"})
    time.sleep(0.8)
    pendant = requests.get(f"{URL}/v2/local-voix/status/{r['id']}", headers=H).json()
    verifier("progression visible pendant le calcul", (pendant.get("output") or {}).get("etape") == "calcul", str(pendant))
    fin = attendre("local-voix", r["id"], {"COMPLETED", "FAILED"})
    verifier("travail terminé (COMPLETED)", fin["status"] == "COMPLETED" and fin["output"].get("audio_path") == "essai/salama.wav", str(fin))
    verifier("executionTime et delayTime en ms", isinstance(fin.get("executionTime"), int) and isinstance(fin.get("delayTime"), int))

    # Échec métier : COMPLETED avec {"error"} dans output, comme RunPod
    r = requests.post(f"{URL}/v2/local-voix/run", headers=H, json={"input": {"echouer": True}}).json()
    fin = attendre("local-voix", r["id"], {"COMPLETED", "FAILED"})
    verifier("échec métier = COMPLETED + output.error", fin["status"] == "COMPLETED" and "error" in fin["output"], str(fin))

    # File, purge et annulation : un travail long occupe la carte, deux autres attendent
    long_ = requests.post(f"{URL}/v2/local-voix/run", headers=H, json={"input": {"duree": 30}}).json()["id"]
    attendre("local-voix", long_, {"IN_PROGRESS"})
    a = requests.post(f"{URL}/v2/local-voix/run", headers=H, json={"input": {"duree": 1}}).json()["id"]
    b = requests.post(f"{URL}/v2/local-voix/run", headers=H, json={"input": {"duree": 1}}).json()["id"]
    sante = requests.get(f"{URL}/v2/local-voix/health", headers=H).json()
    verifier("/health compte la file et le calcul", sante["jobs"] == {"inQueue": 2, "inProgress": 1}, str(sante))
    p = requests.post(f"{URL}/v2/local-voix/purge-queue", headers=H).json()
    verifier("/purge-queue retire les 2 travaux en file", p.get("removed") == 2, str(p))
    verifier("travail purgé = CANCELLED", requests.get(f"{URL}/v2/local-voix/status/{a}", headers=H).json()["status"] == "CANCELLED")
    c = requests.post(f"{URL}/v2/local-voix/cancel/{long_}", headers=H).json()
    verifier("/cancel du calcul en cours", c.get("status") == "CANCELLED")

    # Mode ajouté selon le serveur choisi (photo -> mode image)
    r = requests.post(f"{URL}/v2/local-photo/run", headers=H, json={"input": {}}).json()
    with passerelle.closing(passerelle.connexion()) as cx:
        entree = cx.execute("SELECT entree, groupe FROM travaux WHERE id=?", (r["id"],)).fetchone()
    verifier("local-photo ajoute mode=image, groupe worker", '"mode": "image"' in entree["entree"] and entree["groupe"] == "worker")
    requests.post(f"{URL}/v2/local-photo/cancel/{r['id']}", headers=H)
finally:
    hote.kill()

print()
print("TOUT EST BON" if not echecs else f"{len(echecs)} ECHEC(S) : {echecs}")
sys.exit(1 if echecs else 0)
