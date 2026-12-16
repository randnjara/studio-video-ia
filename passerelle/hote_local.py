"""Hôte local d'un worker du studio : remplace la boucle RunPod Serverless dans le conteneur.

Monté en lecture seule dans le conteneur (/hote) et lancé à la place de « python3 handler.py » :
- importe handler.py de l'image (l'import ne lance rien),
- remplace runpod.serverless.progress_update pour envoyer la progression à la passerelle,
- demande les travaux à la passerelle en boucle, appelle handler(job) et renvoie le résultat.

Variables : PASSERELLE_URL, GPU_LOCAL_TOKEN, GROUPE (worker | lipsync | voix), HANDLER_DIR (défaut /app).
Aucune bibliothèque en plus : seulement requests, déjà présent dans les images du studio.
"""

import os
import sys
import time
import traceback

import requests

URL = os.environ["PASSERELLE_URL"].rstrip("/")
GROUPE = os.environ["GROUPE"]
ENTETES = {"Authorization": f"Bearer {os.environ['GPU_LOCAL_TOKEN']}"}
DOSSIER = os.environ.get("HANDLER_DIR", "/app")


def envoyer(chemin, corps, essais=5):
    """POST vers la passerelle, réessayé quelques fois : un résultat ne doit pas se perdre pour une coupure brève."""
    for i in range(essais):
        try:
            r = requests.post(f"{URL}{chemin}", json=corps, headers=ENTETES, timeout=30)
            if r.ok:
                return r.json()
        except requests.RequestException as e:
            print(f"Passerelle injoignable ({e}), nouvel essai", flush=True)
        time.sleep(2 * (i + 1))
    return None


# La progression du handler part vers la passerelle au lieu de RunPod
import runpod  # noqa: E402  (présent dans les images ; seul progress_update est utilisé)


def progression_locale(job, nouvelle):
    envoyer(f"/interne/progression/{job['id']}", nouvelle, essais=1)


runpod.serverless.progress_update = progression_locale

sys.path.insert(0, DOSSIER)
os.chdir(DOSSIER)
debut = time.time()
import handler  # noqa: E402

print(f"Hôte local prêt (groupe {GROUPE}, handler chargé en {time.time() - debut:.0f} s)", flush=True)

def pic_vram():
    """Pic de mémoire de la carte pris par ce conteneur (Go, + contexte CUDA) : la passerelle s'en sert pour savoir
    quels moteurs tiennent ensemble sur la carte."""
    torch = sys.modules.get("torch")
    try:
        if torch is not None and torch.cuda.is_available() and torch.cuda.max_memory_reserved() > 0:
            return round(torch.cuda.max_memory_reserved() / 1e9 + 1.5, 1)
    except Exception:
        pass
    return None


while True:
    try:
        r = requests.get(f"{URL}/interne/travail", params={"groupe": GROUPE}, headers=ENTETES, timeout=30)
    except requests.RequestException as e:
        print(f"Passerelle injoignable ({e})", flush=True)
        time.sleep(5)
        continue
    if r.status_code != 200:
        time.sleep(1)
        continue
    job = r.json()
    print(f"Travail {job['id']}", flush=True)
    debut = time.time()
    try:
        sortie = handler.handler(job)
        envoyer(f"/interne/resultat/{job['id']}", {"output": sortie, "vram_go": pic_vram()})
    except Exception as e:  # le handler attrape déjà ses erreurs ; ceci couvre le reste
        traceback.print_exc()
        envoyer(f"/interne/resultat/{job['id']}", {"erreur_hote": f"{type(e).__name__} : {e}"[:2000]})
    print(f"Travail {job['id']} fini en {time.time() - debut:.0f} s", flush=True)
