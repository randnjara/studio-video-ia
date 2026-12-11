"""Lip-sync « bouche seule » sur un clip « Visage fidèle » (VACE). Sans carte graphique, testable seul.

InfiniteTalk, même en doublant le clip VACE, invente ses propres gestes : ils ne suivent plus ceux du prompt (geste
sur le mot), et pour finir le plan sur la pose de départ du plan suivant il fallait un fondu qui superposait deux
poses (mains en double, flou). Ici le plan garde TOUTES les images du clip VACE (corps, mains, gestes, décor,
enchaînement exact avec les plans voisins) ; seul le bas du visage (bouche, menton) vient du lip-sync :

1. le clip VACE est recalé sur le nombre d'images de la voix (début et fin inchangés) ;
2. le visage est repéré dans les deux vidéos (détecteur de visage fourni avec OpenCV), positions lissées ;
3. pour chaque image, le visage du lip-sync est aligné sur celui du clip VACE (position, taille, puis affinage
   ECC sur le haut du visage, que la parole ne bouge pas) ;
4. le bas du visage aligné est fondu dans l'image VACE sous un masque ovale adouci, couleurs égalisées.
"""

import cv2
import numpy as np

CASCADE = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
# Part du visage reprise du lip-sync : ovale centré sous le nez (fractions de la boîte du visage)
CENTRE_Y = 0.74
DEMI_LARGEUR = 0.34
DEMI_HAUTEUR = 0.30
FLOU_MASQUE = 0.10  # adoucissement du bord du masque, en fraction de la largeur du visage
LISSAGE = 0.5  # lissage des boîtes et des alignements d'une image à l'autre (aller et retour)


def recaler(images, nombre):
    """« nombre » images prises régulièrement dans « images » : première et dernière gardées."""
    if not images or nombre <= 0:
        return []
    if len(images) == 1 or nombre == 1:
        return [images[0]] * nombre if nombre > 1 else [images[-1]]
    pos = np.linspace(0, len(images) - 1, nombre)
    return [images[int(round(p))] for p in pos]


def _lisser(valeurs, a=LISSAGE):
    """Lissage aller-retour (sans retard) d'une suite de vecteurs."""
    v = np.asarray(valeurs, dtype=np.float64)
    if len(v) < 2:
        return v
    aller = v.copy()
    for i in range(1, len(v)):
        aller[i] = a * aller[i - 1] + (1 - a) * v[i]
    retour = aller.copy()
    for i in range(len(v) - 2, -1, -1):
        retour[i] = a * retour[i + 1] + (1 - a) * aller[i]
    return retour


def detections(images):
    """Visages trouvés dans chaque image : liste de boîtes (x, y, l, h)."""
    detecteur = cv2.CascadeClassifier(CASCADE)
    sortie = []
    for image in images:
        gris = cv2.equalizeHist(cv2.cvtColor(image, cv2.COLOR_RGB2GRAY))
        mini = max(24, min(image.shape[:2]) // 14)
        trouves = detecteur.detectMultiScale(gris, scaleFactor=1.1, minNeighbors=6, minSize=(mini, mini))
        boites = [b.astype(np.float64) for b in trouves]
        # Faux visages (motifs d'une casserole, d'un tissu) : bien plus petits que les vrais, écartés
        grand = max((b[2] for b in boites), default=0)
        sortie.append([b for b in boites if b[2] >= 0.6 * grand])
    return sortie


def _suivre(trouves, cote):
    """Une boîte par image : la plus grande, ou (cote « gauche » / « droite ») le visage de ce côté, suivi d'image en
    image (le plus proche du précédent) pour ne pas sauter sur l'autre personne."""
    if not cote:
        return [max(b, key=lambda x: x[2] * x[3]) if b else None for b in trouves]
    plus = max(range(len(trouves)), key=lambda i: len(trouves[i]), default=None)
    if plus is None or not trouves[plus]:
        return [None] * len(trouves)
    centre = lambda b: np.array([b[0] + b[2] / 2, b[1] + b[3] / 2])  # noqa: E731
    depart = (min if cote == "gauche" else max)(trouves[plus], key=lambda b: centre(b)[0])
    brutes = [None] * len(trouves)
    brutes[plus] = depart
    for ordre in (range(plus + 1, len(trouves)), range(plus - 1, -1, -1)):
        ref = depart
        for i in ordre:
            if not trouves[i]:
                continue
            proche = min(trouves[i], key=lambda b: np.hypot(*(centre(b) - centre(ref))))
            if np.hypot(*(centre(proche) - centre(ref))) < 0.6 * ref[2]:
                brutes[i] = ref = proche
    return brutes


def boites_visage(images, cote=None, trouves=None):
    """Boîte (x, y, l, h) du visage de chaque image (le principal, ou celui du côté « cote » quand plusieurs personnes
    sont à l'image), trous comblés et lissée ; None si jamais trouvé."""
    brutes = _suivre(trouves if trouves is not None else detections(images), cote)
    connues = [i for i, b in enumerate(brutes) if b is not None]
    if len(connues) < max(1, len(images) // 4):
        return None
    # Une boîte isolée très différente de la médiane (faux visage) est écartée
    med = np.median([brutes[i] for i in connues], axis=0)
    for i in connues:
        if abs(brutes[i][2] - med[2]) > 0.35 * med[2] or np.hypot(*(brutes[i][:2] - med[:2])) > 0.8 * med[2]:
            brutes[i] = None
    connues = [i for i, b in enumerate(brutes) if b is not None]
    if not connues:
        return None
    pleines = np.array([np.interp(range(len(images)), connues, [brutes[i][k] for i in connues]) for k in range(4)]).T
    return _lisser(pleines)


def _transfo(bl, bv):
    """Similitude (échelle + translation) qui pose la boîte bl (lip-sync) sur bv (VACE), en matrice 2×3."""
    s = (bv[2] / bl[2] + bv[3] / bl[3]) / 2
    cxl, cyl = bl[0] + bl[2] / 2, bl[1] + bl[3] / 2
    cxv, cyv = bv[0] + bv[2] / 2, bv[1] + bv[3] / 2
    return np.array([[s, 0, cxv - s * cxl], [0, s, cyv - s * cyl]], dtype=np.float32)


def _affiner(lip, vace, m, bv):
    """Affinage ECC (translation) sur le haut du visage : yeux, nez, front ne bougent pas avec la parole."""
    x, y, l, h = (int(round(v)) for v in bv)
    y0, y1 = max(0, y), min(vace.shape[0], y + int(h * 0.55))
    x0, x1 = max(0, x), min(vace.shape[1], x + l)
    if y1 - y0 < 16 or x1 - x0 < 16:
        return m
    pose = cv2.warpAffine(lip, m, (vace.shape[1], vace.shape[0]), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    a = cv2.cvtColor(vace[y0:y1, x0:x1], cv2.COLOR_RGB2GRAY).astype(np.float32)
    b = cv2.cvtColor(pose[y0:y1, x0:x1], cv2.COLOR_RGB2GRAY).astype(np.float32)
    d = np.eye(2, 3, dtype=np.float32)
    try:
        _, d = cv2.findTransformECC(a, b, d, cv2.MOTION_TRANSLATION, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 50, 1e-4), None, 5)
    except cv2.error:
        return m
    dx, dy = -float(d[0, 2]), -float(d[1, 2])
    if np.hypot(dx, dy) > 0.15 * l:  # affinage aberrant : on garde l'alignement des boîtes
        return m
    m = m.copy()
    m[0, 2] += dx
    m[1, 2] += dy
    return m


def _masque(forme, bv):
    h, w = forme
    x, y, l, hh = bv
    masque = np.zeros((h, w), np.float32)
    centre = (int(round(x + l / 2)), int(round(y + hh * CENTRE_Y)))
    axes = (max(2, int(round(l * DEMI_LARGEUR))), max(2, int(round(hh * DEMI_HAUTEUR))))
    cv2.ellipse(masque, centre, axes, 0, 0, 360, 1.0, -1)
    flou = max(3, int(round(l * FLOU_MASQUE)) | 1)
    return cv2.GaussianBlur(masque, (0, 0), flou / 2)[..., None]


def _egaliser(patch, ref, masque):
    """Moyenne et écart-type (Lab) du patch ramenés sur ceux de l'image VACE, dans la zone du masque."""
    poids = masque[..., 0] > 0.5
    if poids.sum() < 50:
        return patch
    a = cv2.cvtColor(patch, cv2.COLOR_RGB2LAB).astype(np.float32)
    b = cv2.cvtColor(ref, cv2.COLOR_RGB2LAB).astype(np.float32)
    ma, sa = a[poids].mean(0), a[poids].std(0) + 1e-3
    mb, sb = b[poids].mean(0), b[poids].std(0) + 1e-3
    a = (a - ma) * np.clip(sb / sa, 0.7, 1.4) + mb
    return cv2.cvtColor(np.clip(a, 0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB)


def recadrage(boites, largeur, hauteur, rapport=0.75):
    """Cadre fixe (x, y, l, h), portrait 3:4, autour du visage suivi sur tout le clip : la tête et le haut du buste d'une
    seule personne, pour que le lip-sync ne voie qu'elle. Tailles paires, dans l'image."""
    b = np.asarray(boites)
    cx = float(np.median(b[:, 0] + b[:, 2] / 2))
    haut = float(np.min(b[:, 1]))
    taille = float(np.max(b[:, 3]))
    h = min(hauteur, int(taille * 3.6)) // 2 * 2
    l = min(largeur, int(h * rapport)) // 2 * 2
    h = min(h, int(l / rapport) // 2 * 2)
    x = int(np.clip(cx - l / 2, 0, largeur - l))
    y = int(np.clip(haut - 0.35 * taille, 0, hauteur - h))
    return x, y, l, h


def incruster_bouche(lipsync, vace, cote=None, boites_vace=None):
    """Images du clip VACE (déjà recalées sur la voix, même nombre que lipsync, taille libre) avec le bas du visage
    du lip-sync (« cote » : visage de la personne qui parle quand elles sont plusieurs ; le lip-sync peut alors être
    un recadrage sur elle, de taille différente). Renvoie None si le visage n'est pas trouvé : l'appelant garde alors le lip-sync entier."""
    n = min(len(lipsync), len(vace))
    if n == 0:
        return None
    lipsync, vace = list(lipsync[:n]), list(vace[:n])
    bv_toutes = boites_vace[:n] if boites_vace is not None else boites_visage(vace, cote)
    bl_toutes = boites_visage(lipsync)
    if bv_toutes is None or bl_toutes is None:
        return None
    h, w = vace[0].shape[:2]
    matrices = [_affiner(lipsync[i], vace[i], _transfo(bl_toutes[i], bv_toutes[i]), bv_toutes[i]) for i in range(n)]
    matrices = _lisser([m.reshape(-1) for m in matrices]).reshape(n, 2, 3).astype(np.float32)
    sortie = []
    for i in range(n):
        masque = _masque((h, w), bv_toutes[i])
        pose = cv2.warpAffine(lipsync[i], matrices[i], (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        pose = _egaliser(pose, vace[i], masque)
        mix = vace[i].astype(np.float32) * (1 - masque) + pose.astype(np.float32) * masque
        sortie.append(np.clip(mix, 0, 255).astype(np.uint8))
    return sortie
