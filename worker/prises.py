"""Prise d'un objet en Lip-sync (LongCat part d'une image où la main est déjà sur l'objet) : contrôle des clips et montage.
Sans modèle ni carte graphique : tout se lit dans les images."""

import os
import subprocess
import tempfile

import numpy as np
import requests

LARGEUR = 540
IPS = 25


def lire(chemin, debut=0, fin=None):
    """Images RVB d'une vidéo, à sa taille, à 25 images/s."""
    import cv2

    video, images = cv2.VideoCapture(chemin), []
    fps, k = video.get(cv2.CAP_PROP_FPS) or IPS, 0
    lues = []
    while True:
        ok, image = video.read()
        if not ok:
            break
        lues.append(image)
    video.release()
    total = round(len(lues) * IPS / fps)
    for k in range(total):
        if k >= debut and (fin is None or k < fin):
            images.append(lues[min(len(lues) - 1, round(k * fps / IPS))][..., ::-1])
    return images


def petite(image):
    import cv2

    h = round(image.shape[0] * LARGEUR / image.shape[1])
    return cv2.GaussianBlur(cv2.resize(image, (LARGEUR, h), interpolation=cv2.INTER_AREA), (0, 0), 2).astype("f4")


def decale(base, image, x0, x1, y0, y1, marge):
    """Plus petit écart entre un morceau du début et l'image, en le cherchant tout près : le cadre bouge un peu tout seul."""
    import cv2

    h, l = base.shape[:2]
    x0, x1, y0, y1 = max(0, x0), min(l, x1), max(0, y0), min(h, y1)
    modele = base[y0:y1, x0:x1]
    zone = image[max(0, y0 - marge) : y1 + marge, max(0, x0 - marge) : x1 + marge]
    if modele.shape[1] < 6 or modele.shape[0] < 6:
        return 0.0
    return float(np.sqrt(cv2.matchTemplate(zone, modele, cv2.TM_SQDIFF).min() / modele.size))


def suivre(images, place):
    """Par image (une sur deux) : écart à la place de l'objet depuis le début, et nombre de voisins partis (en largeurs
    d'objet). La comparaison se fait avec la première image du clip lui-même."""
    base = petite(images[0])
    h, l = base.shape[:2]
    x0, y0, x1, y1 = place[0] * l / 1000, place[1] * h / 1000, place[2] * l / 1000, place[3] * h / 1000
    larg, haut = x1 - x0, y1 - y0
    # Le bas des objets : la main, posée sur le haut, ne compte pas
    a, b, marge = round(y0 + 0.5 * haut), round(y1 - 0.05 * haut), max(6, round(0.22 * larg))
    pas = larg / 2
    blocs = [round(x) for x in np.arange(x1 + 0.1 * larg, min(l, x1 + 3.2 * larg) - pas, pas)]
    blocs += [round(x) for x in np.arange(x0 - 0.1 * larg - pas, max(0, x0 - 3.2 * larg), -pas)]
    sortie = []
    for i in range(0, len(images), 2):
        image = petite(images[i])
        ici = decale(base, image, round(x0 + 0.1 * larg), round(x1 - 0.1 * larg), a, b, marge)
        partis = [x for x in blocs if decale(base, image, x, round(x + pas), a, b, marge) > 38]
        # Un voisin emporté vide au moins deux morceaux côte à côte ; un seul, c'est l'ombre du bras ou un reflet
        partis = [x for x in partis if any(0 < abs(x - y) < 1.5 * pas for y in partis)]
        sortie.append((i, ici, len(partis) / 2))
    return sortie


def juger(images, place, attente=False):
    """Note d'un clip (0 = parfait) et ce qui ne va pas : l'objet est pris, et lui seul. « attente » : la main reste sur
    l'objet, rien ne doit bouger."""
    s = suivre(images, place)
    if attente:
        bouge = float(np.mean([ici > 38 or voisins >= 0.5 for _, ici, voisins in s]))
        return 9 * bouge, ["l'objet est pris trop tôt"] if bouge else []
    parti = [k for k, ici, _ in s if ici > 38]
    if len(parti) < 5:
        return 9.0, ["l'objet n'est pas pris"]
    # Un voisin emporté laisse un trou pendant tout le geste ; une main qui passe devant, non
    voisins = float(np.median([v for k, _, v in s if parti[0] <= k <= parti[-1]]))
    return voisins, ["un autre objet bouge aussi"] if voisins >= 0.5 else []


def raccorder(images, coupe):
    """À la jonction de deux clips, la main passe d'un objet à l'autre : les trois images du passage sont calculées entre les
    voisines (RIFE), au lieu d'un saut en une image. Le nombre d'images ne change pas."""
    from amelioration import en_images, en_tenseur, fluidifier

    avant, apres = coupe - 2, coupe + 2
    if avant < 0 or apres >= len(images):
        return images
    entre = en_images(fluidifier(fluidifier(en_tenseur([images[avant], images[apres]]))))  # 2 → 3 → 5 images
    images[avant + 1 : apres] = [np.asarray(i) for i in entre[1:-1]]
    return images


def corps_de(image):
    """Points du corps et des mains (en parts de l'image) et leur sûreté ; None si personne n'est vu."""
    import cv2
    import pose

    if "prises" not in RESEAUX:
        RESEAUX["prises"] = {m: cv2.dnn.readNetFromONNX(m) for m in (pose.DETECTEUR, pose.POSE)}  # processeur : cet OpenCV n'a pas CUDA
    pose._reseaux.update(RESEAUX["prises"])
    bgr = np.ascontiguousarray(image[..., ::-1])
    gens = pose.personnes(bgr)
    if not len(gens):
        return None
    pts, conf = pose.points(bgr, gens[0])
    return np.asarray(pts) / np.array([image.shape[1], image.shape[0]]), np.asarray(conf)


RESEAUX = {}


def debut_du_geste(images, place):
    """Dernière image où l'objet est encore exactement à sa place, avant d'être pris ; None s'il ne l'est jamais."""
    s = suivre(images, place)
    pris = next((i for i, (_, ici, _) in enumerate(s) if ici > 38), None)
    if pris is None:
        return None
    return max([k for k, ici, _ in s[:pris] if ici <= 12], default=0)


def bande_du_cou(images, corps):
    """Zone entre le menton et la poitrine où l'on passe de la tête au corps (parts de la hauteur) : son haut, puis son bas
    pour chaque image refaite. Elle s'arrête au-dessus des mains et de l'objet : dans la bande, ils laisseraient une trace sur
    la poitrine. corps : {image de la tête : image du corps}."""
    ks, pas, lus = sorted(corps), 4, {}
    for k in sorted({round(v / pas) * pas for v in [*corps, *corps.values()]}):
        k = min(k, len(images) - 1)
        lu = corps_de(images[k])
        if lu is not None and lu[1][[0, 5, 6]].min() >= 0.3:
            lus[k] = lu
    if not lus:
        raise RuntimeError("épaules non vues")
    reperes = [(q[[5, 6], 1].mean(), q[[5, 6], 1].mean() - q[0, 1], q[[5, 6], 0].min(), q[[5, 6], 0].max()) for q, _ in lus.values()]
    epaules, d, gauche, droite = (float(v) for v in np.median(np.array(reperes), 0))
    haut, large = epaules - 0.15 * d, 1.15 * d

    def mains(k):
        """Hauteur de la main la plus haute devant le buste, vers cette image."""
        hautes = [haut + large]
        for i, (pts, conf) in lus.items():
            m = pts[91:133][conf[91:133] > 0.45]
            m = m[(m[:, 0] > gauche) & (m[:, 0] < droite)]
            if abs(i - k) <= pas and len(m) > 5:
                hautes.append(float(np.sort(m[:, 1])[2]))
        return min(hautes)

    bas = np.array([min(mains(k), mains(corps[k])) for k in ks])
    for i in range(0, len(ks), 3):
        bas[i : i + 3] = np.minimum(bas[i : i + 3], ligne_etrangere(images[ks[i]], images[corps[ks[i]]], haut, float(bas[i : i + 3].min()), gauche, droite))
    # D'une image à l'autre, la bande change doucement, sans jamais descendre sur une main
    large_ = np.pad(bas, 5, "edge")
    bas = np.array([large_[i : i + 11].min() for i in range(len(bas))])
    large_ = np.pad(bas, 4, "edge")
    bas = np.array([large_[i : i + 9].mean() for i in range(len(bas))]) - 0.012
    print(f"Objet reposé : bande de {haut:.3f} à {bas.min():.3f}-{bas.max():.3f} (au plus {haut + large:.3f})", flush=True)
    return haut, dict(zip(ks, bas.tolist())), gauche, droite, bool(bas.min() - haut >= 0.2 * large)


def ligne_etrangere(tete, corps, haut, bas, gauche, droite):
    """Première hauteur où passe devant le buste une couleur que l'autre image n'a nulle part tout près : l'objet."""
    import cv2

    a, b = petite(tete), petite(corps)
    h, l = a.shape[:2]
    y0, y1, x0, x1, m = int(haut * h), int(bas * h) + 1, int(gauche * l), int(droite * l), 40
    if y1 - y0 < 8:
        return bas
    lignes = []
    for p, q in ((a, b), (b, a)):
        zone, fond = p[y0:y1, x0:x1], np.pad(q, ((m, m), (m, m), (0, 0)), "edge")
        d = np.full(zone.shape[:2], 999.0, "f4")
        for dy in range(-20, 21, 5):
            for dx in range(-m, m + 1, 5):
                d = np.minimum(d, np.abs(zone - fond[y0 + m + dy : y1 + m + dy, x0 + m + dx : x1 + m + dx]).max(-1))
        vues = np.flatnonzero(cv2.morphologyEx((d > 40).astype("uint8"), cv2.MORPH_OPEN, np.ones((9, 9), "uint8")).any(1))
        if len(vues):
            lignes.append(haut + float(vues[0]) / h)
    return min(lignes, default=bas)


def decalages(images, corps, haut, bas, gauche, droite):
    """De combien le buste a bougé (pixels) entre chaque image de la tête et celle du corps qu'elle va recevoir."""
    import cv2

    h, l = petite(images[0]).shape[:2]
    y0, y1, x0, x1, m, v = int(haut * h), int(min(bas.values()) * h), int(gauche * l), int(droite * l), round(0.12 * l), round(0.05 * l)
    x0, x1 = max(m, x0), min(l - m, x1)
    suite = []
    for k in sorted(corps):
        tete, buste = petite(images[k]), petite(images[corps[k]])
        c = cv2.matchTemplate(buste[max(0, y0 - v) : y1 + v, x0 - m : x1 + m], tete[y0:y1, x0:x1], cv2.TM_CCOEFF_NORMED)
        _, _, _, (x, y) = cv2.minMaxLoc(c)
        suite.append((x - m, y - min(v, y0)))
    # Suivi régulier : une mesure isolée fausse ne fait pas sauter la tête
    suite = np.array(suite, "f4") * images[0].shape[1] / l
    large = np.pad(suite, ((4, 4), (0, 0)), "edge")
    suite = np.array([np.median(large[i : i + 9], 0) for i in range(len(suite))])
    large = np.pad(suite, ((4, 4), (0, 0)), "edge")
    poids = np.exp(-0.5 * (np.arange(-4, 5) / 2.0) ** 2)
    suite = np.array([(large[i : i + 9] * poids[:, None]).sum(0) / poids.sum() for i in range(len(suite))], "f4")
    return suite * np.clip(np.arange(1, len(suite) + 1) / 4, 0, 1)[:, None]


def deplacer(image, dx, dy, gauche, droite):
    """La personne (tête et épaules) glisse de (dx, dy) pixels ; loin d'elle, le décor reste où il est."""
    import cv2

    h, l = image.shape[:2]
    x = np.arange(l, dtype="f4") / l
    cote = np.clip(1 - (np.abs(x - (gauche + droite) / 2) - 0.6 * (droite - gauche)) / 0.16, 0, 1)
    w = np.broadcast_to((cote * cote * (3 - 2 * cote)).astype("f4"), (h, l))
    gx, gy = np.meshgrid(np.arange(l, dtype="f4"), np.arange(h, dtype="f4"))
    return cv2.remap(np.ascontiguousarray(image), gx - np.float32(dx) * w, gy - np.float32(dy) * w, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def reposer(images, depart=0, bande=None):
    """L'objet est rendu exactement à sa place : la main refait à l'envers le chemin par lequel elle l'a pris, et la dernière
    image est celle où elle allait le prendre (« depart »). LongCat, lui, le repose quand il veut, ou jamais (1 clip sur 8, essais du 23/12/2026).
    Seul le corps revient en arrière : la tête, donc la bouche et la voix, reste celle du clip, dans l'ordre. Elle est d'abord
    remise d'aplomb sur les épaules (« decalages »). Entre les deux,
    du cou à la poitrine, RIFE passe de l'une à l'autre (un instant différent à chaque hauteur)."""
    import torch

    import amelioration as a

    n = len(images)
    pivot = (n - 1 + depart) // 2
    corps = {k: max(depart, 2 * pivot - k) for k in range(pivot + 1, n)}
    haut, bas, gauche, droite, assez = bande or bande_du_cou(images, corps)
    if not assez:
        return None
    h, l = images[0].shape[:2]
    y = np.arange(h) / h
    monte = lambda v: (lambda t: t * t * (3 - 2 * t))(np.clip(v, 0, 1)).astype("f4")  # noqa: E731
    colonne = lambda v: torch.from_numpy(v)[None, None, :, None].repeat(1, 1, 1, l).to(a.APPAREIL)  # noqa: E731
    glisse = decalages(images, corps, haut, bas, gauche, droite)
    a.fluidifier(a.en_tenseur([im[:64, :64] for im in images[:2]]))  # charge RIFE
    sortie = list(images[: pivot + 1])
    with torch.inference_mode():
        for k in range(pivot + 1, n):
            part = (bas[k] - haut) * 0.3
            instant = colonne(monte((y - haut - part / 2) / (bas[k] - haut - part)))
            # Aux deux bouts de la bande, on revient doucement aux images exactes
            dehors_haut, dehors_bas = colonne(1 - monte((y - haut) / part)), colonne(monte((y - bas[k] + part) / part))
            dessus = deplacer(images[k], *glisse[k - pivot - 1], gauche, droite)
            tete, dessous = a.en_tenseur([dessus]), a.en_tenseur([images[corps[k]]])
            milieu = a.EN_MEMOIRE["rife"](tete, dessous, instant, [16, 8, 4, 2], True, False).clamp(0, 1)
            image = milieu * (1 - dehors_haut - dehors_bas).clamp(0, 1) + tete * dehors_haut + dessous * dehors_bas
            sortie.append(np.asarray(a.en_images(image)[0]))
    return sortie


def monter(clips, total, voix, sortie):
    """clips : [(fichier, première image du clip, première image dans la vidéo)] ; chaque clip va jusqu'au suivant.
    La voix d'origine est posée entière, une seule fois."""
    images, coupes = [], []
    for i, (fichier, depuis, place) in enumerate(clips):
        fin = clips[i + 1][2] if i + 1 < len(clips) else total
        morceau = lire(fichier, depuis, depuis + fin - place)
        if not morceau:
            raise RuntimeError(f"clip {i + 1} trop court")
        morceau += [morceau[-1]] * (fin - place - len(morceau))
        if i:
            coupes.append(len(images))
        images += morceau
    for c in coupes:
        images = raccorder(images, c)
    ecrire(images, sortie, voix)
    h, l = images[0].shape[:2]
    return len(images), f"{l}x{h}"


def ecrire(images, sortie, voix=None):
    """Vidéo presque sans perte (une finition passe encore après), avec la voix si elle est donnée."""
    from imageio_ffmpeg import get_ffmpeg_exe

    h, l = images[0].shape[:2]
    son = ["-i", voix, "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "192k", "-af", "apad"] if voix else []
    p = subprocess.Popen([get_ffmpeg_exe(), "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{l}x{h}", "-r", str(IPS), "-i", "-", *son,
                          "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", "-t", f"{len(images) / IPS:.3f}", "-movflags", "+faststart", sortie], stdin=subprocess.PIPE)
    for image in images:
        p.stdin.write(np.ascontiguousarray(image).tobytes())
    p.stdin.close()
    if p.wait():
        raise RuntimeError("vidéo impossible à écrire (ffmpeg)")


def ffmpeg(*args):
    from imageio_ffmpeg import get_ffmpeg_exe

    r = subprocess.run([get_ffmpeg_exe(), "-y", "-loglevel", "error", *args], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f"ffmpeg : {r.stderr[-200:]}")


def prendre(url, chemin):
    r = requests.get(url, timeout=300)
    r.raise_for_status()
    with open(chemin, "wb") as f:
        f.write(r.content)
    return chemin


def deposer(url, chemin, genre):
    with open(chemin, "rb") as f:
        r = requests.put(url, data=f, headers={"Content-Type": genre, "x-upsert": "true"}, timeout=300)
    if not r.ok:
        raise RuntimeError(f"dépôt refusé ({r.status_code})")


def travail(entree):
    """Les trois petits travaux de la prise d'objet (mode « prise »), sans modèle :
    « couper » : la voix en un morceau par objet ; « controler » : le geste d'un clip, l'objet reposé s'il le faut, et
    la dernière image utile ;
    « monter » : les clips bout à bout sous la voix d'origine."""
    action = entree.get("action")
    with tempfile.TemporaryDirectory() as d:
        if action == "couper":
            voix = prendre(entree["audio_url"], os.path.join(d, "voix"))
            for i, m in enumerate(entree["morceaux"]):
                wav = os.path.join(d, f"{i}.wav")
                ffmpeg("-i", voix, "-af", f"atrim={float(m['debut']):.3f}:{float(m['fin']):.3f},asetpts=PTS-STARTPTS", "-ar", "16000", "-ac", "1", wav)
                deposer(m["upload_url"], wav, "audio/wav")
            return {"morceaux": len(entree["morceaux"])}
        if action == "controler":
            import cv2

            images = lire(prendre(entree["video_url"], os.path.join(d, "clip.mp4")), 0, int(entree["images"]))
            if len(images) < 10:
                return {"error": "clip illisible"}
            repose = bool(entree.get("repose"))
            depart = debut_du_geste(images, entree["boite"]) if repose else None
            if repose and (depart is None or len(images) - 1 - depart < 24):
                note, fautes = 9.0, ["l'objet n'est pas pris" if depart is None else "l'objet est pris trop tard pour être reposé"]
            else:
                # Reposé : seul l'aller compte, la suite en est refaite
                note, fautes = juger(images[: (len(images) - 1 + depart) // 2 + 1] if repose else images, entree["boite"], bool(entree.get("attente")))
            if repose and note < 9:
                repris = reposer(images, depart)
                if repris is None:
                    note, fautes = 9.0, ["la main est trop près du visage"]
                else:
                    images, video = repris, os.path.join(d, "repose.mp4")
                    ecrire(images, video)
                    deposer(entree["video_upload_url"], video, "video/mp4")
            fin = os.path.join(d, "fin.jpg")
            cv2.imwrite(fin, np.ascontiguousarray(images[-1][..., ::-1]), [cv2.IMWRITE_JPEG_QUALITY, 96])
            deposer(entree["upload_url"], fin, "image/jpeg")
            print(f"Contrôle du geste : note {note:.2f}, {fautes or 'bon'}", flush=True)
            return {"note": round(note, 3), "fautes": fautes, "image_path": entree["image_path"]}
        if action == "monter":
            voix = prendre(entree["voix_url"], os.path.join(d, "voix"))
            clips = [(prendre(c["url"], os.path.join(d, f"{i}.mp4")), 0, int(c["place"])) for i, c in enumerate(entree["clips"])]
            sortie = os.path.join(d, "film.mp4")
            images, taille = monter(clips, int(entree["total"]), voix, sortie)
            deposer(entree["upload_url"], sortie, "video/mp4")
            return {"video_path": entree["video_path"], "images": images, "taille": taille}
    return {"error": f"Action inconnue : {action}"}
