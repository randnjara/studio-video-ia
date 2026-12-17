"""Finition d'une vidéo : SeedVR2 (netteté et détails, à la hauteur voulue) puis RIFE 4.25 (une image ajoutée entre
deux images : 24 -> 48 i/s, mouvement plus fluide). Le son d'origine est remis tel quel.

python3 finition.py ENTREE SORTIE [--hauteur 1080] [--sans-seedvr] [--sans-rife]   (essai à la main)
Appelée par handler.py dans le serveur « finition » de la passerelle.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
import time

import cv2
import numpy as np
import torch
import torch.nn.functional as F

MODELES = os.environ.get("MODELES_FINITION", "/hf/finition")
RIFE_DOSSIER = os.path.join(MODELES, "rife425")  # RIFE 4.25 officiel (archive de Practical-RIFE) : IFNet_HDv3.py + flownet.pkl
SEEDVR_DOSSIER = os.path.join(MODELES, "numz")
SEEDVR_DIT = os.environ.get("SEEDVR_DIT", "seedvr2_ema_3b_fp16.safetensors")


AVANCEMENT = [None]  # fonction (nom, pct) donnée par handler.py ; sinon affichage


def etape(nom, pct):
    if AVANCEMENT[0]:
        AVANCEMENT[0](nom, pct)
    else:
        print(f"ETAPE {nom} {pct:.0f}", flush=True)


def sonde(chemin):
    s = json.loads(subprocess.run(
        ["ffprobe", "-v", "error", "-show_streams", "-of", "json", chemin], capture_output=True, text=True, check=True
    ).stdout)
    v = next(x for x in s["streams"] if x["codec_type"] == "video")
    n, d = v.get("avg_frame_rate", "24/1").split("/")
    return {
        "largeur": int(v["width"]), "hauteur": int(v["height"]),
        "fps": float(n) / float(d or 1), "son": any(x["codec_type"] == "audio" for x in s["streams"]),
    }


def seedvr(entree, sortie, cote):
    """SeedVR2 3B : le petit côté de la vidéo est porté à `cote` pixels (même taille : seulement plus net)."""
    cmd = [
        sys.executable, "/opt/seedvr2/inference_cli.py", entree, "--output", sortie, "--output_format", "mp4",
        "--model_dir", SEEDVR_DOSSIER, "--dit_model", SEEDVR_DIT, "--resolution", str(cote),
        "--batch_size", os.environ.get("SEEDVR_LOT", "33"), "--uniform_batch_size", "--temporal_overlap", "3",
        "--color_correction", "lab", "--vae_encode_tiled", "--vae_decode_tiled", "--video_backend", "ffmpeg",
    ]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
    queue = []
    for ligne in p.stdout:
        queue = (queue + [ligne.rstrip()])[-40:]
    if p.wait() != 0 or not os.path.exists(sortie):
        raise RuntimeError("SeedVR2 : " + " | ".join(queue[-8:]))


def rife(entree, sortie_sans_son, fps):
    """RIFE 4.25 : une image calculée entre chaque paire d'images, vidéo écrite à fps x 2 (sans son)."""
    import importlib.util

    sys.path.insert(0, "/opt/rife")  # model.warplayer
    spec = importlib.util.spec_from_file_location("IFNet_HDv3", os.path.join(RIFE_DOSSIER, "IFNet_HDv3.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    reseau = module.IFNet()
    poids = torch.load(os.path.join(RIFE_DOSSIER, "flownet.pkl"), map_location="cpu")
    reseau.load_state_dict({k.replace("module.", ""): v for k, v in poids.items()}, strict=False)
    reseau = reseau.cuda().eval()

    lecture = cv2.VideoCapture(entree)
    total = int(lecture.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
    ok, img = lecture.read()
    if not ok:
        raise RuntimeError("RIFE : vidéo illisible")
    h, w = img.shape[:2]
    ph, pw = ((h - 1) // 64 + 1) * 64, ((w - 1) // 64 + 1) * 64
    ecriture = subprocess.Popen(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}",
         "-r", f"{fps * 2:.6f}", "-i", "-", "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p",
         sortie_sans_son],
        stdin=subprocess.PIPE,
    )

    def tenseur(x):
        t = torch.from_numpy(x).cuda().permute(2, 0, 1)[None].float() / 255.0
        return F.pad(t, (0, pw - w, 0, ph - h))

    avant, t0 = img, tenseur(img)
    n = 1
    with torch.no_grad():
        while True:
            ok, img = lecture.read()
            if not ok:
                break
            t1 = tenseur(img)
            _, _, fusion = reseau(torch.cat((t0, t1), 1), 0.5, [16, 8, 4, 2, 1])
            milieu = (fusion[-1][0, :, :h, :w].clamp(0, 1) * 255).byte().permute(1, 2, 0).cpu().numpy()
            ecriture.stdin.write(avant.tobytes())
            ecriture.stdin.write(np.ascontiguousarray(milieu).tobytes())
            avant, t0 = img, t1
            n += 1
            if n % 12 == 0:
                etape("fluidite", 100 * n / total)
    # Dernière image doublée : la vidéo garde exactement la même durée que le son
    ecriture.stdin.write(avant.tobytes())
    ecriture.stdin.write(avant.tobytes())
    ecriture.stdin.close()
    if ecriture.wait() != 0:
        raise RuntimeError("RIFE : écriture de la vidéo impossible")
    del reseau
    torch.cuda.empty_cache()


def remettre_son(video, origine, sortie):
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", video, "-i", origine, "-map", "0:v:0", "-map", "1:a:0?",
         "-c:v", "copy", "-c:a", "copy", "-movflags", "+faststart", sortie],
        check=True,
    )


def seedvr_pret():
    return all(os.path.isfile(os.path.join(SEEDVR_DOSSIER, f)) for f in (SEEDVR_DIT, "ema_vae_fp16.safetensors"))


def finir(entree, sortie, hauteur=1080, avec_seedvr=True, avec_rife=True):
    """Renvoie les mesures ; SeedVR2 est sauté tant que ses poids ne sont pas sur le PC."""
    debut = time.time()
    avec_seedvr = avec_seedvr and seedvr_pret()
    info = sonde(entree)
    with tempfile.TemporaryDirectory() as tmp:
        courant = entree
        if avec_seedvr:
            etape("nettete", 0)
            cote = min(hauteur, 2160)
            net = os.path.join(tmp, "net.mp4")
            seedvr(courant, net, cote)
            courant = net
            torch.cuda.empty_cache()
        # Déjà fluide (plus de 30 images/s, ex. vidéo déjà finie reprise par le lip-sync) : pas de seconde passe RIFE
        avec_rife = avec_rife and info["fps"] <= 30
        if avec_rife:
            etape("fluidite", 0)
            fluide = os.path.join(tmp, "fluide.mp4")
            rife(courant, fluide, info["fps"])
            courant = fluide
        etape("son", 0)
        remettre_son(courant, entree, sortie)
    fin = sonde(sortie)
    return {"secondes": round(time.time() - debut, 1), "taille": f"{fin['largeur']}x{fin['hauteur']}",
            "fps": round(fin["fps"], 3), "avant": f"{info['largeur']}x{info['hauteur']}@{info['fps']:.2f}",
            "seedvr": avec_seedvr, "rife": avec_rife}


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("entree")
    a.add_argument("sortie")
    a.add_argument("--hauteur", type=int, default=1080)
    a.add_argument("--sans-seedvr", action="store_true")
    a.add_argument("--sans-rife", action="store_true")
    x = a.parse_args()
    print(json.dumps(finir(x.entree, x.sortie, x.hauteur, not x.sans_seedvr, not x.sans_rife)), flush=True)
