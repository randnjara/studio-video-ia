"""La personne qui passe devant un grand objet imprimé (écran, affiche, enseigne), dans la photo et dans chaque image.

fidele.py remet la surface de la photo sur les objets imprimés. Quand une personne se tient devant un écran, sa boîte
contient aussi une partie du visage : la moitié du visage de la photo était reposée sur le visage qui bouge (lunettes en
double, visage coupé en deux, le 28/12/2026). Ici : où est la personne, pour ne jamais y toucher.
DWPose (déjà dans l'image, voir pose.py) donne les points du corps ; GrabCut d'OpenCV suit le contour, cheveux compris."""

from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

COTE = 400  # grand côté du calcul des contours
PAS = 4  # une image lue sur quatre ; les points des autres sont entre les deux
SUR = 0.3
OS = [(5, 6), (5, 7), (7, 9), (6, 8), (8, 10), (5, 11), (6, 12), (11, 12), (11, 13), (13, 15), (12, 14), (14, 16)]


def gens(image):
    """[(points, confiances)] des personnes d'une image RGB."""
    import pose

    bgr = image[:, :, ::-1].copy()
    return [pose.points(bgr, b) for b in pose.personnes(bgr)]


def _visage(pts, conf):
    v = pts[23:91][conf[23:91] > SUR]
    return v if len(v) >= 30 else None


def devant_objet(personnes, boite):
    """Les personnes qui se tiennent devant cet objet (boîte en pixels) : un vrai morceau de leur visage est dans la boîte et
    leur corps en sort. Un produit tenu en main ne contient pas de visage ; un portrait affiché sur un écran n'en sort pas."""
    x0, y0, x1, y1 = boite
    dedans = lambda p: (p[:, 0] > x0) & (p[:, 0] < x1) & (p[:, 1] > y0) & (p[:, 1] < y1)
    sortie = []
    for pts, conf in personnes:
        v = _visage(pts, conf)
        if v is None or dedans(v).mean() <= 0.15 or (x1 - x0) * (y1 - y0) <= 1.5 * np.prod(np.ptp(v, 0)):
            continue
        if (~dedans(pts[conf > SUR])).mean() > 0.1:
            sortie.append((pts, conf))
    return sortie


def _suivre(lus, n):
    """Points de chaque image, à partir d'une image lue sur PAS : chaque personne suit la plus proche dans la lecture d'après."""
    cles = sorted(lus)
    sortie = [[] for _ in range(n)]
    for k, i in enumerate(cles):
        j = cles[k + 1] if k + 1 < len(cles) else None
        for pts, conf in lus[i]:
            sortie[i].append((pts, conf))
            if j is None:
                continue
            d = [np.linalg.norm(np.median(q - pts, 0)) for q, _ in lus[j]]
            taille = np.ptp(pts[conf > SUR], 0).max() if (conf > SUR).any() else 0
            m = int(np.argmin(d)) if d and min(d) < 0.3 * taille else None
            for t in range(i + 1, j):
                a = (t - i) / (j - i)
                sortie[t].append((pts, conf) if m is None else (pts * (1 - a) + lus[j][m][0] * a, np.minimum(conf, lus[j][m][1])))
    return sortie


def silhouette(image, personnes, cote=COTE, marge=7):
    """Masque 0 à 1 des personnes, à la taille de l'image. marge : ce qui dépasse du contour trouvé."""
    H, L = image.shape[:2]
    e = cote / max(H, L)
    petite = cv2.resize(image, (round(L * e), round(H * e)), interpolation=cv2.INTER_AREA)
    h, l = petite.shape[:2]
    sur, zone = np.zeros((h, l), np.uint8), np.zeros((h, l), np.uint8)
    for pts, conf in personnes:
        p, vu = pts * e, conf > SUR
        v = p[23:91][vu[23:91]]
        if len(v) >= 30:
            coque = cv2.convexHull(v.astype(np.float32))
            t = float(np.ptp(v, 0).max())  # du menton aux sourcils
            haut = (v.mean(0) + (v.mean(0) - v[v[:, 1].argmax()]) * 0.75).astype(np.float32)  # le front
            tete = cv2.convexHull(np.vstack([coque.reshape(-1, 2), haut[None]]).astype(np.float32)).round().astype(np.int32)
            cv2.fillConvexPoly(sur, tete, 1)
            cv2.circle(zone, tuple(int(x) for x in v.mean(0)), int(1.9 * t), 1, -1)  # cheveux compris
        else:
            t = float(np.ptp(p[vu], 0).max()) / 7 if vu.any() else 0
        if t < 3:
            continue
        if vu[[5, 6]].all():
            bas = [p[11], p[12]] if vu[[11, 12]].all() else [p[5] + [0, 2.5 * t], p[6] + [0, 2.5 * t]]
            tronc = np.float32([p[5], p[6], *bas])
            cv2.fillConvexPoly(sur, cv2.convexHull(tronc).round().astype(np.int32), 1)
            cv2.fillConvexPoly(zone, cv2.convexHull(tronc).round().astype(np.int32), 1)
        for a, b in OS:
            if vu[a] and vu[b]:
                A, B = (tuple(int(x) for x in p[k]) for k in (a, b))
                cv2.line(sur, A, B, 1, max(1, int(0.15 * t)))
                cv2.line(zone, A, B, 1, max(3, int(1.5 * t)))
        for m in (91, 112):
            q = p[m : m + 21][vu[m : m + 21]]
            if len(q) >= 8:
                c = cv2.convexHull(q.astype(np.float32)).round().astype(np.int32)
                for a in range(5):
                    doigt = p[[m, *range(m + 1 + 4 * a, m + 5 + 4 * a)]].round().astype(np.int32)
                    cv2.polylines(sur, [doigt], False, 1, 1)
                cv2.fillConvexPoly(zone, c, 1)
                cv2.polylines(zone, [c], True, 1, max(3, int(0.5 * t)))
    if not sur.any():
        return np.zeros((H, L), np.float32)
    zone |= sur
    masque = np.where(sur > 0, cv2.GC_FGD, np.where(zone > 0, cv2.GC_PR_FGD, cv2.GC_BGD)).astype(np.uint8)
    # Ce qui touche le bord de la zone possible est plutôt du décor
    masque[(zone > 0) & (sur == 0) & (cv2.erode(zone, np.ones((9, 9), np.uint8)) == 0)] = cv2.GC_PR_BGD
    cv2.setRNGSeed(1)
    try:
        cv2.grabCut(petite[:, :, ::-1].copy(), masque, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)
        m = ((masque == cv2.GC_FGD) | (masque == cv2.GC_PR_FGD)).astype(np.uint8)
    except cv2.error:
        m = zone
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    # Seulement ce qui tient à la personne : un bouton ou une icône de l'écran, à côté d'elle, n'en fait pas partie
    _, parties = cv2.connectedComponents(m)
    m = np.where(np.isin(parties, np.unique(parties[(sur > 0) & (m > 0)])) & (m > 0), 1, 0).astype(np.uint8)
    m = cv2.dilate(m, np.ones((marge, marge), np.uint8))  # un peu trop large : au pire, quelques lettres restent comme Wan les a faites
    return cv2.resize(cv2.GaussianBlur(m.astype(np.float32), (0, 0), 1.2), (L, H), interpolation=cv2.INTER_LINEAR)


def tetes(image, personnes):
    """Masque 0 ou 1 des têtes, un peu larges (lunettes comprises) : rien de la photo n'y est jamais remis."""
    m = np.zeros(image.shape[:2], np.uint8)
    for g in personnes:
        v = _visage(*g)
        if v is not None:
            t, c = float(np.ptp(v, 0).max()), v.mean(0)
            haut = c + (c - v[v[:, 1].argmax()]) * 0.75
            coque = cv2.convexHull(np.vstack([v, haut[None]]).astype(np.float32)).round().astype(np.int32)
            cv2.fillConvexPoly(m, coque, 1)
            cv2.polylines(m, [coque], True, 1, max(3, int(0.4 * t)))
    return m.astype(np.float32)


def silhouettes(images, devant):
    """(masques, têtes) de chaque image d'un clip, sans tremblement. devant : les personnes de la photo ; les visages bien plus petits (portraits
    affichés) ne comptent pas."""
    petit = 0.5 * min(np.ptp(_visage(*g), 0).max() for g in devant)
    grand = lambda g: (v := _visage(*g)) is None or np.ptp(v, 0).max() > petit
    n = len(images)
    lus = {i: [g for g in gens(images[i]) if grand(g)] for i in sorted({*range(0, n, PAS), n - 1})}
    points = _suivre(lus, n)
    with ThreadPoolExecutor(6) as p:
        m = list(p.map(lambda i: silhouette(images[i], points[i]), range(n)))
    # Une image mal découpée ne laisse pas passer le visage : le plus grand des trois voisins
    return [np.max(m[max(0, i - 1) : i + 2], axis=0) for i in range(n)], [tetes(images[i], points[i]) for i in range(n)]
