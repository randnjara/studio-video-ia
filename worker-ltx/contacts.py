"""Quand un coup touche-t-il vraiment ? Le son de LTX place parfois un choc sur un poing qui part dans le vide, et oublie un
coup qui touche (19/12/2026). Ici l'image décide : poing, coude, genou ou pied de l'un qui arrive vite sur la tête ou le
tronc de l'autre. Modèles YOLOX et DWPose déjà dans l'image Docker, sur le processeur.
Testable seul : python contacts.py [vidéo…]"""

import os
import sys

import numpy as np

MODELE = os.environ.get("DWPOSE", "/app/modeles/dwpose/dw-ll_ucoco_384.onnx")
PAR_SECONDE = 15
# Points du corps (COCO) : ce qui frappe, et de quel genre de coup il s'agit
FRAPPE = {7: "poing", 8: "poing", 9: "poing", 10: "poing", 13: "pied", 14: "pied", 15: "pied", 16: "pied"}
PRES = 0.085  # distance au corps de l'autre, en part de sa taille : l'épaisseur d'un poing ou d'un pied
VITE = 0.9  # tailles de corps par seconde, juste avant de toucher
LOIN = 0.16  # il faut s'être éloigné d'autant pour que le même membre compte un nouveau coup
_pose = None


def points(image, cadre):
    """17 points du corps (x, y en pixels, sûreté) d'une personne dans son cadre (parts de l'image)."""
    global _pose
    import cv2

    if _pose is None:
        _pose = cv2.dnn.readNetFromONNX(MODELE)
    h, l = image.shape[:2]
    x1, y1, x2, y2 = np.array(cadre) * [l, h, l, h]
    c, t = np.array([(x1 + x2) / 2, (y1 + y2) / 2]), np.array([x2 - x1, y2 - y1]) * 1.25
    t = np.array([max(t[0], t[1] * 0.75), max(t[1], t[0] / 0.75)])
    e = 288 / t[0]
    m = np.array([[e, 0, 144 - e * c[0]], [0, e, 192 - e * c[1]]], "f4")
    v = cv2.warpAffine(image, m, (288, 384)).astype("f4")
    v = (v - [123.675, 116.28, 103.53]) / [58.395, 57.12, 57.375]
    _pose.setInput(v.astype("f4").transpose(2, 0, 1)[None])
    sx, sy = sorted(_pose.forward(_pose.getUnconnectedOutLayersNames()), key=lambda s: s.shape[-1])
    sx, sy = sx[0, :17], sy[0, :17]
    xy = np.stack([sx.argmax(1), sy.argmax(1)], 1) / 2
    return np.c_[(xy - m[:, 2]) / e, np.minimum(sx.max(1), sy.max(1))]


def distance_au_corps(p, corps):
    """Distance d'un point à la tête et au tronc (segments nez-cou, épaules-hanches), 0 dedans."""
    import cv2

    tronc = corps[[5, 6, 12, 11], :2].astype("f4")
    d = [max(0.0, -cv2.pointPolygonTest(cv2.convexHull(tronc), (float(p[0]), float(p[1])), True))]
    tete = corps[:5][corps[:5, 2] > 0.3][:, :2]
    if len(tete):
        rayon = 0.35 * np.linalg.norm(corps[5, :2] - corps[6, :2]) + 1
        d.append(max(0.0, np.linalg.norm(tete.mean(0) - p[:2]) - rayon))
    return min(d)


def evenements(suite):
    """suite : [(instant, {cote: points})] avec deux personnes. → [(instant, cote qui frappe, genre)] dans l'ordre."""
    touche, libre, passe = [], {}, {}
    for t, gens in suite:
        for a, b in (("left", "right"), ("right", "left")):
            if a not in gens or b not in gens:
                continue
            A, B = gens[a], gens[b]
            taille = max(np.ptp(B[B[:, 2] > 0.3][:, 1]) if (B[:, 2] > 0.3).sum() > 4 else 0, np.ptp(A[A[:, 2] > 0.3][:, 1]) if (A[:, 2] > 0.3).sum() > 4 else 0)
            if taille < 40:
                continue
            for k, genre in FRAPPE.items():
                cle = (a, k)
                if A[k, 2] < 0.3:
                    continue
                d = distance_au_corps(A[k], B) / taille
                ancien = [x for x in passe.get(cle, []) if t - x[0] <= 0.3]
                # Vitesse à laquelle l'écart se ferme : une personne qui recule ou l'eau qui bouge ne compte pas
                vite = max(((x[1] - d) / (t - x[0]) for x in ancien if t - x[0] > 0.05), default=0)
                passe[cle] = [*ancien, (t, d)]
                if d > LOIN:
                    libre[cle] = True
                if d < PRES and libre.get(cle) and vite > VITE:
                    libre[cle] = False
                    touche.append((t, a, genre))
    # Poing et coude du même bras, ou genou et pied : un seul coup
    sortie = []
    for t, a, g in sorted(touche):
        if not any(a == a2 and t - t2 < 0.4 for t2, a2, _ in sortie):
            sortie.append((t, a, g))
    return sortie


def contacts(video, vitesse=1):
    """vitesse : le clip sera joué d'autant plus vite ; les instants rendus sont ceux du fichier. Instants où un coup touche, ou None quand l'image ne permet pas de le dire (pas exactement deux personnes)."""
    import cv2

    from personnes import personnes

    c = cv2.VideoCapture(video)
    cadence = (c.get(cv2.CAP_PROP_FPS) or 24) * vitesse
    pas, i, suite, deux, grands = max(1, round(cadence / PAR_SECONDE)), -1, [], 0, []
    while c.grab():
        i += 1
        if i % pas:
            continue
        image = cv2.resize(c.retrieve()[1], (960, 540), interpolation=cv2.INTER_AREA)
        # Le cadre des personnes une image sur trois : elles bougent peu entre-temps, et il est élargi pour la pose
        if i // pas % 3 == 0 or len(grands) < 2:
            grands = sorted(personnes(image), key=lambda r: (r[0] - r[2]) * (r[3] - r[1]))[:2]
        aires = [(r[2] - r[0]) * (r[3] - r[1]) for r in grands]
        if len(grands) == 2 and aires[1] > max(0.02, 0.25 * aires[0]):
            deux += 1
            corps = [points(image, r) for r in grands]
            # Le côté : celui des hanches, un bras tendu ne le change pas
            corps.sort(key=lambda p: p[[11, 12], 0].mean())
            suite.append((i / cadence, {"left": corps[0], "right": corps[1]}))
    c.release()
    if deux < 8 or deux < 0.5 * (i // pas + 1):
        return None
    return [(t * vitesse, cote, genre) for t, cote, genre in evenements(suite)]


if __name__ == "__main__":
    if sys.argv[1:2] == ["--json"]:
        import json

        vus = contacts(sys.argv[2], float(sys.argv[3]))
        print(json.dumps(vus and [(float(t), c, g) for t, c, g in vus]))
        raise SystemExit
    if len(sys.argv) > 1:
        import time

        for f in sys.argv[1:]:
            t = time.time()
            r = contacts(f)
            print(f.split("/")[-1], None if r is None else [(round(float(a), 2), b, g) for a, b, g in r], f"{time.time() - t:.0f} s", flush=True)
        raise SystemExit

    def corps(x, poing=None):
        p = np.array([[0, -70], [2, -72], [-2, -72], [4, -70], [-4, -70], [-15, -50], [15, -50], [-18, -30], [18, -30], [-18, -10], [18, -10], [-10, 0], [10, 0], [-10, 40], [10, 40], [-10, 80], [10, 80]], "f4") + [x, 200]
        if poing is not None:
            p[10] = poing
        return np.c_[p, np.ones(17)]

    coup = lambda xs: [(i / 15, {"left": corps(100, (x, 165)), "right": corps(200)}) for i, x in enumerate(xs)]
    r = evenements(coup([115, 115, 130, 160, 185, 190, 188, 185, 150, 120]))
    assert len(r) == 1 and r[0][1:] == ("left", "poing") and 0.2 < r[0][0] < 0.35, ("un coup tenu compte une fois", r)
    assert len(evenements(coup([115, 130, 160, 188, 150, 120, 130, 160, 188, 188]))) >= 1
    assert evenements(coup([115, 125, 135, 140, 135, 120])) == [], "poing dans le vide"
    assert evenements(coup([115 + 2 * i for i in range(40)])) == [], "main posée doucement"
    print("contacts : OK")
