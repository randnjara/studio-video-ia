"""« Jeu sur l'écran » : pièces bien prises et bien posées sur un damier et un fanorona dessinés, clics approximatifs. Sans carte
graphique : python test_ecran.py (dans l'image du serveur vidéo)."""
import cv2
import numpy as np

import ecran

N, rng = 100, np.random.default_rng(5)
P = lambda i, j: (110 + i * N, 110 + j * N)
bruit = lambda im: np.clip(im + rng.normal(0, 3, im.shape), 0, 255).astype(np.uint8)


def pion(im, i, j, noir):
    cv2.circle(im, P(i, j), 34, (25, 25, 28) if noir else (240, 236, 225), -1, cv2.LINE_AA)


def damier():
    im = np.full((920, 920, 3), 40, np.uint8)
    for i in range(8):
        for j in range(8):
            x, y = P(i, j)
            im[y - 50: y + 50, x - 50: x + 50] = (235, 205, 160) if (i + j) % 2 == 0 else (150, 95, 55)
    return bruit(im)


def fanorona():
    im = bruit(np.full((620, 1020, 3), (196, 150, 92), np.uint8))
    for i in range(9):
        cv2.line(im, P(i, 0), P(i, 4), (60, 35, 15), 3, cv2.LINE_AA)
    for j in range(5):
        cv2.line(im, P(0, j), P(8, j), (60, 35, 15), 3, cv2.LINE_AA)
    return im


for nom, plateau, de, vers in (("damier", damier(), (2, 5), (3, 4)), ("fanorona", fanorona(), (3, 2), (4, 2))):
    vide, avant, apres = plateau.copy(), plateau.copy(), plateau.copy()
    pion(avant, *de, False)
    pion(avant, *vers, True)  # une pièce à prendre
    pion(apres, *vers, False)
    for _ in range(5):
        ecart = rng.uniform(-15, 15, (2, 2))
        p = ecran.Pieces(avant, [(np.float64(P(*de)) + ecart[0], np.float64(P(*vers)) + ecart[1], 0.5)], N, 2)
        assert np.array_equal(p.image(0), avant), nom
        d = np.abs(p.image(9).astype(int) - apres).max(2)
        faux = (d > 60).mean() * avant.shape[0] * avant.shape[1] / N / N  # en part d'une case
        assert faux < 0.12, (nom, faux)
print("jeu sur l'écran : ok")
