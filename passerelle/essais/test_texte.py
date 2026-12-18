"""Essai du partage de la carte entre l'IA texte et les vidéos, sans Docker, sans LM Studio ni carte graphique.
Vérifie : une demande attend la fin de la vidéo en cours, passe avant la suivante, et n'est pas coupée par elle.
Lancement : python passerelle/essais/test_texte.py
"""
import os
import sys
import tempfile
import threading
import time

PORT = 8798
JETON = "essai-" + "x" * 40
os.environ.update(GPU_LOCAL_TOKEN=JETON, PASSERELLE_PORT=str(PORT), PASSERELLE_SIMULATION="1", TEXTE_ATTENTE_S="15",
                  PASSERELLE_DONNEES=tempfile.mkdtemp(prefix="passerelle-texte-"), PASSERELLE_URL_INTERNE=f"http://127.0.0.1:{PORT}")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import requests  # noqa: E402
import uvicorn  # noqa: E402

import passerelle  # noqa: E402

URL, H = f"http://127.0.0.1:{PORT}", {"Authorization": f"Bearer {JETON}"}
ecrits = []


async def faux_texte(corps):
    import asyncio
    ecrits.append(("debut", time.time()))
    await asyncio.sleep(5)
    ecrits.append(("fin", time.time()))
    return {"texte": "ok"}


passerelle.ecrire_texte = faux_texte
passerelle.STUDIO_URL = "aucun"
threading.Thread(target=passerelle.orchestrateur, daemon=True).start()
threading.Thread(target=lambda: uvicorn.run(passerelle.app, host="127.0.0.1", port=PORT, log_level="error"), daemon=True).start()
time.sleep(2)


def prendre(jusqua):
    while time.time() < jusqua:
        r = requests.get(f"{URL}/interne/travail?groupe=ltx", headers=H)
        if r.status_code == 200:
            return r.json()["id"]
        time.sleep(0.3)


ids = [requests.post(f"{URL}/v2/local-ltx/run", headers=H, json={"input": {"prompt": str(i)}}).json()["id"] for i in range(2)]
assert prendre(time.time() + 10) == ids[0], "première vidéo"
rep = {}
t = threading.Thread(target=lambda: rep.update(requests.post(f"{URL}/texte", headers=H, json={"attendre": True}).json()))
t.start()
time.sleep(3)
assert not ecrits, "le texte attend la fin de la vidéo"
fin_video = time.time()
requests.post(f"{URL}/interne/resultat/{ids[0]}", headers=H, json={"output": {"ok": True}})
deuxieme = prendre(time.time() + 60)
prise = time.time()
t.join()
assert deuxieme == ids[1] and rep == {"texte": "ok"}, (deuxieme, rep)
assert ecrits[0][1] >= fin_video and prise >= ecrits[1][1], "la vidéo suivante part après le texte"
print("texte et vidéos : OK")
