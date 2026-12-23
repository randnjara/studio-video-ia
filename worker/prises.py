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


PERSONNE = {}


def debut_du_geste(images, place):
    """Dernière image où l'objet est encore exactement à sa place, avant d'être pris ; None s'il ne l'est jamais."""
    s = suivre(images, place)
    pris = next((i for i, (_, ici, _) in enumerate(s) if ici > 38), None)
    if pris is None:
        return None
    return max([k for k, ici, _ in s[:pris] if ici <= 12], default=0)


def colonnes_du_cou(k):
    """Côtés du cou et du menton (parts de la largeur), d'après le visage lu au plus près de cette image."""
    lus = PERSONNE["points"]
    visage = lus[min(lus, key=lambda v: abs(v - k))][0][23:91, 0]
    c, l = (visage.min() + visage.max()) / 2, visage.max() - visage.min()
    return float(c - 0.75 * l), float(c + 0.75 * l)


def bande_du_cou(images, corps):
    """Zone entre le menton et la poitrine où l'on passe de la tête au corps (parts de la hauteur) : son haut, puis son bas
    pour chaque image refaite. Elle s'arrête au-dessus des mains et de l'objet : dans la bande, ils laisseraient une trace sur
    la poitrine. corps : {image de la tête : image du corps}."""
    ks, pas, lus = sorted(corps), 4, {}
    PERSONNE["points"] = lus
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
    # Seul le cou compte : de chaque côté, la limite passe au-dessus des épaules, dans le décor, qui ne bouge pas. Une main ou
    # un objet levé à côté du cou vient donc entièrement du corps.
    cou = {k: colonnes_du_cou(k) for k in corps.values()}

    def mains(k, x0, x1):
        """Hauteur de la main la plus haute sous le cou, vers cette image."""
        hautes = [haut + large]
        for i, (pts, conf) in lus.items():
            m = pts[91:133][conf[91:133] > 0.45]
            m = m[(m[:, 0] > x0) & (m[:, 0] < x1)]
            if abs(i - k) <= pas and len(m) > 2:
                hautes.append(float(np.sort(m[:, 1])[2]))
        return min(hautes)

    bas = np.array([min(mains(k, *cou[corps[k]]), mains(corps[k], *cou[corps[k]])) for k in ks])
    for i in range(0, len(ks), 3):
        bas[i : i + 3] = np.minimum(bas[i : i + 3], ligne_etrangere(images[ks[i]], images[corps[ks[i]]], haut, float(bas[i : i + 3].min()), *cou[corps[ks[i]]]))
    # D'une image à l'autre, la bande change doucement, sans jamais descendre sur une main
    large_ = np.pad(bas, 3, "edge")
    bas = np.array([large_[i : i + 7].min() for i in range(len(bas))])
    large_ = np.pad(bas, 3, "edge")
    bas = np.array([large_[i : i + 7].mean() for i in range(len(bas))]) - 0.012
    print(f"Objet reposé : bande de {haut:.3f} à {bas.min():.3f}-{bas.max():.3f} (au plus {haut + large:.3f})", flush=True)
    return haut, dict(zip(ks, bas.tolist())), gauche, droite, bool(bas.min() - haut >= 0.09 * large)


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


def silhouettes(images, ks, fond):
    """La personne (0 à 1) sur chaque image : tête, cheveux, cou, épaules. Les couleurs de la personne et du décor sont
    apprises sur plusieurs images à la fois : sur une seule, les cheveux partaient parfois avec le décor."""
    import cv2

    ks = list(ks)
    vues = {k: esquisse(images[k], k) for k in ks}
    # Le décor sans personne tranche : très différent autour de la tête, c'est elle ; pareil, c'est le décor
    vide = cv2.resize(fond[..., ::-1], vues[ks[0]][0].shape[1::-1], interpolation=cv2.INTER_AREA)
    for petit, m in vues.values():
        ecart = np.abs(cv2.GaussianBlur(petit, (0, 0), 1).astype("f4") - cv2.GaussianBlur(vide, (0, 0), 1)).max(-1)
        m[(m == cv2.GC_PR_FGD) & (ecart > 40)] = cv2.GC_FGD
        m[(m != cv2.GC_FGD) & (ecart < 8)] = cv2.GC_BGD
    choix = [ks[round(i)] for i in np.linspace(0, len(ks) - 1, min(6, len(ks)))]
    petits, plans = np.concatenate([vues[k][0] for k in choix]), np.concatenate([vues[k][1] for k in choix])
    fond, sujet = np.zeros((1, 65)), np.zeros((1, 65))
    cv2.grabCut(petits, plans, None, fond, sujet, 5, cv2.GC_INIT_WITH_MASK)
    nets = {}
    for k in ks:
        petit, m = vues[k]
        cv2.grabCut(petit, m, None, fond.copy(), sujet.copy(), 2, cv2.GC_EVAL_FREEZE_MODEL)
        s = np.isin(m, (cv2.GC_FGD, cv2.GC_PR_FGD)).astype("uint8")
        nets[k] = cv2.morphologyEx(cv2.morphologyEx(s, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))), cv2.MORPH_CLOSE, np.ones((5, 5), "uint8"))
    sortie = {}
    for i, k in enumerate(ks):
        # Un contour raté sur une image est corrigé par ses voisines
        s = np.median([nets[v] for v in ks[max(0, i - 2) : i + 3]], 0) > 0.5
        n, zones, t, _ = cv2.connectedComponentsWithStats(s.astype("uint8"))
        if n > 1:
            s = zones == 1 + int(np.argmax(t[1:, 4]))
        h, l = images[k].shape[:2]
        sortie[k] = cv2.resize(cv2.GaussianBlur(s.astype("f4"), (0, 0), 0.8), (l, h), interpolation=cv2.INTER_LINEAR)
    return sortie


def esquisse(image, k):
    """L'image en petit, et où chercher la personne d'après les points de « pose » : sûr, peut-être, sûrement pas."""
    import cv2

    lus = PERSONNE["points"]
    i = min(lus, key=lambda v: abs(v - k))
    pts = lus[i][0]
    l = 270
    h = round(image.shape[0] * l / image.shape[1]) if image.shape[1] < image.shape[0] else 270
    l = round(image.shape[1] * h / image.shape[0])
    petit = cv2.resize(np.ascontiguousarray(image[..., ::-1]), (l, h), interpolation=cv2.INTER_AREA)
    p = (np.asarray(pts, "f4") * [l, h]).astype("f4")
    visage = p[23:91]
    (x0, y0), (x1, y1) = visage.min(0), visage.max(0)
    lv, hv, cx = x1 - x0, y1 - y0, (x0 + x1) / 2
    g, d = sorted((p[5], p[6]), key=lambda v: v[0])
    rond = lambda q: np.round(q).astype("int32")  # noqa: E731
    m = np.full((h, l), cv2.GC_BGD, "uint8")
    # Peut-être : cheveux autour du visage, et une large bande autour du corps
    cv2.ellipse(m, (int(cx), int(y0 + 0.25 * hv)), (int(1.35 * lv), int(1.45 * hv)), 0, 0, 360, cv2.GC_PR_BGD, -1)
    e = 0.45 * lv
    cv2.fillPoly(m, [rond([[cx - lv, y1], [cx + lv, y1], [d[0] + 1.6 * e, d[1] - e], [d[0] + 2 * e, h], [g[0] - 2 * e, h], [g[0] - 1.6 * e, d[1] - e]])], cv2.GC_PR_BGD)
    cv2.ellipse(m, (int(cx), int(y0 + 0.25 * hv)), (int(0.72 * lv), int(0.95 * hv)), 0, 0, 360, cv2.GC_PR_FGD, -1)
    # Sûr : le visage, le cou, le buste
    cv2.fillConvexPoly(m, cv2.convexHull(rond(visage)), cv2.GC_FGD)
    cv2.fillPoly(m, [rond([[cx - 0.25 * lv, y1 - 0.2 * hv], [cx + 0.25 * lv, y1 - 0.2 * hv], [d[0] - 0.1 * lv, d[1] + 0.15 * hv], [d[0] - 0.1 * lv, h], [g[0] + 0.1 * lv, h], [g[0] + 0.1 * lv, g[1] + 0.15 * hv]])], cv2.GC_FGD)
    return petit, m


def details(image, masque, k):
    """Boucles d'oreilles, mèches fines : hors du contour, mais nettes devant un décor flou. Elles suivent la tête."""
    import cv2

    lus = PERSONNE["points"]
    pts = lus[min(lus, key=lambda v: abs(v - k))][0] * [image.shape[1], image.shape[0]]
    visage = pts[23:91]
    (x0, y0), (x1, y1) = visage.min(0), visage.max(0)
    lv, hv = x1 - x0, y1 - y0
    zone = np.zeros(masque.shape, "uint8")
    cv2.rectangle(zone, (int(x0 - 0.2 * lv), int(y0)), (int(x1 + 0.2 * lv), int(y1 + 0.25 * hv)), 1, -1)
    autour = (zone > 0) & (masque < 0.5) & (cv2.dilate(masque, np.ones((2 * int(0.2 * lv) + 1,) * 2, "uint8")) > 0.5)
    gris = image.astype("f4").mean(-1)
    net = (np.abs(gris - cv2.GaussianBlur(gris, (0, 0), 4)) > 9) & autour & (cv2.dilate(masque, np.ones((9, 9), "uint8")) < 0.5)
    if net.sum() > 0.2 * max(1, autour.sum()):
        return masque  # décor aussi net que la personne : on ne peut pas les distinguer ainsi
    plus = cv2.morphologyEx(net.astype("uint8"), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25)))
    n, zones, t, _ = cv2.connectedComponentsWithStats(plus)
    for i in range(1, n):
        if t[i][4] < 120:
            plus[zones == i] = 0
    plus = cv2.dilate(plus, np.ones((5, 5), "uint8"))
    # Reliés au contour, pour ne pas laisser un vide entre l'oreille et la boucle
    tout = cv2.morphologyEx(np.maximum(plus, (masque > 0.5).astype("uint8")), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)))
    return np.maximum(masque, cv2.GaussianBlur((tout & zone).astype("f4"), (0, 0), 2))


def camera_fixe(images):
    """LongCat fait parfois flotter la caméra (jusqu'à 23 pixels, mesuré le 23/12/2026). Le geste rejoué à l'envers ferait
    alors aller le bas du décor d'un côté et le haut de l'autre : tout le clip est recalé sur sa première image."""
    import cv2

    h, l = images[0].shape[:2]
    k = 540 / min(h, l)
    t = (round(l * k), round(h * k))
    gris = [cv2.cvtColor(cv2.resize(np.ascontiguousarray(im), t, interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2GRAY) for im in images]
    # Les deux côtés, en haut : le décor, rarement la personne ; ce qui bouge autrement est écarté
    zone = np.zeros(gris[0].shape, "uint8")
    zone[: t[1] // 2, : t[0] // 4] = zone[: t[1] // 2, -(t[0] // 4) :] = 255
    p0 = cv2.goodFeaturesToTrack(gris[0], 200, 0.01, 8, mask=zone)
    if p0 is None or len(p0) < 20:
        return images
    p, bons, pas = p0.copy(), np.ones(len(p0), bool), [(1.0, 0.0, 0.0)]
    for avant, im in zip(gris, gris[1:]):
        p, ok, _ = cv2.calcOpticalFlowPyrLK(avant, im, p, None, winSize=(21, 21))
        bons &= ok[:, 0] > 0
        if bons.sum() < 15:
            return images
        m, dans = cv2.estimateAffinePartial2D(p0[bons], p[bons], ransacReprojThreshold=1.5)
        if m is None or dans.mean() < 0.4 or abs(m[0, 0] - 1) > 0.05 or np.abs(m[:, 2]).max() > 0.08 * t[0]:
            return images
        pas.append((m[0, 0], m[0, 2] / k, m[1, 2] / k))
    pas = np.array(pas)
    large = np.pad(pas, ((3, 3), (0, 0)), "edge")
    pas = np.array([large[i : i + 7].mean(0) for i in range(len(pas))])
    pas -= pas[0] - [1, 0, 0]
    sortie, un = [images[0]], np.ones((h, l), "f4")
    for im, (e, x, y) in zip(images[1:], pas[1:]):
        m = np.float32([[e, 0, x], [0, e, y]])
        va = lambda v, **c: cv2.warpAffine(np.ascontiguousarray(v), m, (l, h), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, **c)  # noqa: E731
        # Le bord découvert vient de la première image
        part = cv2.GaussianBlur(cv2.erode(va(un, borderValue=0), np.ones((7, 7), "uint8"), borderValue=1), (0, 0), 2).clip(0, 1)[..., None]
        sortie.append((va(im, borderMode=cv2.BORDER_REPLICATE) * part + images[0] * (1 - part)).round().clip(0, 255).astype("uint8"))
    print(f"Caméra recalée : jusqu'à {np.abs(pas[:, 1:]).max():.0f} px", flush=True)
    return sortie


def decor(images, masques, vide):
    """Le décor sans la personne (caméra fixe) : « vide » est la même image refaite sans personne par l'IA des images, recalée
    au pixel et aux couleurs du clip. Là où le clip montre lui-même le décor assez souvent, c'est lui qui compte."""
    import cv2

    h, l = images[0].shape[:2]
    vide = cv2.resize(np.ascontiguousarray(vide), (l, h), interpolation=cv2.INTER_CUBIC)
    k = 540 / min(h, l)
    t = (round(l * k), round(h * k))
    petit = lambda v: cv2.resize(np.ascontiguousarray(v), t, interpolation=cv2.INTER_AREA)  # noqa: E731
    libres = {i: cv2.dilate(petit(m), np.ones((9, 9), "uint8")) < 0.02 for i, m in masques.items()}
    poids = np.sum(list(libres.values()), 0).astype("f4")
    vu = np.sum([petit(images[i]).astype("f4") * v[..., None] for i, v in libres.items()], 0) / np.maximum(poids, 1)[..., None]
    sur = poids >= 0.3 * len(masques)
    # Recalage : des points du décor suivis d'une image à l'autre
    un, deux = (cv2.cvtColor(v, cv2.COLOR_RGB2GRAY) for v in (petit(vide), vu.round().astype("uint8")))
    pts = cv2.goodFeaturesToTrack(deux, 600, 0.01, 7, mask=cv2.erode(sur.astype("uint8"), np.ones((15, 15), "uint8")))
    if pts is not None and len(pts) > 20:
        arrivee, ok, _ = cv2.calcOpticalFlowPyrLK(deux, un, pts, None, winSize=(31, 31), maxLevel=3)
        m, bons = cv2.estimateAffine2D(pts[ok[:, 0] > 0], arrivee[ok[:, 0] > 0], ransacReprojThreshold=1.0)
        if m is not None and np.abs(m[:, :2] - np.eye(2)).max() < 0.05:
            m[:, 2] /= k
            vide = cv2.warpAffine(vide, m, (l, h), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
    # Mêmes couleurs que le clip : l'écart lu sur le décor visible, étalé doucement sous la personne
    flou = lambda v: cv2.GaussianBlur(v, (0, 0), 40)  # noqa: E731
    s_ = sur.astype("f4")
    ecart = flou((vu - petit(vide).astype("f4")) * s_[..., None]) / np.maximum(flou(s_), 0.02)[..., None]
    grand = lambda v: cv2.resize(v, (l, h), interpolation=cv2.INTER_CUBIC)  # noqa: E731
    vide = (vide.astype("f4") + grand(ecart)).clip(0, 255)
    part = cv2.GaussianBlur(cv2.erode(s_, np.ones((13, 13), "uint8")), (0, 0), 3)
    return vide + (grand(vu) - vide) * grand(part).clip(0, 1)[..., None]


def affiner(image, contour, masque, fond):
    """Le bord de la découpe : ce qui est pareil au décor n'est pas la personne. Hors du contour (« details »), il faut que
    ce soit franchement différent."""
    import cv2

    ecart = np.abs(cv2.GaussianBlur(np.ascontiguousarray(image), (0, 0), 1.5).astype("f4") - cv2.GaussianBlur(fond.astype("f4"), (0, 0), 1.5)).max(-1)
    c = round(0.045 * min(image.shape[:2])) | 1
    dedans = cv2.erode(contour, np.ones((c, c), "uint8"))
    seuil = 10 + 20 * (1 - cv2.dilate(contour, np.ones((7, 7), "uint8")))
    return np.maximum(dedans, masque * cv2.GaussianBlur(((ecart - seuil) / 14).clip(0, 1), (0, 0), 1))


def deplacer_personne(image, masque, fond, dx, dy):
    """La tête et les épaules glissent de (dx, dy) pixels, le décor derrière ne bouge pas d'un point."""
    import cv2

    h, l = image.shape[:2]
    if abs(dx) + abs(dy) < 0.5:
        return image
    m = np.float32([[1, 0, dx], [0, 1, dy]])
    glisse = lambda v: cv2.warpAffine(np.ascontiguousarray(v), m, (l, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)  # noqa: E731
    dessus = glisse(masque).clip(0, 1)[..., None]
    # Là où était la personne (et son bord flou), le décor reconstitué ; ailleurs, l'image elle-même
    trou = cv2.GaussianBlur(cv2.dilate(masque, np.ones((35, 35), "uint8")), (0, 0), 4)[..., None].clip(0, 1)
    return ((image * (1 - trou) + fond * trou) * (1 - dessus) + glisse(image) * dessus).round().clip(0, 255).astype("uint8")


def reposer(images, depart, vide, bande=None):
    """L'objet est rendu exactement à sa place : la main refait à l'envers le chemin par lequel elle l'a pris, et la dernière
    image est celle où elle allait le prendre (« depart »). LongCat, lui, le repose quand il veut, ou jamais (1 clip sur 8, essais du 23/12/2026).
    Seul le corps revient en arrière : la tête, donc la bouche et la voix, reste celle du clip, dans l'ordre. Elle est d'abord
    remise d'aplomb sur les épaules (« decalages »). Entre les deux,
    du cou à la poitrine, RIFE passe de l'une à l'autre (un instant différent à chaque hauteur)."""
    import cv2
    import torch

    import amelioration as a

    images = camera_fixe(images)
    n = len(images)
    pivot = (n - 1 + depart) // 2
    corps = {k: max(depart, 2 * pivot - k) for k in range(pivot + 1, n)}
    haut, bas, gauche, droite, assez = bande or bande_du_cou(images, corps)
    if not assez:
        return None
    h, l = images[0].shape[:2]
    monte = lambda v: (lambda t: t * t * (3 - 2 * t))(np.clip(v, 0, 1)).astype("f4")  # noqa: E731
    plan = lambda v: torch.from_numpy(np.ascontiguousarray(v, "f4"))[None, None].to(a.APPAREIL)  # noqa: E731
    x = np.arange(l) / l
    glisse = decalages(images, corps, haut, bas, gauche, droite)
    ks = sorted({*corps, *corps.values()})
    # D'abord en gros, pour caler le décor vide ; puis la découpe fine
    gros = {k: cv2.resize((esquisse(images[k], k)[1] != cv2.GC_BGD).astype("f4"), (l, h)) for k in ks[::4]}
    masques = silhouettes(images, ks, decor(images, gros, vide))
    larges = {k: details(images[k], m, k) for k, m in masques.items()}
    fond = decor(images, larges, vide)
    masques = {k: affiner(images[k], masques[k], larges[k], fond) for k in corps}
    a.fluidifier(a.en_tenseur([im[:64, :64] for im in images[:2]]))  # charge RIFE
    sortie = list(images[: pivot + 1])
    with torch.inference_mode():
        for k in range(pivot + 1, n):
            # Hors du cou, la limite monte au-dessus des épaules
            g, d = colonnes_du_cou(corps[k])
            loin = monte((np.abs(x - (g + d) / 2) - (d - g) / 2) / (0.6 * (d - g)))
            y = np.arange(h)[:, None] / h + 1.2 * (bas[k] - haut + 0.05) * loin[None]
            part = (bas[k] - haut) * 0.3
            instant = plan(monte((y - haut - part / 2) / (bas[k] - haut - part)))
            # Aux deux bouts de la bande, on revient doucement aux images exactes
            dehors_haut, dehors_bas = plan(1 - monte((y - haut) / part)), plan(monte((y - bas[k] + part) / part))
            dessus = deplacer_personne(images[k], masques[k], fond, *glisse[k - pivot - 1])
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
            from PIL import Image

            from decoupe import avec_marges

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
                repris = reposer(images, depart, np.asarray(Image.open(prendre(entree["vide_url"], os.path.join(d, "vide"))).convert("RGB")))
                if repris is None:
                    note, fautes = 9.0, ["la main est trop près du visage"]
                else:
                    images, video = repris, os.path.join(d, "repose.mp4")
                    ecrire(images, video)
                    deposer(entree["video_upload_url"], video, "video/mp4")
            fin = os.path.join(d, "fin.jpg")
            avec_marges(Image.fromarray(images[-1])).save(fin, quality=96)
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
