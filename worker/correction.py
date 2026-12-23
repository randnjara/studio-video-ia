"""Correction d'une vidéo par masque : seule la zone peinte, entre deux moments, est refaite par VACE. Tout le reste de
l'image vient de la vidéo d'origine. Le calcul se fait sur un cadre serré autour de la zone, donc à une taille proche de
l'original ; il avance par morceaux de 81 images au plus, chacun partant de la dernière image corrigée."""

import os
import subprocess
import tempfile
import time

import cv2
import imageio_ffmpeg
import numpy as np
import requests
from PIL import Image

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
MORCEAU = 81
SURFACE = 832 * 480


def telecharger(url, chemin):
    with requests.get(url, stream=True, timeout=120) as r:
        r.raise_for_status()
        with open(chemin, "wb") as f:
            for m in r.iter_content(1 << 20):
                f.write(m)
    return chemin


def mesurer(chemin):
    """(images/s, matrice de couleur indiquée dans la vidéo ; BT.601 si rien n'est indiqué, comme les clips Wan)."""
    v = cv2.VideoCapture(chemin)
    fps = v.get(cv2.CAP_PROP_FPS)
    v.release()
    ligne = next((x for x in subprocess.run([FFMPEG, "-i", chemin], capture_output=True, text=True, errors="replace").stderr.splitlines() if "Video:" in x), "")
    return (fps if 5 <= fps <= 240 else 25.0), "bt709" if "bt709" in ligne else "bt601"


def cadre(masque):
    """(x, y, largeur, hauteur) autour de la zone, et (largeur, hauteur) du calcul, multiples de 16."""
    h, l = masque.shape
    ys, xs = np.where(masque)
    cote_x = min(l, max(480, 1.8 * (np.ptp(xs) + 1)))
    cote_y = min(h, max(480, 1.8 * (np.ptp(ys) + 1)))
    # Jamais plus de deux fois plus long que large : le modèle connaît mal les bandes étroites
    cote_x, cote_y = min(l, max(cote_x, cote_y / 2)), min(h, max(cote_y, cote_x / 2))
    e = min(1.0, (SURFACE / (cote_x * cote_y)) ** 0.5)
    cl, ch = max(16, int(cote_x * e) // 16 * 16), max(16, int(cote_y * e) // 16 * 16)
    gl, gh = min(l, round(cl / e)), min(h, round(ch / e))
    x = int(np.clip((xs.min() + xs.max() + 1 - gl) / 2, 0, l - gl))
    y = int(np.clip((ys.min() + ys.max() + 1 - gh) / 2, 0, h - gh))
    return (x, y, gl, gh), (cl, ch)


def morceaux(debut, fin, total, garder_debut=False, garder_fin=False, remplacer=False):
    """Suites (première image, dernière image, première gardée, dernière gardée) couvrant debut..fin (inclus). L'image juste
    avant et l'image juste après la correction, quand elles existent, restent telles quelles et guident le raccord.
    « remplacer » : elles montrent justement ce qui doit changer, le modèle recopierait l'ancien ; il part donc de rien."""
    a, garde_a = (debut - 1, True) if debut > 0 else (0, garder_debut)
    b, garde_b = (fin + 1, True) if fin < total - 1 else (total - 1, garder_fin)
    if remplacer:
        a, garde_a, b, garde_b = debut, False, fin, False
    sortie = []
    while True:
        z = min(b, a + MORCEAU - 1)
        # Pas de dernier morceau minuscule
        if z < b and b - z < 16:
            z = a + (b - a) // 2
        sortie.append((a, z, garde_a, garde_b if z == b else False))
        if z == b:
            return sortie
        a, garde_a = z, True


def en_octets(image):
    """Image rendue par diffusers (tableau de 0 à 1, ou image PIL) → RGB sur 8 bits."""
    a = np.asarray(image)
    return (a.clip(0, 1) * 255).round().astype(np.uint8) if a.dtype.kind == "f" else a[..., :3]


def corriger(entree, calculer, signaler):
    debut_calcul = time.time()
    with tempfile.TemporaryDirectory() as tmp:
        source = telecharger(entree["video_url"], os.path.join(tmp, "source.mp4"))
        fps, matrice = mesurer(source)
        premiere = subprocess.run([FFMPEG, "-loglevel", "error", "-i", source, "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "-"], capture_output=True).stdout
        vue = cv2.imdecode(np.frombuffer(premiere, np.uint8), cv2.IMREAD_COLOR) if premiere else None
        if vue is None:
            return {"error": "Vidéo illisible."}
        h, l = (x // 2 * 2 for x in vue.shape[:2])
        total = imageio_ffmpeg.count_frames_and_secs(source)[0]

        peint = cv2.imread(telecharger(entree["masque_url"], os.path.join(tmp, "masque.png")), cv2.IMREAD_GRAYSCALE)
        if peint is None:
            return {"error": "Masque illisible."}
        peint = cv2.resize(peint, (l, h), interpolation=cv2.INTER_LINEAR) > 100
        if not peint.any():
            return {"error": "Le masque est vide : peignez la zone à corriger."}
        bord = max(5, round(min(l, h) * 0.02)) | 1
        zone = cv2.dilate(peint.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * bord + 1,) * 2))
        # Bord fondu, nul au bord de la zone refaite
        fondu = np.clip(cv2.distanceTransform(cv2.copyMakeBorder(zone, 1, 1, 1, 1, cv2.BORDER_REPLICATE), cv2.DIST_L2, 5)[1:-1, 1:-1] / bord, 0, 1)
        (x, y, gl, gh), (cl, ch) = cadre(zone)
        ici = np.s_[y : y + gh, x : x + gl]
        zc = cv2.resize(zone[ici], (cl, ch), interpolation=cv2.INTER_NEAREST) > 0
        alpha = fondu[ici][..., None].astype(np.float32)
        cree, garde = Image.fromarray(zc.astype(np.uint8) * 255), Image.new("L", (cl, ch), 0)

        a = max(0, min(total - 1, round(float(entree.get("debut") or 0) * fps)))
        b = max(a, min(total - 1, round(float(entree.get("fin") or total / fps) * fps)))
        if b - a < 4:
            a, b = max(0, a - 4), min(total - 1, b + 4)
        suites = morceaux(a, b, total, bool(entree.get("garder_debut")), bool(entree.get("garder_fin")), bool(entree.get("remplacer")))

        lecture = subprocess.Popen([FFMPEG, "-loglevel", "error", "-nostdin", "-i", source, "-an", "-vsync", "0", "-vf", f"scale={l}:{h}:flags=lanczos+accurate_rnd+full_chroma_int", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
        fini = os.path.join(tmp, "fini.mp4")
        # Couleurs inchangées : la vidéo garde la même matrice, indiquée ou non, que l'original
        marque = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"] if matrice == "bt709" else []
        ecriture = subprocess.Popen([FFMPEG, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{l}x{h}", "-r", f"{fps:.5f}", "-i", "-", "-vf", f"scale={l}:{h}:flags=accurate_rnd+full_chroma_int:out_color_matrix={matrice}:out_range=tv",
                                     "-c:v", "libx264", "-preset", "medium", "-crf", "12", "-pix_fmt", "yuv420p", *marque, "-movflags", "+faststart", fini], stdin=subprocess.PIPE)
        lire = lambda: np.frombuffer(d, np.uint8).reshape(h, l, 3) if len(d := lecture.stdout.read(l * h * 3)) == l * h * 3 else None
        ecrites = 0

        def ecrire(im):
            nonlocal ecrites, derniere
            ecriture.stdin.write(np.ascontiguousarray(im).tobytes())
            derniere, ecrites = im, ecrites + 1

        derniere = None
        for _ in range(suites[0][0]):
            ecrire(lire())
        reste = None  # dernière image du morceau précédent, déjà corrigée et pas encore écrite
        for k, (d0, d1, ga, gb) in enumerate(suites):
            lot = [reste] if reste is not None else []
            while len(lot) < d1 - d0 + 1 and (im := lire()) is not None:
                lot.append(im)
            utiles = len(lot)
            compte = max(5, -(-(utiles - 1) // 4) * 4 + 1)
            serre = [cv2.resize(im[ici], (cl, ch), interpolation=cv2.INTER_AREA) for im in lot]
            gardees = {0} if ga else set()
            if gb:
                gardees.add(utiles - 1)
            images, masques = [], []
            for i in range(compte):
                im = serre[min(i, utiles - 1)]
                if min(i, utiles - 1) in gardees:
                    images.append(Image.fromarray(im))
                    masques.append(garde)
                else:
                    vide = im.copy()
                    vide[zc] = 128
                    images.append(Image.fromarray(vide))
                    masques.append(cree)
            signaler("calcul", 100 * k / len(suites), f"zone corrigée, morceau {k + 1}/{len(suites)}", forcer=True)
            faites = [en_octets(im) for im in calculer(images, masques, cl, ch, f"zone corrigée {k + 1}/{len(suites)}")][:utiles]
            # Même teinte que l'original, mesurée tout autour de la zone
            autour = (cv2.dilate(zc.astype(np.uint8), np.ones((25, 25), np.uint8)) > 0) & ~zc
            ecart = np.mean([s[autour].astype(np.float32).mean(0) - f[autour].astype(np.float32).mean(0) for s, f in zip(serre, faites)], axis=0) if autour.any() else 0
            corrigees = []
            for i, im in enumerate(lot):
                if i in gardees:
                    corrigees.append(im)
                    continue
                f = cv2.resize(np.clip(faites[i] + ecart, 0, 255).astype(np.uint8), (gl, gh), interpolation=cv2.INTER_CUBIC)
                neuf = im.copy()
                neuf[ici] = (alpha * f + (1 - alpha) * im[ici]).round().astype(np.uint8)
                corrigees.append(neuf)
            fin_ici = k == len(suites) - 1
            for im in corrigees if fin_ici else corrigees[:-1]:
                ecrire(im)
            reste = None if fin_ici else corrigees[-1]
        while (im := lire()) is not None:
            ecrire(im)
        ecriture.stdin.close()
        lecture.wait()
        if ecriture.wait():
            return {"error": "Écriture de la vidéo corrigée impossible."}
        signaler("envoi", None, "dépôt de la vidéo corrigée", forcer=True)
        with open(fini, "rb") as f:
            r = requests.put(entree["upload_url"], data=f, headers={"Content-Type": "video/mp4", "x-upsert": "true"}, timeout=600)
        if not r.ok:
            return {"error": f"Envoi de la vidéo refusé ({r.status_code}) : {r.text[:200]}"}
        sortie = {"video_path": entree["video_path"], "secondes": round(time.time() - debut_calcul, 1), "images": ecrites, "corrigees": b - a + 1, "cadre": [x, y, gl, gh], "calcul": f"{cl}x{ch}"}
        if entree.get("last_frame_upload_url") and derniere is not None:
            jpg = cv2.imencode(".jpg", derniere[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 95])[1].tobytes()
            r = requests.put(entree["last_frame_upload_url"], data=jpg, headers={"Content-Type": "image/jpeg", "x-upsert": "true"}, timeout=120)
            if r.ok:
                sortie["last_frame_path"] = entree["last_frame_path"]
        return sortie
