"""L'image « après » d'une action (verre rempli, panier dans l'autre main…) : faite à partir de l'image de départ, dont elle
garde à l'identique tout ce qui n'a pas changé. L'IA des images redessine toujours un peu le décor et le décale de quelques
pixels : sans cela, tout l'arrière-plan glisse pendant le clip qui va de l'une à l'autre."""

import cv2
import numpy as np

SEUIL = 24


def garder(source, image):
    """(image après, part changée de 0 à 1). source et image : RGB, même taille."""
    h, l = source.shape[:2]
    gris = [cv2.cvtColor(x, cv2.COLOR_RGB2GRAY) for x in (source, image)]
    sift = cv2.SIFT_create(4000)
    (ka, da), (kb, db) = (sift.detectAndCompute(g, None) for g in gris)
    if da is not None and db is not None and min(len(ka), len(kb)) > 50:
        paires = [m for m, n in (p for p in cv2.BFMatcher().knnMatch(db, da, k=2) if len(p) == 2) if m.distance < 0.75 * n.distance]
        if len(paires) >= 40:
            A, dans = cv2.estimateAffinePartial2D(np.float32([kb[m.queryIdx].pt for m in paires]), np.float32([ka[m.trainIdx].pt for m in paires]), ransacReprojThreshold=2.0)
            # Un léger décalage ou zoom ; plus, ce sont les personnes qui ont bougé
            if A is not None and dans.sum() >= 30 and abs(np.hypot(A[0, 0], A[0, 1]) - 1) < 0.12 and np.abs(A @ [l / 2, h / 2, 1] - [l / 2, h / 2]).max() < 0.08 * l:
                image = cv2.warpAffine(image, A, (l, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    a, b = source.astype(np.float32), image.astype(np.float32)
    flou = lambda x: cv2.GaussianBlur(x, (0, 0), max(1.5, l / 600))
    pareil = np.abs(flou(a) - flou(b)).max(2) < SEUIL
    if pareil.mean() > 0.2:  # mêmes couleurs là où rien n'a changé
        for c in range(3):
            x, y = b[..., c][pareil][::13], a[..., c][pareil][::13]
            if x.std() > 3:
                p = np.polyfit(x, y, 1)
                if 0.8 < p[0] < 1.25:
                    b[..., c] = b[..., c] * p[0] + p[1]
        b = b.clip(0, 255)
    change = (np.abs(flou(a) - flou(b)).max(2) > SEUIL).astype(np.uint8)
    change = cv2.morphologyEx(change, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    nb, parts, tailles, _ = cv2.connectedComponentsWithStats(change)
    change = np.isin(parts, [k for k in range(1, nb) if tailles[k, 4] > 0.0004 * l * h]).astype(np.uint8)
    part = float(change.mean())
    if part > 0.6:  # une autre image : rien à garder
        return b.round().astype(np.uint8), part
    k = max(5, l // 70) | 1
    m = cv2.morphologyEx(change, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1,) * 2))
    m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))).astype(np.float32)
    m = cv2.GaussianBlur(m, (0, 0), k / 3)[..., None]
    return (a * (1 - m) + b * m).round().astype(np.uint8), part
