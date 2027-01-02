"""Contrôle d'un clip fini, avant qu'il soit montré : ce qui se mesure (image noire, clip arrêté, coupe au milieu) et une planche de
six images que l'IA du PC regarde ensuite (src/lib/controle-types.ts). Aucun modèle à charger."""

import os
import tempfile

import numpy as np

VUES = 6
COTE = 160  # petite taille des mesures


def lire(chemin):
    """Toutes les images en petit et en gris, et les six vues en grand (RVB), la première et la dernière comprises."""
    import cv2

    v = cv2.VideoCapture(chemin)
    total = int(v.get(cv2.CAP_PROP_FRAME_COUNT))
    voulues = {round(k * max(0, total - 2) / (VUES - 1)) for k in range(VUES)}
    petites, vues, k = [], [], 0
    while True:
        bon, im = v.read()
        if not bon:
            break
        h, l = im.shape[:2]
        e = COTE / max(h, l)
        petites.append(cv2.cvtColor(cv2.resize(im, (round(l * e), round(h * e)), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY).astype(np.float32))
        if k in voulues:
            vues.append(im[..., ::-1].copy())
        k += 1
    v.release()
    if not petites or not vues:
        raise RuntimeError("La vidéo ne peut pas être lue.")
    return petites, vues


def mesurer(petites):
    """noir : part d'images sans rien à voir ; fige : plus longue part sans mouvement ; coupe : plus grand saut d'une image à la
    suivante, comparé au mouvement habituel du clip."""
    noir = float(np.mean([im.mean() < 10 and im.std() < 6 for im in petites]))
    if len(petites) < 3:
        return {"noir": noir, "fige": 0.0, "coupe": 0.0, "mouvement": 0.0}
    ecarts = np.array([np.abs(a - b).mean() for a, b in zip(petites, petites[1:])])
    suite = long = 0
    for x in ecarts:
        suite = suite + 1 if x < 0.06 else 0
        long = max(long, suite)
    pic = int(ecarts.argmax())
    autour = np.delete(ecarts, pic)
    # Un saut vrai change aussi la scène : l'image d'avant et celle d'après ne se ressemblent plus
    a, b = petites[pic].ravel() - petites[pic].mean(), petites[pic + 1].ravel() - petites[pic + 1].mean()
    ressemble = float((a * b).sum() / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-6))
    coupe = float(ecarts[pic] / (np.percentile(autour, 90) + 0.5)) if ressemble < 0.6 else 0.0
    return {"noir": round(noir, 3), "fige": round(long / len(ecarts), 3), "coupe": round(coupe, 2), "mouvement": round(float(np.median(ecarts)), 3)}


def planche(vues, large=1680):
    """Les vues côte à côte, numérotées, dans l'ordre du temps."""
    from PIL import Image, ImageDraw, ImageFont

    h, l = vues[0].shape[:2]
    colonnes = 3 if l >= h else len(vues)
    w = large // colonnes
    t = round(h * w / l)
    lignes = -(-len(vues) // colonnes)
    fond = Image.new("RGB", (w * colonnes, (t + 30) * lignes), "white")
    plume, lettre = ImageDraw.Draw(fond), ImageFont.load_default(size=24)
    for k, im in enumerate(vues):
        x, y = k % colonnes * w, k // colonnes * (t + 30)
        plume.text((x + 8, y + 1), f"{k + 1}", fill="black", font=lettre)
        fond.paste(Image.fromarray(im).resize((w - 4, t), Image.LANCZOS), (x, y + 30))
    return fond


def travail(entree):
    import requests

    for champ in ("video_url", "upload_url", "planche_path"):
        if not entree.get(champ):
            return {"error": f"Champ manquant : {champ}"}
    with tempfile.TemporaryDirectory() as dossier:
        chemin, image = os.path.join(dossier, "clip.mp4"), os.path.join(dossier, "planche.jpg")
        r = requests.get(entree["video_url"], timeout=300)
        r.raise_for_status()
        with open(chemin, "wb") as f:
            f.write(r.content)
        petites, vues = lire(chemin)
        planche(vues).save(image, quality=90)
        with open(image, "rb") as f:
            e = requests.put(entree["upload_url"], data=f, headers={"Content-Type": "image/jpeg", "x-upsert": "true"}, timeout=120)
    if not e.ok:
        return {"error": f"Envoi de la planche refusé ({e.status_code})."}
    return {"planche_path": entree["planche_path"], "mesures": mesurer(petites)}
