"""La lecture des dominos, la règle et le choix des poses. Sans carte graphique : python test_dominos.py"""
import cv2
import numpy as np

import dominos as d

PLACES = {v: [(i % 3 - 1, i // 3 - 1) for i, x in enumerate(next(k for k, w in d.DESSINS.items() if w == v)) if x == "1"] for v in range(7)}


def domino(im, x, y, sens, a, b, w=40, face=(250, 250, 250), encre=(15, 15, 15), trait=(20, 20, 20)):
    """Dessine un domino centré en (x, y), de a vers b dans ce sens."""
    c = np.full((2 * w + 8, w + 8, 3), trait, np.uint8)
    cv2.rectangle(c, (4, 4), (w + 3, 2 * w + 3), face, -1)
    cv2.line(c, (4 + w // 8, w + 4), (w + 3 - w // 8, w + 4), encre, max(2, w // 18))
    for v, cy in ((a, 4 + w / 2), (b, 4 + 1.5 * w)):
        for i, j in PLACES[v]:
            cv2.circle(c, (round(4 + w / 2 + i * 0.26 * w), round(cy + j * 0.26 * w)), max(2, round(w * 0.09)), encre, -1, cv2.LINE_AA)
    c = np.rot90(c, {1: 0, 0: 1, 3: 2, 2: 3}[sens])
    h, l = c.shape[:2]
    im[y - h // 2: y - h // 2 + h, x - l // 2: x - l // 2 + l] = c


def table(l=1000, h=800, fond=(20, 110, 60)):
    return np.full((h, l, 3), fond, np.uint8)


def partie_dessinee(**style):
    im = table()
    cv2.rectangle(im, (0, 560), (1000, 800), (10, 20, 40), -1)
    domino(im, 400, 300, 0, 6, 2, **style), domino(im, 471, 300, 1, 2, 2, **style), domino(im, 542, 300, 0, 2, 0, **style)
    for i, (a, b) in enumerate([(6, 4), (1, 5), (0, 3), (3, 3)]):
        domino(im, 350 + 55 * i, 680, 1, a, b, **style)
    return im


# Lue juste, droite ou penchée, faces claires ou foncées
for style in ({}, {"face": (30, 30, 34), "encre": (240, 240, 240), "trait": (90, 90, 95)}):
    im = partie_dessinee(**style)
    for coins in ([[0, 0], [1000, 0], [1000, 800], [0, 800]], [[60, 40], [900, 90], [860, 760], [30, 700]]):
        H = cv2.getPerspectiveTransform(np.float32([[0, 0], [1000, 0], [1000, 800], [0, 800]]), np.float32(coins))
        vu = d.analyser(cv2.warpPerspective(im, H, (1000, 800), flags=cv2.INTER_AREA, borderValue=(120, 100, 90)))
        assert vu and "raison" not in vu, vu
        chaine, main = vu["plateau"].split("/")
        assert {"".join(sorted(x)) for x in chaine.split()} == {"26", "22", "02"} and {"".join(sorted(x)) for x in main.split()} == {"46", "15", "03", "33"}, vu["plateau"]

# Une partie longue : chaque pose suit la règle, jamais deux fois le même domino, jamais l'un sur l'autre
im = partie_dessinee()
vu = d.analyser(im)
toile = d.toile_de(im, vu)
etapes, coups, suite = d.partie(vu, toile, range(1, 40, 2))
assert len(coups) >= 4 and [c["vers"][1] for c in coups[:4]] == ["m", "a", "m", "a"], coups
noms = [c["de"] for c in coups]
assert len(set(noms)) == len(noms) and not set(noms) & {"26", "22", "02"}
assert {c["de"] for c in coups if c["vers"][1] == "m"} <= {"46", "15", "03", "33"}
bouts = {"0": None, "1": None}
p = d.Partie(vu, toile)
bouts = [p.bouts[0]["v"], p.bouts[1]["v"]]
for (_, _, t, _), c in zip(etapes, coups):
    k = int(c["vers"][0])
    assert t["a"] == bouts[k], (t, bouts)
    bouts[k] = t["b"]
rects = p.pris + [d._rect(e[2]) for e in etapes]
for i, a in enumerate(rects):
    for b in rects[:i]:
        assert not (a[0] < b[2] and a[2] > b[0] and a[1] < b[3] and a[3] > b[1]), (a, b)
# La vidéo continuée reprend où elle en était : les mêmes places, puis la suite
e1, c1, s1 = d.partie(vu, toile, [1, 3])
e2, c2, _ = d.partie(vu, toile, [1, 3], main=s1["blancs"], avant=c1)
assert [x[2] for x in e2] == [x[2] for x in etapes[:4]] and [c["de"] for c in c2] == noms[2:4]
# Un domino demandé est joué s'il est permis, sinon un autre
assert d.demandes("Elle pose le domino 6-4 puis 3|0") == ["03", "46"] and d.demandes("2-3 joueurs, 16/9") == []
assert d.partie(vu, toile, [1], "domino 0-3")[1][0]["de"] == "03" and d.partie(vu, toile, [1], "domino 1-5")[1][0]["de"] != "15"
# L'image finale montre bien les dominos posés, lisibles, et la main en a un de moins
jeu = d.Jeu(vu, toile, d.partie(vu, toile, [1])[0])
fin = d.analyser(cv2.copyMakeBorder(jeu.image(5), 30, 30, 30, 30, cv2.BORDER_REPLICATE))
assert fin and "raison" not in fin and len(fin["plateau"].split("/")[0].split()) == 4 and len(fin["plateau"].split("/")[1].split()) == 3, fin
assert jeu.image(0) is toile and np.abs(jeu.image(1.3).astype(int) - toile).max() > 50
# La souris arrive sur le domino, le mène à sa place et y reste ; celui d'en face joue sans elle
import ecran

e, _, _ = d.partie(vu, toile, [1, 3, 5])
jeu = d.Jeu(vu, toile, e)
assert [t[0] for t in jeu.trajets()] == [x[0] for x in e if x[3]]
s = ecran.Souris(jeu, jeu.trajets(), 0.7 * jeu.n)
_, duree, de, vers = jeu.trajets()[0]
assert np.allclose(s.ou(1), de) and np.allclose(s.ou(1 + duree), vers) and np.allclose(s.ou(2.5), vers) and np.linalg.norm(s.ou(0) - de) > jeu.n
ecart = np.abs(s.image(3.3).astype(int) - jeu.image(3.3)).max(2) > 30
yy, xx = np.where(ecart)
assert 20 < ecart.sum() < jeu.n ** 2 and np.hypot(xx.min() - vers[0], yy.min() - vers[1]) < 6
# Rien n'est joué dans le doute
assert d.analyser(table()) is None
seuls = table()
for i, (a, b) in enumerate([(6, 4), (1, 5), (0, 3)]):
    domino(seuls, 200 + 200 * i, 300, 1, a, b)
assert d.analyser(seuls) is None  # aucune chaîne
cachee = partie_dessinee()
cv2.circle(cachee, (385, 300), 34, (190, 140, 110), -1)  # une main sur le premier domino : rien n'est posé de ce côté
v = d.analyser(cachee)
if v and "raison" not in v:
    milieu = [t for t in v["tuiles"] if t[3] == t[4] == 2][0][0]
    assert all(t["x"] > milieu for _, _, t, _ in d.partie(v, d.toile_de(cachee, v), range(1, 20, 2))[0])
double = partie_dessinee()
domino(double, 780, 680, 1, 2, 6)
assert "raison" in d.analyser(double)  # 2-6 deux fois : une des deux lectures est fausse
print("dominos : ok")
