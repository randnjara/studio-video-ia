"""Fond fixe : décor remis exactement, personne et objet posé gardés, refus dits. Sans carte graphique ni modèle."""

import cv2
import numpy as np

import devant
import fond

H, L, N = 360, 640, 24
rng = np.random.default_rng(3)
photo = cv2.resize(rng.integers(40, 215, (H // 12, L // 12, 3), np.uint8), (L, H), interpolation=cv2.INTER_NEAREST)
VERT, ROUGE = (20, 230, 40), (240, 10, 10)


def place(i):
    return 250 + 4 * i


def personne(image, x):
    image[120:H, x : x + 80] = VERT
    return image


def points(x):  # un corps sans visage : épaules, hanches, poignets, chevilles
    p, c = np.zeros((133, 2)), np.zeros(133)
    for k, q in {5: (10, 135), 6: (70, 135), 7: (8, 180), 8: (72, 180), 9: (10, 220), 10: (70, 220), 11: (20, 240), 12: (60, 240), 13: (20, 300), 14: (60, 300), 15: (20, 350), 16: (60, 350)}.items():
        p[k], c[k] = (x + q[0], q[1]), 1
    return p, c


def gens(image):
    v = np.abs(image.astype(int) - VERT).max(2) < 40
    x = np.flatnonzero(v[200:300].mean(0) > 0.8)
    return [points(x[0])] if len(x) else []


def silhouette(image, personnes, **_):
    m = np.zeros((H, L), np.float32)
    for p, _c in personnes:
        x = int(p[5][0]) - 10
        m[116:H, max(0, x - 4) : x + 84] = 1
    return m


devant.gens, devant.silhouette = gens, silhouette
depart = personne(photo.copy(), place(0))


def clip(glisse=0.4, boite=False):
    """Le décor glisse et s'assombrit ; la personne avance, pose une boîte rouge à l'image 6 et s'en éloigne."""
    images = []
    for i in range(N):
        M = np.float64([[1, 0, glisse * i], [0, 1, 0]])
        im = cv2.warpAffine(photo, M, (L, H), borderMode=cv2.BORDER_REFLECT_101)
        im = np.clip(im.astype(int) - i // 3, 0, 255).astype(np.uint8)
        if boite and i >= 6:
            im[230:260, 300:330] = ROUGE
        personne(im, place(i))
        if boite and i >= 6 and place(i) < 330:
            im[230:260, 300:330] = ROUGE
        images.append(im)
    return images


avant = clip()
apres, r = fond.verrouiller(avant, depart)
assert r["fait"], r
for i in (0, N // 2, N - 1):
    loin = np.ones((H, L), bool)
    loin[:, 200 : place(i) + 140] = False
    assert np.abs(apres[i][loin].astype(int) - depart[loin]).max() <= 1, i  # le décor, au pixel près
    milieu = apres[i][200:300, place(i) + 25 : place(i) + 55].astype(int)
    assert np.abs(milieu - VERT).mean() < 14, i  # la personne n'est pas trouée
assert np.abs(avant[-1][loin].astype(int) - depart[loin]).mean() > 5
# La place quittée montre le décor de Wan, pas la personne de la photo en double
assert np.abs(apres[-1][200:300, 255:280].astype(int) - VERT).mean() > 40

posee, r = fond.verrouiller(clip(boite=True), depart)
assert r["fait"] and np.abs(posee[-1][238:252, 306:320].astype(int) - ROUGE).mean() < 25  # la boîte posée reste

assert not fond.verrouiller(clip(glisse=5), depart)[1]["fait"]  # la caméra a vraiment bougé
assert fond.verrouiller(avant, depart[:, ::-1].copy())[1]["fait"] is False  # un autre décor
assert fond.verrouiller(avant, photo)[1]["raison"].startswith("personne non trouvée")
# Un décor qui change exprès : le premier, puis le second, sans mélange
autre = 255 - photo
b = clip(0)
deux = b[:12] + [personne(autre.copy(), place(i)) for i in range(12, N)]
s, r = fond.verrouiller(deux, depart, personne(autre.copy(), place(N - 1)))
assert r["fait"] and r["change"] == 12, r
assert np.abs(s[11][:, :180].astype(int) - photo[:, :180]).max() <= 1 and np.abs(s[12][:, :180].astype(int) - autre[:, :180]).max() <= 1
print("fond fixe : OK")
