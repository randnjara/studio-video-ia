"""Finition d'une vidéo : SeedVR2 (netteté et détails, à la hauteur voulue) et RIFE 4.25, qui calcule les images manquantes
pour sortir toujours en 30 images/s constantes, 1080p, MP4 H.264 (choix de l'utilisateur, 19/12/2026). Même durée, son
d'origine remis tel quel.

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


IMAGES_S = 30
FORMATS = ((1920, 1080), (1080, 1920), (1080, 1080))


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


# Au-delà, la vidéo est rendue plus nette par tranches, un programme par tranche : 60 s en une fois ont rempli la mémoire du
# PC et fait tomber Docker, avec la base du studio (20/12/2026). Les vidéos de 5 ou 10 s restent faites d'un bloc, comme avant.
TRANCHE = int(os.environ.get("SEEDVR_TRANCHE", "330"))
ELAN = 4  # images d'avant la tranche, calculées puis jetées : pas de saut au raccord


def tranches(images, taille=300):
    """(première image, nombre) de chaque tranche, toutes presque égales : pas de dernière tranche minuscule."""
    n = max(1, -(-images // taille))
    bornes = [round(k * images / n) for k in range(n + 1)]
    return [(a, b - a) for a, b in zip(bornes, bornes[1:])]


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


def seedvr_long(entree, sortie, cote, images, fps, tmp):
    """Longue vidéo : tranche par tranche, puis remises bout à bout, au même nombre d'images."""
    plan, fichiers = tranches(images), []
    for k, (debut, nombre) in enumerate(plan):
        etape("nettete", 100 * k / len(plan))
        elan = min(ELAN, debut)
        brut, net, pret = (os.path.join(tmp, f"{nom}{k}.mp4") for nom in ("t", "n", "p"))
        for source, cible, de, combien in ((entree, brut, debut - elan, nombre + elan), (net, pret, elan, nombre)):
            if source == net:
                seedvr(brut, net, cote)
            subprocess.run(
                ["ffmpeg", "-y", "-loglevel", "error", "-i", source, "-an", "-vf",
                 f"trim=start_frame={de}:end_frame={de + combien},setpts=N/({fps:.6f}*TB)", "-r", f"{fps:.6f}",
                 "-c:v", "libx264", "-preset", "fast", "-crf", "10", "-pix_fmt", "yuv420p", cible], check=True)
        os.remove(brut)
        os.remove(net)
        fichiers.append(pret)
    liste = os.path.join(tmp, "liste.txt")
    with open(liste, "w") as f:
        f.writelines(f"file '{x}'\n" for x in fichiers)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", liste, "-c", "copy", sortie], check=True)


def plan_images(n, fps, vers=IMAGES_S):
    """Pour chaque image de sortie : (image de départ, part du chemin vers la suivante). Même durée, rythme constant."""
    sorties = []
    for k in range(max(1, round(n / fps * vers))):
        place = min(k * fps / vers, n - 1)
        i, part = int(place + 1e-6), place - int(place + 1e-6)
        sorties.append((i, 0.0 if part < 0.02 else 1.0 if part > 0.98 else part))
    return [(i + 1, 0.0) if part == 1.0 else (i, part) for i, part in sorties]


def recadrage(w, h):
    """Le moteur sort 1920x1088 (multiple de 32) : rogné au Full HD exact, sans déformer. None si autre format."""
    for fw, fh in FORMATS:
        if fw <= w <= fw * 1.03 and fh <= h <= fh * 1.03:
            x, y = (w - fw) // 2, (h - fh) // 2
            return y, y + fh, x, x + fw
    return None


def rife(entree, sortie_sans_son, fps, vers=IMAGES_S, interpoler=True):
    """RIFE 4.25 : la vidéo remise à `vers` images/s, sans son. Une image tombe entre deux images : elle est calculée."""
    import importlib.util

    lecture = cv2.VideoCapture(entree)
    ok, premiere = lecture.read()
    if not ok:
        raise RuntimeError("vidéo illisible")
    h, w = premiere.shape[:2]
    n = 1
    while lecture.grab():
        n += 1
    voulues = plan_images(n, fps, vers)
    lecture = cv2.VideoCapture(entree)
    gardees, lue = {}, -1  # deux images à la fois : une longue vidéo ne remplit pas la mémoire

    def image(i):
        nonlocal lue
        while lue < i:
            ok, img = lecture.read()
            if not ok:
                return gardees[max(gardees)]
            lue += 1
            gardees[lue] = img
            gardees.pop(lue - 2, None)
        return gardees[i]

    reseau = None
    if interpoler and any(part for _, part in voulues):
        sys.path.insert(0, "/opt/rife")  # model.warplayer
        spec = importlib.util.spec_from_file_location("IFNet_HDv3", os.path.join(RIFE_DOSSIER, "IFNet_HDv3.py"))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        reseau = module.IFNet()
        poids = torch.load(os.path.join(RIFE_DOSSIER, "flownet.pkl"), map_location="cpu")
        reseau.load_state_dict({k.replace("module.", ""): v for k, v in poids.items()}, strict=False)
        reseau = reseau.cuda().eval()
    ph, pw = ((h - 1) // 64 + 1) * 64, ((w - 1) // 64 + 1) * 64
    y0, y1, x0, x1 = recadrage(w, h) or (0, h, 0, w)
    ecriture = subprocess.Popen(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{x1 - x0}x{y1 - y0}",
         "-r", f"{vers}", "-i", "-", "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p",
         sortie_sans_son],
        stdin=subprocess.PIPE,
    )

    def tenseur(x):
        t = torch.from_numpy(x).cuda().permute(2, 0, 1)[None].float() / 255.0
        return F.pad(t, (0, pw - w, 0, ph - h))

    with torch.no_grad():
        for k, (i, part) in enumerate(voulues):
            img = image(i)
            if part and reseau is not None:
                fusion = reseau(torch.cat((tenseur(img), tenseur(image(i + 1))), 1), part, [16, 8, 4, 2, 1])[2]
                img = (fusion[-1][0, :, :h, :w].clamp(0, 1) * 255).byte().permute(1, 2, 0).cpu().numpy()
            elif part >= 0.5:
                img = image(i + 1)
            ecriture.stdin.write(np.ascontiguousarray(img[y0:y1, x0:x1]).tobytes())
            if k % 12 == 0:
                etape("fluidite", 100 * k / len(voulues))
    ecriture.stdin.close()
    if ecriture.wait() != 0:
        raise RuntimeError("RIFE : écriture de la vidéo impossible")
    del reseau
    torch.cuda.empty_cache()


def secours(entree, sortie):
    """Finition impossible : au moins 30 images/s constantes et H.264, par ffmpeg seul."""
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", entree, "-map", "0:v:0", "-map", "0:a:0?", "-r", str(IMAGES_S),
         "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p", "-c:a", "copy",
         "-movflags", "+faststart", sortie],
        check=True,
    )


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
        courant, fps = entree, info["fps"]
        if fps > IMAGES_S + 0.01:
            # Trop d'images (combat joué x3) : ramené à 30 d'abord, la netteté a deux fois moins d'images à calculer
            etape("nettete", 0)
            courant, fps = os.path.join(tmp, "trente.mp4"), IMAGES_S
            rife(entree, courant, info["fps"], interpoler=avec_rife)
        elif recadrage(info["largeur"], info["hauteur"]):
            # Rogné avant la netteté : SeedVR2 ramenait 1920x1088 à 1904x1080
            y0, y1, x0, x1 = recadrage(info["largeur"], info["hauteur"])
            courant = os.path.join(tmp, "cadre.mp4")
            subprocess.run(
                ["ffmpeg", "-y", "-loglevel", "error", "-i", entree, "-an", "-vf", f"crop={x1 - x0}:{y1 - y0}:{x0}:{y0}",
                 "-c:v", "libx264", "-preset", "fast", "-crf", "10", "-pix_fmt", "yuv420p", courant],
                check=True,
            )
        if avec_seedvr:
            etape("nettete", 0)
            net = os.path.join(tmp, "net.mp4")
            lecture = cv2.VideoCapture(courant)
            images = int(lecture.get(cv2.CAP_PROP_FRAME_COUNT))
            lecture.release()
            if images > TRANCHE:
                seedvr_long(courant, net, min(hauteur, 2160), images, fps, tmp)
            else:
                seedvr(courant, net, min(hauteur, 2160))
            courant = net
            torch.cuda.empty_cache()
        etape("fluidite", 0)
        fluide = os.path.join(tmp, "fluide.mp4")
        rife(courant, fluide, fps, interpoler=avec_rife)  # déjà à 30 : seulement le cadre exact
        etape("son", 0)
        remettre_son(fluide, entree, sortie)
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
