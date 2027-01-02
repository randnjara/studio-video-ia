"""Gestes du doigt et écran qui les suit : trajets et pages dessinés, sans modèle. usage : python3 -B test_gestes.py"""
import cv2
import numpy as np

import gestes as G

FPS, T = 16, (400, 800)
rng = np.random.default_rng(1)


def trajet(*etapes):
    """(instant, x, y) en largeurs d'écran ; None : hors de l'image."""
    t = np.arange(81) / FPS
    k = np.array([e[0] for e in etapes], float)
    p = np.column_stack([np.interp(t, k, [e[j] for e in etapes]) for j in (1, 2)]) * 400
    p[(t < k[0]) | (t > k[-1])] = np.nan
    return p + rng.normal(0, 2.0, p.shape)


noms = lambda g: [x["genre"] for x in g]
proche = lambda i, t, m=0.2: abs(i / FPS - t) <= m

# Tape : arrive, se pose à 1 s, reste, repart par où il est venu
g = G.lire(trajet((0, -0.5, 2.6), (1, 0.5, 1.0), (1.6, 0.5, 1.0), (2.4, -0.5, 2.6)), T, FPS)
assert noms(g) == ["tape"] and proche(g[0]["debut"], 1.0) and proche(g[0]["fin"], 1.6), g
# Glisse vers le haut, puis le doigt s'en va
g = G.lire(trajet((0, -0.5, 2.6), (1, 0.5, 1.4), (1.4, 0.5, 1.4), (2.4, 0.5, 0.6), (2.6, 0.5, 0.6), (3.4, -0.5, 2.6)), T, FPS)
assert noms(g) == ["glisse"] and proche(g[0]["debut"], 1.45) and proche(g[0]["fin"], 2.45), g
# Deux défilements : entre les deux, le doigt revient en l'air
haut = np.array([0, -1.0])
g = G.lire(trajet((0, 0.5, 2.6), (0.8, 0.5, 1.5), (1.0, 0.5, 1.5), (1.8, 0.5, 0.7), (2.0, 0.5, 0.7), (2.6, 0.5, 1.5), (2.8, 0.5, 1.5), (3.6, 0.5, 0.7), (5.0, 0.5, 0.7)), T, FPS, haut)
assert noms(g) == ["glisse", "retour", "glisse"], noms(g)
# Aucun doigt ; doigt qui reste à côté de l'écran
# La page défile une fois, la main ressort par le bas, revient et traverse l'écran vers le haut : un deuxième défilement, pas une tape
g = G.lire(trajet((0, 0.5, 2.6), (0.8, 0.5, 1.5), (1.0, 0.5, 1.5), (1.6, 0.5, 0.8), (1.7, 0.5, 0.8), (2.4, 0.5, 2.6), (2.8, 0.5, 2.6), (3.7, 0.5, 0.3), (4.1, 0.5, 0.3), (4.4, 1.9, 0.3)), T, FPS, haut)
assert [x["genre"] for x in g] == ["glisse", "glisse"], g
# Seule, la même arrivée n'est que la main qui se pose
g = G.lire(trajet((0, 0.5, 2.6), (0.4, 0.5, 2.6), (1.3, 0.5, 0.3), (1.8, 0.5, 0.3), (2.1, 1.9, 0.3)), T, FPS, haut)
assert [x["genre"] for x in g] == ["tape"], g
# Clip A-22 (02/01/2027) : le doigt glisse jusqu'en haut, sort, puis la main s'en va en retraversant l'écran : aucune tape
g = G.lire(trajet((0, 0.8, 2.6), (1.4, 0.8, 1.45), (1.6, 0.8, 1.45), (2.9, 0.85, 0.24), (3.05, 0.6, -0.1), (3.4, 0.35, -0.1), (4.0, -0.1, 1.4), (4.3, -0.2, 2.6), (5, -0.4, 2.7)), T, FPS, haut)
assert [x["genre"] for x in g] == ["glisse"], g
# uni-m-glisse-11 (02/01/2027) : le doigt monte à l'objet, puis le tire vers le bas, par où la main s'en va : l'objet est tiré
tire = trajet((0, 0.3, 2.6), (1.3, 0.35, 1.3), (1.45, 0.4, 1.3), (1.8, 0.5, 0.9), (2.0, 0.5, 0.9), (3.0, 0.6, 1.75), (3.4, 0.6, 1.75), (3.9, 0.3, 2.6))
g = G.lire(tire, T, FPS, -haut)
assert [x["genre"] for x in g if x["genre"] != "retour"] == ["glisse"] and np.linalg.norm(g[-1]["trajet"][-1] - g[-1]["trajet"][0]) > 0.7, g
# q-glisse-22 : un premier aller à côté, puis le bon, qui part de l'objet et finit par où la main s'en va
deux = trajet((0, 0.1, 2.6), (1.0, 0.2, 0.5), (1.15, 0.2, 0.5), (2.0, 0.15, 1.5), (2.5, 0.8, 0.7), (2.65, 0.8, 0.7), (3.6, 0.5, 1.75), (4.0, 0.5, 1.75), (4.4, 0.2, 2.6))
g = [x for x in G.lire(deux, T, FPS, -haut, np.array([0.8, 0.5]) * 400) if x["genre"] == "glisse"]
assert np.linalg.norm(g[-1]["trajet"][0] - [0.8, 0.7]) < 0.15 and g[-1]["trajet"][-1][1] > 1.5, g
# Arrivé sur le bouton, l'objet y reste : la main s'en va sans lui
fini = G.lacher(g[-1], np.array([0.25, 1.6, 0.75, 1.9]))
assert fini["fin"] < g[-1]["fin"] or abs(g[-1]["trajet"][-1][0] - 0.5) < 0.1
part = {"genre": "glisse", "debut": 10, "fin": 40, "trajet": np.concatenate([np.linspace([0.8, 0.7], [0.5, 1.75], 21), np.linspace([0.48, 1.76], [0.1, 1.9], 10)])}
fini = G.lacher(part, np.array([0.25, 1.6, 0.75, 1.9]))
assert 24 <= fini["fin"] <= 32 and abs(fini["trajet"][-1][0] - 0.5) < 0.1 and len(fini["trajet"]) == fini["fin"] - 9, (fini["fin"], fini["trajet"][-1])
# Le doigt hésite au milieu du chemin : c'est le même geste ; reparti d'ailleurs, c'en est un autre
un = {"genre": "glisse", "debut": 10, "fin": 20, "trajet": np.linspace([0.8, 0.7], [0.6, 1.2], 11)}
deux = {"genre": "glisse", "debut": 20, "fin": 30, "trajet": np.linspace([0.6, 1.2], [0.5, 1.75], 11)}
tout = G.suite([un, deux], 16)
assert tout["fin"] == 30 and len(tout["trajet"]) == 21 and np.allclose(tout["trajet"][-1], [0.5, 1.75])
tout = G.suite([un, {**deux, "debut": 22, "fin": 32}], 16)
assert len(tout["trajet"]) == tout["fin"] - tout["debut"] + 1 == 23
assert G.suite([un, {**deux, "trajet": deux["trajet"] + 0.5}], 16)["fin"] == 20
# La page devait monter : la même main ne tire rien vers le bas
assert all(x["genre"] != "glisse" or x["trajet"][-1][1] < x["trajet"][0][1] for x in G.lire(tire, T, FPS, haut)), g
# Un vrai tapotement juste après un défilement reste une tape : le doigt ralentit sur le bouton
g = G.lire(trajet((0, 0.8, 2.6), (1.4, 0.8, 1.45), (1.6, 0.8, 1.45), (2.9, 0.85, 0.24), (3.05, 0.6, -0.1), (3.3, 0.5, -0.1), (3.6, 0.5, 0.8), (3.9, 0.5, 0.8), (4.3, -0.5, 2.0), (5, -0.5, 2.7)), T, FPS, haut)
assert [x["genre"] for x in g] == ["glisse", "tape"], g
assert G.lire(np.full((81, 2), np.nan), T, FPS) == [] and G.lire(trajet((0, -0.5, 1), (5, -0.4, 1)), T, FPS) == []

# Un enregistrement : 1 s fixe, la page défile de 1 largeur vers le haut, 1 s fixe, une fenêtre s'ouvre, fixe
page = np.full((1600, 200), 240, np.uint8)
for k in range(26):
    cv2.putText(page, f"ligne {k * 37}", (10, 50 + 60 * k), 0, 0.8, 40, 2)


def ecran(y, fenetre=False):
    im = page[round(y): round(y) + 400].copy()
    im[:40] = 90  # en-tête fixe
    if fenetre:
        im[120:280, 30:170] = 20
    return im


film = [ecran(0)] * 30 + [ecran(200 * k / 30) for k in range(1, 31)] + [ecran(200)] * 30 + [ecran(200, True)] * 30
ev, seul = G.evenements(film)
assert [e["genre"] for e in ev] == ["defile", "change"] and not seul, ev
assert abs(ev[0]["loin"][-1] - 1.0) < 0.06 and ev[0]["sens"][1] == -1 and abs(ev[0]["t0"] - 1) < 0.1 and abs(ev[1]["t0"] - 3) < 0.1, ev
bruit = [cv2.GaussianBlur(rng.integers(0, 255, (400, 200), np.uint8), (0, 0), 5) * 3 for _ in range(60)]
assert G.evenements(bruit)[1]  # un film vit tout seul

# La page suit le doigt : rien avant le contact, puis autant que lui ; puis la tape ouvre la fenêtre
p = trajet((0, 0.5, 2.6), (1, 0.5, 1.4), (1.5, 0.5, 1.4), (2.5, 0.5, 0.9), (2.8, 0.5, 0.9), (3.1, 0.5, 2.6))
g = G.lire(p, T, FPS, ev[0]["sens"])
t, faits = G.horloge(g, ev, 81, FPS)
assert (t[: int(1.35 * FPS)] == 0).all() and (np.diff(t) >= 0).all()
loin = np.interp(t, ev[0]["temps"], ev[0]["loin"])
milieu = int(2.0 * FPS)
assert abs(loin[milieu] - 0.25) < 0.06 and 0.45 < loin[-1] < 0.62, (loin[milieu], loin[-1])
assert t[-1] < 2.99  # la fenêtre ne s'ouvre pas toute seule
g = [G._geste("tape", 20, 26, np.zeros((81, 2)))]
t, faits = G.horloge(g, ev[1:], 81, FPS)
assert (t[:20] == 0).all() and t[22] >= 3.0 and faits[0]["effet"] == "change"
# Une page qui arrive en glissant de côté s'ouvre entière, même si le doigt tremble en tapant
autre = np.full((400, 200), 250, np.uint8)
cv2.circle(autre, (100, 150), 70, 30, -1)
film = [ecran(0)] * 30 + [np.hstack([ecran(0)[:, : 200 - 25 * k], autre[:, : 25 * k]]) for k in range(1, 8)] + [autre] * 40
ev2, seul = G.evenements(film)
assert not seul and len(ev2) == 1 and abs(ev2[0]["t1"] - 38 / 30) < 0.1, ev2
g = [{**G._geste("glisse", 20, 40, np.column_stack([np.zeros(81), np.linspace(0, 2, 81)]))}]
t, faits = G.horloge(g, ev2, 81, FPS, traine=False)
assert (t[:20] == 0).all() and t[-1] >= ev2[0]["t1"] - 1e-6 and faits[0]["effet"] == "change", (t, faits)
# Un doigt qui descend ne fait pas monter la page
g = [{**G._geste("glisse", 20, 40, np.column_stack([np.zeros(81), np.linspace(0, 2, 81)]))}]
assert (G.horloge(g, ev, 81, FPS)[0] == 0).all()
print("gestes : ok")
