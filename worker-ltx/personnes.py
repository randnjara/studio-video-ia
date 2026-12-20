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


def dans_le_cadre(cadres, marge=0.012):
    """Nombre de personnes principales que le bord gauche ou droit ne coupe pas."""
    if not cadres:
        return 0
    aires = [(b[2] - b[0]) * (b[3] - b[1]) for b in cadres]
    return sum(bool(a > 0.02 and a > 0.25 * max(aires) and b[0] > marge and b[2] < 1 - marge) for a, b in zip(aires, cadres))


def recul_cadrage(video, depart, recul_max=1.6, pas=0.2):
    """Images à retirer à la fin pour que la partie suivante parte de personnes entières : la caméra qui glisse en laissait
    une à moitié dehors, et toute la suite partait de là (20/12/2026). 0 : rien à retirer, ou pas mieux avant."""
    import cv2

    attendu = dans_le_cadre(personnes(depart))
    if not 1 <= attendu <= 4:
        return 0
    c = cv2.VideoCapture(video)
    ips, total = c.get(cv2.CAP_PROP_FPS), int(c.get(cv2.CAP_PROP_FRAME_COUNT))
    trouve = 0
    for k in range(int(recul_max / pas) + 1):
        recul = round(k * pas * ips)
        c.set(cv2.CAP_PROP_POS_FRAMES, total - 1 - recul)
        lu, image = c.read()
        if lu and dans_le_cadre(personnes(image)) >= attendu:
            trouve = recul
            break
    c.release()
    return trouve


if __name__ == "__main__":
    if len(sys.argv) > 1:
        for f in sys.argv[1:]:
            print(f.split("/")[-1], perdue(f))
        raise SystemExit
    t = [0, 1, 2, 3, 4]
    assert fin_visible([2, 2, 2, 2, 2], t, [2] * 5) is None
    assert fin_visible([2, 2, 2, 1, 1], t, [2, 2, 1, 1, 1]) == 1, "disparue à la fin : coupe quand elle est encore bien vue"
    assert fin_visible([2, 1, 2, 1, 2], t, [2, 1, 2, 1, 2]) is None, "cachée un instant"
    assert fin_visible([9, 9, 9, 3, 3], t, [9, 9, 9, 3, 3]) is None, "foule"
    assert fin_visible([2, 2, 2, 1, 1, 2, 1, 1], [*t, 5, 6, 7], [2, 2, 2, 1, 1, 2, 1, 1]) == 2, "comptée deux fois un instant"
    assert fin_visible([0, 0, 1, 0, 0], t, [0, 0, 1, 0, 0]) is None, "pas de personne"
    assert dans_le_cadre([(0.1, 0, 0.3, 1), (0.6, 0, 0.9, 1)]) == 2
    assert dans_le_cadre([(0.0, 0, 0.1, 1), (0.6, 0, 0.9, 1)]) == 1, "coupée par le bord gauche"
    print("personnes : OK")
