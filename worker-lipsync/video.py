"""Outils sans carte graphique du serveur lip-sync : nombre d'images, écriture du MP4 muet, dernière image.

Le modèle travaille à 25 images/s. La vidéo rendue au studio a exactement autant d'images que la voix en demande
(durée × 25, arrondi) : au montage, la bouche tombe juste sur la voix posée sur sa propre piste.
"""

import subprocess

IMAGES_PAR_SECONDE = 25
# InfiniteTalk travaille par fenêtres de 81 images et refuse une voix plus courte que cela : on la complète par du silence,
# puis la vidéo est recoupée à la vraie durée
FENETRE = 81


def nombre_images(duree_s):
    """Images de la vidéo pour une voix de cette durée (au moins 1)."""
    return max(1, round(float(duree_s) * IMAGES_PAR_SECONDE))


def images_max(nombre):
    """Longueur demandée au modèle (max_frames_num). Une voix qui tient dans une fenêtre (≤ 81 images) se fait en UNE
    fenêtre : avec 81 + 8, InfiniteTalk calculait une deuxième fenêtre entière, jetée ensuite (le double de temps)."""
    return FENETRE if nombre <= FENETRE else nombre + 8


def fenetres(nombre, mouvement=9):
    """Fenêtres de 81 images que le modèle va calculer (suivi de la progression)."""
    if nombre <= FENETRE:
        return 1
    return 1 + -(-(images_max(nombre) - FENETRE) // (FENETRE - mouvement))


def echantillons_minimum(frequence=16000):
    """Longueur minimale de la voix donnée au modèle (un peu plus d'une fenêtre)."""
    return int((FENETRE + 4) / IMAGES_PAR_SECONDE * frequence)


def ecrire_mp4_muet(images, nombre, largeur, hauteur, chemin, qualite=18):
    """Écrit exactement « nombre » images (tableaux uint8 H×W×3) en MP4 H.264 SANS piste audio (-an), à 25 images/s.
    S'il manque des images, la dernière est répétée ; celles en trop sont ignorées. Renvoie la dernière image écrite."""
    process = subprocess.Popen(
        [
            "ffmpeg", "-v", "error", "-y",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{largeur}x{hauteur}", "-r", str(IMAGES_PAR_SECONDE), "-i", "-",
            "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", str(qualite), "-preset", "medium",
            "-r", str(IMAGES_PAR_SECONDE), "-movflags", "+faststart", chemin,
        ],
        stdin=subprocess.PIPE,
    )
    ecrites = 0
    derniere = None
    try:
        for image in images:
            if ecrites >= nombre:
                break
            process.stdin.write(image.tobytes())
            derniere = image
            ecrites += 1
        if derniere is None:
            raise ValueError("Aucune image générée.")
        while ecrites < nombre:
            process.stdin.write(derniere.tobytes())
            ecrites += 1
    finally:
        process.stdin.close()
        if process.wait() != 0:
            raise RuntimeError("ffmpeg n'a pas pu écrire la vidéo.")
    return derniere


def source_a_25(entree, sortie):
    """Clip source (« Visage fidèle », souvent à 16 images/s) remis à 25 images/s, sans son : InfiniteTalk lit la
    référence de chaque fenêtre à l'image n° (instant × 25) de la voix."""
    r = subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", entree, "-vf", f"fps={IMAGES_PAR_SECONDE}", "-an",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "12", "-preset", "fast", sortie],
        capture_output=True, text=True,
    )
    if r.returncode != 0:
        raise RuntimeError(f"Clip source illisible : {r.stderr.strip()[:200]}")
    return sortie



def duree_video(chemin):
    """Durée d'une vidéo en secondes (lue par ffprobe), 0 si illisible."""
    r = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", chemin],
        capture_output=True, text=True,
    )
    try:
        return float(r.stdout.strip())
    except ValueError:
        return 0.0


def poser_son(video, son, sortie):
    """Ajoute la voix comme piste audio du MP4 muet (« Création rapide » : la vidéo sort avec sa parole). La voix est
    complétée par du silence jusqu'à la fin de la vidéo ; l'image n'est pas réencodée."""
    r = subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", video, "-i", son, "-map", "0:v", "-map", "1:a",
         "-c:v", "copy", "-af", "apad", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", sortie],
        capture_output=True, text=True,
    )
    if r.returncode != 0:
        raise RuntimeError(f"Voix non ajoutée à la vidéo : {r.stderr.strip()[:200]}")
    return sortie
