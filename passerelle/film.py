"""Film fini : les vidéos d'une création mises bout à bout en UN fichier, avec leurs voix, sur ce PC (gratuit).

Chaque morceau est ramené au même format (taille du film, autant d'images/s que la vidéo la plus fluide, son stéréo 48 kHz ; silence pour une vidéo
muette), puis tout est enchaîné sans coupure ni décalage, le son mis au niveau des plateformes (-16 LUFS). Une
musique de fond facultative passe sous les voix et baisse d'elle-même quand quelqu'un parle.

Ne prend pas la carte graphique : ffmpeg (fourni par imageio-ffmpeg) tourne sur le processeur.
Testable seul : python film.py entree1.mp4 entree2.mp4 … sortie.mp4
"""

import os
import re
import subprocess
import sys
import tempfile
import urllib.request

IMAGES_S = 25  # au moins ; les vidéos finies (48 ou 60 images/s) gardent leur fluidité
IMAGES_S_MAX = 60
TAUX = 48000


def ffmpeg():
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return "ffmpeg"


def decrire(fichier):
    """Durée (s) et présence d'une piste son, lues dans l'en-tête du fichier."""
    sortie = subprocess.run([ffmpeg(), "-hide_banner", "-i", fichier], capture_output=True, text=True, errors="replace").stderr
    m = re.search(r"Duration:\s*(\d+):(\d+):([\d.]+)", sortie)
    if not m:
        raise ValueError(f"vidéo illisible : {os.path.basename(fichier)}")
    duree = int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3])
    return duree, bool(re.search(r"Stream #\S+.*Audio:", sortie))


def cadence(fichiers):
    """Images/s du film : celles de la vidéo la plus fluide (ramené à 25, un combat à 60 images/s saccadait)."""
    lues = [IMAGES_S]
    for f in fichiers:
        sortie = subprocess.run([ffmpeg(), "-hide_banner", "-i", f], capture_output=True, text=True, errors="replace").stderr
        m = re.search(r"Video:.*?([\d.]+) fps", sortie)
        lues.append(float(m[1]) if m else IMAGES_S)
    return min(IMAGES_S_MAX, round(max(lues)))


def commande(morceaux, sortie, largeur, hauteur, musique=None, images_s=IMAGES_S):
    """La commande ffmpeg du film. morceaux : [(fichier, durée, avec_son)]."""
    args = [ffmpeg(), "-hide_banner", "-loglevel", "error", "-y"]
    for fichier, _, _ in morceaux:
        args += ["-i", fichier]
    if musique:
        args += ["-stream_loop", "-1", "-i", musique]
    filtres, entrees = [], []
    for i, (_, duree, son) in enumerate(morceaux):
        filtres.append(
            f"[{i}:v]scale={largeur}:{hauteur}:force_original_aspect_ratio=decrease,"
            f"pad={largeur}:{hauteur}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps={images_s},format=yuv420p,"
            f"trim=duration={duree:.3f},setpts=PTS-STARTPTS[v{i}]"
        )
        source = f"[{i}:a]aresample={TAUX}," if son else f"anullsrc=r={TAUX}:cl=stereo,"
        filtres.append(
            f"{source}aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration={duree:.3f},asetpts=PTS-STARTPTS[a{i}]"
        )
        entrees.append(f"[v{i}][a{i}]")
    filtres.append(f"{''.join(entrees)}concat=n={len(morceaux)}:v=1:a=1[v][voix]")
    total = sum(d for _, d, _ in morceaux)
    if musique:
        m = len(morceaux)
        # Musique en fond (-26 dB, demandée plus basse le 18/12/2026), qui s'efface sous les voix (compression déclenchée par la voix), fondu à la fin
        filtres.append("[voix]asplit=2[voix1][cle]")
        filtres.append(
            f"[{m}:a]aresample={TAUX},aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=duration={total:.3f},"
            f"volume=0.05,afade=t=out:st={max(0.0, total - 2):.3f}:d=2[fond]"
        )
        filtres.append("[fond][cle]sidechaincompress=threshold=0.02:ratio=8:attack=20:release=400[fond2]")
        filtres.append("[voix1][fond2]amix=inputs=2:duration=first:normalize=0[melange]")
        filtres.append("[melange]loudnorm=I=-16:TP=-1.5:LRA=11[a]")
    else:
        filtres.append("[voix]loudnorm=I=-16:TP=-1.5:LRA=11[a]")
    args += ["-filter_complex", ";".join(filtres), "-map", "[v]", "-map", "[a]", "-r", str(images_s),
             "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
             "-c:a", "aac", "-b:a", "192k", "-ar", str(TAUX), "-movflags", "+faststart", sortie]
    return args, total


def assembler(fichiers, sortie, largeur=1280, hauteur=720, musique=None):
    """musique : fichier son, ou fonction (durée du film, dossier) → fichier son ou None (musique faite sur mesure)."""
    morceaux = [(f, *decrire(f)) for f in fichiers]
    if callable(musique):
        musique = musique(sum(d for _, d, _ in morceaux), os.path.dirname(sortie))
    args, total = commande(morceaux, sortie, largeur, hauteur, musique, cadence(fichiers))
    r = subprocess.run(args, capture_output=True, text=True, errors="replace")
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg : {r.stderr.strip()[-400:]}")
    return total


def telecharger(url, chemin):
    req = urllib.request.Request(url, headers={"User-Agent": "passerelle-studio-video-ia/1"})
    with urllib.request.urlopen(req, timeout=300) as r, open(chemin, "wb") as f:
        while bloc := r.read(1 << 20):
            f.write(bloc)


def deposer(url, chemin):
    with open(chemin, "rb") as f:
        donnees = f.read()
    req = urllib.request.Request(url, data=donnees, method="PUT", headers={
        "Content-Type": "video/mp4", "x-upsert": "true", "User-Agent": "passerelle-studio-video-ia/1"})
    with urllib.request.urlopen(req, timeout=300) as r:
        r.read()
    return len(donnees)


def film_depuis_liens(entree, musique_sur_mesure=None):
    """entree : {videos: [url…], upload_url, largeur, hauteur, musique_url?} → durée du film (s).
    musique_sur_mesure : fonction (durée, dossier) → fichier son ou None, quand le film demande sa propre musique."""
    videos = [str(u) for u in (entree.get("videos") or [])][:60]
    if not videos or not entree.get("upload_url"):
        raise ValueError("vidéos ou adresse de dépôt manquantes")
    largeur = max(64, min(3840, int(entree.get("largeur") or 1280))) // 2 * 2
    hauteur = max(64, min(3840, int(entree.get("hauteur") or 720))) // 2 * 2
    with tempfile.TemporaryDirectory(prefix="film-") as dossier:
        fichiers = []
        for i, url in enumerate(videos):
            chemin = os.path.join(dossier, f"{i:03d}.mp4")
            telecharger(url, chemin)
            fichiers.append(chemin)
        musique = musique_sur_mesure
        if entree.get("musique_url"):
            musique = os.path.join(dossier, "musique")
            telecharger(str(entree["musique_url"]), musique)
        sortie = os.path.join(dossier, "film.mp4")
        duree = assembler(fichiers, sortie, largeur, hauteur, musique)
        deposer(str(entree["upload_url"]), sortie)
        return duree


if __name__ == "__main__":
    *entrees, fin = sys.argv[1:]
    print(f"{assembler(entrees, fin):.2f} s")
