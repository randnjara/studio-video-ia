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
print("bouche du lip-sync sur clip VACE · OK")
