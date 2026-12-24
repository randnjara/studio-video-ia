"""Serveur « Animation & Voix » : assemble les clips Wan (ou prend une vidéo importée), refait la bouche d'après la voix
(LatentSync 1.6, synchro.py) et rend un MP4 H.264 à la taille et à la cadence voulues. Aucune étape de netteté.

Entrée :
- video_urls : clips à la suite (enchaines : chaque clip commence par la dernière image du précédent, retirée ici) ;
- audio_url : voix (MP3, WAV, M4A…), posée telle quelle dans la vidéo ; sans elle, la vidéo est seulement assemblée ;
- synchro (oui par défaut avec une voix), duree (secondes), format (16:9, 9:16, 1:1 ou « origine »), hauteur (petit côté) ;
- fps (une valeur de CADENCES, ou « auto » : celle de la vidéo importée, 30 pour des clips Wan), etapes_bouche, guidage_bouche, seed, video_path, upload_url.
"""

import os
import subprocess
import sys
import tempfile
import time
import traceback
from collections import deque

import cv2
import numpy as np
import requests
import torch
import torch.nn.functional as F

from progression import commencer, signaler

RIFE = os.environ.get("RIFE_DOSSIER", "/hf/finition/rife425")
IPS = 25
FORMATS = {"16:9": (16, 9), "9:16": (9, 16), "1:1": (1, 1)}
CADENCES = (8, 12, 15, 16, 20, 23.976, 24, 25, 29.97, 30, 32, 48, 50, 60, 90, 120)
EXACTES = {23.976: "24000/1001", 29.97: "30000/1001"}  # les vraies cadences du cinéma et de la télévision
RESEAU = {}


def ffmpeg(*args, **k):
    r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-nostdin", *args], capture_output=True, **k)
    if r.returncode:
        raise RuntimeError(f"Fichier illisible : {r.stderr.decode(errors='replace')[-250:]}")
    return r.stdout


def telecharger(url, chemin):
    with requests.get(url, stream=True, timeout=120) as r:
        r.raise_for_status()
        with open(chemin, "wb") as f:
            for morceau in r.iter_content(1 << 20):
                f.write(morceau)
    return chemin


def rife():
    if "net" not in RESEAU:
        import importlib.util

        sys.path.insert(0, "/opt/rife")  # model.warplayer
        spec = importlib.util.spec_from_file_location("IFNet_HDv3", os.path.join(RIFE, "IFNet_HDv3.py"))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        net = module.IFNet()
        poids = torch.load(os.path.join(RIFE, "flownet.pkl"), map_location="cpu")
        net.load_state_dict({k.replace("module.", ""): v for k, v in poids.items()}, strict=False)
        RESEAU["net"] = net.cuda().eval()
    return RESEAU["net"]


def cadence(flux, avant, apres):
    """Images à la nouvelle cadence, une par une, même durée ; celles qui tombent entre deux sont calculées (RIFE)."""
    if abs(avant - apres) < 0.01:
        yield from flux
        return

    def entre(x, y, part):
        # Coupure entre deux plans d'une vidéo importée : pas de mélange des deux images
        if part < 0.02 or part > 0.98 or np.abs(x[::8, ::8].astype(int) - y[::8, ::8]).mean() > 45:
            return y if part >= 0.5 else x
        h, l = x.shape[:2]
        marge = (0, -l % 64, 0, -h % 64)
        tenseur = lambda im: F.pad(torch.from_numpy(np.ascontiguousarray(im)).cuda().permute(2, 0, 1)[None].float() / 255.0, marge)
        with torch.no_grad():
            f = rife()(torch.cat((tenseur(x), tenseur(y)), 1), part, [16, 8, 4, 2, 1])[2]
        return (f[-1][0, :, :h, :l].clamp(0, 1) * 255).round().byte().permute(1, 2, 0).cpu().numpy()

    k, i, precedente = 0, -1, None
    for i, im in enumerate(flux):
        while k * avant / apres <= i + 1e-6:
            yield entre(precedente, im, min(1.0, k * avant / apres - i + 1)) if i else im
            k += 1
        precedente = im
    while precedente is not None and k < round((i + 1) * apres / avant):
        yield precedente
        k += 1


def mesurer(chemin):
    """(largeur, hauteur, images/s, matrice de couleur) de la vidéo, remise dans le bon sens."""
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=avg_frame_rate,color_space", "-of", "default=nw=1", chemin], capture_output=True, text=True)
    infos = dict(l.split("=", 1) for l in r.stdout.splitlines() if "=" in l)
    a, _, b = infos.get("avg_frame_rate", "").partition("/")
    fps = float(a) / float(b or 1) if a.replace(".", "").isdigit() and float(b or 1) else 25.0
    vue = cv2.imdecode(np.frombuffer(ffmpeg("-i", chemin, "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "-"), np.uint8), cv2.IMREAD_COLOR)
    if vue is None:
        raise RuntimeError("Vidéo illisible.")
    return vue.shape[1], vue.shape[0], fps if 5 <= fps <= 240 else 25.0, infos.get("color_space", "unknown")


def lire(chemin, importee):
    """(images RGB une par une, cadence). Petit côté limité à 1080 ; 50 ou 60 images/s ramenées à 25 ou 30."""
    l, h, fps, matrice = mesurer(chemin)
    cadence_lue = fps / max(1, round(fps / 30))
    e = min(1.0, 1080 / min(l, h))
    l, h = round(l * e / 2) * 2, round(h * e / 2) * 2
    # Vidéo importée sans indication de couleur : les lecteurs la montrent en BT.709 dès 720 lignes. Clips Wan : BT.601.
    couleur = ":in_color_matrix=bt709" if importee and matrice == "unknown" and min(l, h) >= 720 else ""
    p = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-nostdin", "-i", chemin, "-an", "-vf", f"fps={cadence_lue:.5f},scale={l}:{h}:flags=lanczos+accurate_rnd+full_chroma_int+full_chroma_inp{couleur}",
                          "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)

    def images():
        try:
            while len(lu := p.stdout.read(l * h * 3)) == l * h * 3:
                yield np.frombuffer(lu, np.uint8).reshape(h, l, 3)
        finally:
            p.kill()
            p.wait()

    return images(), cadence_lue


def cadence_voulue(demande, clip, importee):
    """(valeur affichée, valeur exacte, texte pour ffmpeg) de la vidéo finale."""
    if demande == "auto":
        source = mesurer(clip)[2] if importee else 30
        ips = min(CADENCES, key=lambda c: abs(c - source))
    else:
        ips = float(demande or 30)
        ips = next((c for c in CADENCES if abs(c - ips) < 0.001), 30)
    texte = EXACTES.get(ips, str(ips))
    a, _, b = texte.partition("/")
    return ips, float(a) / float(b or 1), texte


def allonger(flux, n):
    """Exactement n images. Voix plus longue que la vidéo : la fin repart en arrière puis en avant, sans saut."""
    fin, k = deque(maxlen=250), 0
    for im in flux:
        if k == n:
            return
        fin.append(im)
        k += 1
        yield im
    fin, sens = list(fin), -1
    while k < n:
        for im in (fin[-2::-1] if sens < 0 else fin[1:]) or fin:
            if k == n:
                return
            k += 1
            yield im
        sens = -sens


def cadrage(l, h, format_, cote):
    """(x0, y0, largeur, hauteur) à garder, puis taille finale."""
    a, b = FORMATS.get(format_, (l, h))
    if l * b > h * a:
        gl, gh = round(h * a / b), h
    else:
        gl, gh = l, round(l * b / a)
    e = cote / min(gl, gh)
    return ((l - gl) // 2, (h - gh) // 2, gl, gh), (round(gl * e / 2) * 2, round(gh * e / 2) * 2)


def travail(e, tmp):
    debut = time.time()
    urls = e.get("video_urls") or []
    if not urls or not e.get("upload_url"):
        return {"error": "Vidéo à traiter manquante."}
    signaler("preparation", None, "lecture de la vidéo", forcer=True)
    voix = telecharger(e["audio_url"], os.path.join(tmp, "voix")) if e.get("audio_url") else None
    clips = [telecharger(u, os.path.join(tmp, f"clip{k}.mp4")) for k, u in enumerate(urls)]
    enchaines = bool(e.get("enchaines"))
    premier, fps = lire(clips[0], not enchaines)
    h, l = next(premier).shape[:2]
    premier.close()

    def bout_a_bout():
        for k, c in enumerate(clips):
            for i, im in enumerate(lire(c, not enchaines)[0]):
                if not (k and i == 0 and enchaines):  # même image que la fin du clip précédent
                    yield im if im.shape[:2] == (h, l) else cv2.resize(im, (l, h), interpolation=cv2.INTER_AREA)

    duree = float(e.get("duree") or 0)
    n = round(duree * IPS) if duree else round(sum(int(cv2.VideoCapture(c).get(cv2.CAP_PROP_FRAME_COUNT)) for c in clips) / cv2.VideoCapture(clips[0]).get(cv2.CAP_PROP_FPS) * IPS)
    synchro_voulue = bool(voix and e.get("synchro", True))
    ips, exacte, texte_ips = cadence_voulue(e.get("fps"), clips[0], not enchaines)
    # La bouche se calcule à 25 images/s. Sans elle, une cadence multiple de celle des clips garde toutes leurs images telles quelles
    rapport = exacte / fps
    travail_ips = fps if not synchro_voulue and abs(rapport - round(rapport)) < 0.001 and round(rapport) else IPS
    images = allonger(cadence(bout_a_bout(), fps, travail_ips), round(n * travail_ips / IPS))

    vues = []
    if synchro_voulue:
        import synchro

        signaler("demarrage", None, "chargement de LatentSync", forcer=True)
        wav = os.path.join(tmp, "voix.wav")
        ffmpeg("-i", voix, "-vn", "-ar", "16000", "-ac", "1", wav)
        os.chdir("/app/LatentSync")
        synchro.charger()
        images = synchro.synchroniser(
            images, n, wav, vues, etapes=max(5, min(50, int(e.get("etapes_bouche") or 20))), guidage=max(1.0, min(3.0, float(e.get("guidage_bouche") or 2.5))),
            seed=int(e.get("seed") or 1247) % 2**32, avancer=lambda p: signaler("bouche", p, "bouche synchronisée avec la voix"))

    (x0, y0, gl, gh), (fl, fh) = cadrage(l, h, e.get("format"), max(360, min(1080, int(e.get("hauteur") or 1080))))
    fini = os.path.join(tmp, "fini.mp4")
    son = ["-i", voix, "-map", "0:v", "-map", "1:a:0", "-c:a", "aac", "-b:a", "192k", "-t", f"{n / IPS:.3f}"] if voix else ["-an"]
    erreurs = open(os.path.join(tmp, "ffmpeg.txt"), "wb+")
    p = subprocess.Popen(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{l}x{h}", "-r", texte_ips, "-i", "-", *son,
         "-vf", f"crop={gl}:{gh}:{x0}:{y0},scale={fl}:{fh}:flags=lanczos:out_color_matrix=bt709:out_range=tv", "-c:v", "libx264", "-preset", "medium", "-crf", "16",
         "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", fini],
        stdin=subprocess.PIPE, stderr=erreurs)
    try:
        for im in cadence(images, travail_ips, exacte):
            p.stdin.write(np.ascontiguousarray(im).tobytes())
        p.stdin.close()
    except BrokenPipeError:
        pass
    except BaseException:
        p.kill()
        raise
    if p.wait():
        erreurs.seek(0)
        raise RuntimeError(f"Écriture de la vidéo : {erreurs.read().decode(errors='replace')[-250:]}")
    vu = float(np.mean(vues)) if vues else None
    if vu == 0:
        return {"error": "Aucun visage trouvé dans la vidéo : la bouche ne peut pas être synchronisée."}
    signaler("envoi", None, "dépôt de la vidéo", forcer=True)
    with open(fini, "rb") as f:
        r = requests.put(e["upload_url"], data=f, headers={"Content-Type": "video/mp4", "x-upsert": "true"}, timeout=600)
    if not r.ok:
        return {"error": f"Envoi de la vidéo refusé ({r.status_code}) : {r.text[:200]}"}
    return {"video_path": e.get("video_path"), "secondes": round(time.time() - debut, 1), "taille": f"{fl}x{fh}", "fps": ips, "duree": round(n / IPS, 2),
            **({"visage_vu": round(vu, 2)} if vu is not None else {})}


def handler(job):
    commencer(job)
    try:
        with tempfile.TemporaryDirectory() as tmp:
            return travail(job["input"], tmp)
    except Exception as x:
        traceback.print_exc()
        return {"error": str(x)[:500] or type(x).__name__}
    finally:
        os.chdir("/app")
        torch.cuda.empty_cache()
