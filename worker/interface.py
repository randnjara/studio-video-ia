"""Un écran utilisé dans la vidéo (application, site, menu, appareil tactile…) : il reste celui de la photo, et il répond
quand on le touche. Aucun écran particulier n'est connu d'avance : l'IA texte donne la place de l'écran et de ce qui est touché,
dans la première image (src/lib/interactions-types.ts) ; ecran.py suit l'écran et garde la main devant.

Calcul au processeur, sans modèle à charger."""

import cv2
import numpy as np

APPUI_S = 0.16  # l'élément s'enfonce
ONDE_S = 0.45  # le rond qui s'ouvre sous le doigt

CONTACT = 0.15  # un doigt touche à moins de cette distance, en largeurs d'écran


def caler(image, coins):
    """Deux passages : quand un côté était loin, les autres (encoche, coins arrondis) se lisent mieux une fois lui à sa place."""
    return _caler(image, _caler(image, coins))


def _caler(image, coins):
    """Les quatre coins donnés à peu près (pixels), ramenés sur les vrais bords de l'écran : sur chaque côté, la droite où la
    lumière change le plus. Un côté sans bord net garde sa place."""
    g = cv2.GaussianBlur(cv2.cvtColor(image, cv2.COLOR_RGB2GRAY), (0, 0), 1.0).astype(np.float32)
    coins = np.float64(coins)
    taille = np.sqrt(cv2.contourArea(coins.astype(np.float32)))
    loin, pres = int(max(4, 0.17 * taille)), 0.09 * taille  # un cadre noir se cherche plus loin qu'un simple trait de la page
    droites = []
    for k in range(4):
        a, b = coins[k], coins[(k + 1) % 4]
        d = (b - a) / max(1e-6, np.linalg.norm(b - a))
        dehors = np.float64([d[1], -d[0]])  # les coins tournent dans le sens des aiguilles d'une montre
        ecarts = np.arange(-loin, loin + 1)
        s = np.linspace(0.15, 0.85, 60)  # les coins arrondis ne comptent pas
        p = a + s[:, None, None] * (b - a) + ecarts[None, :, None] * dehors
        v = cv2.remap(g, p[..., 0].astype(np.float32), p[..., 1].astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        pente = np.minimum(cv2.GaussianBlur(np.abs(v[:, 2:] - v[:, :-2]), (3, 1), 0), 80)
        # Le cadre d'un appareil est noir : l'écran allumé s'arrête là où il fait plus sombre, et sombre, juste après
        large = np.pad(v, ((0, 0), (2, 2)), mode="edge")
        apres_, avant_ = large[:, 5:-1][:, :pente.shape[1]], large[:, 1:-5][:, :pente.shape[1]]
        cadre = (apres_ < 75) & (avant_ > apres_ + 5)
        # Chaque droite possible (écart à un bout, écart à l'autre), tout le long du côté
        n = pente.shape[1]
        u0, u1 = np.meshgrid(np.arange(n), np.arange(n), indexing="ij")
        ou = (u0[..., None] + (u1 - u0)[..., None] * s).round().astype(int)
        lignes = np.arange(len(s))
        force = np.sqrt(pente)[lignes, ou].mean(2)  # une droite nette partout vaut mieux qu'un dessin très vif
        noir = cadre[lignes, ou].mean(2)
        if noir.max() > 0.5:  # une encoche ou un doigt en cachent une partie
            force = np.where(noir >= noir.max() - 0.08, force, 0)
        else:
            ecart = np.abs(ecarts[1:-1])
            force = np.where((ecart[u0] <= pres) & (ecart[u1] <= pres), force, 0)
            if force.max() < 3:
                droites.append((a, d))
                continue
        x, y = np.unravel_index(force.argmax(), force.shape)
        a2, b2 = a + dehors * ecarts[1:-1][x], b + dehors * ecarts[1:-1][y]
        droites.append((a2, (b2 - a2) / max(1e-6, np.linalg.norm(b2 - a2))))
    neufs = []
    for k in range(4):
        (p, u), (q, v) = droites[k - 1], droites[k]
        A = np.column_stack([u, -v])
        if abs(np.linalg.det(A)) < 1e-3:
            return coins
        neufs.append(p + u * np.linalg.solve(A, q - p)[0])
    neufs = np.float64(neufs)
    return neufs if np.linalg.norm(neufs - coins, axis=1).max() < 2.5 * loin else coins


def par_le_bord(images, coins, places, images_taille):
    """Les places d'un téléphone tenu en main, recalées sur son seul bord. Le moteur vidéo fait parfois défiler la page : suivre ce
    que montre l'écran emporterait alors l'écran hors du téléphone."""
    c0, cote = coins.mean(0), np.sqrt(cv2.contourArea(coins.astype(np.float32)))
    x0, y0 = np.maximum(0, np.minimum(coins.min(0), places.min((0, 1))) - 0.25 * cote).astype(int)
    x1, y1 = (np.maximum(coins.max(0), places.max((0, 1))) + 0.25 * cote).astype(int)
    e = min(1.0, 260 / cote)
    petit = lambda q: (q - (x0, y0)) * e
    ref = anneau = avant = None
    # Un côté hors de l'image ne dit plus la taille de l'écran : il ne peut alors que glisser et tourner
    h, l = images_taille
    entier = coins[:, 0].min() > 0 and coins[:, 1].min() > 0 and coins[:, 0].max() < l and coins[:, 1].max() < h
    modele = cv2.MOTION_AFFINE if entier else cv2.MOTION_EUCLIDEAN
    sortie = []
    for i, image in enumerate(images):
        if i >= len(places):
            break
        g = cv2.cvtColor(image[y0:y1, x0:x1], cv2.COLOR_RGB2GRAY)
        g = cv2.GaussianBlur(cv2.resize(g, None, fx=e, fy=e, interpolation=cv2.INTER_AREA), (0, 0), 0.8)
        if ref is None:
            ref, anneau, avant = g, np.zeros(g.shape, np.uint8), np.eye(2, 3, dtype=np.float32)
            bord = 0.04 * 260
            plein = np.zeros_like(anneau)
            cv2.fillConvexPoly(plein, petit(coins).round().astype(np.int32), 255)
            k = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * round(n) + 1,) * 2)
            anneau = cv2.dilate(plein, k(bord)) & ~cv2.erode(plein, k(0.45 * bord))
            sortie.append(coins)
            continue
        suivi = cv2.estimateAffinePartial2D(petit(coins), petit(places[i]))[0]
        essais = []
        for depart in (avant, suivi):
            if depart is None:
                continue
            try:
                note, M = cv2.findTransformECC(ref, g, depart.astype(np.float32).copy(), modele, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 40, 1e-4), anneau, 3)
                d, a = np.linalg.svd(M[:, :2])[1], np.linalg.det((avant if avant is not None else M)[:, :2])
                if d[0] / d[1] < 1.06 and abs(np.linalg.det(M[:, :2]) / a - 1) < 0.03:  # un téléphone ne s'étire pas
                    essais.append((note, M))
            except cv2.error:  # pas de solution depuis ce départ
                pass
        q = sortie[-1] if avant is not None and len(sortie) > 1 and not np.array_equal(avant, np.eye(2, 3)) else places[i]
        if essais:
            note, M = max(essais, key=lambda x: x[0])
            vu = (np.float64(petit(coins)) @ M[:, :2].T + M[:, 2]) / e + (x0, y0)
            if note > 0.6 and np.linalg.norm(vu - sortie[-1], axis=1).max() < 0.15 * cote:
                q, avant = vu, M
        sortie.append(q)
    q = np.array(sortie)
    n, k = len(q), np.exp(-np.arange(-2, 3) ** 2 / 2.0)
    return np.array([np.average(q[max(0, i - 2): i + 3], axis=0, weights=k[max(0, 2 - i): 2 + min(3, n - i)]) if i else q[0] for i in range(n)])


def _boite(toile, b):
    """La boîte d'un élément (x0, y0, x1, y1 dans la toile), élargie jusqu'au fond uni qui l'entoure."""
    h, l = toile.shape[:2]
    x0, y0, x1, y1 = (int(round(v)) for v in b)
    m = max(3, round(0.1 * min(x1 - x0, y1 - y0)))
    return max(1, x0 - m), max(1, y0 - m), min(l - 2, x1 + m), min(h - 2, y1 + m)


def _entier(toile, b):
    """L'objet posé sur un fond uni, entier même si la boîte le coupe : (boîte, couleur du fond, masque à effacer, masque à poser), sans les lignes de la
    page qui le touchent ou l'entourent. None : pas de fond uni."""
    h, l = toile.shape[:2]
    x0, y0, x1, y1 = b
    autour = np.concatenate([toile[y0, x0:x1], toile[y1 - 1, x0:x1], toile[y0:y1, x0], toile[y0:y1, x1 - 1]]).astype(np.float32)
    fond = np.median(autour, 0)
    if (np.abs(autour - fond).max(1) < 12).mean() < 0.6:
        return None
    m = (np.abs(toile.astype(np.float32) - fond).max(2) > 14).astype(np.uint8)
    n, noms, stats, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    large, haut, pris = x1 - x0, y1 - y0, np.zeros((h, l), np.uint8)
    dedans = np.bincount(noms[y0:y1, x0:x1].ravel(), minlength=n)
    for k in np.nonzero(dedans)[0]:
        gx, gy, gl, gh, aire = stats[k]
        # L'objet voisin, que la boîte ne fait qu'effleurer, reste à sa place (r-glisse-33, 02/01/2027 : deux chaussures partaient)
        if dedans[k] < 0.4 * aire:
            continue
        # Une ligne de la grille ou la page voisine va bien plus loin que l'objet
        if k and gl < 1.7 * large and gh < 1.7 * haut:
            pris[noms == k] = 255
    if (pris[y0:y1, x0:x1] > 0).sum() < 0.5 * m[y0:y1, x0:x1].sum() or not pris.any():
        return None
    net, pris = pris, cv2.dilate(pris, np.ones((5, 5), np.uint8))  # effacé un peu large, posé au plus juste
    ys, xs = np.nonzero(pris)
    b = max(0, xs.min() - 2), max(0, ys.min() - 2), min(l, xs.max() + 3), min(h, ys.max() + 3)
    doux = lambda m: cv2.GaussianBlur(m.astype(np.float32) / 255, (0, 0), 0.8)[b[1]:b[3], b[0]:b[2], None]
    return tuple(int(v) for v in b), fond, doux(pris), np.maximum(doux(net), net[b[1]:b[3], b[0]:b[2], None] / 255)


def _couleur(toile):
    """La couleur vive de cette application (bouton, bandeau), sinon un bleu."""
    t = cv2.cvtColor(cv2.resize(toile, (96, 96), interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2HSV).reshape(-1, 3)
    vif = t[(t[:, 1] > 110) & (t[:, 2] > 90)]
    if len(vif) < 90:
        return np.float32([38, 110, 235])
    teinte = np.bincount(vif[:, 0] // 6, minlength=30).argmax()
    return np.median(cv2.cvtColor(vif[vif[:, 0] // 6 == teinte][None], cv2.COLOR_HSV2RGB)[0], 0).astype(np.float32)


class Interface:
    """toile : l'écran de la photo, à plat. touches : [{boite, genre, t, point, fin}] dans la toile ; genre « bouton » ou « element » ;
    fin : l'instant où le doigt se lève. glisses : [{boite, geste, gestes}] : ce qu'un doigt fait glisser (gestes.py)."""

    def __init__(self, toile, touches, glisses=(), fps=16):
        self.debut, self.couleur, self.fps = toile, _couleur(toile), fps
        self.glisses = [self._preparer(x) for x in glisses]
        self.touches = sorted(({**x, "boite": _boite(toile, x["boite"])} for x in touches), key=lambda x: x["t"])

    def _arrondi(self, b, plein):
        x0, y0, x1, y1 = b
        m, S = np.zeros(self.debut.shape[:2], np.uint8), 16
        r = int(0.16 * min(x1 - x0, y1 - y0))
        bord = max(2, round(0.006 * sum(self.debut.shape[:2]) / 2))
        p = np.int32([c for cx, cy, a in ((x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180), (x1 - r, y0 + r, 270)) for c in (
            np.column_stack([cx + r * np.cos(np.radians(np.arange(a, a + 91, 15))), cy + r * np.sin(np.radians(np.arange(a, a + 91, 15)))]) * S).round()])
        cv2.fillPoly(m, [p], 255, cv2.LINE_AA, 4) if plein else cv2.polylines(m, [p], True, 255, bord, cv2.LINE_AA, 4)
        return m.astype(np.float32)[..., None] / 255

    def _preparer(self, x):
        h, l = self.debut.shape[:2]
        x0, y0, x1, y1 = (int(round(v)) for v in x["boite"])
        x = {**x, "boite": (max(0, x0), max(0, y0), min(l, x1), min(h, y1))}
        if x["geste"] == "drag":  # l'objet quitte sa place : le fond de la page y est refait
            x0, y0, x1, y1 = b = _boite(self.debut, x["boite"])
            objet = _entier(self.debut, b)  # la boîte de l'IA coupe parfois un talon ou une ombre : ce morceau restait sur la page
            if objet is not None:
                (x0, y0, x1, y1), fond, efface, forme = objet
                x["boite"], x["sans"] = (x0, y0, x1, y1), self.debut.copy()
                x["sans"][y0:y1, x0:x1] = (self.debut[y0:y1, x0:x1] * (1 - efface) + fond * efface).round()
                x["forme"] = forme
                return x
            autour = np.concatenate([self.debut[y0, x0:x1], self.debut[y1 - 1, x0:x1], self.debut[y0:y1, x0], self.debut[y0:y1, x1 - 1]]).astype(np.float32)
            fond, x["boite"] = np.median(autour, 0), b
            m = np.zeros((h, l), np.uint8)
            m[y0:y1, x0:x1] = 255
            if np.abs(autour - fond).max(1).mean() < 10:
                x["sans"] = self.debut.copy()
                x["sans"][y0:y1, x0:x1] = fond
                x["forme"] = np.clip((np.abs(self.debut[y0:y1, x0:x1] - fond).max(2, keepdims=True) - 8) / 24, 0, 1)
            else:
                x["sans"], x["forme"] = cv2.inpaint(self.debut, m, 5, cv2.INPAINT_TELEA), np.ones((y1 - y0, x1 - x0, 1), np.float32)
        return x

    def _glisser(self, image, x, t):
        """La page, ou l'objet, là où le doigt l'a mené à l'instant t. Une page entière sur la photo n'a pas de suite connue : elle suit
        le doigt en résistant, puis revient à sa place quand il se lève, comme sur un vrai téléphone. Rien n'est inventé."""
        x0, y0, x1, y1 = x["boite"]
        u, d = min(self.debut.shape[:2]), np.zeros(2)
        for g in x["gestes"][:1] if x["geste"] == "drag" else x["gestes"]:
            k = t * self.fps - g["debut"]
            if k < 0:
                break
            p = g["trajet"] - g["trajet"][0]
            i = min(len(p) - 1, int(k))
            ici = p[i] + (p[min(len(p) - 1, i + 1)] - p[i]) * (k - int(k) if i < len(p) - 1 else 0)
            if x["geste"] == "drag":
                d = ici * u  # un seul geste : l'objet reste où le doigt l'a laissé
                if x.get("vers"):  # lâché près de l'endroit voulu, il s'y pose : il rejoint sa place à mesure que le doigt avance
                    but = np.float64([x["vers"][0] + x["vers"][2] - x0 - x1, x["vers"][1] + x["vers"][3] - y0 - y1]) / 2
                    if np.linalg.norm(but - p[-1] * u) < 0.4 * u:
                        d = d + (but - p[-1] * u) * min(1.0, max(0.0, k) / max(1, len(p) - 1)) ** 2
            else:
                axe = int(np.argmax(np.abs(p[-1])))
                place = (y1 - y0) if axe else (x1 - x0)
                d = np.zeros(2)
                d[axe] = np.sign(ici[axe]) * (1 - 1 / (abs(ici[axe]) * u * 0.55 / place + 1)) * place
                leve = (k - (len(p) - 1)) / self.fps
                if leve > 0:
                    d = d * np.exp(-leve / 0.11) * (1 + leve / 0.11)
        if np.abs(d).max() < 0.05:
            return image
        M = np.float64([[1, 0, d[0]], [0, 1, d[1]]])
        if x["geste"] != "drag":
            ici = image[y0:y1, x0:x1]
            axe = int(np.argmax(np.abs(d)))
            bord = (ici[-1] if d[1] < 0 else ici[0]) if axe else (ici[:, -1] if d[0] < 0 else ici[:, 0])
            out = image.copy()
            out[y0:y1, x0:x1] = cv2.warpAffine(ici, M, (x1 - x0, y1 - y0), borderValue=tuple(float(v) for v in np.median(bord, 0)))
            return out
        h, l = image.shape[:2]
        d = np.clip(d, [-x0, -y0], [l - x1, h - y1])
        M = np.float64([[1, 0, x0 + d[0]], [0, 1, y0 + d[1]]])
        objet = cv2.warpAffine(self.debut[y0:y1, x0:x1], M, (l, h), borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
        m = cv2.warpAffine(x["forme"].astype(np.float32), M, (l, h))[..., None]
        return (x["sans"] * (1 - m) + objet * m).round().astype(np.uint8)

    def image(self, t):
        """L'écran à l'instant t."""
        image = self.debut
        for x in self.glisses:
            image = self._glisser(image, x, t)
        for x in self.touches:
            k = t - x["t"]
            if k < 0:
                break
            x0, y0, x1, y1 = x["boite"]
            f = image.astype(np.float32)
            leve = min(max(0.0, x.get("fin", x["t"]) - x["t"]), 0.45)  # l'appui dure tant que le doigt est posé ; l'écran répond quand il se lève
            doux = min(1.0, max(0.0, k - leve) / APPUI_S)
            if x["genre"] == "element":  # choisi : entouré et coché, et cela reste
                m = self._arrondi(x["boite"], False) * doux
                f = f * (1 - m) + self.couleur * m
                r = max(5, int(0.13 * min(x1 - x0, y1 - y0) + 0.008 * self.debut.shape[1]))
                c, rond = (x1 - r // 2, y0 + r // 2), np.zeros(f.shape[:2], np.uint8)
                c = (min(c[0], f.shape[1] - r - 2), max(c[1], r + 2))
                cv2.circle(rond, c, r, 255, -1, cv2.LINE_AA)
                m = (rond.astype(np.float32) / 255 * doux)[..., None]
                f = f * (1 - m) + self.couleur * m
                coche = np.zeros(f.shape[:2], np.uint8)
                cv2.polylines(coche, [np.int32([[c[0] - 0.45 * r, c[1]], [c[0] - 0.1 * r, c[1] + 0.35 * r], [c[0] + 0.5 * r, c[1] - 0.35 * r]])], False, 255, max(1, round(0.2 * r)), cv2.LINE_AA)
                m = (coche.astype(np.float32) / 255 * doux)[..., None]
                f = f * (1 - m) + 255 * m
            # Le bouton s'enfonce puis remonte, et reste un peu plus foncé : il a été utilisé
            fond = (0.30 * (min(1.0, (k + APPUI_S) / (2 * APPUI_S)) if k < APPUI_S + leve else max(0.0, 1 - (k - leve - APPUI_S) / (2 * APPUI_S))) + (0.14 * doux if x["genre"] == "bouton" else 0))
            if fond > 0.005:
                m = self._arrondi(x["boite"], True) * fond
                if x["genre"] == "bouton":  # le bouton seul, pas le fond de la page autour de lui
                    ici = self.debut[y0:y1, x0:x1].astype(np.float32)
                    autour = np.median(np.concatenate([ici[0], ici[-1], ici[:, 0], ici[:, -1]]), 0)
                    m[y0:y1, x0:x1] *= np.clip((np.abs(ici - autour).max(2, keepdims=True) - 14) / 40, 0, 1)
                f = f * (1 - m)
            if k < ONDE_S:
                r = 0.10 * self.debut.shape[1] * (0.35 + 0.65 * (k / ONDE_S) ** 0.5)
                rond = np.zeros(f.shape[:2], np.uint8)
                cv2.circle(rond, tuple(int(v * 16) for v in x["point"]), int(r * 16), 255, -1, cv2.LINE_AA, 4)
                m = (cv2.GaussianBlur(rond, (0, 0), 1.5).astype(np.float32) / 255 * 0.38 * (1 - k / ONDE_S))[..., None]
                f = f * (1 - m) + 120 * m
            image = f.clip(0, 255).round().astype(np.uint8)
        return image


def cadrer(ecran, source, taille):
    """Coins et éléments lus sur la photo (0 à 1), ramenés au cadre de la vidéo : la photo y est agrandie et coupée au milieu."""
    (sl, sh), (l, h) = source, taille
    e = max(l / sl, h / sh)
    x = lambda v: (v * sl * e - (sl * e - l) / 2) / l
    y = lambda v: (v * sh * e - (sh * e - h) / 2) / h
    boite = lambda b: [x(b[0]), y(b[1]), x(b[2]), y(b[3])]
    return {**ecran, "coins": [[x(a), y(b)] for a, b in ecran["coins"]], "touches": [{**t, **{c: boite(t[c]) for c in ("boite", "vers") if t.get(c)}} for t in ecran["touches"]]}


def doigts_tendus(images):
    """Les doigts, d'après leurs articulations : sur une icône orange, leur couleur ne suffit pas à les voir. Un masque 0 à 1 par image."""
    import devant

    masques = []
    for image in images:
        m = np.zeros(image.shape[:2], np.uint8)
        for pts, conf in devant.gens(image):
            for p in (91, 112):
                paume = np.linalg.norm(pts[p + 9] - pts[p])
                if min(conf[p], conf[p + 9]) < 0.4 or paume < 8:
                    continue
                for k in range(p + 5, p + 21, 4):  # du bas du doigt à son bout
                    if conf[k: k + 4].min() < 0.4:
                        continue
                    o = pts[k: k + 4]
                    o = np.vstack([o, o[3] + 0.5 * (o[3] - o[2])])
                    cv2.polylines(m, [o.round().astype(np.int32)], False, 255, max(2, round(0.2 * paume)), cv2.LINE_AA)
        masques.append(cv2.GaussianBlur(m.astype(np.float32) / 255, (0, 0), 1.0))
    return masques


def a_la_souris(x, u, fps, debut):
    """Le geste d'une souris qui tire un objet à sa place, ou qui fait défiler une page : x, l'élément (boîte et arrivée en pixels) ;
    u : le petit côté de l'écran ; debut : image où il commence. « souris » : le chemin de la flèche pour ecran.Souris."""
    b = np.float64(x["boite"])
    de = (b[:2] + b[2:]) / 2
    sens = np.float64({"up": (0, -1), "down": (0, 1), "left": (-1, 0), "right": (1, 0)}.get(x.get("sens"), (0, -1)))
    vers = (np.float64(x["vers"][:2]) + x["vers"][2:]) / 2 if x.get("vers") else de + 0.45 * u * sens
    n, debut = max(4, round(0.9 * fps)), int(debut)
    k = np.linspace(0, 1, n)
    trajet = (de + (vers - de) * (k * k * (3 - 2 * k))[:, None]) / u
    tire = x["geste"] == "drag"  # la molette fait défiler : la flèche ne bouge pas
    return {"genre": "glisse", "debut": debut, "fin": debut + n - 1, "trajet": trajet, "souris": (debut / fps, (n - 1) / fps, de, vers if tire else de)}


def distance(p, b, l):
    """Du point le plus proche de p (pixels, nan sans doigt) à la boîte b, en largeurs d'écran ; 0 dedans."""
    p = p[~np.isnan(p[:, 0])]
    c, demi = np.float64([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]), np.float64([b[2] - b[0], b[3] - b[1]]) / 2
    return float(np.linalg.norm(np.maximum(0, np.abs(p - c) - demi), axis=1).min() / l) if len(p) else 9.0


def contacts(p, l, boites, fps):
    """Quand chaque élément est touché : l'instant où le bout du doigt (gestes.bouts, dans la toile de largeur l) en est le plus près,
    dans l'ordre demandé. Rend aussi, pour chacun, si un doigt y est vraiment venu, le point touché et l'instant où il se lève ; None
    s'il ne doit pas répondre. Sans aucun doigt (une souris), ils sont répartis dans le temps qui reste."""
    total, pas = len(p), max(1, round(fps / 8))
    vus = [(i / fps, p[i: i + 1] if not np.isnan(p[i, 0]) else p[:0]) for i in range(0, total, pas)]
    fin, n, quand, avant = total / fps, len(boites), [], 0.0
    for k, b in enumerate(boites):
        c, demi = np.float64([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]), np.float64([b[2] - b[0], b[3] - b[1]]) / 2
        reste = fin - 0.5 - 0.6 * (n - 1 - k)  # les suivants ont encore leur temps
        notes = []
        for i, (t, p) in enumerate(vus):
            if t < avant + (0.5 if k else 0.2) or t > fin - 0.3 or not len(p):
                continue
            d = np.linalg.norm(np.maximum(0, np.abs(p - c) - demi), axis=1) / l
            j = int(d.argmin())
            # Un doigt qui appuie s'arrête ; celui qui passe au-dessus ne touche pas
            vite = [np.linalg.norm(vus[v][1] - p[j], axis=1).min() / l for v in (i - 1, i + 1) if 0 <= v < len(vus) and len(vus[v][1])]
            notes.append((float(d[j]) + 0.6 * max(vite, default=0.1), t, p[j], float(d[j])))
        tot = [x for x in notes if x[1] <= reste]
        if tot and min(x[3] for x in tot) < 0.06:
            notes = tot
        mieux = min(notes, default=None, key=lambda x: x[0])
        # Le doigt reste souvent posé : la première fois compte, dès qu'il est aussi près
        bon = next((x for x in notes if x[0] <= mieux[0] + 0.1 and x[3] <= mieux[3] + 0.03), None)
        if bon and bon[3] < CONTACT:
            # Le doigt se lève quand il quitte l'endroit touché
            leve = next((t for t, p in vus if t > bon[1] and (not len(p) or np.linalg.norm(p - bon[2], axis=1).min() > 0.09 * l)), fin)
            quand.append((bon[1], True, np.clip(bon[2], [b[0], b[1]], [b[2], b[3]]), leve))
        else:
            quand.append((avant + max(0.6, (fin - avant) / (n - k + 1)), False, c, 0.0))
        avant = quand[-1][0]
    # Un doigt touche l'écran dans la vidéo : ce qu'il n'atteint pas ne bouge pas tout seul
    return [x if x[1] or not any(y[1] for y in quand) else None for x in quand]
