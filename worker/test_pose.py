# Gestes calés sur la photo : python test_pose.py (dans l'image du serveur vidéo, sans carte graphique)
import numpy as np

import pose


def personne(x, y, taille, conf=1.0):
    rng = np.random.default_rng(3)
    p = rng.uniform(-0.5, 0.5, (133, 2)) * taille
    p[0], p[5], p[6], p[11], p[12] = (0, -0.3 * taille), (0.12 * taille, -0.15 * taille), (-0.12 * taille, -0.15 * taille), (0.08 * taille, 0.15 * taille), (-0.08 * taille, 0.15 * taille)
    return p + (x, y), np.full(133, conf)


# Même posture ailleurs et plus petite : l'échelle et la place sont retrouvées
e, d = pose.calage([personne(400, 300, 400)], [personne(650, 250, 200)])
assert abs(e - 0.5) < 1e-6 and np.allclose(np.array([400, 300]) * e + d, (650, 250))
# Deux personnes : un seul réglage, l'écart entre elles suit la même échelle, l'ordre de détection ne compte pas
e, d = pose.calage([personne(600, 300, 400), personne(300, 300, 380)], [personne(150, 200, 190), personne(300, 200, 200)])
assert abs(e - 0.5) < 0.02 and abs((600 * e + d[0]) - 300) < 4 and abs((300 * e + d[0]) - 150) < 4
# Personne sur la photo, ou personne assez visible : rien n'est changé
assert pose.calage([personne(400, 300, 400)], []) is None
assert pose.calage([personne(400, 300, 400)], [personne(650, 250, 200, 0.1)]) is None
# Fondu : au départ la posture de la photo, à la fin celle de la vidéo ; une main cachée sur la photo n'est pas dessinée pendant
a, b = personne(400, 300, 400), personne(420, 310, 400)
assert np.allclose(pose._fondre([a], [b], 0)[0][0], b[0]) and np.allclose(pose._fondre([a], [b], 1)[0][0], a[0])
b[1][91:112] = 0
c = pose._fondre([a], [b], 0.5)[0][1]
assert (c[91:112] == 0).all() and (c[112:] == 1).all() and (a[1] == 1).all()

# Sans photo, ou photo sans personne : les squelettes d'avant, au point près
image = np.zeros((480, 832, 3), np.uint8)
pose.lire_video = lambda *a: [image] * 12
pose.personnes = lambda im: [] if im.shape[0] == 481 else [0]
pose.points = lambda im, b: personne(400, 240, 300)
avant = pose.poses_de_video("x", 12, (832, 480))
vide = pose.poses_de_video("x", 12, (832, 480), 0, np.zeros((481, 832, 3), np.uint8))
assert all((x == y).all() for x, y in zip(avant, vide)) and avant[0].any()

# Deux personnes sur la photo, une seule dans la vidéo : rien n'est changé non plus
pose.personnes = lambda im: [0, 1] if im.shape[0] == 482 else [0]
deux = pose.poses_de_video("x", 12, (832, 480), 0, np.zeros((482, 832, 3), np.uint8))
assert all((x == y).all() for x, y in zip(avant, deux))
# Une seule de chaque côté : calé
pose.personnes = lambda im: [0]
pose.points = lambda im, b: personne(250, 240, 200) if im.shape[0] == 483 else personne(400, 240, 300)
un = pose.poses_de_video("x", 12, (832, 480), 0, np.zeros((483, 832, 3), np.uint8))
assert (un[-1] != avant[-1]).any()
# Des genoux visibles qui sortiraient du cadre : pas de calage
g = personne(400, 200, 300)
g[0][13], g[0][14] = (380, 400), (420, 400)
assert pose._jambes_perdues(g, (1.5, np.array([0, 0])), (832, 480)) and not pose._jambes_perdues(g, (1.0, np.array([0, 0])), (832, 480))
print("gestes calés : OK")
