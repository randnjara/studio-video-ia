"""Écran qui répond et image « après » : sur des images dessinées, sans modèle. usage : python3 -B test_interface.py"""
import sys

import cv2
import numpy as np

sys.path[:0] = ["/app"]
import apres
import interface

rng = np.random.default_rng(3)
decor = cv2.GaussianBlur(rng.integers(0, 255, (720, 1280, 3), np.uint8), (0, 0), 6)
decor = cv2.normalize(decor, None, 40, 200, cv2.NORM_MINMAX)


def telephone(dx=0, page=0):
    im = decor.copy()
    q = np.float64([[500, 120], [760, 140], [750, 600], [490, 590]]) + [dx, 0]
    c = q.mean(0)
    cv2.fillConvexPoly(im, (c + (q - c) * 1.12).round().astype(np.int32), (15, 15, 15), cv2.LINE_AA)
    cv2.fillConvexPoly(im, q.round().astype(np.int32), (250, 250, 250), cv2.LINE_AA)
    for y in range(200, 560, 90):
        cv2.rectangle(im, (560 + dx, y - page), (680 + dx, y + 40 - page), (200, 60, 30), -1)
    return im, q


image, vrai = telephone()
# Coins donnés à une dizaine de pixels près : ramenés sur les bords
lus = interface.caler(image, vrai + np.float64([[9, -8], [-10, 7], [8, 9], [-7, -9]]))
assert np.linalg.norm(lus - vrai, axis=1).max() < 4, lus
# Sans aucun bord net : rien ne bouge
plat = np.full((720, 1280, 3), 120, np.uint8)
assert np.abs(interface.caler(plat, vrai) - vrai).max() < 1e-6

# L'écran suit le téléphone, même quand sa page défile à l'envers
suite = [telephone(2 * i, 3 * i)[0] for i in range(12)]
trompe = np.array([vrai + [2 * i, -3 * i] for i in range(12)])
q = interface.par_le_bord(iter(suite), vrai, trompe, (720, 1280))
assert np.linalg.norm(q[-2] - (vrai + [20, 0]), axis=1).max() < 4, q[-2] - vrai

# Photo debout, vidéo couchée : mêmes endroits de la photo
c = interface.cadrer({"coins": [[0.5, 0.5], [1, 0.5], [1, 0.6], [0.5, 0.6]], "touches": [{"nom": "a", "boite": [0.25, 0.5, 0.75, 0.6]}]}, (900, 1600), (1280, 720))
assert np.allclose(c["coins"][0], [0.5, 0.5]) and np.allclose(c["coins"][1], [1, 0.5]) and np.allclose(c["coins"][2][1], 0.5 + 0.1 * 1600 * 1280 / 900 / 720)
assert interface.cadrer(c, (1280, 720), (1280, 720))["touches"][0]["nom"] == "a" and np.allclose(interface.cadrer(c, (1280, 720), (640, 360))["coins"], c["coins"])

toile = np.full((800, 400, 3), 255, np.uint8)
cv2.rectangle(toile, (60, 200), (160, 300), (220, 40, 40), -1)
cv2.rectangle(toile, (50, 650), (350, 710), (40, 160, 60), -1)
e = interface.Interface(toile, [{"boite": [60, 200, 160, 300], "genre": "element", "t": 1.0, "point": (110, 250)}, {"boite": [50, 650, 350, 710], "genre": "bouton", "t": 2.0, "point": (200, 680)}])
assert (e.image(0.9) == toile).all()
fin = e.image(4.0)
change = np.abs(fin.astype(int) - toile).max(2) > 8
assert change[190:310, 50:180].any() and change[650:710, 50:350].mean() > 0.9
change[180:320, 40:190] = change[640:720, 40:360] = False
assert not change.any()  # le reste de l'écran est intact
assert np.abs(fin[250, 110].astype(int) - toile[250, 110]).max() < 3  # l'élément choisi garde ses couleurs

# Image « après » décalée de quelques pixels, un peu plus claire, où un objet a changé de place
source = decor.copy()
cv2.circle(source, (300, 400), 60, (230, 30, 30), -1)
autre = decor.copy()
cv2.circle(autre, (900, 400), 60, (230, 30, 30), -1)
autre = cv2.convertScaleAbs(cv2.warpAffine(autre, np.float64([[1.01, 0, 6], [0, 1.01, -4]]), (1280, 720), borderMode=cv2.BORDER_REPLICATE), alpha=1.0, beta=6)
garde, part = apres.garder(source, autre)
loin = np.ones((720, 1280), bool)
for x in (300, 900):
    loin[300:500, x - 110: x + 110] = False
assert np.abs(garde.astype(int) - source).max(2)[loin].mean() < 1, np.abs(garde.astype(int) - source).max(2)[loin].mean()
assert garde[400, 900, 0] > 200 and garde[400, 900, 1] < 60 and np.abs(garde[400, 300].astype(int) - decor[400, 300]).max() < 25
assert 0.005 < part < 0.1
print("écran vivant et image après : ok")
