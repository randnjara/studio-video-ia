"""Tests sans carte graphique de bouche.py et de doubler_sur_source (raccord.py)."""
import os
import tempfile

import cv2
import numpy as np

from bouche import incruster_bouche, recaler
from raccord import doubler_sur_source

# Recalage : première et dernière images gardées, nombre demandé
r = recaler(list(range(113)), 110)
assert len(r) == 110 and r[0] == 0 and r[-1] == 112
assert recaler(list(range(5)), 8)[-1] == 4

# Sans visage : None (l'appelant garde le lip-sync entier)
gris = [np.full((64, 48, 3), 128, np.uint8)] * 4
assert incruster_bouche(gris, gris) is None

# doubler_sur_source sans visage : retombe sur l'ancien raccord, même nombre d'images, fin = clip source
with tempfile.TemporaryDirectory() as d:
    chemin = os.path.join(d, "s.mp4")
    w = cv2.VideoWriter(chemin, cv2.VideoWriter_fourcc(*"mp4v"), 25, (96, 128))
    for i in range(30):
        w.write(np.full((128, 96, 3), (255, 0, 0) if i == 29 else (0, 255, 0), np.uint8))
    w.release()
    sortie = doubler_sur_source([np.full((64, 48, 3), 200, np.uint8)] * 20, chemin, 20)
    assert len(sortie) == 20
# Deux personnes : « gauche » / « droite » suivent chacune leur visage, sans sauter sur l'autre
from bouche import _suivre, recadrage
g, d = np.array([100.0, 50, 80, 80]), np.array([500.0, 60, 80, 80])
trouves = [[d, g], [g + 5, d - 5], [], [d + 3]]
gauche, droite = _suivre(trouves, "gauche"), _suivre(trouves, "droite")
assert gauche[0][0] == 100 and gauche[1][0] == 105 and gauche[2] is None and gauche[3] is None
assert droite[0][0] == 500 and droite[1][0] == 495 and droite[3][0] == 503
x, y, l, h = recadrage(np.array([g] * 3), 640, 480)
assert x <= 100 and x + l >= 180 and l + x <= 640 and h <= 480 and l % 2 == 0 and h % 2 == 0
print("bouche du lip-sync sur clip VACE · OK")

# Départ posé : les 3 premières images du clip source deviennent l'image de départ, le reste est gardé
from raccord import lire_natif, poser_depart
with tempfile.TemporaryDirectory() as d:
    src, img, out = os.path.join(d, "s.mp4"), os.path.join(d, "d.jpg"), os.path.join(d, "o.mp4")
    w = cv2.VideoWriter(src, cv2.VideoWriter_fourcc(*"mp4v"), 25, (96, 128))
    for i in range(10):
        w.write(np.full((128, 96, 3), (0, 255, 0), np.uint8))
    w.release()
    cv2.imwrite(img, np.full((256, 192, 3), (0, 0, 255), np.uint8))  # rouge (BGR)
    res = lire_natif(poser_depart(src, img, out))
    assert len(res) == 10 and res[0][64, 48, 0] > 200 and res[5][64, 48, 1] > 200
print("départ posé sur le clip source · OK")
