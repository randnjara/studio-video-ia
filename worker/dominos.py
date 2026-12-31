"""Dominos joués tout seuls sur l'écran d'une vidéo : les dominos sont trouvés dans la photo et lus par leurs points, la chaîne et la
main sont reconnues, et le programme pose des dominos permis par la règle. Rien n'est joué si la chaîne n'est pas sûre. Dominos
dessinés à plat (écran, téléphone, affiche). Calcul au processeur, sans modèle."""

import cv2
import numpy as np

COTE = 48  # un demi-domino, à plat, pour la lecture
PETIT = 13  # en dessous (largeur en pixels), les points ne se comptent plus

# ------------------------------------------------------------ trouver et lire les dominos

GRILLE = [(x, y) for y in (-1, 0, 1) for x in (-1, 0, 1)]
DESSINS = {"000000000": 0, "000010000": 1, "100000001": 2, "001000100": 2, "100010001": 3, "001010100": 3, "101000101": 4, "101010101": 5, "101101101": 6, "111000111": 6}


def _bords(contour):
    """Les quatre coins droits d'un contour aux coins arrondis, ou None."""
    p = contour.reshape(-1, 2).astype(np.float32)
    r = cv2.boxPoints(cv2.minAreaRect(p))
    droites = []
    c = r.mean(0)
    for i in range(4):
        a, b = r[i], r[(i + 1) % 4]
        d, n = b - a, np.linalg.norm(b - a)
        if n < 4:
            return None
        d = d / n
        loin = np.abs((p - a) @ np.float32([-d[1], d[0]]))
        t = (p - a) @ d
        pres = p[(t > 0.22 * n) & (t < 0.78 * n) & (loin < 0.3 * np.linalg.norm((a + b) / 2 - c))]
        if len(pres) < 3:
            return None
        droites.append(cv2.fitLine(pres, cv2.DIST_HUBER, 0, 0.01, 0.01).ravel())
    q = []
    for i in range(4):
        (ux, uy, ax, ay), (vx, vy, bx, by) = droites[i - 1], droites[i]
        det = ux * vy - uy * vx
        if abs(det) < 0.5:
            return None
        t = ((bx - ax) * vy - (by - ay) * vx) / det
        q.append((ax + t * ux, ay + t * uy))
    q = np.float32(q)
    return q if np.abs(q - r).max() < 0.35 * np.sqrt(cv2.contourArea(r)) else None


def _points(demi):
    """Le nombre de points d'un demi-domino (COTE x COTE, face à 0, point à 1), ou None s'il n'est pas sûr."""
    n = COTE
    flou = cv2.GaussianBlur(demi, (0, 0), n * 0.035)
    m = round(n * 0.1)
    if flou[m:-m, m:-m].max() < 0.25:
        return 0
    meilleur = None
    for pas in (0.23, 0.26, 0.29):
        vals = []
        for x, y in GRILLE:
            cx, cy, r = round(n * (0.5 + pas * x)), round(n * (0.5 + pas * y)), round(n * 0.06)
            vals.append(float(flou[cy - r: cy + r + 1, cx - r: cx + r + 1].max()))
        v = np.float64(vals) / max(vals)
        la = v > 0.55
        k = DESSINS.get("".join("1" if x else "0" for x in la))
        if not k:
            continue
        marge = v[la].min() - v[~la].max()
        # Rien d'autre que ces points : un point de trop entre deux places se verrait ici
        reste = flou.copy()
        for (x, y), a in zip(GRILLE, la):
            if a:
                cv2.circle(reste, (round(n * (0.5 + pas * x)), round(n * (0.5 + pas * y))), round(n * 0.17), 0, -1)
        trop = reste[m:-m, m:-m].max() / max(vals)
        if meilleur is None or marge - trop > meilleur[0]:
            meilleur = marge - trop, k, marge, trop
    return meilleur[1] if meilleur and max(vals) > 0.35 and meilleur[2] > 0.25 and meilleur[3] < 0.6 else None


def lire(voie, q):
    """(a, b), les points des deux moitiés d'un domino vu en q (a : entre q0 et q1), None pour une moitié pas sûre ; None : ce n'en est pas un."""
    n = COTE
    M = cv2.getPerspectiveTransform(q, np.float32([[0, 0], [n, 0], [n, 2 * n], [0, 2 * n]]))
    petit = np.linalg.norm(q[0] - q[1]) < n
    t = cv2.warpPerspective(voie, M, (n, 2 * n), flags=cv2.INTER_CUBIC if petit else cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
    face, noir = np.percentile(t[4:-4, 4:-4], 80), np.percentile(t[4:-4, 4:-4], 1)
    if face - noir < 40:
        return None
    s = np.clip((face - t) / (face - noir), 0, 1)
    # Le trait du milieu, seul ; il fait la différence entre un domino et un bouton
    lignes = s[:, 8:-8].mean(1)
    trait = lignes[n - 4: n + 4].max()
    if trait < 0.3 or trait < 1.5 * max(lignes[n - 9: n - 6].mean(), lignes[n + 6: n + 9].mean()):
        return None
    s[n - 4: n + 4] = 0
    return _points(s[:n]), _points(s[n:])


def tuiles(image):
    """Les dominos d'une image RGB : [{"q": coins, "a", "b"}], a entre q0 et q1, b entre q2 et q3 ; None : moitié pas sûre."""
    h, l = image.shape[:2]
    k = 2.0 if max(h, l) < 2400 else 1.0
    im = cv2.resize(image, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC) if k != 1 else image
    trouves = []
    for voie in (im.min(2), 255 - im.max(2)):  # face claire à points foncés, ou l'inverse
        vus = []
        for niveau in range(60, 245, 12):
            contours, h_ = cv2.findContours((voie > niveau).astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
            for i, c in enumerate(contours):
                if h_[0][i][3] >= 0 or len(c) < 6 * PETIT * k:
                    continue
                (_, _), (rl, rh), _ = cv2.minAreaRect(c)
                x, z = min(rl, rh), max(rl, rh)
                if x < PETIT * k or not 1.55 < z / x < 2.6 or cv2.contourArea(c) < 0.86 * x * z:
                    continue
                q = _bords(c)
                if q is None:
                    continue
                if np.linalg.norm(q[0] - q[1]) > np.linalg.norm(q[1] - q[2]):
                    q = np.roll(q, -1, 0)
                if cv2.contourArea(q, True) < 0:  # toujours dans le même sens
                    q = q[[1, 0, 3, 2]]
                ab = lire(voie, q)
                if ab:
                    vus.append((sum(v is not None for v in ab), niveau, q / k, ab))
        # Le même domino à plusieurs niveaux : la lecture la plus fréquente parmi les sûres
        while vus:
            c0 = vus[0][2].mean(0)
            cote = np.linalg.norm(vus[0][2][0] - vus[0][2][1])
            memes = [v for v in vus if np.linalg.norm(v[2].mean(0) - c0) < 0.5 * cote]
            vus = [v for v in vus if np.linalg.norm(v[2].mean(0) - c0) >= 0.5 * cote]
            lus = {}
            for v in memes:
                cle = v[3] if v[2][0].sum() < v[2][2].sum() else v[3][::-1]
                lus.setdefault(cle, []).append(v)
            pleins = [x for c, x in lus.items() if None not in c]
            x = max(pleins or lus.values(), key=len)
            sur = len(pleins) == 1 or (len(pleins) > 1 and len(x) > 2 * sorted(map(len, pleins))[-2])
            v = x[len(x) // 2]
            trouves.append({"q": v[2], "a": v[3][0] if sur else None, "b": v[3][1] if sur else None, "fois": len(x)})
    # Le même endroit vu clair et vu foncé : la lecture la plus sûre reste
    trouves.sort(key=lambda t: (-(t["a"] is not None) - (t["b"] is not None), -t["fois"]))
    seuls = []
    for t in trouves:
        if all(np.linalg.norm(t["q"].mean(0) - s["q"].mean(0)) > 0.5 * np.linalg.norm(s["q"][0] - s["q"][1]) for s in seuls):
            seuls.append(t)
    return seuls


# ------------------------------------------------------------ l'écran remis à plat
# À plat, l'unité est la largeur d'un domino de la chaîne ; sens 0 à 3 : de la moitié a vers la moitié b, vers la droite, le bas, la gauche, le haut.

SENS = np.float64([[1, 0], [0, 1], [-1, 0], [0, -1]])


def _redresser(quads, groupes):
    """L'homographie image -> plat qui rend les dominos droits et de même taille dans chaque groupe."""
    Q = np.float64(quads)
    c, e = Q.reshape(-1, 2).mean(0), max(1.0, np.ptp(Q.reshape(-1, 2), 0).max())
    g = np.array(groupes)
    longs = (Q[:, 2] + Q[:, 3] - Q[:, 0] - Q[:, 1]) / 2
    a = np.arctan2(longs[:, 1], longs[:, 0])
    angle = np.angle(np.exp(4j * a).mean()) / 4  # à un quart de tour près : le plus droit pour qui regarde

    def matrice(p):
        t, biais, aspect, u, v = p
        R = np.float64([[np.cos(t), np.sin(t), 0], [-np.sin(t), np.cos(t), 0], [0, 0, 1]])
        return np.float64([[1, biais, 0], [0, 1 + aspect, 0], [u, v, 1]]) @ R @ np.float64([[1 / e, 0, -c[0] / e], [0, 1 / e, -c[1] / e], [0, 0, 1]])

    def ecarts(p):
        z = cv2.perspectiveTransform(Q.reshape(1, -1, 2), matrice(p))[0].reshape(-1, 4, 2)
        d = np.roll(z, -1, 1) - z
        n = np.linalg.norm(d, axis=2)
        r = [np.abs(d).min(2) / n * 2]  # côtés droits
        for k in set(g.tolist()):  # même largeur, même longueur
            for cotes in ((0, 2), (1, 3)):
                v = n[g == k][:, cotes]
                r.append((v / np.median(v) - 1) * 0.5)
        # Deux fois plus long que large, à peu près : peu de poids, les dessins varient
        r.append(np.float64([np.median(n[:, 1] / n[:, 0]) - 2.05]) * 0.1)
        return np.concatenate([x.ravel() for x in r] + [np.float64(p[1:]) * (0.3, 0.3, 0.3, 0.3)])

    p = np.float64([angle, 0, 0, 0, 0])
    r, frein = ecarts(p), 1e-3
    for _ in range(40):
        J = np.stack([(ecarts(p + 1e-5 * np.eye(5)[i]) - r) / 1e-5 for i in range(5)], 1)
        pas = np.linalg.solve(J.T @ J + frein * np.eye(5), -J.T @ r)
        r2 = ecarts(p + pas)
        if (r2 ** 2).sum() < (r ** 2).sum():
            p, r, frein = p + pas, r2, frein / 3
        else:
            frein *= 5
    return matrice(p)


def _ports(t):
    """Les places où un autre domino peut toucher celui-ci : (point, direction du dehors, valeur, moitié ; moitié 2 : le milieu d'un double)."""
    c, d = np.float64([t["x"], t["y"]]), SENS[t["sens"]]
    cote, L, W = np.float64([-d[1], d[0]]), t["long"], t["large"]
    out = []
    for m, v, s in ((0, t["a"], -1), (1, t["b"], 1)):
        out.append((c + s * d * L / 2, s * d, v, m))
        out += [(c + s * d * L / 4 + k * cote * W / 2, k * cote, v, m) for k in (-1, 1)]
    if t["a"] == t["b"] and t["a"] is not None:
        out += [(c + k * cote * W / 2, k * cote, t["a"], 2) for k in (-1, 1)]
    return out


def _se_touchent(s, t):
    """(port de s, port de t) si les deux dominos se suivent : moitiés pareilles, bord contre bord."""
    choix = []
    for p in _ports(s):
        for q in _ports(t):
            # L'un des deux touche par son petit côté : deux dominos côte à côte, dans la main, ne se suivent pas
            petit = any(abs(x[1] @ SENS[u["sens"]]) > 0.9 for x, u in ((p, s), (q, t)))
            if petit and p[2] is not None and p[2] == q[2] and p[1] @ q[1] < -0.9:
                d = q[0] - p[0]
                devant, travers = d @ p[1], abs(d @ np.float64([-p[1][1], p[1][0]]))
                if -0.12 * s["large"] < devant < 0.36 * s["large"] and travers < 0.2 * s["large"]:
                    choix.append((travers + abs(devant), p, q))
    return min(choix, key=lambda c: c[0])[1:] if choix else None


def _a_plat(quads, lus, H):
    """Les dominos dans le plan redressé par H."""
    out = []
    for q, (a, b) in zip(quads, lus):
        z = cv2.perspectiveTransform(np.float64(q)[None], H)[0]
        d = (z[2] + z[3] - z[0] - z[1]) / 2
        out.append({"x": z[:, 0].mean(), "y": z[:, 1].mean(), "sens": int(np.argmax(SENS @ d)), "a": a, "b": b, "large": (np.linalg.norm(z[1] - z[0]) + np.linalg.norm(z[2] - z[3])) / 2, "long": np.linalg.norm(d)})
    return out


def _chaine(T):
    """Les numéros des dominos qui se suivent, d'un bout à l'autre, et l'espace entre eux. None : pas une seule ligne claire."""
    liens = {i: {} for i in range(len(T))}
    for i in range(len(T)):
        for j in range(i):
            if 0.8 < T[i]["large"] / T[j]["large"] < 1.25 and (p := _se_touchent(T[i], T[j])):
                liens[i][j], liens[j][i] = p[0], p[1]
    bouts = [i for i in liens if len(liens[i]) == 1]
    lignes = []
    for b in bouts:
        ligne, avant = [b], None
        while (suite := [j for j in liens[ligne[-1]] if j != avant]) and len(ligne) <= len(T):
            avant = ligne[-1]
            ligne.append(suite[0])
        if ligne[0] < ligne[-1]:
            lignes.append(ligne)
    if len(lignes) != 1 or any(len(liens[i]) > 2 for i in liens) or sum(map(bool, liens.values())) != len(lignes[0]):
        return None
    ligne = lignes[0]
    for a, b, c in zip(ligne, ligne[1:], ligne[2:]):  # chaque moitié ne sert qu'une fois
        if liens[b][a][3] == liens[b][c][3] and (liens[b][a][3] != 2 or liens[b][a][1] @ liens[b][c][1] > 0):
            return None
    return ligne, liens


def _bout(t, port):
    """Le bout libre d'un domino pris par ce port : (valeur, point, direction)."""
    p = max(_ports(t), key=lambda p: (p[3] == 2 and port[3] == 2 and p[1] @ port[1] < 0) or (port[3] != 2 and p[3] == 1 - port[3] and p[1] @ SENS[t["sens"]] * (1 if p[3] else -1) > 0.9))
    return {"v": p[2], "p": p[0], "d": p[1]}


# ------------------------------------------------------------ de la photo à la partie


def analyser(image):
    """Les dominos d'une photo RGB. {"jeu", "coins", "plateau", "taille", "tuiles"} si la chaîne est sûre ; {"jeu", "raison"} s'il y a
    des dominos mais que rien ne peut être joué ; None sinon. tuiles : [x, y, sens, a, b, large, long, dans la main]."""
    vus = tuiles(image)
    surs = [t for t in vus if t["a"] is not None and t["b"] is not None]
    if len(surs) < 2:
        return None
    non = lambda r: {"jeu": "dominos", "raison": r}
    ref = float(np.median([np.linalg.norm(t["q"][1] - t["q"][0]) for t in surs]))
    # Une moitié pas sûre compte aussi : elle peut couper la chaîne. Un cadre bien plus grand n'est pas un domino
    vus = [t for t in vus if 0.55 < np.linalg.norm(t["q"][1] - t["q"][0]) / ref < 1.8]
    quads, lus = [t["q"] for t in vus], [(t["a"], t["b"]) for t in vus]
    H = _redresser(quads, [0] * len(quads))
    T = _a_plat(quads, lus, H)
    if not any(_se_touchent(s, t) for i, s in enumerate(T) for t in T[:i]):  # icônes, dés : pas une partie de dominos
        return None
    if (r := _chaine(T)) is None:
        return non("la suite des dominos posés n'est pas sûre")
    H = _redresser(quads, [0 if i in r[0] else 1 for i in range(len(quads))])
    if (r := _chaine(_a_plat(quads, lus, H))) is None:
        return non("la suite des dominos posés n'est pas sûre")
    ligne, _ = r
    T = _a_plat(quads, lus, H)
    W = float(np.median([T[i]["large"] for i in ligne]))
    # Un domino pas sûr au bord de la chaîne : son bout n'est peut-être pas le vrai
    for i, t in enumerate(T):
        if i not in ligne and any(max(abs(t["x"] - T[j]["x"]), abs(t["y"] - T[j]["y"])) < 1.9 * W for j in ligne):
            return non("un domino posé n'est pas lisible")
    noms = ["".join(map(str, sorted((t["a"], t["b"])))) for t in T if None not in (t["a"], t["b"])]
    if len(set(noms)) < len(noms):
        return non("le même domino est vu deux fois")
    H = np.diag([1 / W, 1 / W, 1.0]) @ H
    T = _a_plat(quads, lus, H)
    cadre = _tapis(image, H, [T[i] for i in ligne])
    main = [t for i, t in enumerate(T) if i not in ligne]
    if cadre is None:
        return non("la table n'est pas assez unie autour des dominos")
    h, l = image.shape[:2]
    for marge in (0.5, 0.1):
        r = [_rect(t, marge) for t in T] + [cadre]
        (x0, y0), (x1, y1) = np.min(r, 0)[:2], np.max(r, 0)[2:]
        q = cv2.perspectiveTransform(np.float64([[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]), np.linalg.inv(H))[0]
        dedans = q.min() > -1.5 and (q < (l + 0.5, h + 0.5)).all()
        if dedans:
            break
    if not dedans:
        return non("les dominos sont coupés par le bord de l'image")
    n = lambda v: -1 if v is None else v
    ranger = lambda t, m: [round(float(t["x"] - x0), 4), round(float(t["y"] - y0), 4), t["sens"], n(t["a"]), n(t["b"]), round(float(t["large"]), 4), round(float(t["long"]), 4), m]
    main.sort(key=lambda t: (round(t["y"]), t["x"]))
    u = lambda t: "".join("?" if v is None else str(v) for v in (t["a"], t["b"]))
    vu = {"jeu": "dominos", "coins": (q / (l, h)).round(5).tolist(), "plateau": " ".join(u(T[i]) for i in ligne) + "/" + " ".join(map(u, main)),
          "taille": [round(float(x1 - x0), 4), round(float(y1 - y0), 4)], "tuiles": [ranger(T[i], 0) for i in ligne] + [ranger(t, 1) for t in main]}
    try:
        possible = partie(vu, toile_de(image, vu), [1.0])[0]
    except ValueError as x:
        return non(str(x))
    return vu if possible else non("aucun domino ne peut être posé")


def _tapis(image, H, chaine):
    """La partie unie de l'écran où la chaîne est posée : (x0, y0, x1, y1) à plat, au plus trois dominos plus loin qu'elle."""
    n = 12  # pixels par largeur de domino : assez pour les couleurs
    xs, ys = [t["x"] for t in chaine], [t["y"] for t in chaine]
    x0, y0, x1, y1 = min(xs) - 8, min(ys) - 8, max(xs) + 8, max(ys) + 8
    M = np.float64([[n, 0, -n * x0], [0, n, -n * y0], [0, 0, 1]]) @ H
    taille = (round((x1 - x0) * n), round((y1 - y0) * n))
    plat = cv2.warpPerspective(image, M, taille, flags=cv2.INTER_AREA).astype(np.float32)
    dedans = cv2.warpPerspective(np.ones(image.shape[:2], np.uint8), M, taille, flags=cv2.INTER_NEAREST)
    pose, large = np.zeros(taille[::-1], np.uint8), np.zeros(taille[::-1], np.uint8)
    for t in chaine:
        dx, dy = (t["long"], t["large"]) if t["sens"] % 2 == 0 else (t["large"], t["long"])
        for m, e in ((pose, 0.3), (large, 0.8)):
            cv2.rectangle(m, *(tuple(int(round(v)) for v in p) for p in (((t["x"] - dx / 2 - e - x0) * n, (t["y"] - dy / 2 - e - y0) * n), ((t["x"] + dx / 2 + e - x0) * n, (t["y"] + dy / 2 + e - y0) * n))), 1, -1)
    tour = (large > pose) & (dedans > 0)
    if tour.sum() < 50:
        return None
    couleur = np.median(plat[tour], 0)
    if (np.abs(plat[tour] - couleur).max(1) < 40).mean() < 0.8:
        return None
    libre = ((np.abs(plat - couleur).max(2) < 40) & (dedans > 0) | (pose > 0)).astype(np.uint8)
    libre = cv2.morphologyEx(libre, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    _, parts = cv2.connectedComponents(libre)
    yy, xx = np.where(parts == np.bincount(parts[pose > 0]).argmax())
    return max(xx.min() / n + x0, min(xs) - 7), max(yy.min() / n + y0, min(ys) - 7), min(xx.max() / n + x0, max(xs) + 7), min(yy.max() / n + y0, max(ys) + 7)


# ------------------------------------------------------------ la partie, sur l'image à plat


def taille_toile(vu, coins_px):
    """(largeur, hauteur, pixels par largeur de domino) de l'image à plat : au moins deux fois plus fine que la vidéo."""
    q = np.float64(coins_px)
    n = max(40, int(np.ceil(2 * max(np.linalg.norm(q[1] - q[0]), np.linalg.norm(q[2] - q[3])) / vu["taille"][0])))
    n = min(n, int(4000 / max(vu["taille"])))
    return round(vu["taille"][0] * n), round(vu["taille"][1] * n), n


def toile_de(image, vu):
    h, l = image.shape[:2]
    q = np.float32(vu["coins"]) * (l, h)
    cl, ch, _ = taille_toile(vu, q)
    M = cv2.getPerspectiveTransform(q.astype(np.float32), np.float32([[0, 0], [cl, 0], [cl, ch], [0, ch]]))
    return cv2.warpPerspective(image, M, (cl, ch), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def _rect(t, e=0.0):
    dx, dy = (t["long"], t["large"]) if t["sens"] % 2 == 0 else (t["large"], t["long"])
    return t["x"] - dx / 2 - e, t["y"] - dy / 2 - e, t["x"] + dx / 2 + e, t["y"] + dy / 2 + e


class Partie:
    """L'état de la partie : la chaîne et ses deux bouts, la main, et l'image à plat pour savoir où il y a de la place."""

    def __init__(self, vu, toile):
        self.n = toile.shape[1] / vu["taille"][0]
        self.toile = toile
        T = [dict(zip(("x", "y", "sens", "a", "b", "large", "long", "main"), t)) for t in vu["tuiles"]]
        for t in T:
            t["a"], t["b"] = (None if t[k] < 0 else t[k] for k in "ab")
        self.chaine, self.main = [t for t in T if not t["main"]], [t for t in T if t["main"]]
        for t in T:
            x0, y0, x1, y1 = (int(round(v * self.n)) for v in _rect(t, -0.12))
            t["clair"] = float(np.percentile(toile[y0:y1, x0:x1], 80))
        self.vus = {self.nom(t["a"], t["b"]) for t in T if None not in (t["a"], t["b"])}
        self.bouts = [_bout(t, _se_touchent(t, v)[0]) for t, v in ((self.chaine[0], self.chaine[1]), (self.chaine[-1], self.chaine[-2]))]
        self.tapis = np.median(np.concatenate([self._bande(t) for t in self.chaine]), 0)
        self.large, self.long = 1.0, float(np.median([t["long"] / t["large"] for t in self.chaine]))
        # Le domino posé le plus blanc et sans liseré de couleur sert de modèle ; son bord (trait noir) garde son épaisseur
        self.modele = max([t for t in self.chaine if t["a"] != t["b"]] or self.chaine, key=self._neutre)
        d = SENS[(self.modele["sens"] + 1) % 4]
        c = np.float64([self.modele["x"], self.modele["y"]])
        self.bord = float(np.clip(min(self._epais(c + k * d * self.modele["large"] / 2, k * d) for k in (-1, 1)), 0.02, 0.16)) + 0.02
        self.liseres = [e if (e := self._epais(b["p"], b["d"])) > self.bord + 0.03 else 0.0 for b in self.bouts]
        d = [np.linalg.norm((p[0] - q[0])) for a, b in zip(self.chaine, self.chaine[1:]) for p, q in [_se_touchent(a, b)]]
        self.jeu = float(np.clip(np.median(d), 0.02, 0.2))
        self.pris = [_rect(t, 0.0) for t in self.chaine]

    @staticmethod
    def nom(a, b):
        return f"{min(a, b)}{max(a, b)}"

    def _bande(self, t):
        x0, y0, x1, y1 = (int(round(v * self.n)) for v in _rect(t, 0.45))
        h, l = self.toile.shape[:2]
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, l - 1), min(y1, h - 1)
        return np.concatenate([self.toile[y0, x0:x1], self.toile[y1, x0:x1], self.toile[y0:y1, x0], self.toile[y0:y1, x1]])

    def _epais(self, p, d):
        """L'épaisseur du trait ou du liseré au bord d'un domino, à partir du point p vers le dehors."""
        h, l = self.toile.shape[:2]
        for e in np.arange(0.02, 0.36, 0.01):
            q = (p + d * e + np.linspace(-0.3, 0.3, 25)[:, None] * np.float64([-d[1], d[0]])) * self.n
            c = self.toile[q[:, 1].round().astype(int).clip(0, h - 1), q[:, 0].round().astype(int).clip(0, l - 1)]
            if np.abs(np.median(c, 0) - self.tapis).max() < 45:
                return float(e)
        return 0.3

    def _neutre(self, t):
        x0, y0, x1, y1 = (int(round(v * self.n)) for v in _rect(t, -0.12))
        c = np.percentile(self.toile[y0:y1, x0:x1].reshape(-1, 3), 80, axis=0)
        x0, y0, x1, y1 = (int(round(v * self.n)) for v in _rect(t, 0.07))
        lisere = np.median(self.toile[max(y0, 0), max(x0, 0):x1].reshape(-1, 3), 0)
        return -float(np.ptp(c)) - 0.5 * float(np.ptp(lisere)) + 0.2 * abs(float(c.mean()) - float(self.toile.mean()))

    def libre(self, r):
        """Cette place est vide : table unie, aucun domino, dans l'image."""
        x0, y0, x1, y1 = r
        L, H = self.toile.shape[1] / self.n, self.toile.shape[0] / self.n
        e = self.bord + 0.04
        if x0 < e or y0 < e or x1 > L - e or y1 > H - e or any(x0 < b[2] and x1 > b[0] and y0 < b[3] and y1 > b[1] for b in self.pris):
            return False
        c = self.toile[int(y0 * self.n): int(np.ceil(y1 * self.n)), int(x0 * self.n): int(np.ceil(x1 * self.n))].astype(np.float32)
        return bool((np.abs(c - self.tapis).max(2) < 45).mean() > 0.97)

    def place(self, a, b, k):
        """Où poser le domino a-b, a contre le bout k : tout droit s'il y a la place, sinon en tournant. None : pas de place."""
        bout = self.bouts[k]
        p, d = np.float64(bout["p"]), np.float64(bout["d"])
        jeu = max(self.jeu, self.liseres[k] + self.bord)
        sens = int(np.argmax(SENS @ d))
        w, g = self.large, self.long
        choix = [(p + d * (jeu + w / 2), (sens + 1) % 4)] if a == b else [(p + d * (jeu + g / 2), sens)]
        for s in (1, 3):  # le coin : la moitié pareille contre le bout, l'autre de côté
            choix.append((p + d * (jeu + w / 2) + SENS[(sens + s) % 4] * g / 4, (sens + s) % 4) if a != b else (p + d * (jeu + g / 2), sens))
        for c, s in choix:
            t = {"x": float(c[0]), "y": float(c[1]), "sens": s, "a": a, "b": b, "large": w, "long": g}
            if self.libre(_rect(t)):
                return t
        return None

    def coups(self, main):
        """Les poses permises : [(domino de la main ou None, bout, place)]. Celui d'en face pose un domino jamais vu."""
        out = []
        reserve = [(i, t["a"], t["b"]) for i, t in enumerate(self.main) if None not in (t["a"], t["b"])] if main else \
            [(None, a, b) for a in range(7) for b in range(a, 7) if self.nom(a, b) not in self.vus]
        for i, a, b in reserve:
            for k in (0, 1):
                v = self.bouts[k]["v"]
                if v in (a, b) and (t := self.place(v, b if v == a else a, k)):
                    out.append((i, k, t))
        return out

    def choisir(self, main):
        """Un bon coup : garder de quoi jouer ensuite, puis se défaire des gros dominos."""
        def note(c):
            i, k, t = c
            bouts = {t["b"], self.bouts[1 - k]["v"]}
            suite = sum(bool(bouts & {x["a"], x["b"]}) for j, x in enumerate(self.main) if j != i)
            droit = t["a"] == t["b"] or t["sens"] == int(np.argmax(SENS @ self.bouts[k]["d"]))
            clair = 0 if i is None or self.main[i]["clair"] > 0.88 * max(x["clair"] for x in self.main) else -40  # grisé par le jeu
            return clair + 4 * suite + t["a"] + t["b"] + 3 * (t["a"] == t["b"]) + 4 * droit

        return max(self.coups(main), key=note, default=None)

    def poser(self, coup):
        """Joue ce coup : (domino de la main enlevé ou None, place)."""
        i, k, t = coup
        self.vus.add(self.nom(t["a"], t["b"]))
        parti = self.main.pop(i) if i is not None else None
        self.pris.append(_rect(t))
        d = np.float64(self.bouts[k]["d"])
        c = np.float64([t["x"], t["y"]])
        droit = SENS[t["sens"]]
        travers = t["a"] == t["b"] and abs(d @ droit) < 0.5
        self.bouts[k] = {"v": t["b"], "p": c + (d * t["large"] if travers else droit * t["long"]) / 2, "d": d if travers else droit}
        self.liseres[k] = 0.0
        return parti, t


def demandes(texte):
    """Les dominos demandés : « domino 3-1 », « 3|1 »."""
    import re

    t = (texte or "").lower()
    return [Partie.nom(int(a), int(b)) for a, b in re.findall(r"(?<!\d)([0-6])\s*\|\s*([0-6])(?!\d)", t) + re.findall(r"\b(?:domino|tile)s?\s+(?:le\s+)?([0-6])\s*(?:-|/|:|et|sy|and)\s*([0-6])(?!\d)", t)]


def partie(vu, toile, instants, texte="", main=None, avant=()):
    """Les coups, un par instant, chacun son tour ; qui ne peut pas jouer passe. avant : ceux de la vidéo continuée, remis d'abord.
    main : à la personne de jouer (sinon à celui d'en face). Rend [(t, domino enlevé, place, main ?)], les coups écrits et la suite."""
    p, voulus, etapes, ecrits = Partie(vu, toile), demandes(texte), [], []
    for c in avant:
        moi, k = c["vers"][1] == "m", int(c["vers"][0])
        faits = [x for x in p.coups(moi) if x[1] == k and p.nom(x[2]["a"], x[2]["b"]) == c["de"]]
        if not faits:
            raise ValueError("La partie d'avant ne peut pas être reprise.")
        etapes.append((-1e3, *p.poser(faits[0]), moi))
    moi = True if main is None else main
    for t in instants:
        c = None
        if moi and voulus:
            c = next((x for x in p.coups(True) if p.nom(x[2]["a"], x[2]["b"]) == voulus[0]), None)
            voulus.pop(0)
        for _ in range(2):
            c = c or p.choisir(moi)
            if c:
                break
            moi = not moi
        if c is None:
            break
        ecrits.append({"de": p.nom(c[2]["a"], c[2]["b"]), "vers": f"{c[1]}{'m' if moi else 'a'}", "t": round(float(t), 2)})
        etapes.append((float(t), *p.poser(c), moi))
        if moi and vu["tuiles"][-1][7] and not p.main:  # main vide : la partie est gagnée
            break
        moi = not moi
    return etapes, ecrits, {"plateau": vu["plateau"], "blancs": moi}


# ------------------------------------------------------------ les images

GLISSE_S = 0.7


class Jeu:
    """L'image à plat à chaque instant : le domino quitte la main, tourne et se pose au bout de la chaîne."""

    def __init__(self, vu, toile, etapes):
        self.debut, p = toile, Partie(vu, toile)
        self.n, self.p = p.n, p
        self.vide, self.voile = self._modele()
        self.etapes, fond, fini = [], toile, -1e6
        milieu = np.mean([[t["x"], t["y"]] for t in p.chaine], 0)
        cote = np.sign(np.mean([t["y"] for t in p.main]) - milieu[1]) if p.main else 1
        for t, parti, place, _ in etapes:
            face = self._dessiner(place["a"], place["b"])
            sans, depart = fond, None
            if parti:
                sans = self._enlever(fond, parti)
                # Dans la main, a est peut-être en bas : le domino tourne du plus court
                sens = parti["sens"] if parti["a"] == place["a"] else (parti["sens"] + 2) % 4
                depart = (parti["x"], parti["y"], sens, parti["large"])
            else:  # celui d'en face : le domino arrive de l'autre côté de la table
                depart = (place["x"], place["y"] - 1.6 * cote, place["sens"], 1.0)
            debut = max(t, fini) if t >= 0 else t
            fini = debut + GLISSE_S
            apres = self._coller(sans, face, place["x"], place["y"], place["sens"] * 90.0, 1.0)
            self.etapes.append((debut, sans, apres, face, depart, place, bool(parti)))
            fond = apres

    def _modele(self):
        """Un domino blanc sans point, debout (a en haut), et son opacité, pris sur le domino modèle."""
        p, n, e = self.p, self.n, self.p.bord
        t = p.modele
        h, l = int(round((t["long"] / t["large"] + 2 * e) * n)), int(round((1 + 2 * e) * n))
        d = SENS[t["sens"]] * t["large"]
        cote = np.float64([d[1], -d[0]])  # vers la droite quand d va vers le bas
        c = np.float64([t["x"], t["y"]])
        base = np.float32([(c - d * t["long"] / t["large"] / 2 - cote / 2) * n, (c - d * t["long"] / t["large"] / 2 + cote / 2) * n, (c + d * t["long"] / t["large"] / 2 - cote / 2) * n])
        m = e * n
        M = cv2.getAffineTransform(base, np.float32([[m, m], [l - m, m], [m, h - m]]))
        im = cv2.warpAffine(p.toile, M, (l, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
        # Le rectangle aux coins ronds, bord compris
        r = max(2, int(round((0.13 + e) * n)))
        v = np.zeros((h * 4, l * 4), np.uint8)
        for a, b in (((r * 4, 2), (l * 4 - r * 4, h * 4 - 2)), ((2, r * 4), (l * 4 - 2, h * 4 - r * 4))):
            cv2.rectangle(v, a, b, 255, -1)
        for x in (r * 4, l * 4 - r * 4):
            for y in (r * 4, h * 4 - r * 4):
                cv2.circle(v, (x, y), r * 4 - 2, 255, -1)
        loin = cv2.distanceTransform((v > 127).astype(np.uint8), cv2.DIST_L2, 5)
        loin = cv2.resize(loin, (l, h), interpolation=cv2.INTER_AREA) / 4  # distance au dehors, en pixels
        # Le bord, tel qu'il est au milieu des deux longs côtés, est mis tout autour : un domino voisin ne s'y voit pas
        large, tapis = int(round((e + 0.05) * n)), self.p.tapis
        longs = [im[:, :large], im[:, ::-1][:, :large]]
        z = np.r_[int(0.15 * h): int(0.4 * h), int(0.6 * h): int(0.85 * h)]
        profil = np.median(np.concatenate([x[z] for x in longs]), 0)
        dehors = np.abs(profil - tapis).max(1)
        debut = next((i for i, x in enumerate(dehors) if x > 35), 0)
        profil[:debut] = profil[debut]
        t = np.clip(loin - 0.5, 0, large - 1)
        i = np.floor(t).astype(int)
        f = (t - i)[..., None]
        cadre = profil[i] * (1 - f) + profil[np.minimum(i + 1, large - 1)] * f
        im = np.where((loin < large - 1)[..., None], cadre, im).astype(np.float32)
        v = np.clip((loin - debut) / max(1.0, n / 45), 0, 1).astype(np.float32)
        # Les points s'effacent : ils sont loin de la couleur de la face, et loin du bord et du trait du milieu
        dedans = np.zeros((h, l), np.uint8)
        b, demi = int(round((e + 0.09) * n)), h // 2
        dedans[b: demi - round(0.07 * n), b: l - b] = dedans[demi + round(0.07 * n): h - b, b: l - b] = 1
        self.face = np.median(im[dedans > 0][np.abs(im[dedans > 0] - np.percentile(im[dedans > 0], 70, axis=0)).max(1) < 25], 0)
        ecart = np.abs(im - self.face).max(2)
        points = ((ecart > 0.12 * ecart[dedans > 0].max()) & (dedans > 0)).astype(np.uint8)
        fort = ((ecart > 0.5 * ecart[dedans > 0].max()) & (dedans > 0)).astype(np.uint8)
        nb, _, st, centres = cv2.connectedComponentsWithStats(fort)
        bons = [i for i in range(1, nb) if st[i, 4] > 0.004 * n * n and 0.6 < st[i, 2] / st[i, 3] < 1.7]
        if not bons:
            raise ValueError("Les points des dominos ne sont pas assez nets.")
        self.rayon = float(np.median([np.sqrt(st[i, 4] / np.pi) for i in bons])) / n
        self.encre = np.percentile(im[fort > 0], 25, axis=0)
        ec = [abs(centres[i][0] - (l - 1) / 2) / n for i in bons if abs(centres[i][0] - (l - 1) / 2) > 0.12 * n]
        self.pas = float(np.median(ec)) if ec else 0.26
        k = max(3, round(0.05 * n)) | 1
        points = cv2.dilate(points, np.ones((k, k), np.uint8)) & dedans
        vide = im.copy()
        flou = cv2.inpaint(im.clip(0, 255).astype(np.uint8), points, 3, cv2.INPAINT_TELEA).astype(np.float32)
        a = cv2.GaussianBlur(points.astype(np.float32), (0, 0), 1)[..., None]
        return vide * (1 - a) + (0.5 * flou + 0.5 * self.face) * a, v

    def _dessiner(self, a, b):
        """Le domino a-b debout, a en haut : le modèle et ses points, comme les autres."""
        h, l = self.voile.shape
        n, S = self.n, 4
        m = np.zeros((h * S, l * S), np.uint8)
        haut = (h - 2 * self.p.bord * n) / 4
        for v, cy in ((a, h / 2 - haut), (b, h / 2 + haut)):
            dessin = next((d for d, k in DESSINS.items() if k == v), "0" * 9) if v != 6 else "101101101"
            for (x, y), oui in zip(GRILLE, dessin):
                if oui == "1":
                    cv2.circle(m, (int(round((l / 2 + x * self.pas * n) * S)), int(round((cy + y * self.pas * n) * S))), int(round(self.rayon * n * S)), 255, -1)
        m = cv2.GaussianBlur(cv2.resize(m, (l, h), interpolation=cv2.INTER_AREA).astype(np.float32) / 255, (0, 0), max(0.6, n / 90))[..., None]
        return self.vide * (1 - m) + self.encre * m

    def _enlever(self, fond, t):
        """La main sans ce domino : la couleur d'à côté prend sa place, liseré compris."""
        h, l = fond.shape[:2]
        n, (x0, y0, x1, y1) = self.n, _rect(t)
        debout = t["sens"] % 2 == 1
        # Le fond se lit au bout du domino : sur ses côtés, il y a les autres dominos de la main
        ligne = lambda cote, e: self._ligne(fond, (x0, y0, x1, y1), cote, e)
        bouts, flancs = ((1, 3), (0, 2)) if debout else ((0, 2), (1, 3))
        couleurs = {c: np.median(np.concatenate([ligne(c, e) for e in (0.24, 0.28, 0.32)]), 0) for c in bouts}
        loin = {}
        for c in (0, 1, 2, 3):
            vu = [couleurs[c]] if c in bouts else list(couleurs.values())
            loin[c] = next((e for e in np.arange(0.03, 0.3, 0.01) if min((np.abs(ligne(c, e) - v).max(1) < 25).mean() for v in vu) > 0.8), None)
            if loin[c] is None:  # deux liserés qui se touchent : la moitié de l'espace
                voisins = [_rect(v) for v in self.p.main if v is not t]
                ecart = [d for v in voisins for d in [(x0 - v[2], y0 - v[3], v[0] - x1, v[1] - y1)[c]] if d > 0]
                loin[c] = min([0.2] + [d / 2 for d in ecart])
            loin[c] += 0.05 if c in bouts else 0.02
        X0, Y0 = max(0, round((x0 - loin[0]) * n)), max(0, round((y0 - loin[1]) * n))
        X1, Y1 = min(l, round((x1 + loin[2]) * n) + 1), min(h, round((y1 + loin[3]) * n) + 1)
        k = np.linspace(0, 1, (Y1 - Y0) if debout else (X1 - X0), dtype=np.float32)[:, None]
        plein = couleurs[bouts[0]] * (1 - k) + couleurs[bouts[1]] * k
        plein = np.broadcast_to(plein[:, None] if debout else plein[None], (Y1 - Y0, X1 - X0, 3)).copy()
        m = np.zeros((Y1 - Y0 + 4, X1 - X0 + 4), np.float32)
        m[2:-2, 2:-2] = 1
        m = cv2.GaussianBlur(m, (0, 0), 1.0)[2:-2, 2:-2, None]
        out = fond.copy()
        out[Y0:Y1, X0:X1] = (fond[Y0:Y1, X0:X1] * (1 - m) + plein * m).round()
        return out

    def _ligne(self, fond, r, cote, e):
        """Les couleurs d'une ligne parallèle à un côté du domino (0 gauche, 1 haut, 2 droite, 3 bas), à la distance e."""
        h, l = fond.shape[:2]
        x0, y0, x1, y1 = (v * self.n for v in r)
        u = np.linspace(0.15, 0.85, 40)
        xs, ys = (np.full(40, x0 - e * self.n if cote == 0 else x1 + e * self.n), y0 + u * (y1 - y0)) if cote % 2 == 0 else (x0 + u * (x1 - x0), np.full(40, y0 - e * self.n if cote == 1 else y1 + e * self.n))
        return fond[ys.round().astype(int).clip(0, h - 1), xs.round().astype(int).clip(0, l - 1)].astype(np.float32)

    def _coller(self, fond, face, x, y, angle, echelle, opacite=1.0):
        h, l = self.voile.shape
        a = np.deg2rad(angle - 90)  # debout (a en haut) = sens 1, vers le bas
        c, s = np.cos(a) * echelle, np.sin(a) * echelle
        M = np.float64([[c, -s, 0], [s, c, 0]])
        M[:, 2] = np.float64([x, y]) * self.n - M[:, :2] @ np.float64([l / 2, h / 2])
        z = int(np.hypot(h, l) * echelle / 2) + 3
        X0, Y0 = max(0, int(x * self.n) - z), max(0, int(y * self.n) - z)
        X1, Y1 = min(fond.shape[1], int(x * self.n) + z), min(fond.shape[0], int(y * self.n) + z)
        if X1 <= X0 or Y1 <= Y0:
            return fond
        M[:, 2] -= (X0, Y0)
        p = cv2.warpAffine(face.astype(np.float32), M, (X1 - X0, Y1 - Y0), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        v = cv2.warpAffine(self.voile, M, (X1 - X0, Y1 - Y0), flags=cv2.INTER_LINEAR)[..., None] * opacite
        out = fond.copy()
        out[Y0:Y1, X0:X1] = (out[Y0:Y1, X0:X1] * (1 - v) + p * v).clip(0, 255).round()
        return out

    def trajets(self):
        """Les coups de la personne, pour la souris : (instant, durée, départ, arrivée) en pixels."""
        return [(e[0], GLISSE_S, np.float64(e[4][:2]) * self.n, np.float64([e[5]["x"], e[5]["y"]]) * self.n) for e in self.etapes if e[6] and e[0] >= 0]

    def image(self, t):
        fond = self.debut
        for debut, sans, apres, face, (x, y, sens, large), place, main in self.etapes:
            if t < debut:
                return fond
            k = (t - debut) / GLISSE_S
            if k < 1:
                s = k * k * (3 - 2 * k)
                tour = (place["sens"] - sens + 1) % 4 - 1  # -1, 0, 1, 2 quarts de tour
                leve = 1 + 0.12 * np.sin(np.pi * k)
                return self._coller(sans, face, x + (place["x"] - x) * s, y + (place["y"] - y) * s, (sens + tour * s) * 90.0, (large + (1 - large) * s) * leve, 1.0 if main else min(1.0, 4 * k))
            fond = apres
        return fond
