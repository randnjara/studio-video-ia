"""Musique de fond d'une vidéo finie (« Animation & Voix ») : l'image est recopiée telle quelle, la voix garde son niveau et la
musique s'efface sous elle. Posée après la bouche : personne ne « chante » la musique."""

import os
import re
import subprocess
import tempfile

# Niveau de la musique (LUFS) : seule, puis sous une voix
NIVEAUX = {"doux": (-24, -34), "normal": (-18, -28), "fort": (-14, -23)}


def _ffmpeg():
    from imageio_ffmpeg import get_ffmpeg_exe

    return get_ffmpeg_exe()


def _lancer(*args):
    r = subprocess.run([_ffmpeg(), "-hide_banner", "-nostdin", "-y", *args], capture_output=True, text=True, errors="replace")
    if r.returncode:
        raise RuntimeError(f"ffmpeg : {r.stderr.strip()[-300:]}")
    return r.stderr


def niveau(fichier, duree=None):
    """Niveau sonore moyen (LUFS). None : rien ne s'entend."""
    m = re.findall(r"I:\s+(-?[\d.]+|-inf|nan) LUFS", _lancer(*(("-stream_loop", "-1", "-t", f"{duree:.3f}") if duree else ()), "-i", fichier, "-map", "0:a:0", "-af", "ebur128", "-f", "null", "-"))
    n = float(m[-1]) if m else float("-inf")
    return n if n > -69 else None


def poser(video, musique, sortie, voix, volume="normal"):
    import cv2

    v = cv2.VideoCapture(video)
    images, fps = v.get(cv2.CAP_PROP_FRAME_COUNT), v.get(cv2.CAP_PROP_FPS)
    v.release()
    if not images or not fps:
        raise RuntimeError("La vidéo ne peut pas être lue.")
    d = images / fps
    try:
        n = niveau(musique, d)
    except RuntimeError as x:
        raise ValueError("La musique est illisible. Essayez un fichier MP3 ou WAV.") from x
    if n is None:
        raise ValueError("On n'entend rien dans cette musique. Choisissez-en une autre.")
    but = NIVEAUX.get(volume, NIVEAUX["normal"])[1 if voix else 0]
    fin = min(2.0, d / 4)
    stereo = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo"
    fond = f"[1:a:0]{stereo},volume={min(30.0, but - n):.2f}dB,afade=t=in:d=0.3,afade=t=out:st={d - fin:.3f}:d={fin:.3f}"
    if voix:
        filtre = (f"{fond}[m];[0:a:0]{stereo},apad,asplit=2[v][cle];[m][cle]sidechaincompress=threshold=0.03:ratio=4:attack=30:release=500[bas];"
                  "[v][bas]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95:level=disabled[a]")
    else:
        filtre = f"{fond},alimiter=limit=0.95:level=disabled[a]"
    _lancer("-i", video, "-stream_loop", "-1", "-i", musique, "-filter_complex", filtre, "-map", "0:v:0", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", f"{d:.3f}", "-movflags", "+faststart", sortie)


def travail(entree):
    """Mode « musique » du serveur vidéo : aucun modèle à charger."""
    import requests

    from prises import prendre
    from progression import signaler

    with tempfile.TemporaryDirectory() as t:
        video, musique, sortie = (os.path.join(t, n) for n in ("video.mp4", "musique", "sortie.mp4"))
        signaler("calcul", 0, "musique de fond", forcer=True)
        prendre(entree["video_url"], video)
        prendre(entree["musique_url"], musique)
        try:
            poser(video, musique, sortie, bool(entree.get("voix")), entree.get("volume") or "normal")
        except ValueError as x:  # le refaire donnerait la même réponse
            return {"error": str(x)}
        with open(sortie, "rb") as f:
            envoi = requests.put(entree["upload_url"], data=f, headers={"Content-Type": "video/mp4", "x-upsert": "true"}, timeout=600)
    if not envoi.ok:
        return {"error": f"Envoi de la vidéo refusé ({envoi.status_code}) : {envoi.text[:200]}"}
    return {"video_path": entree["video_path"]}
