"""La règle des échecs, le choix des coups et la recherche de l'échiquier. Sans carte graphique : python test_echecs.py"""
import cv2
import numpy as np

import echecs as e

P = lambda *l: "".join(l)
DEBUT = P("rnbqkbnr", "pppppppp", *["........"] * 4, "PPPPPPPP", "RNBQKBNR")


def compte(b, blanc, n):
    return 1 if n == 0 else sum(compte(e.joue(b, c), not blanc, n - 1) for c in e.coups(b, blanc))


assert [compte(DEBUT, True, n) for n in (1, 2, 3)] == [20, 400, 8902]  # nombres connus des échecs
# La photo du site : « Les Blancs jouent et font mat en 1 coup »
MAT = P("..k....r", "....Q...", ".r....p.", "pNp.....", "q.P.NP.P", "......P.", "........", ".....R.K")
coups, fin = e.partie(MAT, [1, 2, 3])
assert len(coups) == 1 and e.mat(fin["plateau"], fin["blancs"]) and not e.mat(MAT, False), coups
assert e.partie(MAT, [1], "La tour va de f1 à e1")[0] == [{"de": "f1", "vers": "e1", "t": 1.0}]
assert e.partie(MAT, [1], "move f1 to f8 now")[0] != [{"de": "f1", "vers": "f8", "t": 1.0}]  # interdit : un pion barre la route
# Roi en échec : c'est à lui, et il en sort
b = P("....k...", "........", "........", "........", "....R...", "........", "........", "....K...")
assert e.camp(b) is False and not e.echec(e.joue(b, e.choisir(b, False)), False)
# Une partie entière reste permise, et ne donne pas de pièce
b, blanc = DEBUT, True
for _ in range(12):
    c = e.choisir(b, blanc)
    assert c in e.coups(b, blanc)
    b, blanc = e.joue(b, c), not blanc
assert abs(sum(e.VALEUR[p.lower()] * (1 if p.isupper() else -1) for p in b)) <= 330
# Rien n'est joué dans le doute
vide = ["........"] * 8
for l in (vide, ["K......."] + vide[1:], ["K..P...k"] + vide[1:], ["Kkk....."] + vide[1:], ["K......k"] + ["????????"] * 4 + vide[5:]):
    assert isinstance(e._position(l), str), l
assert e._position(["R...K...", *vide[2:], "....k..r"])[1] is True  # vu du côté des noirs
assert np.allclose(e.place("a1", [[0, 0], [8, 0], [8, 8], [0, 8]], False), (0.5, 7.5)) and np.allclose(e.place("a1", [[0, 0], [8, 0], [8, 8], [0, 8]], True), (7.5, 0.5))
# Un damier penché, en partie caché, est trouvé ; une grille sans damier ne l'est pas
rng = np.random.default_rng(3)
plat = np.zeros((480, 480, 3), np.uint8)
for j in range(8):
    for i in range(8):
        plat[60 * j: 60 * j + 60, 60 * i: 60 * i + 60] = (238, 216, 180) if (i + j) % 2 == 0 else (150, 95, 60)
for i, j in rng.integers(0, 8, (18, 2)):
    cv2.circle(plat, (60 * i + 30, 60 * j + 32), 20, (20, 20, 20) if i % 2 else (245, 245, 245), -1, cv2.LINE_AA)
for coins in ([[200, 150], [640, 170], [600, 610], [180, 560]], [[300, 300], [460, 290], [470, 455], [312, 462]]):
    H = cv2.getPerspectiveTransform(np.float32([[0, 0], [480, 0], [480, 480], [0, 480]]), np.float32(coins))
    fond = np.full((800, 900, 3), 60, np.uint8)
    im = cv2.warpPerspective(plat, H, (900, 800), dst=fond, flags=cv2.INTER_AREA, borderMode=cv2.BORDER_TRANSPARENT)
    c = np.mean(coins, 0)
    cv2.circle(im, (int(coins[3][0]), int(coins[3][1])), int(np.ptp(np.array(coins)[:, 0]) * 0.28), (180, 130, 100), -1)
    q = e.trouver(np.clip(im + rng.normal(0, 3, im.shape), 0, 255).astype(np.uint8))
    assert q is not None and np.abs(q - coins).max() < 3, q
grille = np.full((800, 900, 3), 240, np.uint8)
grille[::50], grille[:, ::50] = 30, 30
assert e.trouver(grille) is None
# Le coup part quand le doigt s'arrête sur l'échiquier ; sans doigt, ou avec une main toujours posée, après un court temps
import devant
import ecran

ecran.images_de = lambda *a: iter(range(150))
carre = np.float64([[[100, 100], [300, 100], [300, 300], [100, 300]]] * 150)


def main(ou):
    def gens(i):
        pts, conf = np.zeros((133, 2)), np.zeros(133)
        pts[95], conf[95] = ou(i), 1
        return [(pts, conf)]

    devant.gens = gens
    return ecran.instants("", 640, 480, carre, 150, 30.0)


arrive = main(lambda i: (max(200, 500 - 5 * i), 200) if i < 96 else (500, 200))
assert 1.9 < arrive[0][0] < 3.3 and len(arrive[0]) == 1 and arrive[1], arrive
assert main(lambda i: (500, 200)) == main(lambda i: (200, 200)) and main(lambda i: (500, 200))[0][0] == 1.2 and not main(lambda i: (500, 200))[1]
print("échecs : ok")
