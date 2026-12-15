"""Serveur vidéo « LTX-2.3 » du studio (Lightricks, poids sous LTX-2 Community License, code Apache-2.0).

Moteur ajouté à côté de Wan, pour l'action : il fait la vidéo à 24 images/s d'un coup (pas d'images inventées entre deux,
donc pas de jambe transparente pendant un coup de pied) et crée aussi le son (coups, pas, souffle, décor).

Même travail que le serveur vidéo Wan (worker/handler.py) : image_url, prompt, duration, format, resolution, seed,
upload_url + video_path, last_frame_upload_url + last_frame_path. Même réponse : video_path, secondes, taille,
last_frame_path.

La génération passe par la commande officielle « python3 -m ltx_pipelines.distilled » (2 passes : 8 étapes à mi-taille,
agrandissement ×2, 3 étapes), lancée une fois par vidéo : le pipeline recharge ses modèles à chaque appel de toute façon.
Poids dans le volume des modèles : /hf/ltx-2.3 (modèle distillé 22B, encodeur de texte Gemma 3 12B, agrandisseur ×2).
"""

import os
import subprocess
import tempfile
import time
import traceback
from io import BytesIO

import av
import requests
from PIL import Image, ImageOps

from progression import commencer, signaler

POIDS = os.environ.get("LTX_POIDS", "/hf/ltx-2.3")
MODELE = f"{POIDS}/ltx-2.3-22b-distilled-1.1.safetensors"
GEMMA = f"{POIDS}/gemma-3-12b-it"
AGRANDISSEUR = f"{POIDS}/ltx-2.3-spatial-upscaler-x2-1.1.safetensors"
IMAGES_PAR_SECONDE = 24
# Tailles multiples de 64 (la première passe travaille à mi-taille, en blocs de 32)
TAILLES = {
    "720p": {"16:9": (1280, 704), "9:16": (704, 1280), "1:1": (960, 960)},
    "480p": {"16:9": (832, 448), "9:16": (448, 832), "1:1": (640, 640)},
}
# Étapes affichées dans la frise du studio, repérées dans le journal du pipeline
ETAPES = [
    ("Building text encoder", 5, "lecture du texte (Gemma)"),
    ("Prompt encoding complete", 15, "texte compris"),
    ("Running denoising loop (8 steps", 25, "première passe (mouvement et son)"),
    ("spatial upsampler", 60, "agrandissement ×2"),
    ("Running denoising loop (3 steps", 70, "seconde passe (détails)"),
    ("Building video decoder", 85, "décodage de la vidéo"),
    ("audio decoder", 92, "décodage du son"),
    ("Video saved", 98, "vidéo prête"),
]


def nombre_images(duree):
    """Durée en secondes → nombre d'images de la forme 8k+1 (exigé par LTX)."""
    try:
        d = float(duree)
    except (TypeError, ValueError):
        d = 5.0
    d = max(1.0, min(10.0, d))
    return 8 * max(1, round(d * IMAGES_PAR_SECONDE / 8)) + 1


def telecharger_image(url):
    reponse = requests.get(url, timeout=60)
    reponse.raise_for_status()
    return ImageOps.exif_transpose(Image.open(BytesIO(reponse.content))).convert("RGB")


def derniere_image(chemin):
    with av.open(chemin) as c:
        derniere = None
        for image in c.decode(video=0):
            derniere = image
        return derniere.to_image() if derniere is not None else None


def generer(entree):
    for champ in ("image_url", "prompt", "upload_url", "video_path"):
        if not entree.get(champ):
            return {"error": f"Champ manquant : {champ}"}
    debut = time.time()
    tailles = TAILLES.get(entree.get("resolution"), TAILLES["720p"])
    largeur, hauteur = tailles.get(entree.get("format"), tailles["16:9"])
    n = nombre_images(entree.get("duration", 5))
    signaler("demarrage", None, f"LTX-2.3 : {n} images {largeur}x{hauteur}", forcer=True)
    with tempfile.TemporaryDirectory() as dossier:
        depart = os.path.join(dossier, "depart.jpg")
        ImageOps.fit(telecharger_image(entree["image_url"]), (largeur, hauteur), Image.LANCZOS).save(depart, quality=95)
        sortie = os.path.join(dossier, "clip.mp4")
        commande = [
            "python3", "-m", "ltx_pipelines.distilled",
            "--distilled-checkpoint-path", MODELE,
            "--gemma-root", GEMMA,
            "--spatial-upsampler-path", AGRANDISSEUR,
            "--quantization", "fp8-cast",
            "--image", depart, "0", "1.0",
            "--height", str(hauteur), "--width", str(largeur),
            "--num-frames", str(n), "--frame-rate", str(IMAGES_PAR_SECONDE),
            "--seed", str(int(entree.get("seed", 0)) % 2**31),
            "--prompt", str(entree["prompt"])[:4000],
            "--output-path", sortie,
        ]
        journal = []
        with subprocess.Popen(commande, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace") as p:
            for ligne in p.stdout:
                ligne = ligne.rstrip()
                if "it/s" in ligne or "s/it" in ligne:
                    continue
                print(ligne, flush=True)
                journal = (journal + [ligne])[-30:]
                for repere, pct, message in ETAPES:
                    if repere in ligne:
                        signaler("calcul", pct, message, forcer=True)
        if p.returncode != 0 or not os.path.isfile(sortie):
            fin = " | ".join(l for l in journal if l.strip())[-400:]
            if "OutOfMemory" in fin or "out of memory" in fin:
                return {"error": "Carte graphique pleine pendant la vidéo LTX : réessayez plus court ou en 480p."}
            return {"error": f"LTX-2.3 a échoué (code {p.returncode}) : {fin}"}
        signaler("envoi", None, "dépôt de la vidéo (avec son)", forcer=True)
        with open(sortie, "rb") as f:
            envoi = requests.put(entree["upload_url"], data=f, headers={"Content-Type": "video/mp4", "x-upsert": "true"}, timeout=300)
        if not envoi.ok:
            return {"error": f"Envoi de la vidéo refusé ({envoi.status_code}) : {envoi.text[:200]}"}
        resultat = {"video_path": entree["video_path"], "secondes": round(time.time() - debut, 1), "taille": f"{largeur}x{hauteur}"}
        if entree.get("last_frame_upload_url") and entree.get("last_frame_path"):
            image = derniere_image(sortie)
            if image is not None:
                tampon = BytesIO()
                image.save(tampon, format="JPEG", quality=95)
                envoi = requests.put(
                    entree["last_frame_upload_url"], data=tampon.getvalue(),
                    headers={"Content-Type": "image/jpeg", "x-upsert": "true"}, timeout=120,
                )
                if envoi.ok:
                    resultat["last_frame_path"] = entree["last_frame_path"]
                else:
                    print(f"Dernière image refusée ({envoi.status_code}) : {envoi.text[:200]}")
    return resultat


def handler(job):
    try:
        commencer(job)
        entree = job["input"]
        if entree.get("mode", "video") != "video":
            return {"error": f"Métier inconnu pour LTX : {entree.get('mode')}"}
        return generer(entree)
    except Exception as e:
        traceback.print_exc()
        return {"error": f"{type(e).__name__} : {e}"[:500]}


if __name__ == "__main__":
    import runpod

    runpod.serverless.start({"handler": handler})
