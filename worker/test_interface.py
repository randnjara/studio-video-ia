"""Écran qui répond et image « après » : sur des images dessinées, sans modèle. usage : python3 -B test_interface.py"""
import sys

import cv2
import numpy as np

sys.path[:0] = ["/app"]
import apres
import incruster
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
lus = interface.caler(image, vrai + np.float64([[0, 0], [-38, 0], [-38, 0], [0, 0]]))  # tout un côté trop court : le cadre est retrouvé
assert np.linalg.norm(lus - vrai, axis=1).max() < 5, lus - vrai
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

# Le bouton reste enfoncé tant que le doigt est posé, l'élément n'est coché qu'au lever
e = interface.Interface(toile, [{"boite": [60, 200, 160, 300], "genre": "element", "t": 1.0, "point": (110, 250), "fin": 1.4}])
assert (np.abs(e.image(1.35)[184:197, 100:120].astype(int) - 255).max() < 110) and np.abs(e.image(2.0).astype(int) - 255)[184:197, 100:120].max() > 110

# Une page suit le doigt et revient ; l'en-tête ne bouge pas. Un objet traîné reste où il est laissé, sa place est vide
trajet = np.column_stack([np.zeros(17), np.linspace(0, -0.5, 17)])
g = {"genre": "glisse", "debut": 16, "fin": 32, "trajet": trajet}
e = interface.Interface(toile, [], [{"boite": [0, 100, 400, 800], "geste": "scroll", "gestes": [g]}])
rouge = lambda im: np.nonzero((im[..., 0] > 200) & (im[..., 1] < 90))[0]
assert (e.image(0.9) == toile).all() and np.abs(e.image(4.0).astype(int) - toile).max() < 3
assert 60 < rouge(toile).min() - rouge(e.image(2.0)).min() < 200 and (e.image(2.0)[:100] == toile[:100]).all()
p = np.column_stack([np.linspace(0, 0.4, 17), np.linspace(0, 0.5, 17)])
e = interface.Interface(toile, [], [{"boite": [60, 200, 160, 300], "geste": "drag", "gestes": [{**g, "trajet": p}]}])
fin = e.image(4.0)
assert (rouge(fin).min(), rouge(fin).max()) == (400, 500) and fin[250, 110].min() > 250 and (e.image(0.9) == toile).all()
# La boîte coupe un bout de l'objet : il part entier, et la ligne de la page qui passe à côté reste
coupe = np.full((800, 400, 3), 255, np.uint8)
coupe[200:300, 60:175], coupe[330:332] = (220, 30, 30), 200
f = interface.Interface(coupe, [], [{"boite": [60, 200, 160, 300], "geste": "drag", "gestes": [{**g, "trajet": p}]}]).image(4.0)
assert f[190:310, 50:190].min() > 250 and (f[330:332, :100] == 200).all() and rouge(f).min() == 400
# La boîte mord sur l'objet voisin : lui ne part pas
deux = np.full((800, 400, 3), 255, np.uint8)
deux[200:260, 200:280], deux[200:260, 90:190] = (200, 30, 30), (20, 20, 20)
e = interface.Interface(deux, [], [{"boite": [184, 195, 285, 265], "geste": "drag", "gestes": [{"genre": "glisse", "debut": 16, "fin": 32, "trajet": np.linspace([0, 0], [0, 0.8], 17)}]}])
fin = e.image(4.0)
assert (fin[205:255, 95:180] < 40).all() and (fin[205:255, 205:275] > 240).all(), "l'objet voisin est parti"
# À la souris, l'objet va à sa place au même rythme que la flèche
m = interface.a_la_souris({"boite": [60, 200, 160, 300], "vers": [200, 500, 300, 600], "geste": "drag"}, 400, 16, 20)
e = interface.Interface(toile, [], [{"boite": [60, 200, 160, 300], "geste": "drag", "vers": [200, 500, 300, 600], "gestes": [m]}])
assert abs(rouge(e.image(4.0)).min() - 500) <= 1 and (e.image(1.2) == toile).all() and m["souris"][0] == 1.25
assert "mouse" in incruster.consigne([{"geste": "drag", "boite": [0, 0, 1, 1]}], True, [[0, 0], [1, 0], [1, 1], [0, 1]], viser=True, souris="mouse")
# Avec une arrivée, il s'y pose quand le doigt le lâche à côté ; jamais avant d'être touché, et pas si le doigt est resté loin
for but, attendu in (([100, 460, 200, 560], 460), ([60, 640, 160, 740], 400)):
    e = interface.Interface(toile, [], [{"boite": [60, 200, 160, 300], "geste": "drag", "vers": but, "gestes": [{**g, "trajet": p}]}])
    assert abs(rouge(e.image(4.0)).min() - attendu) <= 1 and (e.image(0.9) == toile).all(), (but, rouge(e.image(4.0)).min())

# Un élément répond quand le doigt y est posé, pas avant ; celui qu'aucun doigt n'atteint ne bouge pas ; une souris clique à son tour
p = np.full((81, 2), np.nan)
p[16:33] = np.linspace([-100, 900], [110, 250], 17)
p[33:48] = [110, 250]
p[48:60] = np.linspace([110, 250], [-100, 900], 12)
c = interface.contacts(p, 400, [[60, 200, 160, 300], [300, 100, 380, 160]], 16)
assert 1.7 < c[0][0] < 2.3 and c[0][1] and 2.9 < c[0][3] < 3.5 and c[1] is None, c
c = interface.contacts(np.full((81, 2), np.nan), 400, [[60, 200, 160, 300]], 16)
assert c[0] and not c[0][1]
# Écran uni : la page revient exactement, le doigt garde sa couleur jusqu'au bord, son ombre tombe sur la page
import incruster

image, q = telephone()
peinte, cle = incruster.peindre(image, q)
assert cle == (0, 200, 80) and (peinte[400, 620] == cle).all() and np.abs(peinte[:80].astype(int) - image[:80]).max() == 0
peau = np.array([190, 135, 110], np.uint8)
clip = peinte.copy()
clip[300:420, 560:700] = (clip[300:420, 560:700] * 0.6).astype(np.uint8)  # ombre
doigt = np.zeros((720, 1280), np.uint8)
cv2.line(doigt, (640, 700), (640, 420), 255, 36, cv2.LINE_AA)
d = (cv2.GaussianBlur(doigt, (0, 0), 1.5) / 255.0)[..., None]
clip = (clip * (1 - d) + peau * d).round().astype(np.uint8)
clip[200:215, 560:575] = 250  # un dessin inventé par le moteur, au milieu
plat = np.float32([[0, 0], [400, 0], [400, 800], [0, 800]])
page = np.full((800, 400, 3), (20, 120, 240), np.uint8)
out = incruster.poser(clip, page, q, cle, plat)
assert np.abs(out[500, 640].astype(int) - peau).max() < 4 and np.abs(out[250, 720].astype(int) - page[0, 0]).max() < 4
assert np.abs(out[350, 600] - 0.6 * page[0, 0]).max() < 12 and np.abs(out[207, 567].astype(int) - page[0, 0]).max() < 4
assert (out[..., 1].astype(int) - out[..., [0, 2]].max(2))[130:590, 510:740].max() < 40  # plus aucun vert
assert incruster.voile(image, q, cle) is None  # Wan a redessiné une page : signalé
juste = incruster.recaler([clip] * 5, [q + [[4, 9], [-3, 9], [-3, 2], [4, 2]]] * 5, cle)  # suivi à quelques pixels près : ramené sur les bords, même avec un doigt
assert np.linalg.norm(juste - q, axis=2).max() < 3, juste[0] - q
cache = clip.copy()  # la main cache tout le bas et une partie du côté droit ; le suivi a tourné de deux degrés
cv2.rectangle(cache, (480, 430), (790, 700), tuple(int(v) for v in peau), -1)
r = np.radians(2)
tourne = (q - q.mean(0)) @ np.array([[np.cos(r), np.sin(r)], [-np.sin(r), np.cos(r)]]) + q.mean(0)
juste = incruster.recaler([clip] * 4 + [cache] * 5, [q] * 4 + [tourne] * 5, cle)
assert np.linalg.norm(juste - q, axis=2).max() < 4, juste[-1] - q
vert = np.where(np.arange(1280)[None, :, None] < 400, np.uint8([30, 190, 60]), image).astype(np.uint8)
assert incruster.peindre(vert, q, None, np.ones((720, 1280), np.float32))[1] == (20, 60, 230)
assert "upper right part" in incruster.consigne([{"boite": [0.8, 0.1, 0.9, 0.2], "genre": "element"}], False, [[0, 0], [1, 0], [1, 1], [0, 1]])
assert "upward" in incruster.consigne([{"geste": "scroll", "sens": "up"}], True) and incruster.consigne([{"genre": "bouton"}], False) == ""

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
