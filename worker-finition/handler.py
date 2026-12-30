"""Serveur « finition » de la passerelle locale : chaque vidéo finie d'un moteur (LTX, Wan, VACE, LongCat, lip-sync)
passe ici avant d'être rangée dans le studio. SeedVR2 la rend plus nette, RIFE la rend plus fluide (finition.py).

Entrée : source (travail d'origine), fichier_url (vidéo brute gardée par la passerelle), upload_url (adresse de dépôt du
studio), hauteur, seedvr, rife. Si la finition échoue, la vidéo d'origine est déposée telle quelle : rien n'est perdu.
"""
import os
import tempfile
import traceback

import requests
import runpod

import finition

try:
    import daka
except Exception:  # module absent de l'image : la finition marche comme avant
    daka = None

ENTETES = {"Authorization": f"Bearer {os.environ.get('GPU_LOCAL_TOKEN', '')}"}


def deposer(url, chemin):
    with open(chemin, "rb") as f:
        r = requests.put(url, data=f, headers={"Content-Type": "video/mp4", "x-upsert": "true"}, timeout=600)
    if not r.ok:
        raise RuntimeError(f"Envoi de la vidéo refusé ({r.status_code}) : {r.text[:200]}")


def handler(job):
    e = job["input"]
    avec_seedvr = bool(e.get("seedvr", True)) and finition.seedvr_pret()
    parts = {"nettete": (0, 80), "fluidite": (80, 97), "son": (97, 99)} if avec_seedvr else {"nettete": (0, 0), "fluidite": (0, 95), "son": (95, 99)}

    def avancer(nom, pct):
        a, b = parts.get(nom, (0, 99))
        runpod.serverless.progress_update(job, {"etape": "finition", "pct": round(a + (b - a) * max(0, min(100, pct)) / 100, 1), "message": "Finition : netteté et fluidité" if avec_seedvr else "Finition : fluidité"})

    finition.AVANCEMENT[0] = avancer
    with tempfile.TemporaryDirectory() as tmp:
        brut, fini = os.path.join(tmp, "brut.mp4"), os.path.join(tmp, "fini.mp4")
        with requests.get(e["fichier_url"], headers=ENTETES, stream=True, timeout=120) as r:
            r.raise_for_status()
            with open(brut, "wb") as f:
                for morceau in r.iter_content(1 << 20):
                    f.write(morceau)
        # Coup de pied : celui qui reçoit ne doit pas lever la jambe (daka.py). Raté : la passerelle refait la vidéo
        if e.get("daka") and daka and daka.disponible():
            try:
                mesure = daka.mesurer(brut)
                print(f"Coup de pied ({e['daka']}) : {mesure}", flush=True)
                if daka.rate(mesure, e["daka"]):
                    return {"ok": True, "daka_diso": True, "mesure": mesure}
            except Exception:
                traceback.print_exc()
        avancer("nettete", 0)
        try:
            info = finition.finir(brut, fini, int(e.get("hauteur") or 1080), avec_seedvr, bool(e.get("rife", True)), bool(e.get("agrandir", not avec_seedvr)))  # sans SeedVR2, les petites vidéos (Wan 720p) montent quand même à 1080p
        except Exception as x:
            traceback.print_exc()
            try:
                finition.secours(brut, fini)
                deposer(e["upload_url"], fini)
            except Exception:
                traceback.print_exc()
                deposer(e["upload_url"], brut)
            return {"ok": True, "repli": f"{type(x).__name__} : {str(x)[:300]}"}
        try:
            deposer(e["upload_url"], fini)
        except Exception as x:
            deposer(e["upload_url"], brut)
            return {"ok": True, "repli": f"dépôt de la vidéo finie : {str(x)[:300]}"}
        return {"ok": True, "finition": info}
