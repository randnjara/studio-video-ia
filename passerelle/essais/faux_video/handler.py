"""Faux handlers pour l'essai de la finition : « ltx » dépose une vidéo à upload_url ; « finition » la reprend
(fichier_url), la « transforme » et la dépose à l'adresse du studio (ou échoue si la vidéo contient ECHEC)."""
import os

import requests
from runpod import serverless

H = {"Authorization": f"Bearer {os.environ['GPU_LOCAL_TOKEN']}"}


def handler(job):
    e = job["input"]
    if os.environ["GROUPE"] == "finition":
        brut = requests.get(e["fichier_url"], headers=H, timeout=10).content
        serverless.progress_update(job, {"etape": "finition", "pct": 40})
        # Coup de pied raté imité : la vidéo calculée avec la première graine (contenu finissant par « -0 »)
        if e.get("daka") and brut.endswith(b"-0"):
            return {"ok": True, "daka_diso": True, "mesure": {"gauche": 9, "droite": 6, "images": 48}}
        if b"ECHEC" in brut:
            raise RuntimeError("finition cassée")
        r = requests.put(e["upload_url"], data=brut + b"+FINI", headers={"Content-Type": "video/mp4"}, timeout=10)
        return {"ok": r.ok, "finition": {"rife": True}} if r.ok else {"error": "dépôt"}
    if e.get("contenu", "").startswith("RESEAU"):
        # Coupure d'internet imitée : les deux premiers essais ne joignent pas le stockage
        marque = os.path.join(os.environ["PASSERELLE_DONNEES"], "essais-" + e["video_path"].replace("/", "_"))
        n = int(open(marque).read()) if os.path.exists(marque) else 0
        open(marque, "w").write(str(n + 1))
        if n < 2:
            return {"error": "ConnectionError : HTTPSConnectionPool(host='stockage', port=443): Max retries exceeded"}
    contenu = e.get("contenu", "VIDEO") + (f"-{e.get('seed', 0)}" if e.get("contenu", "").startswith("DAKA") else "")
    r = requests.put(e["upload_url"], data=contenu.encode(), headers={"Content-Type": "video/mp4", "x-upsert": "true"}, timeout=10)
    if not r.ok:
        return {"error": f"Envoi refusé ({r.status_code})"}
    return {"video_path": e["video_path"], "secondes": 1}
