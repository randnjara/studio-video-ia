"""Menu « Clip musical » : ce que demande la chanson, sans charger LongCat.

- chanson-analyse : l'extrait choisi, la voix séparée de la musique (Kim_Vocal_2, déjà livré avec LongCat), les temps de
  la musique et les moments chantés. La voix seule sert à la bouche ; elle n'est jamais entendue dans le clip.
- chanson-monter : les plans bout à bout, chacun à son nombre exact d'images, avec la chanson d'origine par-dessus.
"""

import os
import subprocess
import tempfile

import numpy as np
import requests

from progression import signaler

SEPARATEUR = os.environ.get("LONGCAT_SEPARATEUR", os.path.join(
    os.environ.get("LONGCAT_AVATAR", "/hf/hub/models--meituan-longcat--LongCat-Video-Avatar-1.5/snapshots/92016c71d5d318d0f5d84e4db30015a571484ab6"),
    "vocal_separator", "Kim_Vocal_2.onnx"))
TAILLES = {"16:9": (1920, 1080), "9:16": (1080, 1920), "1:1": (1080, 1080)}
IPS = 30  # toujours, comme les autres vidéos finies


def ffmpeg(*args):
    r = subprocess.run(["ffmpeg", "-y", "-v", "error", "-nostdin", *map(str, args)], capture_output=True, text=True, errors="replace")
    if r.returncode:
        raise RuntimeError(f"ffmpeg : {r.stderr.strip()[-250:]}")


def telecharger(url, chemin):
    with requests.get(url, timeout=120, stream=True) as r:
        r.raise_for_status()
        with open(chemin, "wb") as f:
            for bloc in r.iter_content(1 << 20):
                f.write(bloc)
    return chemin


def deposer(url, chemin, genre):
    with open(chemin, "rb") as f:
        r = requests.put(url, data=f, headers={"Content-Type": genre, "x-upsert": "true"}, timeout=600)
    if not r.ok:
        raise RuntimeError(f"Envoi refusé ({r.status_code}) : {r.text[:200]}")


def separer(chanson, dossier):
    """La voix seule (WAV). Le modèle et ses réglages sont déjà sur le disque : rien n'est téléchargé."""
    from audio_separator.separator import Separator

    s = Separator(output_dir=dossier, output_format="WAV", output_single_stem="Vocals", model_file_dir=os.path.dirname(SEPARATEUR), log_level=30)
    s.load_model(os.path.basename(SEPARATEUR))
    return os.path.join(dossier, os.path.basename(s.separate(chanson)[0]))


def moments_chantes(voix, taux, pas=0.05, trou=0.7, court=0.4):
    """[[début, fin], …] où quelqu'un chante. Le reste de musique laissé par la séparation est plus faible que la voix."""
    n = int(taux * pas)
    if len(voix) < n:
        return []
    force = np.sqrt(np.mean(voix[: len(voix) // n * n].reshape(-1, n) ** 2, axis=1) + 1e-12)
    haut = float(np.percentile(force, 95))
    if haut < 0.006:  # instrumental : la piste « voix » est presque vide
        return []
    actifs = np.flatnonzero(force > max(0.004, haut * 0.12))
    morceaux = []
    for i in actifs:
        a, b = i * pas, (i + 1) * pas
        if morceaux and a - morceaux[-1][1] <= trou:
            morceaux[-1][1] = b
        else:
            morceaux.append([a, b])
    return [[round(float(a), 2), round(float(b), 2)] for a, b in morceaux if b - a >= court]


def temps_forts(son, taux):
    """Les temps de la musique et, sur quatre, celui qui porte le plus d'attaque (début de mesure probable)."""
    import librosa

    attaque = librosa.onset.onset_strength(y=son, sr=taux)
    tempo, images = librosa.beat.beat_track(onset_envelope=attaque, sr=taux)
    if len(images) < 8:
        return 0.0, [], 0
    phase = int(np.argmax([float(np.mean(attaque[images[p::4]])) for p in range(4)]))
    return float(np.atleast_1d(tempo)[0]), [round(float(t), 3) for t in librosa.frames_to_time(images, sr=taux)], phase


def analyser(entree):
    import librosa

    debut = max(0.0, float(entree.get("debut") or 0))
    fin = float(entree["fin"]) if entree.get("fin") else None
    with tempfile.TemporaryDirectory(prefix="chanson-") as d:
        signaler("chanson", None, "lecture de la chanson", forcer=True)
        source = telecharger(entree["audio_url"], os.path.join(d, "source"))
        extrait = os.path.join(d, "extrait.wav")
        ffmpeg("-ss", debut, *(["-t", fin - debut] if fin else []), "-i", source, "-vn", "-ac", 2, "-ar", 44100, extrait)
        son, taux = librosa.load(extrait, sr=22050, mono=True)
        duree = len(son) / taux
        if duree < 2:
            raise ValueError("Extrait trop court : choisissez au moins 2 secondes de chanson.")
        tempo, temps, phase = temps_forts(son, taux)
        signaler("chanson", None, "séparation de la voix et de la musique", forcer=True)
        voix = os.path.join(d, "voix.wav")
        ffmpeg("-i", separer(extrait, d), "-ac", 1, "-ar", 16000, voix)
        piste, tv = librosa.load(voix, sr=16000, mono=True)
        chante = moments_chantes(piste, tv)
        deposer(entree["upload_url"], voix, "audio/wav")
    print(f"Chanson de {duree:.1f} s : {tempo:.0f} temps/min, {len(temps)} temps, {len(chante)} moment(s) chanté(s)", flush=True)
    return {"duree": round(duree, 3), "tempo": round(tempo, 1), "temps": temps, "phase": phase, "chante": chante}


def monter(entree):
    plans = entree.get("plans") or []
    if not plans:
        return {"error": "Aucun plan à monter."}
    l, h = TAILLES.get(entree.get("format"), TAILLES["16:9"])
    total = sum(int(p["images"]) for p in plans)
    with tempfile.TemporaryDirectory(prefix="chanson-") as d:
        liste = os.path.join(d, "liste.txt")
        with open(liste, "w", encoding="utf-8") as f:
            for i, p in enumerate(plans):
                n = int(p["images"])
                brut, net = os.path.join(d, f"brut{i}.mp4"), os.path.join(d, f"plan{i:04d}.mp4")
                telecharger(p["url"], brut)
                # Le plan remplit le cadre ; s'il manque une image ou deux à la fin, la dernière est tenue
                ffmpeg("-i", brut, "-an", "-vf",
                       f"scale={l}:{h}:force_original_aspect_ratio=increase:flags=lanczos,crop={l}:{h},setsar=1,fps={IPS},"
                       f"tpad=stop_mode=clone:stop_duration=2,format=yuv420p",
                       "-frames:v", n, "-c:v", "libx264", "-preset", "fast", "-crf", 17, "-r", IPS, "-video_track_timescale", 15360, net)
                os.remove(brut)
                f.write(f"file '{net}'\n")
                signaler("montage", 100 * (i + 1) / (len(plans) + 1), f"plan {i + 1}/{len(plans)}", forcer=True)
        chanson = telecharger(entree["audio_url"], os.path.join(d, "chanson"))
        duree = total / IPS
        sortie = os.path.join(d, "clip.mp4")
        # Chanson coupée avant sa fin : elle s'éteint en douceur au lieu de s'arrêter net
        fondu = ["-af", f"afade=t=out:st={max(0.0, duree - 0.6):.3f}:d=0.6"] if entree.get("coupee") else []
        ffmpeg("-f", "concat", "-safe", 0, "-i", liste, "-ss", float(entree.get("debut") or 0), "-i", chanson, "-map", "0:v", "-map", "1:a:0",
               "-c:v", "copy", *fondu, "-c:a", "aac", "-b:a", "320k", "-ar", 48000, "-t", f"{duree:.4f}", "-movflags", "+faststart", sortie)
        deposer(entree["upload_url"], sortie, "video/mp4")
    return {"video_path": entree.get("video_path"), "images": total, "duree": round(duree, 3)}


def traiter(entree):
    return analyser(entree) if entree["mode"] == "chanson-analyse" else monter(entree)
