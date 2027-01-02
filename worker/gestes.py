"""Ce que fait un doigt sur un écran (il se pose, glisse, tapote, se lève) et ce que l'écran filmé montre à ce moment-là.

Rien ne dépend d'une application, d'un site ou d'un jeu :
1. « bouts » : le bout du doigt dans l'écran, image par image (articulations, puis contour réel du doigt) ;
2. « lire » : ce trajet coupé en gestes, avec le début et la fin du contact : tape, glisse (swipe, scroll, drag), retour en l'air ;
3. « evenements » : ce qui se passe dans l'enregistrement de l'écran : la page défile (de combien, vers où) ou change ;
4. « horloge » : pour chaque image de la vidéo, l'instant de l'enregistrement à montrer. La page avance d'autant que le doigt ;
   rien ne bouge avant le contact ; une page change quand on la touche. Un écran qui vit seul (film, jeu qui tourne) continue.

Les images montrées sont toujours celles de l'enregistrement : textes, logos et boutons ne sont jamais redessinés.
Distances en largeurs d'écran (petit côté). Calcul au processeur."""

import cv2
import numpy as np

GLISSE = 0.09  # un doigt qui a parcouru moins que cela a tapoté
LENT = 0.55  # largeurs par seconde : en dessous, un doigt qui arrivait s'est posé
ELAN_S = 0.22  # la page lancée ralentit
PAS = 3  # une image sur trois pour les articulations
CADENCE = 30  # lecture de l'enregistrement
LIRE_S = 180  # secondes d'enregistrement regardées au plus


# ------------------------------------------------------------ le doigt


def bouts(images, places, rect, total, masques=None):
    """Le bout du doigt qui agit, dans la toile (pixels), une ligne par image ; nan sans doigt. La main qui tient l'appareil n'agit pas.
    masques : ce qui est devant l'écran ; le bout est alors pris sur le contour réel du doigt, les articulations tremblent."""
    import devant

    l, c, vues, garde = rect[2][0], 0.5 * np.float64(rect[2]), [], []
    for i, image in enumerate(images):
        if i >= total:
            break
        if masques is not None:
            garde.append(next(masques) > 0.5)
        if i % PAS and i != total - 1:  # le contour dit le reste
            vues.append(None)
            continue
        H = cv2.getPerspectiveTransform(places[i].astype(np.float32), rect).astype(np.float64)
        plat = lambda p: cv2.perspectiveTransform(np.float64(p).reshape(-1, 1, 2), H).reshape(-1, 2)
        mains = []
        for pts, conf in devant.gens(image):
            for m in (91, 112):
                tendus = [k for k in range(m + 4, m + 21, 4) if conf[k] > 0.3]
                if conf[m] > 0.3 and tendus:
                    k = max(tendus, key=lambda k: np.linalg.norm(pts[k] - pts[m]))
                    pouce = (pts[m + 4], pts[m + 4] - pts[m + 2]) if conf[m + 4] > 0.3 else None
                    mains.append((plat(pts[m])[0], (pts[k], pts[k] - pts[k - 2]), pouce))
        vues.append((mains, plat))
    lues = [v for v in vues if v]
    # Une main contre l'appareil, qui bouge avec lui du début à la fin, le tient : elle ne touche que du pouce
    tient = []
    for w, _, _ in lues[0][0] if lues else []:
        suite = np.array([min((np.linalg.norm(x[0] - w) for x in m), default=np.nan) for m, _ in lues])
        if np.linalg.norm((w - c) / c) < 2.6 and np.nanmean(suite < 0.25 * l) > 0.8:
            tient.append(w)
    pris = lambda w: any(np.linalg.norm(w - x) < 0.3 * l for x in tient)

    def chemin(quoi):
        lus = []  # (bout dans l'image, sens du doigt), une image sur PAS
        for v in vues:
            x = [p for p in (quoi(m) for m in v[0]) if p is not None] if v else []
            lus.append(np.hstack(min(x, key=lambda x: np.linalg.norm((v[1](x[0])[0] - c) / c))) if x else np.full(4, np.nan))
        lus = np.array(lus)
        cles = [i for i, v in enumerate(vues) if v]
        for a, b in zip(cles[:-1], cles[1:]):  # entre deux lectures
            if not np.isnan(lus[[a, b], 0]).any():
                lus[a: b + 1] = lus[a] + (lus[b] - lus[a]) * (np.arange(b - a + 1) / (b - a))[:, None]
        sortie = np.full((len(lus), 2), np.nan)
        for i, x in enumerate(lus):
            if not np.isnan(x[0]):
                b = _au_bout(garde[i], x[:2], x[2:], places[i]) if garde else x[:2]
                sortie[i] = cv2.perspectiveTransform(np.float64(b).reshape(1, 1, 2), cv2.getPerspectiveTransform(places[i].astype(np.float32), rect).astype(np.float64)).ravel()
        return sortie

    p = chemin(lambda m: None if pris(m[0]) else m[1])
    dedans = lambda p, marge: (np.nan_to_num(p, nan=-9e9) > marge * l).all(1) & (np.nan_to_num(p, nan=9e9) < 2 * c - marge * l).all(1)
    if dedans(p, 0).sum() >= 3 or not tient:
        return p
    pouce = chemin(lambda m: m[2] if pris(m[0]) else None)
    sur = pouce[dedans(pouce, 0.12)]
    return pouce if len(sur) >= 0.15 * len(p) and np.ptp(sur, 0).max() > 0.12 * l else p


def _au_bout(masque, b, sens, q):
    """Le dernier point du doigt dans son propre sens, sur le masque."""
    l = min(np.linalg.norm(q[0] - q[1]), np.linalg.norm(q[0] - q[3]))
    n = np.linalg.norm(sens)
    if n < 1e-3:
        return b
    d, pas = sens / n, np.arange(-0.22 * l, 0.22 * l)
    cote = np.array([-d[1], d[0]]) * np.arange(-0.02 * l, 0.021 * l, max(1.0, 0.01 * l))[:, None]
    p = (b + d * pas[:, None])[None] + cote[:, None]
    v = cv2.remap(masque.astype(np.float32), p[..., 0].astype(np.float32), p[..., 1].astype(np.float32), cv2.INTER_LINEAR).max(0) > 0.5
    return b + d * pas[np.nonzero(v)[0][-1]] if v.any() else b


def _lisser(p, fps):
    """Trous courts bouchés, sauts isolés retirés, tremblement adouci."""
    p = p.copy()
    vu = np.nonzero(~np.isnan(p[:, 0]))[0]
    for a, b in zip(vu[:-1], vu[1:]):
        if 1 < b - a <= max(2, round(0.25 * fps)):
            p[a: b + 1] = p[a] + (p[b] - p[a]) * (np.arange(b - a + 1) / (b - a))[:, None]
    q = p.copy()
    k = max(1, round(fps / 16))
    for i in range(len(p)):
        v = p[max(0, i - k): i + k + 1]
        v = v[~np.isnan(v[:, 0])]
        if not np.isnan(p[i, 0]):
            q[i] = np.median(v, 0)
    r, s = q.copy(), max(0.6, fps / 20)
    for i in range(len(q)):
        if np.isnan(q[i, 0]):
            continue
        j = np.arange(max(0, i - round(2 * s)), min(len(q), i + round(2 * s) + 1))
        j = j[~np.isnan(q[j, 0])]
        w = np.exp(-((j - i) / s) ** 2 / 2)
        r[i] = (q[j] * w[:, None]).sum(0) / w.sum()
    return r


def lire(p, taille, fps, attendu=None, depuis=None):
    """Les gestes : [{genre, debut, fin (images), trajet}], dans l'ordre. genre : « tape », « glisse », « retour » (le doigt revient en
    l'air pour recommencer). p : bouts() ; taille : (largeur, hauteur) de la toile ; attendu : sens du geste demandé, s'il est connu ;
    depuis : où est l'objet à tirer (pixels de la toile)."""
    u = min(taille)
    q = _lisser(np.asarray(p, np.float64), fps) / u
    l, h = taille[0] / u, taille[1] / u
    depuis = None if depuis is None else np.float64(depuis) / u
    dans = ~np.isnan(q[:, 0]) & (np.nan_to_num(q[:, 0], nan=-9) > -0.04) & (np.nan_to_num(q[:, 0], nan=9) < l + 0.04) & (np.nan_to_num(q[:, 1], nan=-9) > -0.04) & (np.nan_to_num(q[:, 1], nan=9) < h + 0.04)
    gestes, i, n = [], 0, len(q)
    while i < n:
        if not dans[i]:
            i += 1
            continue
        j = i
        while j + 1 < n and dans[j + 1]:
            j += 1
        if (j - i) / fps >= 0.12:
            neufs = _passage(q, i, j, n, fps, attendu, depuis)
            # La page défilait déjà : un doigt qui revient par le bord et traverse l'écran dans le même sens la pousse encore
            if attendu is not None and len(neufs) == 1 and neufs[0]["genre"] == "tape" and any(g["genre"] == "glisse" for g in gestes):
                d = q[neufs[0]["pose"]] - q[i]
                if np.dot(d, attendu) >= max(0.3, 0.8 * np.linalg.norm(d)):
                    neufs = [_geste("glisse", i, neufs[0]["pose"], q)]
            # La main qui s'en va après un glissement, sortie un instant puis retraversant l'écran sans jamais ralentir, ne touche rien
            if gestes and gestes[-1]["genre"] == "glisse" and [g["genre"] for g in neufs] == ["tape"] and j < n - 2 and (i - gestes[-1]["fin"]) / fps <= 0.6 and np.linalg.norm(np.diff(q[i: j + 1], axis=0), axis=1).min() * fps > LENT:
                neufs = []
            gestes += neufs
        i = j + 1
    return gestes


def _passage(q, a, b, n, fps, attendu, depuis=None):
    """Un passage du doigt dans l'écran, de son entrée (a) à sa sortie (b)."""
    v = np.zeros(n)
    v[a + 1: b + 1] = np.linalg.norm(np.diff(q[a: b + 1], axis=0), axis=1) * fps
    pose = a
    if a > 0:  # il arrive : il est posé quand il ralentit ou qu'il tourne
        sommet = 0.0
        for k in range(a + 1, b + 1):
            sommet = max(sommet, v[k])
            d1, d2 = q[k] - q[max(a, k - 2)], q[min(b, k + 2)] - q[k]
            tourne = np.linalg.norm(d2) > 0.02 and np.linalg.norm(d1) > 0.02 and np.dot(d1, d2) < 0.5 * np.linalg.norm(d1) * np.linalg.norm(d2)
            if v[k] < max(LENT, 0.3 * sommet) or tourne:
                pose = k
                break
        else:
            pose = b if attendu is None else a + (b - a) // 3
    # Coupé là où le doigt repart dans l'autre sens
    points, axe = [pose], None
    extreme = pose
    for k in range(pose + 1, b + 1):
        d = q[k] - q[points[-1]]
        if axe is None:
            if np.linalg.norm(d) >= GLISSE:
                axe = d / np.linalg.norm(d)
                extreme = k
            continue
        if np.dot(q[k] - q[extreme], axe) > 0:
            extreme = k
        elif np.dot(q[extreme] - q[k], axe) >= GLISSE or np.linalg.norm(q[k] - q[extreme]) >= 1.6 * GLISSE:
            points.append(extreme)
            d = q[k] - q[extreme]
            axe, extreme = d / np.linalg.norm(d), k
    if axe is None:
        return [_geste("tape", pose, b, q)]
    points.append(extreme)
    traits = [(x, y) for x, y in zip(points[:-1], points[1:]) if y > x]
    # Le départ de la main n'est pas un geste : le dernier trait, quand il sort de l'écran par où elle est venue
    sort = b < n - 2
    if sort:
        x, y = traits[-1]
        vers = q[y] - q[x]
        # Un objet tiré vers le bord par où la main repart : c'est le geste demandé, s'il n'a pas encore été fait (uni-m-glisse-11)
        pousse = lambda t: attendu is not None and np.dot(q[t[1]] - q[t[0]], attendu) > 0.8 * np.linalg.norm(q[t[1]] - q[t[0]])
        # Plusieurs allers : celui qui part de l'objet (q-glisse-22 : le premier aller passait à côté)
        loin = lambda t: np.linalg.norm(q[t[0]] - depuis) if depuis is not None else 0.0
        voulu = pousse(traits[-1]) and not any(pousse(t) and loin(t) <= loin(traits[-1]) for t in traits[:-1])
        if not voulu and len(traits) > 1 or attendu is None or np.dot(vers, attendu) < 0.5 * np.linalg.norm(vers):
            traits.pop()
            if not traits:
                return [_geste("tape", pose, x + _reste(q, x, y), q)]
    sortie, sens = [], attendu
    for x, y in traits:
        d = (q[y] - q[x]) / max(1e-6, np.linalg.norm(q[y] - q[x]))
        if sens is None:
            sens = d
        debut = x + _reste(q, x, y)
        sortie.append({**_geste("glisse" if np.dot(d, sens) > 0.3 else "retour", debut, y, q), "pose": x})
    return sortie


def suite(traits, fps):
    """Un seul geste quand le doigt repart aussitôt d'où il s'est arrêté : une hésitation ne lâche pas l'objet (r-glisse-33, 02/01/2027)."""
    g = traits[0]
    for s in traits[1:]:
        trou = s["debut"] - g["fin"]
        if trou > 0.2 * fps or np.linalg.norm(s["trajet"][0] - g["trajet"][-1]) > 0.15:
            break
        entre = np.linspace(g["trajet"][-1], s["trajet"][0], max(1, trou) + 1)[1:-1]
        g = {**g, "fin": s["fin"], "trajet": np.concatenate([g["trajet"], entre, s["trajet"][max(0, 1 - trou):]])}
    return g


def lacher(g, vers):
    """L'objet est lâché quand le doigt arrive à l'endroit voulu (boîte, en largeurs) : la main qui s'en va ne l'emporte pas."""
    c, demi = (vers[:2] + vers[2:]) / 2, (vers[2:] - vers[:2]) / 2
    d = np.linalg.norm(np.maximum(0, np.abs(g["trajet"] - c) - demi), axis=1) + 0.1 * np.linalg.norm(g["trajet"] - c, axis=1)
    k = int(np.nonzero(d <= d.min() + 0.02)[0][0])
    return {**g, "fin": g["debut"] + k, "trajet": g["trajet"][: k + 1]} if k >= 2 else g


def _reste(q, x, y):
    """Images pendant lesquelles le doigt, posé en x, n'a pas encore bougé avant d'aller en y."""
    loin = np.linalg.norm(q[x: y + 1] - q[x], axis=1)
    return int(np.nonzero(loin > 0.015)[0][0]) - 1 if (loin > 0.015).any() else 0


def _geste(genre, debut, fin, q):
    debut = max(0, int(debut))
    return {"genre": genre, "pose": debut, "debut": debut, "fin": int(max(debut, fin)), "trajet": q[debut: int(max(debut, fin)) + 1].copy()}


# ------------------------------------------------------------ l'enregistrement de l'écran


def _glissement(a, b):
    """De combien la page a glissé entre deux images grises (x, y en pixels), en-tête et barres fixes exclus. None : pas un glissement."""
    h, l = a.shape
    change = cv2.absdiff(a, b) > 10
    if change.mean() < 0.002:
        return np.zeros(2)
    votes = []
    for ny, nx in ((2, 1), (4, 2), (1, 1)):
        ch, cl = h // ny, l // nx
        fen = cv2.createHanningWindow((cl, ch), cv2.CV_32F)
        for y in range(ny):
            for x in range(nx):
                z = (slice(y * ch, (y + 1) * ch), slice(x * cl, (x + 1) * cl))
                if change[z].mean() < 0.004:
                    continue
                (dx, dy), _ = cv2.phaseCorrelate(a[z].astype(np.float32), b[z].astype(np.float32), fen)
                votes.append((dx, dy))
    meilleur, gain = None, 0.0
    avant = float(cv2.absdiff(a, b)[change].sum()) + 1e-6
    for dx, dy in votes:
        dx, dy = (0.0 if abs(dx) < 0.25 * abs(dy) else dx), (0.0 if abs(dy) < 0.25 * abs(dx) else dy)
        if max(abs(dx), abs(dy)) < 0.3:
            continue
        vu = cv2.warpAffine(a, np.float64([[1, 0, dx], [0, 1, dy]]), (l, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        m = change.copy()  # la bande qui vient d'apparaître ne peut pas être prévue
        by, bx = int(np.ceil(abs(dy))) + 1, int(np.ceil(abs(dx))) + 1
        if dy:
            m[:by] = m[-by:] = False
        if dx:
            m[:, :bx] = m[:, -bx:] = False
        # Un bord fixe (en-tête) garde son image : le mieux des deux explications
        reste = np.minimum(cv2.absdiff(vu, b), cv2.absdiff(a, b))[m].sum()
        g = 1 - float(reste) / (float(cv2.absdiff(a, b)[m].sum()) + 1e-6)
        if g > gain and m.sum() > 0.3 * change.sum():
            gain, meilleur = g, np.array([dx, dy])
    return meilleur if gain > 0.5 else None


def evenements(petites, cadence=CADENCE):
    """petites : images grises de l'enregistrement, à suivre. Rend (liste, seul) : ce qui s'y passe, dans l'ordre, et si l'écran vit
    tout seul. {genre: « defile », t0, t1, sens, temps, loin} : la page a glissé de loin[k] largeurs à temps[k] ; {genre: « change », t0, t1}."""
    suite = []  # (genre, glissement) entre l'image k et la suivante
    for a, b in zip(petites[:-1], petites[1:]):
        d = _glissement(a, b)
        suite.append(("change", None) if d is None else ("defile", d) if d.any() else ("calme", None))
    u, n = min(petites[0].shape), len(suite)
    bruts, k = [], 0
    while k < n:
        genre, d = suite[k]
        if genre == "calme":
            k += 1
            continue
        j = k
        if genre == "defile":
            axe, signe = int(np.argmax(np.abs(d))), np.sign(d[np.argmax(np.abs(d))])
            temps, loin = [k], [0.0]
            while j < n and suite[j][0] != "change" and (suite[j][0] == "calme" or np.sign(suite[j][1][axe]) == signe and np.argmax(np.abs(suite[j][1])) == axe):
                if suite[j][0] == "defile":
                    temps.append(j + 1)
                    loin.append(loin[-1] + abs(suite[j][1][axe]) / u)
                elif j + 1 < n and suite[j + 1][0] == "defile":  # une pause entre deux élans ne sera pas rejouée
                    temps.append(j + 1)
                    loin.append(loin[-1])
                j += 1
            sens = np.zeros(2)
            sens[axe] = signe
            bruts.append({"genre": "defile", "t0": k / cadence, "t1": temps[-1] / cadence, "sens": sens, "temps": np.array(temps) / cadence, "loin": np.array(loin)})
        else:
            calme, fin = 0, k + 1
            while j < n and calme < round(0.3 * cadence):
                calme = calme + 1 if suite[j][0] == "calme" else 0
                if suite[j][0] != "calme":
                    fin = j + 1
                if suite[j][0] == "defile" and j + 2 < n and all(s[0] == "defile" for s in suite[j: j + 3]):
                    fin = j
                    break
                j += 1
            bruts.append({"genre": "change", "t0": k / cadence, "t1": fin / cadence})
            j = max(k + 1, fin)
        k = max(j, k + 1)
    # Une page qui en remplace une autre glisse parfois pour arriver : sans pause entre les deux, c'est un seul changement
    unis = []
    for e in bruts:
        if unis and e["t0"] - unis[-1]["t1"] < 1.5 / cadence and "change" in (e["genre"], unis[-1]["genre"]) and min(e["t1"] - e["t0"], unis[-1]["t1"] - unis[-1]["t0"]) < 0.5:
            unis[-1] = {"genre": "change", "t0": unis[-1]["t0"], "t1": e["t1"]}
        else:
            unis.append(e)
    liste = [e for e in unis if e["genre"] == "change" or e["loin"][-1] > 0.02]
    for e in liste:
        # Presque un écran de côté, d'un coup : une page suivante, qui s'ouvre aussi en tapant
        e["page"] = e["genre"] == "defile" and e["sens"][0] != 0 and e["loin"][-1] > 0.6 and e["t1"] - e["t0"] < 0.8
    # Film, jeu ou animation : presque toujours en mouvement, sans que la page glisse
    bouge = sum(e["t1"] - e["t0"] for e in liste if e["genre"] == "change")
    return liste, bouge > 0.6 * max(1e-6, n / cadence)


# ------------------------------------------------------------ l'un suit l'autre


def horloge(gestes, liste, total, fps, depart=0.0, traine=True):
    """Instant de l'enregistrement pour chaque image de la vidéo (jamais en arrière), et ce que chaque geste a fait. traine : un objet
    peut être traîné ; sinon le doigt tape, même s'il tremble, et la page change à son propre rythme."""
    t, ici, k, faits = np.full(total, depart, np.float64), depart, 0, []
    liste = [e for e in liste if e["t1"] > depart + 1e-6]
    fait_de = {}  # part déjà défilée de chaque événement
    vrais = [g for g in gestes if g["genre"] != "retour"]
    for n, g in enumerate(vrais):
        suivant = vrais[n + 1]["debut"] if n + 1 < len(vrais) else total
        e = liste[k] if k < len(liste) else None
        if e is None:
            faits.append({**_bref(g, fps), "effet": "fin de l'enregistrement"})
            continue
        ouvre = e["genre"] == "change" or e.get("page") and (g["genre"] == "tape" or not traine)
        if g["genre"] == "glisse" and e["genre"] == "defile" and not ouvre:
            d = g["trajet"] - g["trajet"][0]
            avance = np.maximum.accumulate(np.maximum(0, d @ e["sens"]))
            if avance[-1] < 0.5 * np.linalg.norm(d[-1]):
                faits.append({**_bref(g, fps), "effet": "aucun : l'écran ne va pas dans ce sens"})
                continue
            deja = fait_de.get(k, float(np.interp(ici, e["temps"], e["loin"])))
            v = max(0.0, (avance[-1] - avance[max(0, len(avance) - 4)]) * fps / max(1, min(3, len(avance) - 1)))
            for i in range(g["debut"], suivant):
                x = i - g["debut"]
                loin = avance[x] if x < len(avance) else avance[-1] + v * ELAN_S * (1 - np.exp(-(x - len(avance) + 1) / fps / ELAN_S))
                ou = min(e["loin"][-1], deja + loin)
                if loin > 1e-4:
                    ici = max(ici, _quand(e, ou))
                t[i] = ici
            fait_de[k] = ou
            if ou >= 0.97 * e["loin"][-1]:
                k += 1
            faits.append({**_bref(g, fps), "effet": "défile"})
        elif ouvre:
            # Une page touchée change à son propre rythme ; un objet traîné avance avec le doigt
            duree = e["t1"] - e["t0"]
            d = np.linalg.norm(g["trajet"] - g["trajet"][0], axis=1)
            suit = traine and g["genre"] == "glisse" and duree > 0.3
            for i in range(g["debut"], suivant):
                x = i - g["debut"]
                part = (d[min(x, len(d) - 1)] / max(1e-6, d.max())) if suit else x / fps / max(1e-6, duree)
                ici = max(ici, e["t0"] + duree * min(1.0, part))
                t[i] = ici
            ici = max(ici, e["t1"]) if t[suivant - 1] >= e["t1"] - 1e-6 else ici
            k += 1
            faits.append({**_bref(g, fps), "effet": "change"})
        else:
            faits.append({**_bref(g, fps), "effet": "aucun"})
            continue
        t[suivant:] = ici
    return np.maximum.accumulate(t), faits


def _quand(e, loin):
    """L'instant où la page a glissé de « loin »."""
    k = int(np.searchsorted(e["loin"], loin, side="left"))
    if k == 0:
        return float(e["temps"][0])
    k = min(k, len(e["loin"]) - 1)
    a, b = e["loin"][k - 1], e["loin"][k]
    return float(e["temps"][k - 1] + (e["temps"][k] - e["temps"][k - 1]) * (min(1.0, (loin - a) / (b - a)) if b > a else 1.0))


def _bref(g, fps):
    return {"genre": g["genre"], "debut": round(g["debut"] / fps, 2), "fin": round(g["fin"] / fps, 2), "loin": round(float(np.linalg.norm(g["trajet"][-1] - g["trajet"][0])), 2)}
