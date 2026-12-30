"""Personne ne disparaît à la fin d'un clip : le suivant part de sa dernière image. Film du 19/12/2026 : un homme tombé
derrière une gerbe d'eau n'était plus sur l'image, le clip d'après en a inventé un autre (autre visage, autre short).
Détecteur YOLOX déjà dans l'image Docker, sur le processeur. Testable seul : python personnes.py [vidéo…]"""

import os
import sys

import numpy as np

MODELE = os.environ.get("YOLOX", "/app/modeles/dwpose/yolox_l.onnx")
COTE = 640
PART_GARDEE = 0.6  # fin coupée seulement si au moins 60 % du clip reste, sinon le clip est refait
BIEN_VUE = 0.5  # part de sa taille de départ : en dessous (la tête seule hors de l'eau), le clip suivant la réinventerait
DEBOUT = 0.65  # part de sa hauteur de départ : en dessous, la personne est tombée ou à genoux
_reseau = None
POSES = os.environ.get("DWPOSE", "/app/modeles/dwpose/dw-ll_ucoco_384.onnx")
_poses = None
FACE, DOS, TOURNEE = 0.3, -0.25, 0.1  # écart des épaules : de face +0,5, de profil 0, de dos -0,3 à -0,6 (mesuré le 30/12/2026)


def decoder(sortie):
    """Sortie brute de YOLOX → (cadres x1 y1 x2 y2, sûreté) des personnes, en pixels de l'image 640."""
    grilles, pas = [], []
    for p in (8, 16, 32):
        n = COTE // p
        y, x = np.meshgrid(np.arange(n), np.arange(n), indexing="ij")
        grilles.append(np.stack([x.ravel(), y.ravel()], 1))
        pas.append(np.full((n * n, 1), p))
    g, p = np.concatenate(grilles), np.concatenate(pas)
    centre, taille = (sortie[:, :2] + g) * p, np.exp(np.clip(sortie[:, 2:4], -10, 10)) * p
    return np.concatenate([centre - taille / 2, centre + taille / 2], 1), sortie[:, 4] * sortie[:, 5]


def personnes(image, surete=0.35):
    """Cadres (en part de l'image) des personnes visibles."""
    global _reseau
    import cv2

    if _reseau is None:
        _reseau = cv2.dnn.readNetFromONNX(MODELE)
    h, l = image.shape[:2]
    e = min(COTE / h, COTE / l)
    fond = np.full((COTE, COTE, 3), 114, np.uint8)
    petit = cv2.resize(image, (round(l * e), round(h * e)), interpolation=cv2.INTER_AREA)
    fond[: petit.shape[0], : petit.shape[1]] = petit
    _reseau.setInput(fond.astype("f4").transpose(2, 0, 1)[None])
    cadres, notes = decoder(_reseau.forward().reshape(-1, 85))
    ok = notes > surete
    cadres, notes = cadres[ok], notes[ok]
    if not len(cadres):
        return []
    xywh = np.concatenate([cadres[:, :2], cadres[:, 2:] - cadres[:, :2]], 1)
    # 0.65 : deux personnes serrées l'une contre l'autre restent deux
    return [tuple(cadres[i] / [l * e, h * e, l * e, h * e]) for i in np.ravel(cv2.dnn.NMSBoxes(xywh.tolist(), notes.tolist(), surete, 0.65))]


def principales(cadres):
    """Nombre de personnes qui comptent : pas les passants au loin."""
    aires = [(c[2] - c[0]) * (c[3] - c[1]) for c in cadres]
    return sum(a > 0.02 and a > 0.25 * max(aires) for a in aires)


def fin_visible(nombres, instants, entieres):
    """Seconde où couper, ou None. nombres : personnes vues à chaque instant, la première mesure est celle du départ ;
    entieres : celles vues en assez grand pour que le clip suivant parte de là."""
    attendu = nombres[0]
    # Foule : le compte n'est pas sûr. La plupart des dernières images la montrent : elle est là
    if not 1 <= attendu <= 4 or sorted(nombres[-3:])[1] >= attendu:
        return None
    # Deux mesures de suite : la même personne est parfois comptée deux fois sur une image (plan 3 refait, 19/12/2026)
    vus = [instants[i] for i in range(1, len(entieres)) if min(entieres[i - 1 : i + 1]) >= attendu]
    return max(vus) if vus else 0.0


def perdue(video, debout=False):
    """(seconde de coupe, durée) si quelqu'un a disparu à la fin, sinon (None, durée).
    debout : quelqu'un de tombé sans que l'action le demande compte comme disparu (il se relevait d'un coup au clip suivant)."""
    import cv2

    c = cv2.VideoCapture(video)
    ips, total = c.get(cv2.CAP_PROP_FPS), int(c.get(cv2.CAP_PROP_FRAME_COUNT))
    duree = total / ips
    reperes = [0.0, *np.linspace(0.5, 1, 11)]
    nombres, entieres, instants = [], [], []
    for r in reperes:
        c.set(cv2.CAP_PROP_POS_FRAMES, min(total - 2, int(r * total)))
        lu, image = c.read()
        if lu:
            # Au départ, tout le monde compte ; ensuite une personne à moitié cachée ou couchée compte aussi
            cadres = personnes(image)
            if debout and nombres:
                cadres = [b for b in cadres if b[3] - b[1] > DEBOUT * hauteur]
            aires = sorted(((b[2] - b[0]) * (b[3] - b[1]) for b in cadres), reverse=True)
            if not nombres:
                nombres.append(int(principales(cadres)))
                petite = aires[nombres[0] - 1] if nombres[0] else 0
                hauteur = sorted((b[3] - b[1] for b in cadres), reverse=True)[nombres[0] - 1] if nombres[0] else 0
            else:
                nombres.append(sum(bool(a > 0.008) for a in aires))
            entieres.append(sum(bool(a > BIEN_VUE * petite) for a in aires))
            instants.append(min(total - 2, int(r * total)) / ips)
    # Une personne vue deux fois sur la seule première image (plan 6 du film 4 : 3 puis 2) : deux autres images du début le confirment
    if nombres and nombres[0] > max(nombres[1:], default=0):
        vus = [0]
        for r in (0.06, 0.12):
            c.set(cv2.CAP_PROP_POS_FRAMES, int(r * total))
            lu, image = c.read()
            if lu:
                vus.append(int(principales(personnes(image))))
        nombres[0] = min(nombres[0], max(max(vus), max(nombres[1:], default=0)))
    c.release()
    print(f"Personnes visibles : {nombres}", flush=True)
    return (fin_visible(nombres, instants, entieres) if len(nombres) > 2 else None), duree


def epaules(image, cadre):
    """Écart des épaules (gauche moins droite) en part de la largeur du cadre : positif de face, négatif de dos. None si peu sûr."""
    global _poses
    import cv2

    if _poses is None:
        _poses = cv2.dnn.readNetFromONNX(POSES)
    h, l = image.shape[:2]
    x1, y1, x2, y2 = cadre[0] * l, cadre[1] * h, cadre[2] * l, cadre[3] * h
    larg, haut = (x2 - x1) * 1.25, (y2 - y1) * 1.25
    larg, haut = max(larg, haut * 0.75), max(haut, larg / 0.75)
    m = np.float32([[288 / larg, 0, 144 - (x1 + x2) / 2 * 288 / larg], [0, 384 / haut, 192 - (y1 + y2) / 2 * 384 / haut]])
    vue = (cv2.warpAffine(image, m, (288, 384))[:, :, ::-1].astype("f4") - [123.675, 116.28, 103.53]) / [58.395, 57.12, 57.375]
    _poses.setInput(vue.astype("f4").transpose(2, 0, 1)[None])
    x, y = _poses.forward(_poses.getUnconnectedOutLayersNames())
    if min(x[0, 5:7].max(), y[0, 5:7].max()) < 0.4:
        return None
    gauche, droite = x[0, 5].argmax(), x[0, 6].argmax()
    return float((gauche - droite) / 2 * larg / 288 / max(1.0, x2 - x1))


def coupe_de_face(depart, mesures):
    """Seconde où couper, ou None. depart : épaules à la première image ; mesures : (seconde, épaules) de la fin vers le début."""
    if not depart or min(depart) < FACE or not mesures or not any(e < DOS for e in mesures[0][1]):
        return None
    return next((t for t, e in mesures[1:] if len(e) >= len(depart) and min(e) > TOURNEE), None)


def finit_de_dos(video):
    """(seconde de coupe, durée) si quelqu'un, de face au départ, tourne le dos à la fin ; sinon (None, durée). Le clip suivant
    part de la dernière image : de dos, visages et objets tenus y étaient cachés, et il les réinventait (30/12/2026)."""
    import cv2

    c = cv2.VideoCapture(video)
    ips, total = c.get(cv2.CAP_PROP_FPS), int(c.get(cv2.CAP_PROP_FRAME_COUNT))

    def a(part):
        i = min(total - 2, int(part * total))
        c.set(cv2.CAP_PROP_POS_FRAMES, i)
        lu, image = c.read()
        cadres = personnes(image) if lu else []
        grands = [b for b in cadres if (b[2] - b[0]) * (b[3] - b[1]) > 0.02]
        return i / ips, [e for e in (epaules(image, b) for b in grands) if e is not None]

    depart, mesures = a(0.0)[1], [a(1.0)]
    # Le plus souvent tout s'arrête ici : deux images regardées
    if depart and min(depart) >= FACE and any(e < DOS for e in mesures[0][1]):
        for part in (0.92, 0.84, 0.76, 0.68, PART_GARDEE):
            mesures.append(a(part))
            if coupe_de_face(depart, mesures) is not None:
                break
    c.release()
    print(f"Épaules au départ {[round(e, 2) for e in depart]}, à la fin {[round(e, 2) for e in mesures[0][1]]}", flush=True)
    return coupe_de_face(depart, mesures), total / ips


if __name__ == "__main__":
    if len(sys.argv) > 1:
        for f in sys.argv[1:]:
            print(f.split("/")[-1], perdue(f), finit_de_dos(f))
        raise SystemExit
    t = [0, 1, 2, 3, 4]
    assert fin_visible([2, 2, 2, 2, 2], t, [2] * 5) is None
    assert fin_visible([2, 2, 2, 1, 1], t, [2, 2, 1, 1, 1]) == 1, "disparue à la fin : coupe quand elle est encore bien vue"
    assert fin_visible([2, 1, 2, 1, 2], t, [2, 1, 2, 1, 2]) is None, "cachée un instant"
    assert fin_visible([9, 9, 9, 3, 3], t, [9, 9, 9, 3, 3]) is None, "foule"
    assert fin_visible([2, 2, 2, 1, 1, 2, 1, 1], [*t, 5, 6, 7], [2, 2, 2, 1, 1, 2, 1, 1]) == 2, "comptée deux fois un instant"
    assert fin_visible([0, 0, 1, 0, 0], t, [0, 0, 1, 0, 0]) is None, "pas de personne"
    f = [0.6, 0.5]
    assert coupe_de_face(f, [(5, [0.5, 0.4])]) is None, "de face à la fin : clip entier"
    assert coupe_de_face(f, [(5, [0.5, -0.5]), (4.6, [0.5, 0.0]), (4.2, [0.5, 0.4])]) == 4.2, "coupe avant de tourner le dos"
    assert coupe_de_face([0.6, -0.4], [(5, [0.5, -0.5]), (4.6, [0.5, 0.4])]) is None, "déjà de dos au départ : voulu"
    assert coupe_de_face(f, [(5, [0.5, -0.5]), (4.6, [0.5]), (4.2, [0.5, -0.4])]) is None, "jamais bien vu : clip entier"
    print("personnes : OK")
