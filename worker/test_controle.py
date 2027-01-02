"""Mesures du contrôle sur des clips fabriqués : un mouvement normal passe, le noir, l'arrêt et la coupe se voient."""
import os
import tempfile

import cv2
import numpy as np

import controle

L, H, N = 320, 180, 80
decor = cv2.GaussianBlur(np.random.default_rng(3).integers(0, 255, (H, L * 2, 3), np.uint8), (0, 0), 6)
decor = cv2.normalize(decor, None, 0, 255, cv2.NORM_MINMAX)
autre = cv2.GaussianBlur(np.random.default_rng(8).integers(0, 255, (H, L, 3), np.uint8), (0, 0), 6)
autre = cv2.normalize(autre, None, 0, 255, cv2.NORM_MINMAX)


def clip(image):
    with tempfile.TemporaryDirectory() as d:
        c = os.path.join(d, "c.mp4")
        v = cv2.VideoWriter(c, cv2.VideoWriter_fourcc(*"mp4v"), 16, (L, H))
        for k in range(N):
            v.write(image(k))
        v.release()
        petites, vues = controle.lire(c)
    return controle.mesurer(petites), vues


bouge = lambda k: decor[:, k : k + L].copy()
m, vues = clip(bouge)
assert len(vues) == controle.VUES and m["noir"] == 0 and m["fige"] < 0.1 and m["coupe"] == 0, m
assert controle.planche(vues).size[0] == 1680
m, _ = clip(lambda k: bouge(min(k, 20)))
assert m["fige"] > 0.5, m
m, _ = clip(lambda k: np.zeros((H, L, 3), np.uint8) if k > 40 else bouge(k))
assert m["noir"] > 0.4, m
m, _ = clip(lambda k: autre if k > 40 else bouge(k))
assert m["coupe"] > 3, m
print("contrôle : OK")
