"""Montage du menu « Action & Combat Studio » : les séquences bout à bout, chacune à sa vitesse (ralenti calculé image par
image, RIFE), à la taille et à la cadence voulues, avec les bruits de coups posés quand un coup touche à l'image
(contacts.py) et la voix ou la musique importée. Aucune étape de netteté."""

import json
import os
import subprocess
import sys
import wave

import cv2
import numpy as np

import imageio_ffmpeg

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
FORMATS = {"16:9": (16, 9), "9:16": (9, 16), "1:1": (1, 1)}


def ffmpeg(*args):
    r = subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-nostdin", *args], capture_output=True, text=True, errors="replace")
    if r.returncode:
        raise RuntimeError(f"Montage : {r.stderr[-250:]}")


def mesurer(chemin):
    c = cv2.VideoCapture(chemin)
    n, fps = int(c.get(cv2.CAP_PROP_FRAME_COUNT)), c.get(cv2.CAP_PROP_FPS)
    l, h = int(c.get(cv2.CAP_PROP_FRAME_WIDTH)), int(c.get(cv2.CAP_PROP_FRAME_HEIGHT))
    c.release()
    if not n or not fps:
        raise RuntimeError("Une séquence est illisible.")
    return n, fps, l, h


def places(n, fps, vitesse, ips, sauter=0):
    """Pour chaque image de sortie : sa place (à virgule) dans les images de la séquence. sauter : images de tête retirées."""
    utiles = n - sauter
    total = max(1, round(utiles / fps / vitesse * ips))
    return [min(n - 1, sauter + k * vitesse * fps / ips) for k in range(total)]


RESEAU = {}


def entre(a, b, part):
    """Image calculée entre deux images (RIFE 4.7, le même que le serveur vidéo : réglé pour les gestes rapides)."""
    import torch
    import torch.nn.functional as F

    if "net" not in RESEAU:
        from rife_arch import IFNet

        net = IFNet(arch_ver="4.7")
        net.load_state_dict(torch.load("/app/modeles/rife47.pth", map_location="cpu", weights_only=False))
        RESEAU["net"] = net.eval().cuda()
    h, l = a.shape[:2]
    t = lambda im: F.pad(torch.from_numpy(np.ascontiguousarray(im)).cuda().permute(2, 0, 1)[None].float() / 255.0, (0, -l % 64, 0, -h % 64))
    with torch.inference_mode():
        r = RESEAU["net"](t(a), t(b), torch.full((1, 1, 1, 1), float(part), device="cuda"), [16, 8, 4, 2], True, False)
    return (r[0, :, :h, :l].clamp(0, 1) * 255).round().byte().permute(1, 2, 0).cpu().numpy()


def images(chemin, positions, interpoler=entre):
    """Images RGB aux places voulues, en lisant la séquence une seule fois."""
    c = cv2.VideoCapture(chemin)
    lues, i = {}, -1
    try:
        for p in positions:
            bas = int(p + 1e-6)
            part = p - bas
            haut = bas + (part > 0.03)
            while i < haut:
                ok, im = c.read()
                if not ok:
                    break
                i += 1
                lues[i] = cv2.cvtColor(im, cv2.COLOR_BGR2RGB)
                lues.pop(i - 3, None)
            a = lues.get(bas, lues[max(lues)])
            b = lues.get(haut, a)
            yield b if part > 0.97 else a if part <= 0.03 or b is a else interpoler(a, b, part)
    finally:
        c.release()


def cadrage(l, h, format_, cote):
    a, b = FORMATS.get(format_, (l, h))
    gl, gh = (round(h * a / b), h) if l * b > h * a else (l, round(l * b / a))
    e = cote / min(gl, gh)
    return (round(gl * e / 2) * 2, round(gh * e / 2) * 2)


def bruits(chemin, vitesse, duree, texte, graine):
    """Bruits de coups et cris d'une séquence, (2, échantillons) à 48 kHz, et leurs instants."""
    import son_combat as s
    from lames import LAME, metal

    n = round(duree * s.TAUX)
    if LAME.search(texte):
        r = subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lames.py"), "--json", chemin], capture_output=True, text=True, timeout=600)
        try:
            instants = [t / vitesse for t in json.loads(r.stdout.strip().splitlines()[-1])]
        except Exception:
            print("Chocs de lames non cherchés :", r.stderr[-200:], flush=True)
            instants = []
        son = np.zeros((2, n), np.float32)
        for k, t in enumerate(instants):
            s.poser(son, metal(graine + k), int(t * s.TAUX), 0.6)
        return son, instants
    s.CHOCS_MAX = 60  # pas de limite au nombre de coups d'une séquence
    # À part : un plantage de la lecture d'image ne doit jamais faire perdre la vidéo
    r = subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "contacts.py"), "--json", chemin, "1"], capture_output=True, text=True, timeout=600)
    try:
        vus = json.loads(r.stdout.strip().splitlines()[-1]) or []
    except Exception:
        print("Coups non cherchés sur l'image :", r.stderr[-200:], flush=True)
        vus = []
    if not vus:
        return np.zeros((2, n), np.float32), []
    son, instants = s.son_combat(np.zeros((2, n), np.float32), 1, texte, graine, True, [(t / vitesse, c, g) for t, c, g in vus])
    return son, instants


def son_de(chemin, vitesse, duree):
    """Le son d'une séquence qui en a déjà un (LTX), à sa vitesse ; None si elle est muette."""
    f, v = [], vitesse
    while v < 0.5:
        f, v = [*f, "atempo=0.5"], v / 0.5
    while v > 2:
        f, v = [*f, "atempo=2"], v / 2
    r = subprocess.run([FFMPEG, "-loglevel", "error", "-nostdin", "-i", chemin, "-map", "0:a:0", "-af", ",".join([*f, f"atempo={v}"]), "-ar", "48000", "-ac", "2", "-f", "f32le", "-"], capture_output=True)
    if r.returncode or not r.stdout:
        return None
    s, n = np.frombuffer(r.stdout, np.float32).reshape(-1, 2).T, round(duree * 48000)
    return np.pad(s[:, :n], ((0, 0), (0, max(0, n - s.shape[1]))))


def ecrire_wav(chemin, son, taux=48000):
    with wave.open(chemin, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(taux)
        w.writeframes((np.clip(son, -1, 1).T * 32767).astype("<i2").tobytes())


def monter(clips, sortie, dossier, ips=30, format_=None, cote=1080, bruitage=True, son=None, graine=0, avancer=lambda p: None, interpoler=entre):
    """clips : [{fichier, vitesse, texte, combat, coupe}] (coupe : nouveau plan, ne part pas de la fin d'avant). son : fichier importé (voix ou musique), posé par-dessus. Rend un résumé."""
    infos = [mesurer(c["fichier"]) for c in clips]
    l, h = infos[0][2:]
    fl, fh = cadrage(l, h, format_, cote)
    # La première image d'une séquence enchaînée est la dernière de la précédente : montrée une seule fois
    plans = [places(n, fps, c.get("vitesse") or 1, ips, 1 if k and not c.get("coupe") and n > 2 else 0) for k, (c, (n, fps, _, _)) in enumerate(zip(clips, infos))]
    total, faites = sum(map(len, plans)), 0
    muette = os.path.join(dossier, "muette.mp4")
    p = subprocess.Popen([FFMPEG, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{fl}x{fh}", "-r", str(ips), "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv",
                          "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", muette], stdin=subprocess.PIPE)
    try:
        for c, positions in zip(clips, plans):
            for im in images(c["fichier"], positions, interpoler):
                e = max(fl / im.shape[1], fh / im.shape[0])
                g = cv2.resize(im, (max(fl, round(im.shape[1] * e)), max(fh, round(im.shape[0] * e))), interpolation=cv2.INTER_LANCZOS4 if e > 1 else cv2.INTER_AREA)
                y, x = (g.shape[0] - fh) // 2, (g.shape[1] - fl) // 2
                p.stdin.write(np.ascontiguousarray(g[y : y + fh, x : x + fl]).tobytes())
                faites += 1
                if faites % 15 == 0:
                    avancer(100 * faites / total)
        p.stdin.close()
    except BaseException:
        p.kill()
        raise
    if p.wait():
        raise RuntimeError("Écriture de la vidéo impossible.")
    coups, pistes, sonore = [], [], False
    if bruitage:
        debut = 0.0
        for k, (c, positions) in enumerate(zip(clips, plans)):
            duree = len(positions) / ips
            propre = son_de(c["fichier"], c.get("vitesse") or 1, duree)
            if propre is not None:
                piste, sonore = propre, True
            elif c.get("combat"):
                piste, instants = bruits(c["fichier"], c.get("vitesse") or 1, duree, c.get("texte") or "", graine + k)
                coups += [round(debut + t, 2) for t in instants]
            else:
                piste = np.zeros((2, round(duree * 48000)), np.float32)
            pistes.append(piste)
            debut += duree
    entrees, filtres = [], []
    if coups or sonore:
        ecrire_wav(os.path.join(dossier, "coups.wav"), np.concatenate(pistes, 1))
        entrees += ["-i", os.path.join(dossier, "coups.wav")]
        filtres.append("[1:a]anull[a1]")
    if son:
        entrees += ["-i", son]
        # Le son importé reste sous les coups, qui doivent être bien entendus
        filtres.append(f"[{len(entrees) // 2}:a]aresample=48000,volume={0.55 if coups or sonore else 1}[a2]")
    d = f"{total / ips:.3f}"
    if filtres:
        noms = "".join(f[f.rindex("["):] for f in filtres)
        ffmpeg("-i", muette, *entrees, "-filter_complex", ";".join(filtres) + f";{noms}amix=inputs={len(filtres)}:normalize=0:duration=longest,alimiter=limit=0.95,apad[a]", "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", d, "-movflags", "+faststart", sortie)
    else:
        ffmpeg("-i", muette, "-c", "copy", "-movflags", "+faststart", sortie)
    # Une place à virgule est une image calculée entre deux autres : elle rend le film plus fluide, jamais plus rapide
    fiche = [{"images": n, "ips": round(fps, 2), "vitesse": c.get("vitesse") or 1, "images_montees": len(q), "images_interpolees": sum(1 for x in q if 0.02 < x % 1 < 0.98), "duree": round(len(q) / ips, 2)}
             for c, (n, fps, _, _), q in zip(clips, infos, plans)]
    return {"images": total, "duree": round(total / ips, 2), "taille": f"{fl}x{fh}", "fps": ips, "coups": coups, "sequences": fiche}


if __name__ == "__main__":
    # Essai sur le processeur : durées, ralenti, enchaînement, son (sans RIFE : fondu simple à la place)
    import tempfile

    assert len(places(81, 16, 1, 30)) == 152 and len(places(81, 16, 0.5, 30)) == 304 and places(81, 16, 1, 16)[:3] == [0, 1, 2] and places(81, 16, 1, 16, 1)[0] == 1
    assert cadrage(832, 480, "16:9", 1080) == (1920, 1080) and cadrage(480, 832, "9:16", 720) == (720, 1280)
    with tempfile.TemporaryDirectory() as d:
        for k in (0, 1):
            ffmpeg("-f", "lavfi", "-i", "testsrc=s=320x180:r=16:d=2", os.path.join(d, f"{k}.mp4"))
        ffmpeg("-f", "lavfi", "-i", "sine=440:d=1", os.path.join(d, "son.wav"))
        fondu = lambda a, b, p: (a * (1 - p) + b * p).astype(np.uint8)
        ffmpeg("-f", "lavfi", "-i", "testsrc=s=320x180:r=24:d=1", "-f", "lavfi", "-i", "sine=300:d=1", "-shortest", os.path.join(d, "s.mp4"))
        assert son_de(os.path.join(d, "0.mp4"), 1, 2) is None and abs(son_de(os.path.join(d, "s.mp4"), 0.25, 4)).max() > 0.05
        clips = [{"fichier": os.path.join(d, "0.mp4"), "vitesse": 1, "combat": True, "texte": "x"}, {"fichier": os.path.join(d, "1.mp4"), "vitesse": 0.5}]
        r = monter(clips, os.path.join(d, "f.mp4"), d, format_="16:9", cote=360, son=os.path.join(d, "son.wav"), interpoler=fondu)
        n, fps, l, h = mesurer(os.path.join(d, "f.mp4"))
        assert (n, l, h) == (r["images"], 640, 360) and abs(r["duree"] - (2 + 31 / 16 * 2)) < 0.05 and fps == 30, (r, n, fps)
        print("montage : OK", r)
