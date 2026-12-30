"""Contrôle du mouvement : squelettes (pose) tirés d'une vidéo modèle, pour guider Wan 2.2 VACE.

DWPose (IDEA-Research, licence Apache 2.0, poids yzd-v/DWPose sous Apache 2.0) : YOLOX trouve les personnes, puis
RTMPose « whole-body » donne 133 points par personne (corps, pieds, visage, mains). On les dessine au format
OpenPose (fond noir, membres en couleur), celui que VACE a appris à suivre. Tout tourne avec OpenCV (cv2.dnn),
sans dépendance de plus.
"""

import math
import os

import cv2
import numpy as np

DOSSIER = os.environ.get("DWPOSE_DIR", "/app/modeles/dwpose")
DETECTEUR = os.path.join(DOSSIER, "yolox_l.onnx")
POSE = os.path.join(DOSSIER, "dw-ll_ucoco_384.onnx")
ENTREE_DET = (640, 640)
ENTREE_POSE = (288, 384)  # largeur, hauteur
SEUIL_PERSONNE = 0.3
SEUIL_POINT = 0.3
MAX_PERSONNES = 4

_reseaux = {}


def _reseau(chemin):
    if chemin not in _reseaux:
        net = cv2.dnn.readNetFromONNX(chemin)
        # L'OpenCV de l'image n'a pas toujours CUDA : demandé quand même, il ne refusait qu'au calcul (« validateBackendAndTarget »)
        if cv2.cuda.getCudaEnabledDeviceCount() > 0:
            net.setPreferableBackend(cv2.dnn.DNN_BACKEND_CUDA)
            net.setPreferableTarget(cv2.dnn.DNN_TARGET_CUDA)
        _reseaux[chemin] = net
    return _reseaux[chemin]


def _nms(boites, scores, seuil=0.45):
    ordre = scores.argsort()[::-1]
    garde = []
    while ordre.size:
        i = ordre[0]
        garde.append(i)
        xx1 = np.maximum(boites[i, 0], boites[ordre[1:], 0])
        yy1 = np.maximum(boites[i, 1], boites[ordre[1:], 1])
        xx2 = np.minimum(boites[i, 2], boites[ordre[1:], 2])
        yy2 = np.minimum(boites[i, 3], boites[ordre[1:], 3])
        inter = np.maximum(0, xx2 - xx1) * np.maximum(0, yy2 - yy1)
        aire = lambda b: (b[..., 2] - b[..., 0]) * (b[..., 3] - b[..., 1])
        iou = inter / (aire(boites[i]) + aire(boites[ordre[1:]]) - inter + 1e-6)
        ordre = ordre[1:][iou <= seuil]
    return garde


def personnes(image):
    """Boîtes (x1, y1, x2, y2) des personnes d'une image BGR, de la plus grande à la plus petite."""
    h, w = image.shape[:2]
    r = min(ENTREE_DET[0] / h, ENTREE_DET[1] / w)
    toile = np.full((ENTREE_DET[0], ENTREE_DET[1], 3), 114, dtype=np.uint8)
    toile[: int(h * r), : int(w * r)] = cv2.resize(image, (int(w * r), int(h * r)), interpolation=cv2.INTER_LINEAR)
    net = _reseau(DETECTEUR)
    net.setInput(toile.transpose(2, 0, 1)[None].astype(np.float32))
    sortie = net.forward()[0]
    # Décodage YOLOX : grilles aux pas 8, 16, 32
    grilles, pas = [], []
    for s in (8, 16, 32):
        hs, ws = ENTREE_DET[0] // s, ENTREE_DET[1] // s
        xv, yv = np.meshgrid(np.arange(ws), np.arange(hs))
        grilles.append(np.stack((xv, yv), 2).reshape(-1, 2))
        pas.append(np.full((hs * ws, 1), s))
    grilles, pas = np.concatenate(grilles), np.concatenate(pas)
    sortie[:, :2] = (sortie[:, :2] + grilles) * pas
    sortie[:, 2:4] = np.exp(sortie[:, 2:4]) * pas
    scores = sortie[:, 4] * sortie[:, 5]  # objet × classe « personne » (classe 0)
    ok = scores > SEUIL_PERSONNE
    if not ok.any():
        return []
    b, s = sortie[ok, :4], scores[ok]
    boites = np.stack((b[:, 0] - b[:, 2] / 2, b[:, 1] - b[:, 3] / 2, b[:, 0] + b[:, 2] / 2, b[:, 1] + b[:, 3] / 2), 1) / r
    boites = boites[_nms(boites, s)]
    boites[:, [0, 2]] = boites[:, [0, 2]].clip(0, w)
    boites[:, [1, 3]] = boites[:, [1, 3]].clip(0, h)
    aires = (boites[:, 2] - boites[:, 0]) * (boites[:, 3] - boites[:, 1])
    return [tuple(x) for x in boites[aires.argsort()[::-1]][:MAX_PERSONNES]]


def points(image, boite):
    """133 points (x, y) et leur confiance pour la personne dans la boîte."""
    x1, y1, x2, y2 = boite
    centre = np.array([(x1 + x2) / 2, (y1 + y2) / 2], dtype=np.float32)
    taille = np.array([x2 - x1, y2 - y1], dtype=np.float32) * 1.25
    ratio = ENTREE_POSE[0] / ENTREE_POSE[1]
    if taille[0] > taille[1] * ratio:
        taille[1] = taille[0] / ratio
    else:
        taille[0] = taille[1] * ratio
    # Transformation affine : la boîte (agrandie) vers l'entrée 288×384
    src = np.array([centre, centre + [0, -taille[1] / 2], centre + [-taille[0] / 2, -taille[1] / 2]], dtype=np.float32)
    dst = np.array(
        [[ENTREE_POSE[0] / 2, ENTREE_POSE[1] / 2], [ENTREE_POSE[0] / 2, 0], [0, 0]],
        dtype=np.float32,
    )
    m = cv2.getAffineTransform(src, dst)
    coupe = cv2.warpAffine(image, m, ENTREE_POSE, flags=cv2.INTER_LINEAR)
    rgb = cv2.cvtColor(coupe, cv2.COLOR_BGR2RGB).astype(np.float32)
    rgb = (rgb - np.array([123.675, 116.28, 103.53])) / np.array([58.395, 57.12, 57.375])
    net = _reseau(POSE)
    net.setInput(rgb.transpose(2, 0, 1)[None].astype(np.float32))
    noms = net.getUnconnectedOutLayersNames()
    sorties = dict(zip(noms, net.forward(noms)))
    sx, sy = sorted(sorties.values(), key=lambda a: a.shape[-1])  # simcc_x (576) puis simcc_y (768)
    sx, sy = sx[0], sy[0]
    px, py = sx.argmax(1) / 2.0, sy.argmax(1) / 2.0
    conf = np.minimum(sx.max(1), sy.max(1))
    pts = np.stack((px, py), 1)
    pts = pts / np.array(ENTREE_POSE) * taille + centre - taille / 2
    return pts, conf


# COCO-WholeBody → OpenPose 18 points (le cou est le milieu des épaules)
OPENPOSE = [0, None, 6, 8, 10, 5, 7, 9, 12, 14, 16, 11, 13, 15, 2, 1, 4, 3]
MEMBRES = [(2, 3), (2, 6), (3, 4), (4, 5), (6, 7), (7, 8), (2, 9), (9, 10), (10, 11), (2, 12), (12, 13), (13, 14),
           (2, 1), (1, 15), (15, 17), (1, 16), (16, 18)]
COULEURS = [(255, 0, 0), (255, 85, 0), (255, 170, 0), (255, 255, 0), (170, 255, 0), (85, 255, 0), (0, 255, 0),
            (0, 255, 85), (0, 255, 170), (0, 255, 255), (0, 170, 255), (0, 85, 255), (0, 0, 255), (85, 0, 255),
            (170, 0, 255), (255, 0, 255), (255, 0, 170), (255, 0, 85)]
DOIGTS = [(0, 1), (1, 2), (2, 3), (3, 4), (0, 5), (5, 6), (6, 7), (7, 8), (0, 9), (9, 10), (10, 11), (11, 12),
          (0, 13), (13, 14), (14, 15), (15, 16), (0, 17), (17, 18), (18, 19), (19, 20)]


def _corps(pts, conf):
    corps = np.zeros((18, 2), dtype=np.float32)
    vu = np.zeros(18, dtype=bool)
    for i, j in enumerate(OPENPOSE):
        if j is None:
            corps[i] = (pts[5] + pts[6]) / 2
            vu[i] = conf[5] > SEUIL_POINT and conf[6] > SEUIL_POINT
        else:
            corps[i], vu[i] = pts[j], conf[j] > SEUIL_POINT
    return corps, vu


def dessiner(taille, gens, mains=True, visage=True):
    """Image RGB fond noir avec les squelettes au format OpenPose. gens : liste de (points, confiances)."""
    w, h = taille
    toile = np.zeros((h, w, 3), dtype=np.uint8)
    epais = max(2, round(min(w, h) / 120))
    for pts, conf in gens:
        corps, vu = _corps(pts, conf)
        for k, (a, b) in enumerate(MEMBRES):
            a, b = a - 1, b - 1
            if not (vu[a] and vu[b]):
                continue
            (xa, ya), (xb, yb) = corps[a], corps[b]
            centre = (int((xa + xb) / 2), int((ya + yb) / 2))
            longueur = int(math.hypot(xa - xb, ya - yb) / 2)
            angle = int(math.degrees(math.atan2(ya - yb, xa - xb)))
            poly = cv2.ellipse2Poly(centre, (longueur, epais), angle, 0, 360, 1)
            cv2.fillConvexPoly(toile, poly, [int(c * 0.6) for c in COULEURS[k]])
        for k in range(18):
            if vu[k]:
                cv2.circle(toile, (int(corps[k][0]), int(corps[k][1])), epais + 1, COULEURS[k], -1)
        if mains:
            for debut in (91, 112):
                main, cm = pts[debut : debut + 21], conf[debut : debut + 21]
                for k, (a, b) in enumerate(DOIGTS):
                    if cm[a] > SEUIL_POINT and cm[b] > SEUIL_POINT:
                        teinte = np.uint8([[[int(k / len(DOIGTS) * 179), 255, 255]]])
                        couleur = [int(c) for c in cv2.cvtColor(teinte, cv2.COLOR_HSV2RGB)[0, 0]]
                        cv2.line(toile, tuple(int(v) for v in main[a]), tuple(int(v) for v in main[b]), couleur, max(1, epais // 2))
                for k in range(21):
                    if cm[k] > SEUIL_POINT:
                        cv2.circle(toile, tuple(int(v) for v in main[k]), max(1, epais // 2), (0, 0, 255), -1)
        if visage:
            for k in range(23, 91):
                if conf[k] > SEUIL_POINT:
                    cv2.circle(toile, tuple(int(v) for v in pts[k]), max(1, epais // 3), (255, 255, 255), -1)
    return toile


def lire_video(chemin, nombre, debut=0.0):
    """« nombre » images de la vidéo, à 16 images/s à partir de « debut » secondes (le rythme de Wan 2.2) ; la vidéo
    est ralentie (images répétées) si elle est trop courte. Vidéo modèle longue : chaque clip de la suite en lit sa part,
    et seules les images utiles sont gardées en mémoire (une vidéo d'une minute ne tient pas entière)."""
    lecteur = cv2.VideoCapture(chemin)
    fps = lecteur.get(cv2.CAP_PROP_FPS) or 25.0
    premiere = int(round(max(0.0, float(debut)) * fps))
    total = int(lecteur.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    if total and premiere >= total:
        premiere = max(0, total - int(nombre * fps / 16.0) - 1)  # au-delà de la fin : la dernière partie
    derniere = premiere + int(nombre * fps / 16.0) + 2
    images = []
    i = 0
    while i < derniere:
        ok = lecteur.grab()
        if not ok:
            break
        if i >= premiere:
            ok, image = lecteur.retrieve()
            if ok:
                images.append(image)
        i += 1
    lecteur.release()
    if not images:
        raise ValueError("Vidéo modèle illisible.")
    voulu = [min(len(images) - 1, int(i * fps / 16.0)) for i in range(nombre)]
    if voulu[-1] >= len(images) - 1 and len(images) < nombre * fps / 16.0:
        voulu = np.linspace(0, len(images) - 1, nombre).round().astype(int).tolist()
    return [images[i] for i in voulu]


def recadrer(image, taille):
    """Même recadrage que la photo de départ (ImageOps.fit) : remplit le cadre, coupe le surplus au centre."""
    w, h = taille
    ih, iw = image.shape[:2]
    r = max(w / iw, h / ih)
    image = cv2.resize(image, (math.ceil(iw * r), math.ceil(ih * r)), interpolation=cv2.INTER_AREA)
    y, x = (image.shape[0] - h) // 2, (image.shape[1] - w) // 2
    return image[y : y + h, x : x + w]


# Nez, épaules, hanches : ce qui bouge le moins d'une posture à l'autre. La tête compte le plus (un visage décalé se voit)
TRONC = {0: 4.0, 5: 2.0, 6: 2.0, 11: 0.5, 12: 0.5}
FONDU = 8  # images (0,5 s) pour passer de la posture de la photo à celle de la vidéo modèle


def _paires(gens, cible):
    """Personnes de la vidéo et de la photo mises face à face, de gauche à droite (les plus grandes si le compte diffère)."""
    n = min(len(gens), len(cible))
    milieu = lambda g: float((g[0][5][0] + g[0][6][0]) / 2)
    return list(zip(sorted(gens[:n], key=milieu), sorted(cible[:n], key=milieu)))


def calage(gens, cible):
    """(échelle, décalage) qui posent les personnes de la vidéo modèle à la place et à la taille de celles de la photo.
    Un seul réglage pour tout le monde : les distances entre personnes (combat, danse à deux) restent justes. None si on ne sait pas."""
    a, b, poids = [], [], []
    for (p, cp), (q, cq) in _paires(gens, cible):
        for k, w in TRONC.items():
            if cp[k] > SEUIL_POINT and cq[k] > SEUIL_POINT:
                a.append(p[k])
                b.append(q[k])
                poids.append(w)
    if len(a) < 3:
        return None
    a, b = np.array(a, dtype=np.float64), np.array(b, dtype=np.float64)
    w = np.array(poids)[:, None] / sum(poids)
    ma, mb = (w * a).sum(0), (w * b).sum(0)
    echelle = float((w * (a - ma) * (b - mb)).sum() / max((w * (a - ma) ** 2).sum(), 1e-6))
    if not 0.25 <= echelle <= 4:
        return None
    return echelle, mb - echelle * ma


def _jambes_perdues(personne, regle, taille):
    """Vrai si des genoux visibles dans la vidéo sortiraient du cadre (danse sur un portrait) : mieux vaut alors ne pas caler."""
    p, c = personne
    dedans = lambda q: ((q >= 0) & (q < taille)).all(1)
    genoux = np.array([13, 14])
    vus = (c[genoux] > SEUIL_POINT) & dedans(p[genoux])
    return bool((vus & ~dedans(p[genoux] * regle[0] + regle[1])).any())


def _fondre(gens, cible, part):
    """Posture entre celle de la photo (part = 0) et celle de la vidéo (part = 1)."""
    sortie = [list(g) for g in gens]
    for (p, cp), (q, cq) in _paires(gens, cible):
        i = next(i for i, g in enumerate(gens) if g[0] is p)
        vus = (cq > SEUIL_POINT)[:, None]
        conf = cp.copy()
        for d in (91, 112):  # une main cachée sur la photo n'est dessinée qu'une fois la posture de la vidéo atteinte
            if not (vus[d : d + 21].mean() > 0.9 and (cp[d : d + 21] > SEUIL_POINT).mean() > 0.9):
                conf[d : d + 21] = 0
        sortie[i] = (np.where(vus, (1 - part) * q + part * p, p), conf)
    return sortie


def caler(tous, photo, taille, fondu=FONDU):
    """Squelettes (une liste de personnes par image) partant de la place, de la taille et de la posture de la personne de la photo (BGR, à la taille du clip).
    Rendus tels quels si on ne sait pas. Une seule personne de chaque côté : à plusieurs, les essais ont montré des bras et des tailles faussés."""
    cible = [points(photo, b) for b in personnes(photo)] if tous and len(tous[0]) == 1 else []
    regle = calage(tous[0], cible) if len(cible) == 1 else None
    if not regle or _jambes_perdues(tous[0][0], regle, taille):
        return tous
    echelle, decalage = regle
    tous = [[(p * echelle + decalage, c) for p, c in gens] for gens in tous]
    for i in range(min(fondu + 1, len(tous))):
        t = i / (fondu + 1)
        tous[i] = _fondre(tous[i], cible, t * t * (3 - 2 * t))
    print(f"Gestes calés sur la photo : échelle {echelle:.2f}, décalage {decalage.round().tolist()}")
    return tous


def poses_de_video(chemin, nombre, taille, debut=0.0, photo=None):
    """Les squelettes de la vidéo modèle (à partir de « debut » s), une image RGB (numpy) par image du clip, calés sur la photo si elle est donnée."""
    tous = []
    for image in lire_video(chemin, nombre, debut):
        image = recadrer(image, taille)
        tous.append([points(image, b) for b in personnes(image)])
    if photo is not None:
        tous = caler(tous, photo, taille)
    return [dessiner(taille, gens) for gens in tous]
