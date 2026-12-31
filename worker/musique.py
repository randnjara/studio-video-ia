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


def _entend(fichier):
    try:
        return niveau(fichier) is not None
    except RuntimeError:  # vidéo muette
        return False


def poser(video, musique, sortie, voix, volume="normal", son=None):
    """son : fichier dont le son est remis sur la vidéo (vidéo importée sans voix) ; musique : None pour lui seul."""
    import cv2

    if son and not _entend(son):
        son = None
    voix = voix or bool(son)
    parole = f"[{1 if son else 0}:a:0]"
    piste = 2 if son else 1
    entrees = ["-i", video, *(("-i", son) if son else ())]

    v = cv2.VideoCapture(video)
    images, fps = v.get(cv2.CAP_PROP_FRAME_COUNT), v.get(cv2.CAP_PROP_FPS)
    v.release()
    if not images or not fps:
        raise RuntimeError("La vidéo ne peut pas être lue.")
    d = images / fps
    fin_commande = ["-map", "0:v:0", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", f"{d:.3f}", "-movflags", "+faststart", sortie]
    if not musique:
        if son:
            _lancer(*entrees, "-filter_complex", f"{parole}aresample=48000,apad[a]", *fin_commande)
        else:
            _lancer(*entrees, "-map", "0:v:0", "-map", "0:a?", "-c", "copy", "-movflags", "+faststart", sortie)
        return
    try:
        n = niveau(musique, d)
    except RuntimeError as x:
        raise ValueError("La musique est illisible. Essayez un fichier MP3 ou WAV.") from x
    if n is None:
        raise ValueError("On n'entend rien dans cette musique. Choisissez-en une autre.")
    but = NIVEAUX.get(volume, NIVEAUX["normal"])[1 if voix else 0]
    fin = min(2.0, d / 4)
    stereo = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo"
    fond = f"[{piste}:a:0]{stereo},volume={min(30.0, but - n):.2f}dB,afade=t=in:d=0.3,afade=t=out:st={d - fin:.3f}:d={fin:.3f}"
    if voix:
        filtre = (f"{fond}[m];{parole}{stereo},apad,asplit=2[v][cle];[m][cle]sidechaincompress=threshold=0.03:ratio=4:attack=30:release=500[bas];"
                  "[v][bas]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95:level=disabled[a]")
    else:
        filtre = f"{fond},alimiter=limit=0.95:level=disabled[a]"
    _lancer(*entrees, "-stream_loop", "-1", "-i", musique, "-filter_complex", filtre, *fin_commande)


def travail(entree):
    """Mode « musique » du serveur vidéo : aucun modèle à charger."""
    import requests

    from prises import prendre
    from progression import signaler

    with tempfile.TemporaryDirectory() as t:
        video, musique, son, sortie = (os.path.join(t, n) for n in ("video.mp4", "musique", "son", "sortie.mp4"))
        signaler("calcul", 0, "musique de fond", forcer=True)
        prendre(entree["video_url"], video)
        for url, fichier in (("musique_url", musique), ("son_url", son)):
            if entree.get(url):
                prendre(entree[url], fichier)
        try:
            poser(video, musique if entree.get("musique_url") else None, sortie, bool(entree.get("voix")), entree.get("volume") or "normal", son if entree.get("son_url") else None)
        except ValueError as x:  # le refaire donnerait la même réponse
            return {"error": str(x)}
        with open(sortie, "rb") as f:
            envoi = requests.put(entree["upload_url"], data=f, headers={"Content-Type": "video/mp4", "x-upsert": "true"}, timeout=600)
    if not envoi.ok:
        return {"error": f"Envoi de la vidéo refusé ({envoi.status_code}) : {envoi.text[:200]}"}
    return {"video_path": entree["video_path"]}
