"""Faux handler pour l'essai de la passerelle : imite worker-voix (progression, puis chemin du fichier)."""

import time

from runpod import serverless


def handler(job):
    entree = job["input"]
    if entree.get("echouer"):
        return {"error": "Le texte est vide."}
    serverless.progress_update(job, {"etape": "calcul", "pct": 50, "message": "essai"})
    time.sleep(float(entree.get("duree", 1)))
    return {"audio_path": f"essai/{entree.get('texte', 'x')}.wav", "duree": 1.0}
