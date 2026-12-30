"""Échecs joués tout seuls sur l'écran d'une vidéo : l'échiquier est trouvé dans la photo, ses pièces sont lues, et le programme
joue des coups permis par la règle. Rien n'est joué si un seul point n'est pas sûr. Échiquiers dessinés (écran, téléphone, affiche) ;
les pièces en relief d'un vrai plateau dépassent de leur case et ne sont pas lues. Calcul au processeur."""

import os

import cv2
import numpy as np

COTE = 48  # une case, à plat, pour la lecture

# ------------------------------------------------------------ trouver l'échiquier


def _croix(g, combien=500):
    """Les points où quatre cases se touchent en damier : (x, y) et leurs deux directions."""
    f = cv2.GaussianBlur(g.astype(np.float32), (0, 0), 1.5)
    xx, yy, xy = (cv2.Sobel(f, cv2.CV_32F, *d, ksize=3) for d in ((2, 0), (0, 2), (1, 1)))
    s = xy * xy - xx * yy
    s[s < 0.02 * s.max()] = 0
    pics = np.argwhere((s == cv2.dilate(s, np.ones((7, 7)))) & (s > 0))
    pics = pics[np.argsort(-s[tuple(pics.T)])][:4000]
    h, l = g.shape
    a = np.arange(32) * 2 * np.pi / 32
    points = []
    for y, x in pics:
        bon = 0
        for r in (4, 6):
            px, py = np.round(x + r * np.cos(a)).astype(int), np.round(y + r * np.sin(a)).astype(int)
            if px.min() < 0 or py.min() < 0 or px.max() >= l or py.max() >= h:
                break
            t = f[py, px]
            if np.ptp(t) < 18:
                break
            # Clair, foncé, clair, foncé : le même à l'opposé, l'inverse au quart de tour
            t = t - t.mean()
            e = (t * t).sum()
            if (t * np.roll(t, 16)).sum() < 0.7 * e or (t * np.roll(t, 8)).sum() > -0.3 * e:
                break
            bon += 1
        if bon == 2:
            points.append((x, y))
            if len(points) == combien:
                break
    p = np.float32(points).reshape(-1, 2)
    if len(p):
        p = cv2.cornerSubPix(g, p.reshape(-1, 1, 2).copy(), (3, 3), (-1, -1), (3, 30, 0.01)).reshape(-1, 2)
    return p.astype(np.float64)


def _grille(p, depart):
    """La grille qui part d'un point : {(i, j): numéro du point} et l'homographie grille -> image."""
    d = p - p[depart]
    n = np.hypot(*d.T)
    pres = [k for k in np.argsort(n)[1:9] if n[k] > 6]
    meilleur, note = ({}, None), 0
    for ia in range(len(pres)):
        for ib in range(len(pres)):
            u, v = d[pres[ia]], d[pres[ib]]
            aire = u[0] * v[1] - u[1] * v[0]  # u vers la droite, v vers le bas
            if u[0] <= abs(u[1]) * 0.6 or aire < 0.5 * n[pres[ia]] * n[pres[ib]] or not 0.4 < n[pres[ia]] / n[pres[ib]] < 2.5:
                continue
            H = np.float64([[u[0], v[0], p[depart][0]], [u[1], v[1], p[depart][1]], [0, 0, 1]])
            pris = {}
            for tour in range(1, 9):
                avant = len(pris)
                ij = np.float64([(i, j) for i in range(-tour, tour + 1) for j in range(-tour, tour + 1)])
                q = cv2.perspectiveTransform(ij[None], H)[0]
                pas = np.minimum(*(np.linalg.norm(cv2.perspectiveTransform((ij + e)[None], H)[0] - q, axis=1) for e in ((1, 0), (0, 1))))
                ecart = np.linalg.norm(q[:, None] - p[None], axis=2)
                k = ecart.argmin(1)
                ok = ecart[np.arange(len(k)), k] < np.maximum(1.5, (0.22 if tour < 3 else 0.12) * pas)
                pris = {tuple(int(c) for c in ij[m]): int(k[m]) for m in np.where(ok)[0]}
                if len(pris) < 4 or (tour > 2 and len(pris) == avant):
                    break
                a, b = np.float64(list(pris)), p[list(pris.values())]
                if len(pris) >= 6 and len({c[0] for c in pris}) > 1 and len({c[1] for c in pris}) > 1:
                    # Peu de points : sans perspective, elle partirait n'importe où au tour suivant
                    if tour < 3 or len(pris) < 12:
                        A = np.linalg.lstsq(np.c_[a, np.ones(len(a))], b, rcond=None)[0].T
                        H2 = np.vstack([A, [0, 0, 1]])
                    else:
                        H2, _ = cv2.findHomography(a, b, cv2.RANSAC, 2.0)
                    if H2 is None or not np.isfinite(H2).all():
                        break
                    H = H2
            # Les deux directions les plus droites : une grille prise en biais passe par autant de points
            if (v := len(pris) * aire / (n[pres[ia]] * n[pres[ib]])) > note:
                meilleur, note = (pris, H), v
    return meilleur


def _tour_de_case(plat, n):
    """Couleur du tour de chaque case d'une image à plat (cases de n pixels) : une pièce n'y touche presque pas."""
    h, l = plat.shape[0] // n, plat.shape[1] // n
    m = np.zeros((n, n), bool)
    a, b = max(1, n // 12), max(3, n // 6)
    m[a: n - a, a: n - a] = True
    m[b: n - b, b: n - b] = False
    c = plat[: h * n, : l * n].reshape(h, n, l, n, 3).transpose(0, 2, 1, 3, 4)[:, :, m]
    return np.median(c, 2), np.abs(c.astype(np.float32) - np.median(c, 2)[:, :, None]).max(3).__lt__(28).mean(2)


def trouver(image):
    """Les quatre coins de l'échiquier dans une image RGB (haut gauche, haut droite, bas droite, bas gauche), en pixels. None : pas trouvé."""
    h, l = image.shape[:2]
    for k in (1.0, 2.0) if max(h, l) < 2400 else (1.0,):
        im = cv2.resize(image, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC) if k != 1 else image
        p = _croix(cv2.cvtColor(im, cv2.COLOR_RGB2GRAY))
        if len(p) < 12:
            continue
        ordre, vus, essais = np.argsort(np.sort(np.linalg.norm(p[:, None] - p[None], axis=2), 1)[:, 4]), set(), []
        for s in ordre[:: max(1, len(ordre) // 40)]:
            if int(s) in vus:
                continue
            pris, H = _grille(p, int(s))
            if len(pris) >= 40:  # une petite grille peut être fausse : ses points servent encore de départ
                vus |= set(pris.values())
            if len(pris) >= 12:
                essais.append((len(pris), pris, H))
        for _, pris, H in sorted(essais, key=lambda e: -e[0])[:4]:
            # Sept lignes sur sept se croisent dans un échiquier : un point de trop, au bord, ne compte pas
            fen = lambda i, j: [c for c in pris if 0 <= c[0] - i < 7 and 0 <= c[1] - j < 7]
            pris = max((fen(i, j) for i in {c[0] for c in pris} for j in {c[1] for c in pris}), key=len)
            if len(pris) < 12:
                continue
            i0, j0 = min(c[0] for c in pris), min(c[1] for c in pris)
            i1, j1 = max(c[0] for c in pris), max(c[1] for c in pris)
            n = 24  # à plat, avec huit cases de plus de chaque côté : où s'arrête le damier ?
            a, b = i1 - 9, j1 - 9
            L, C = j0 + 9 - b, i0 + 9 - a
            M = np.float64([[1 / n, 0, a], [0, 1 / n, b], [0, 0, 1]])
            plat = cv2.warpPerspective(im, H @ M, (C * n, L * n), flags=cv2.INTER_AREA | cv2.WARP_INVERSE_MAP, borderValue=(0, 0, 0))
            coul, uni = _tour_de_case(plat, n)
            ii, jj = np.meshgrid(np.arange(C) + a, np.arange(L) + b)
            pair = (ii + jj) % 2 == 0
            dans = (ii >= i0) & (ii < i1) & (jj >= j0) & (jj < j1) & (uni > 0.6)
            if (dans & pair).sum() < 4 or (dans & ~pair).sum() < 4:
                continue
            c0, c1 = np.median(coul[dans & pair], 0), np.median(coul[dans & ~pair], 0)
            ecart = np.linalg.norm(c0 - c1)
            attendu = np.where(pair[..., None], c0, c1)
            bon = ((np.linalg.norm(coul - attendu, axis=2) < 0.35 * ecart) & (uni > 0.55)).astype(int)
            if L < 8 or C < 8:
                continue
            notes = [(bon[y: y + 8, x: x + 8].sum(), y, x) for y in range(L - 7) for x in range(C - 7)]
            v, y, x = max(notes)
            egales = [t for t in notes if t[0] == v]
            if v < 40 or len(egales) > 1:
                continue
            q = np.float64([[x + a, y + b], [x + a + 8, y + b], [x + a + 8, y + b + 8], [x + a, y + b + 8]])
            return cv2.perspectiveTransform(q[None], H)[0] / k
    return None


def a_plat(image, coins, n=COTE):
    M = cv2.getPerspectiveTransform(np.float32(coins), np.float32([[0, 0], [8 * n, 0], [8 * n, 8 * n], [0, 8 * n]]))
    cote = min(np.linalg.norm(coins[i] - coins[(i + 1) % 4]) for i in range(4)) / 8
    return cv2.warpPerspective(image, M, (8 * n, 8 * n), flags=cv2.INTER_AREA if cote > n else cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


# ------------------------------------------------------------ lire les pièces

NOMS = ".KQRBNPkqrbnp?"
SUR = 0.80
_poids = None


def _couches(x):
    """Le petit réseau appris par apprendre/echecs.py. x : (n, 3, COTE, COTE) de -1 à 1."""
    global _poids
    import torch
    from torch.nn import functional as F

    if _poids is None:
        d = np.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), "echecs.npz"))
        _poids = {k: torch.from_numpy(d[k].astype(np.float32)) for k in d.files}
    p = _poids
    for i, pas in enumerate((1, 2, 1, 2, 1, 2, 1)):
        a, b = f"{3 * i}.", f"{3 * i + 1}."
        x = F.conv2d(x, p[a + "weight"], None, pas, 1)
        x = F.relu(F.batch_norm(x, p[b + "running_mean"], p[b + "running_var"], p[b + "weight"], p[b + "bias"]))
    x = F.adaptive_avg_pool2d(x, 3).flatten(1)
    return F.linear(x, p["24.weight"], p["24.bias"]).softmax(1).numpy()


def lire(image, coins):
    """(8 lignes de 8 lettres telles qu'on les voit, sûreté de chaque case). « ? » : case cachée ou pas sûre."""
    import torch

    plat = a_plat(image, coins)
    x = plat.reshape(8, COTE, 8, COTE, 3).transpose(0, 2, 4, 1, 3).reshape(64, 3, COTE, COTE).astype(np.float32) / 127.5 - 1
    with torch.no_grad():
        o = _couches(torch.from_numpy(np.concatenate([x, x * 0.9 + 0.05]))).reshape(2, 64, 14).mean(0)
    k, v = o.argmax(1), o.max(1)
    return ["".join(NOMS[k[8 * j + i]] if v[8 * j + i] > SUR else "?" for i in range(8)) for j in range(8)], v.reshape(8, 8)


# ------------------------------------------------------------ la règle
# Plateau : 64 lettres, case 0 = a8, case 63 = h1. Une case « ? » est un mur : rien ne la traverse ni ne s'y pose.

DROIT, BIAIS = ((0, 1), (1, 0), (0, -1), (-1, 0)), ((1, 1), (1, -1), (-1, 1), (-1, -1))
SAUTS = ((1, 2), (2, 1), (-1, 2), (-2, 1), (1, -2), (2, -1), (-1, -2), (-2, -1))
PAS = {"r": DROIT, "b": BIAIS, "q": DROIT + BIAIS, "k": DROIT + BIAIS, "n": SAUTS}
VALEUR = {"p": 100, "n": 320, "b": 330, "r": 500, "q": 900, "k": 0, ".": 0, "?": 0}


def _a_lui(p, blanc):
    return p.isalpha() and p.isupper() == blanc


def _pseudo(b, blanc):
    for c in range(64):
        p = b[c]
        if not _a_lui(p, blanc):
            continue
        y, x = divmod(c, 8)
        t = p.lower()
        if t == "p":
            s = -1 if blanc else 1
            if 0 <= y + s < 8:
                if b[c + 8 * s] == ".":
                    yield c, c + 8 * s
                    if y == (6 if blanc else 1) and b[c + 16 * s] == ".":
                        yield c, c + 16 * s
                for dx in (-1, 1):
                    if 0 <= x + dx < 8 and _a_lui(b[c + 8 * s + dx], not blanc):
                        yield c, c + 8 * s + dx
            continue
        for dy, dx in PAS[t]:
            yy, xx = y + dy, x + dx
            while 0 <= yy < 8 and 0 <= xx < 8:
                q = b[8 * yy + xx]
                if q == "?" or _a_lui(q, blanc):
                    break
                yield c, 8 * yy + xx
                if q != "." or t in "kn":
                    break
                yy, xx = yy + dy, xx + dx


def joue(b, coup):
    """Le plateau après ce coup. Un pion au bout devient dame."""
    de, vers = coup
    n = list(b)
    p = n[de]
    if p in "Pp" and vers // 8 in (0, 7):
        p = "Q" if p == "P" else "q"
    n[de], n[vers] = ".", p
    return "".join(n)


def echec(b, blanc):
    """Le roi de ce camp est attaqué. Une case cachée compte comme vide ici : dans le doute, il l'est."""
    r = b.find("K" if blanc else "k")
    return r >= 0 and any(v == r for _, v in _pseudo(b.replace("?", "."), not blanc))


def coups(b, blanc):
    """Les coups permis. Sans roque ni prise en passant (la photo ne dit pas s'ils le sont) ; un pion n'est pas mené au bout,
    l'image n'a pas toujours de dame à montrer."""
    bon = [c for c in _pseudo(b, blanc) if b[c[1]] not in "Kk" and not (b[c[0]] in "Pp" and c[1] // 8 in (0, 7))]
    return [c for c in bon if not echec(joue(b, c), blanc)]


def mat(b, blanc):
    """Ce camp est mat : en échec, et aucun coup n'y change rien (promotions comprises)."""
    return echec(b, blanc) and all(echec(joue(b, c), blanc) for c in _pseudo(b, blanc))


def _note(b, blanc):
    v = 0
    for c, p in enumerate(b):
        if p in ".?":
            continue
        y, x = divmod(c, 8)
        centre = 3.5 - max(abs(y - 3.5), abs(x - 3.5))
        n = VALEUR[p.lower()] + centre * {"n": 14, "b": 9, "p": 8, "q": 3, "r": 2, "k": -6}[p.lower()]
        v += n if p.isupper() else -n
    return v if blanc else -v


def _cherche(b, blanc, prof, a, z):
    if prof <= 0:
        # Jusqu'au bout des prises : pas de pièce donnée pour rien
        v = _note(b, blanc)
        if v >= z or prof < -3:
            return v
        a = max(a, v)
        suite = [c for c in coups(b, blanc) if b[c[1]] != "."]
    else:
        v, suite = -1e6 + 100 * (9 - prof), coups(b, blanc)
        if not suite:
            return v if echec(b, blanc) else 0
    for c in sorted(suite, key=lambda c: VALEUR[b[c[0]].lower()] - 10 * VALEUR[b[c[1]].lower()]):
        v = max(v, -_cherche(joue(b, c), not blanc, prof - 1, -z, -a))
        a = max(a, v)
        if a >= z:
            break
    return v


def choisir(b, blanc, prof=2, sauf=()):
    """Un bon coup permis : le mat s'il y est, sinon le meilleur vu à prof coups. None : aucun."""
    libres = [c for c in coups(b, blanc) if c not in sauf]
    for c in libres:
        if mat(joue(b, c), not blanc):
            return c
    meilleur = None
    for c in libres:
        v = -_cherche(joue(b, c), not blanc, prof - 1, -1e7, 1e7 if meilleur is None else -meilleur[0])
        if meilleur is None or v > meilleur[0]:
            meilleur = v, c
    return meilleur and meilleur[1]


# ------------------------------------------------------------ de la photo à la partie


def _position(lignes):
    """(plateau vu des blancs, retourné ?) ou une phrase qui dit pourquoi la position n'est pas sûre."""
    b = "".join(lignes)
    if b.count("K") != 1 or b.count("k") != 1:
        return "les deux rois ne sont pas visibles"
    if any(b.count(p) > n for p, n in (("P", 8), ("p", 8))) or sum(p.isupper() for p in b) > 16 or sum(p.islower() for p in b) > 16:
        return "il y a trop de pièces"
    if b.count("?") > 16:
        return "trop de cases sont cachées"
    # Les blancs sont en bas, sauf si toutes leurs pièces et leurs pions disent le contraire
    hauteur = lambda f: float(np.mean([c // 8 for c, p in enumerate(b) if f(p)]))
    ecart = hauteur(str.isupper) - hauteur(str.islower)
    if ecart < -1.0:
        b = b[::-1]
    if any(p in "Pp" for p in b[:8] + b[56:]):
        return "un pion est sur une rangée impossible"
    if echec(b, True) and echec(b, False):
        return "les deux rois sont en échec"
    return b, ecart < -1.0


CASE = lambda c: "abcdefgh"[c % 8] + str(8 - c // 8)


def demandes(texte):
    """Les coups écrits dans la demande : « e2 e4 », « e7-c7 », « de e2 à e4 »."""
    import re

    c = lambda s: "abcdefgh".index(s[0]) + 8 * (8 - int(s[1]))
    return [(c(a), c(z)) for a, z in re.findall(r"(?<![a-z0-9])([a-h][1-8])\s*(?:-|–|→|>|x|à|a|to|vers|mankany(?: amin'ny)?|,|\s)\s*(?:the\s+)?([a-h][1-8])(?![a-z0-9])", (texte or "").lower())]


def camp(b, texte=""):
    """Qui joue (vrai : les blancs)."""
    import re

    for blanc in (True, False):
        if echec(b, blanc):
            return blanc
    t = (texte or "").lower()
    b1 = re.search(r"\b(white|les blancs|fotsy)\s+(?:to\s+(?:move|play)|plays?|moves?|joue\w*|mihetsika|milalao)", t)
    n1 = re.search(r"\b(black|les noirs|mainty)\s+(?:to\s+(?:move|play)|plays?|moves?|joue\w*|mihetsika|milalao)", t)
    if bool(b1) != bool(n1):
        return bool(b1)
    for blanc in (True, False):
        if any(mat(joue(b, c), not blanc) for c in coups(b, blanc)):
            return blanc
    return True


def partie(b, instants, texte="", blancs=None):
    """Les coups joués, un par instant : ceux de la demande s'ils sont permis, puis de bons coups. S'arrête au mat. blancs : qui
    joue, quand la partie continue. Rend aussi où elle en est."""
    voulus, out, vus = demandes(texte), [], set()
    blanc = b[voulus[0][0]].isupper() if voulus and b[voulus[0][0]].isalpha() and not echec(b, b[voulus[0][0]].islower()) else camp(b, texte)
    if blancs is not None:
        blanc = blancs
    for t in instants:
        c = voulus.pop(0) if voulus else None
        if c not in coups(b, blanc):
            c = choisir(b, blanc, sauf=vus)
        if c is None:
            break
        out.append({"de": CASE(c[0]), "vers": CASE(c[1]), "t": round(float(t), 2)})
        b = joue(b, c)
        vus.add((c[1], c[0]))  # pas d'aller-retour
        blanc = not blanc
        if mat(b, blanc):
            break
    return out, {"plateau": b, "blancs": blanc}


def analyser(image):
    """L'échiquier d'une photo RGB. {"coins", "plateau", "retourne"} si tout est sûr ; {"raison"} s'il y en a un mais pas sûr ; None sinon."""
    q = trouver(image)
    if q is None:
        return None
    if min(np.linalg.norm(q[i] - q[(i + 1) % 4]) for i in range(4)) < 8 * 14:
        return {"raison": "l'échiquier est trop petit dans l'image"}
    lignes, _ = lire(image, q)
    p = _position(lignes)
    if isinstance(p, str):
        return {"raison": p, "lignes": lignes}
    h, l = image.shape[:2]
    return {"coins": (q / (l, h)).round(5).tolist(), "plateau": p[0], "retourne": p[1], "lignes": lignes}


def place(c, coins, retourne):
    """Le milieu d'une case (« e4 ») dans l'image, dans l'unité des coins."""
    x, y = "abcdefgh".index(c[0]) + 0.5, 8 - int(c[1]) + 0.5
    if retourne:
        x, y = 8 - x, 8 - y
    M = cv2.getPerspectiveTransform(np.float32([[0, 0], [8, 0], [8, 8], [0, 8]]), np.float32(coins))
    return cv2.perspectiveTransform(np.float64([[[x, y]]]), M)[0, 0].tolist()
