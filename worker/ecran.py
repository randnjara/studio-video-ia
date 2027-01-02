"""« Jeu sur l'écran » du menu « Animation & Voix » : l'écran (ou le plateau) d'une vidéo finie montre un vrai jeu.

Wan ne connaît la règle d'aucun jeu : ses pièces changent et disparaissent. Ici rien n'est inventé. Soit la vidéo du vrai jeu
(échecs, fanorona, cartes, dés…) est posée sur l'écran, soit les pièces choisies par la personne glissent sur l'image du début.
Quatre coins donnent la place dans la première image ; elle suit la caméra, et ce qui est devant (visage, cheveux, main) reste
devant. Le reste de l'image et le son ne changent pas. Calcul au processeur, sans modèle à charger."""

import os
import subprocess
import tempfile
import warnings
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

LOT = 120  # images gardées en mémoire à la fois
GLISSE_S = 0.55  # durée du déplacement d'une pièce


def _ffmpeg():
    from imageio_ffmpeg import get_ffmpeg_exe

    return get_ffmpeg_exe()


def _taille_cadence(chemin):
    v = cv2.VideoCapture(chemin)
    l, h, f = int(v.get(cv2.CAP_PROP_FRAME_WIDTH)), int(v.get(cv2.CAP_PROP_FRAME_HEIGHT)), v.get(cv2.CAP_PROP_FPS)
    v.release()
    if not l or not h or not f:
        raise RuntimeError("La vidéo ne peut pas être lue.")
    return l, h, f


def images_de(chemin, l, h, *filtres, avant=()):
    """Images RGB d'une vidéo, une par une."""
    p = subprocess.Popen([_ffmpeg(), "-v", "error", *avant, "-i", chemin, "-map", "0:v:0", *(("-vf", ",".join(filtres)) if filtres else ()), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
    try:
        while len(b := p.stdout.read(l * h * 3)) == l * h * 3:
            yield np.frombuffer(b, np.uint8).reshape(h, l, 3)
    finally:
        p.stdout.close()
        p.kill()
        p.wait()


def derniere_image(chemin):
    l, h, _ = _taille_cadence(chemin)
    image = None
    for image in images_de(chemin, l, h):
        pass
    return image.copy()


# ------------------------------------------------------------ la place de l'écran, image par image


def _pareils(ref, w, zone, n=8):
    """Part des carreaux de la zone restés les mêmes : un doigt ou une page qui défile n'en change que quelques-uns."""
    x, y, l, h = cv2.boundingRect(zone.astype(np.uint8))
    memes = []
    for xs in np.array_split(np.arange(x, x + l), n):
        for ys in np.array_split(np.arange(y, y + h), n):
            c = np.s_[ys[0]: ys[-1] + 1, xs[0]: xs[-1] + 1]
            z = zone[c]
            a, b = ref[c][z].astype(np.float32), w[c][z].astype(np.float32)
            if len(a) > 30 and a.std() > 6:  # un carreau uni ne dit rien
                memes.append(b.std() > 1 and np.corrcoef(a, b)[0, 1] > 0.8)
    return float(np.mean(memes)) if memes else 0.0


def suivre(images, coins, cache, dedans=False):
    """Les quatre coins dans chaque image (n, 4, 2), et si l'écran y est (n). coins : dans la première image ; cache : ce qui
    bouge devant (personne), à ne pas suivre. dedans : suit l'écran et son bord, sans tenir compte de cache (un
    téléphone tenu en main est souvent pris dans la silhouette de la personne)."""
    ref, points, avant, lus, vus, zone = None, None, None, [], [], None
    for image in images:
        g = cv2.cvtColor(image, cv2.COLOR_RGB2GRAY)
        if ref is None:
            ref = g
            c = coins.mean(0)
            autour = np.zeros(g.shape, np.uint8)
            cv2.fillConvexPoly(autour, (c + (coins - c) * 1.3).round().astype(np.int32), 255)
            autour[cache > 0.3] = 0
            bord = autour.copy()
            cv2.fillConvexPoly(bord, (c + (coins - c) * 0.97).round().astype(np.int32), 0)  # le contenu de l'écran peut changer
            points = cv2.goodFeaturesToTrack(g, 300, 0.01, 7, mask=bord)
            if points is None or len(points) < 40:
                points = cv2.goodFeaturesToTrack(g, 400, 0.01, 7, mask=autour)
            if dedans:
                bord = np.zeros(g.shape, np.uint8)
                cv2.fillConvexPoly(bord, (c + (coins - c) * 1.12).round().astype(np.int32), 255)
                points = cv2.goodFeaturesToTrack(g, 400, 0.01, 4, mask=bord)
            zone, avant = bord > 0, points
            lus.append(coins)
            vus.append(True)
            continue
        q, vu = lus[-1], False
        if points is not None and len(points) >= 8:
            suite, ok, _ = cv2.calcOpticalFlowPyrLK(ref, g, points, avant.copy(), winSize=(25, 25), maxLevel=3, flags=cv2.OPTFLOW_USE_INITIAL_FLOW)
            retour, ok2, _ = cv2.calcOpticalFlowPyrLK(g, ref, suite, points.copy(), winSize=(25, 25), maxLevel=3, flags=cv2.OPTFLOW_USE_INITIAL_FLOW)
            bons = (ok.ravel() == 1) & (ok2.ravel() == 1) & (np.linalg.norm((points - retour).reshape(-1, 2), axis=1) < 1.0)
            if bons.sum() >= 8:
                a, b = points[bons], suite[bons]
                A, dans = cv2.estimateAffinePartial2D(a, b, ransacReprojThreshold=1.5)
                H = None if A is None else np.vstack([A, [0, 0, 1]])
                if H is not None and dans.sum() >= 40:
                    P, d2 = cv2.findHomography(a, b, cv2.RANSAC, 1.5)
                    if P is not None and d2.sum() > 1.15 * dans.sum():  # seulement si la perspective change vraiment
                        H = P
                if H is not None and dans.sum() >= 8:
                    e = cv2.perspectiveTransform(coins.reshape(-1, 1, 2).astype(np.float64), H).reshape(4, 2)
                    w = cv2.warpPerspective(g, H, (g.shape[1], g.shape[0]), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
                    x, y = ref[zone].astype(np.float32), w[zone].astype(np.float32)
                    if zone.sum() < 200 or np.corrcoef(x, y)[0, 1] > 0.5 or (dedans and _pareils(ref, w, zone) > 0.25):
                        q, vu, avant = e, True, cv2.perspectiveTransform(points.astype(np.float64), H).astype(np.float32)
        lus.append(q)
        vus.append(vu)
    q = np.array(lus, np.float64)
    n = len(q)
    # Sans tremblement ; une caméra fixe donne une place exactement fixe
    k = np.exp(-np.arange(-6, 7) ** 2 / 18.0)
    lisse = np.array([np.average(q[max(0, i - 6): i + 7], axis=0, weights=k[max(0, 6 - i): 6 + min(7, n - i)]) for i in range(n)])
    d = lisse - coins
    part = np.clip((np.linalg.norm(d, axis=2).max(1) - 0.4) / 0.8, 0, 1)
    vus = np.array(vus)
    # Un trou de quelques images (main qui passe) n'est pas une autre scène
    vus = np.array([vus[max(0, i - 8): i + 9].any() for i in range(n)])
    return coins + d * (part * part * (3 - 2 * part))[:, None, None], vus


# ------------------------------------------------------------ ce qui est devant l'écran


def _dehors(personne, coins):
    """Cette personne sort de l'écran : elle est donc devant lui (un portrait affiché n'en sort pas)."""
    import devant

    pts, conf = personne
    loin = lambda P: np.array([-cv2.pointPolygonTest(coins.astype(np.float32), (float(x), float(y)), True) for x, y in P])
    # Un écran presque aussi grand que l'image ne laisse dépasser que les hanches ou les pieds : deux points du corps suffisent
    corps = pts[:17][conf[:17] > 0.5]
    return (loin(pts[conf > devant.SUR]) > 0).mean() > 0.1 or (len(corps) > 0 and (loin(corps) > 0.02 * np.sqrt(cv2.contourArea(coins.astype(np.float32)))).sum() >= 2)


def _gens(image):
    import devant

    return [g for g in devant.gens(image) if (g[1] > devant.SUR).sum() >= 8]


def personnes_devant(image, coins):
    return [g for g in _gens(image) if _dehors(g, coins)]


_parse = None


def _tete(image, personne):
    """(tête, zone) : le visage, les cheveux et le cou trouvés par ParseNet (déjà dans l'image pour les visages), 0 ou 1, et là où il a
    regardé. Il reconnaît des cheveux noirs sur un écran noir, ce que la couleur seule ne permet pas. None sans visage."""
    global _parse
    import torch

    import devant

    v = devant._visage(*personne)
    if v is None:
        return None
    if _parse is None:
        from facexlib.parsing.parsenet import ParseNet

        ou = "cuda" if torch.cuda.is_available() else "cpu"
        _parse = ParseNet(in_size=512, out_size=512, parsing_ch=19)
        _parse.load_state_dict(torch.load("/app/modeles/visages/parsing_parsenet.pth", map_location="cpu", weights_only=True))
        _parse = _parse.eval().to(ou)
    t, c = float(np.ptp(v, 0).max()), v.mean(0)
    k = 256 / (1.5 * t)
    M = np.float32([[k, 0, 256 - c[0] * k], [0, k, 243 - c[1] * k]])
    x = cv2.warpAffine(image, M, (512, 512), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    # Deux regards, dont un en miroir et un peu plus serré : une erreur de l'un est rarement celle de l'autre
    serre = np.float32([[-1.15, 0, 256 * 2.15], [0, 1.15, -256 * 0.15]])
    y = cv2.warpAffine(x, serre, (512, 512), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    with torch.no_grad():
        o = _parse(torch.from_numpy(np.stack([x, y]).transpose(0, 3, 1, 2).astype(np.float32) / 127.5 - 1).to(next(_parse.parameters()).device))[0]
        o = o.softmax(1)[:, 1:18].sum(1).cpu().numpy()
    miroir = cv2.warpAffine(o[1], serre, (512, 512), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_CONSTANT, borderValue=-1)
    o = np.where(miroir < 0, o[0], (o[0] + miroir) / 2)
    m = cv2.morphologyEx((o > 0.5).astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    _, parts = cv2.connectedComponents(m)
    m = (parts == np.bincount(parts[150:330, 180:330][parts[150:330, 180:330] > 0], minlength=2).argmax()) & (m > 0)
    retour = lambda im: cv2.warpAffine(im, M, image.shape[1::-1], flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP) > 0.5
    zone = np.zeros((512, 512), np.float32)
    zone[12:-12, 12:-12] = 1
    return retour(m.astype(np.float32)), retour(zone)


def _restes(image, masque, coins, personnes, decor):
    """0 ou 1 : l'ancien écran resté dans le contour, autour de la tête. Des cheveux noirs sur un écran sombre trompent le contour ;
    mais l'écran a des couleurs plates, qui touchent le reste de l'écran, et ses icônes ne bougent pas."""
    import devant

    h, l = masque.shape
    ecran = np.zeros((h, l), np.uint8)
    cv2.fillConvexPoly(ecran, coins.round().astype(np.int32), 1)
    pres, coeur = np.zeros((h, l), np.uint8), np.zeros((h, l), np.uint8)
    for g in personnes:
        v = devant._visage(*g)
        if v is None:
            continue
        t, c = float(np.ptp(v, 0).max()), v.mean(0)
        cv2.circle(pres, tuple(int(x) for x in c), int(2.6 * t), 1, -1)
        haut = c + (c - v[v[:, 1].argmax()]) * 0.9
        coque = cv2.convexHull(np.vstack([v, haut[None]]).astype(np.float32)).round().astype(np.int32)
        cv2.fillConvexPoly(coeur, coque, 1)
        cv2.polylines(coeur, [coque], True, 1, max(3, int(0.08 * t)))
    zone = (ecran > 0) & (coeur == 0)
    pres = pres > 0
    libre = zone & (masque < 0.05)
    tete = pres & zone
    if libre.sum() < 200:
        return np.zeros((h, l), np.float32)
    doux = cv2.GaussianBlur(image, (0, 0), 0.8).astype(np.float32)
    clair = doux.max(2)
    sombre = doux[libre & pres & (clair < 60)]
    pareil = np.zeros((h, l), bool)
    if len(sombre) > 200:
        moyenne = np.median(sombre, 0)
        ecart = max(5.0, 2.5 * float(np.median(np.abs(sombre - moyenne).max(1))))
        pareil = np.abs(doux - moyenne).max(2) < min(ecart, 12.0)
    # Le mince tour du contour, partout ailleurs : c'est l'ancien écran s'il en a la couleur
    k = 2 * round(max(h, l) / 180) + 1
    pareil &= tete | (zone & (cv2.erode((masque > 0.5).astype(np.uint8), np.ones((k, k), np.uint8)) == 0))
    pareil |= np.abs(doux - decor).max(2) < np.where(clair > 45, 16, 5)
    t, sat, _ = cv2.split(cv2.cvtColor(image, cv2.COLOR_RGB2HSV))
    pareil |= tete & (sat > 120) & (clair > 70) & (t > 24) & (t < 172)  # une icône vive n'est ni peau ni cheveux
    ouvert = cv2.morphologyEx(((pareil & zone) | libre).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    ouvert = cv2.morphologyEx(ouvert, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) & zone
    _, parts = cv2.connectedComponents(ouvert)
    dehors = np.unique(parts[libre & (ouvert > 0)])
    return (np.isin(parts, dehors[dehors > 0]) & zone).astype(np.float32)


def _amener(image, de, vers, hors=0.0):
    """L'image telle qu'on la verrait si l'écran passait de « de » à « vers » (la caméra bouge). La même si elle ne bouge pas."""
    if np.abs(de - vers).max() < 0.05:
        return image
    H = cv2.getPerspectiveTransform(de.astype(np.float32), vers.astype(np.float32))
    return cv2.warpPerspective(image, H, image.shape[1::-1], flags=cv2.INTER_LINEAR, borderValue=(hors,) * 3)


def _corps_sur(net, personnes, vues, fixe, sombre):
    """Le contour complété par ce qui est sûr : tête et cheveux reconnus, milieu du tronc et des bras. Au-dessus des épaules, dans la
    zone regardée, il n'y a que la tête et les mains."""
    import devant

    net = net.copy()
    for (pts, conf), vue in zip(personnes, vues):
        vu, v = conf > devant.SUR, devant._visage(pts, conf)
        if vue is None or v is None:
            continue
        t, P = float(np.ptp(v, 0).max()), [tuple(int(x) for x in p) for p in pts]
        bras = np.zeros_like(net)
        for a, b in devant.OS[1:5]:
            if vu[a] and vu[b]:
                cv2.line(bras, P[a], P[b], 1, max(3, int(0.9 * t)))
                cv2.line(net, P[a], P[b], 1, max(1, int(0.2 * t)))
        for m in (91, 112):
            q = pts[m: m + 21][vu[m: m + 21]]
            if len(q) >= 5:
                c = cv2.convexHull(q.astype(np.float32)).round().astype(np.int32)
                cv2.fillConvexPoly(bras, c, 1)
                cv2.polylines(bras, [c], True, 1, max(3, int(0.5 * t)))
        if vu[[5, 6, 11, 12]].all():
            cv2.fillConvexPoly(net, cv2.convexHull(pts[[5, 6, 11, 12]].astype(np.float32)).round().astype(np.int32), 1)
        tete, zone = vue
        haut = zone.copy()
        haut[int(max(0, min(pts[5][1], pts[6][1]) - 0.15 * t)) if vu[[5, 6]].all() else int(v[:, 1].max()):] = False
        net[haut & (bras == 0) & ~tete] = 0
        coeur = devant.tetes(net, [(pts, conf)]) > 0
        k = max(3, int(0.06 * t)) | 1
        reste = cv2.morphologyEx((tete & ~(fixe & ~coeur)).astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
        _, parts = cv2.connectedComponents(reste)
        ici = np.unique(parts[coeur & (reste > 0)])
        net[tete] = 0
        garde = np.isin(parts, ici[ici > 0]).astype(np.uint8)
        # Un creux sombre au bord des cheveux est encore des cheveux
        k = max(3, int(0.45 * t)) | 1
        ferme = cv2.morphologyEx(garde, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))) > 0
        net[(garde > 0) | (ferme & sombre & zone)] = 1
    return net


def _alentour(masque, personnes):
    """La personne et un large tour d'elle (cheveux, doigts, manches), 0 à 1 : là où rien n'oblige à toucher l'image."""
    import devant

    large = (masque > 0.05).astype(np.uint8)
    for pts, conf in personnes:
        vu, v = conf > devant.SUR, devant._visage(pts, conf)
        t = float(np.ptp(v, 0).max()) if v is not None else float(np.ptp(pts[vu], 0).max()) / 7
        P = [tuple(int(x) for x in p) for p in pts]
        if v is not None:
            cv2.circle(large, tuple(int(x) for x in v.mean(0)), int(1.6 * t), 1, -1)
        for a, b in devant.OS:
            if vu[a] and vu[b]:
                cv2.line(large, P[a], P[b], 1, max(3, int(1.2 * t)))
        for m in (91, 112):
            q = pts[m: m + 21][vu[m: m + 21]]
            if len(q) >= 5:
                c = cv2.convexHull(q.astype(np.float32)).round().astype(np.int32)
                cv2.fillConvexPoly(large, c, 1)
                cv2.polylines(large, [c], True, 1, max(3, int(0.7 * t)))
    k = max(9, masque.shape[1] // 50) | 1
    large = cv2.dilate(large, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    return cv2.GaussianBlur(large.astype(np.float32), (0, 0), k / 5)


def _polygone(coins, taille, large=1.0):
    m, c = np.zeros(taille, np.uint8), coins.mean(0)
    cv2.fillConvexPoly(m, (c + (coins - c) * large).round().astype(np.int32), 1)
    return m > 0


def tenu_en_main(personnes, cache, coins):
    """La silhouette a pris l'écran lui-même : un téléphone dans la main. Un visage devant un grand écran n'est pas ce cas."""
    import devant

    if not personnes or cache[_polygone(coins, cache.shape)].mean() < 0.4:
        return False
    visages = [v for g in personnes if (v := devant._visage(*g)) is not None]
    return not any(cv2.pointPolygonTest(coins.astype(np.float32), (float(x), float(y)), False) >= 0 for v in visages for x, y in v)


def _teinte(image, cache, coins):
    """La couleur (Cr, Cb) des mains de cette personne et son étendue, lues juste autour du téléphone. None sans peau visible."""
    ycc = cv2.cvtColor(image, cv2.COLOR_RGB2YCrCb).astype(np.float32)
    ici = _polygone(coins, cache.shape, 2.0) & ~_polygone(coins, cache.shape, 1.2) & (cache > 0.5)
    y, cr, cb = (ycc[..., k][ici] for k in range(3))
    peau = (y > 40) & (cr > 136) & (cr < 185) & (cb > 78) & (cb < 128) & (cr - cb > 14)
    if peau.sum() < 200:
        return None
    p = np.stack([cr[peau], cb[peau]], 1)
    m = np.median(p, 0)
    return m, float(np.clip(3 * np.median(np.linalg.norm(p - m, axis=1)), 9, 15))


def doigts(images, coins, teinte, premiere, coins0, autre=False, vif=False):
    """Pour chaque image, ce qui passe devant un écran tenu en main : la peau, si elle vient du dehors de l'écran. 0 à 1.
    autre : l'écran montrera tout autre chose que la photo, aucun reste de l'ancienne page ne doit border les doigts."""
    m, ecart = teinte

    def un(i):
        image, q = images[i], coins[i]
        l = min(np.linalg.norm(q[0] - q[1]), np.linalg.norm(q[0] - q[3]))
        k = max(3, round(l / 30)) | 1
        ycc = cv2.cvtColor(cv2.GaussianBlur(image, (0, 0), 1.0), cv2.COLOR_RGB2YCrCb).astype(np.float32)
        zone, dedans = _polygone(q, image.shape[:2], 1.25), _polygone(q, image.shape[:2])
        loin = np.hypot(ycc[..., 1] - m[0], ycc[..., 2] - m[1])
        peau = zone & (loin < ecart) & (ycc[..., 0] > 40)
        # Ombre, flou du geste, reflet de l'écran : moins sûr, donc seulement là où l'écran a changé et contre la peau sûre
        neuf = np.abs(cv2.GaussianBlur(image, (0, 0), 1.0).astype(np.float32) - _amener(premiere.astype(np.float32), coins0, q)).max(2) > 28
        peut = peau | (zone & neuf & (loin < 2.4 * ecart) & (ycc[..., 1] > ycc[..., 2] + 6) & (ycc[..., 0] > 30))
        _, bouts = cv2.connectedComponents(peut.astype(np.uint8))
        surs = np.bincount(bouts[peau], minlength=bouts.max() + 1)
        surs[0] = 0
        peau = (surs[bouts] > 30).astype(np.uint8)
        peau = cv2.morphologyEx(peau, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        peau = cv2.morphologyEx(peau, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
        _, parts, taille, _ = cv2.connectedComponentsWithStats(peau)
        # Un avatar ou un bouton de la même couleur reste dans l'écran : la main, elle, vient du dehors
        dehors = np.bincount(parts[zone & ~dedans], minlength=len(taille))
        main = np.isin(parts, [n for n in range(1, len(taille)) if dehors[n] > 0.1 * l and taille[n, 4] > 0.02 * l * l]).astype(np.uint8)
        contours, _ = cv2.findContours(main, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        petits = [c for c in contours if cv2.contourArea(c) < 0.5 * l * l]
        cv2.drawContours(main, petits, -1, 1, -1)  # l'ongle, un reflet
        main = cv2.dilate(main, np.ones((3, 3), np.uint8))
        if autre:
            bord = (main > 0) & (cv2.erode(main, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))) == 0)
            # Ni une peau, même à l'ombre ou en pleine lumière : vert, bleu, gris, ou bien plus rouge qu'elle
            main[bord & ((ycc[..., 1] < ycc[..., 2] + 5) | ((loin > 1.3 * ecart) & (ycc[..., 1] > m[0] + 0.8 * ecart)))] = 0
            main[ycc[..., 1] < 120] = 0  # un vert ou un bleu franc, même entre les doigts
            main = cv2.morphologyEx(main, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
            _, parts, taille, _ = cv2.connectedComponentsWithStats(main)
            main = np.isin(parts, [n for n in range(1, len(taille)) if taille[n, 4] > 0.02 * l * l]).astype(np.uint8)
        rouge = cv2.dilate(((loin > 1.3 * ecart) & (ycc[..., 1] > m[0] + 0.8 * ecart)).astype(np.uint8), np.ones((5, 5), np.uint8))
        franche = cv2.morphologyEx(main & (1 - rouge), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        return cv2.GaussianBlur(main.astype(np.float32), (0, 0), 1.0), cv2.GaussianBlur(franche.astype(np.float32), (0, 0), 1.0)

    with ThreadPoolExecutor(6) as p:
        s, franches = zip(*p.map(un, range(len(images))))
    # vif : un geste rapide n'est au même endroit que sur une image, la médiane l'effacerait ; la main y échappe, pas un objet rouge de la page
    brut = [np.maximum(franches[i], np.median(s[max(0, i - 1): i + 2], axis=0)).astype(np.float32) for i in range(len(s))]
    s = [np.median(s[i - 1: i + 2], axis=0).astype(np.float32) if 0 < i < len(s) - 1 else s[i] for i in range(len(s))]
    return (brut, brut) if vif else (s, s)


def devant_ecran(images, coins, premiere, cache0, coins0):
    """Pour chaque image, deux masques 0 à 1 : ce qui est devant l'écran, et le même avec un large tour (voir _alentour).
    coins : la place de l'écran dans chaque image, coins0 : dans la première."""
    import devant
    import fidele

    n = len(images)
    lus = {i: _gens(images[i]) for i in sorted({*range(0, n, devant.PAS), n - 1})}
    # Devant l'écran une fois, devant tout le temps : une personne ne disparaît pas quand elle tient entière dans l'écran
    sortis = [g for i in lus for g in lus[i] if _dehors(g, coins[i])]
    grand = lambda g: np.ptp(g[0][g[1] > devant.SUR], 0).max()
    lus = {i: [g for g in lus[i] if any(np.linalg.norm(np.median(g[0] - s[0], 0)) < 0.4 * grand(s) and 0.5 < grand(g) / grand(s) < 2 for s in sortis)] for i in lus}
    points = devant._suivre(lus, n)
    if not any(points):
        return ([np.zeros(images[0].shape[:2], np.float32)] * n,) * 2

    with ThreadPoolExecutor(6) as p:
        brut = list(p.map(lambda i: devant.silhouette(images[i], points[i], cote=560, marge=3) if points[i] else np.zeros(images[i].shape[:2], np.float32), range(n)))
        # Ce que l'écran montre quand la personne n'est pas devant : quelques images suffisent
        choix = np.linspace(0, n - 1, min(n, 15)).astype(int)
        pile = np.stack([_amener(images[i].astype(np.float32), coins[i], coins0, -999.0) for i in choix])
        pile[np.stack([_amener(brut[i], coins[i], coins0, 1.0) for i in choix]) > 0.05] = np.nan
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")  # toujours caché : pas de valeur
            decor = np.nan_to_num(np.nanmedian(pile, 0), nan=-999)
        del pile

        vues = [[_tete(images[i], g) for g in points[i]] for i in range(n)]

        def un(i):
            if not points[i]:
                return brut[i]
            m = brut[i]
            reste = _restes(images[i], m, coins[i], points[i], _amener(decor, coins0, coins[i], -999.0))
            # Les lettres de l'ancien écran, juste à côté de la personne, ne sont pas elle
            lettres = fidele._ecriture(_amener(premiere.astype(np.float32), coins0, coins[i]), images[i], max(images[i].shape[:2]) / 1080)
            reste = np.maximum(reste, (lettres * (1 - _amener(cache0, coins0, coins[i], 1.0)) * (1 - devant.tetes(images[i], points[i])) > 0.5).astype(np.float32))
            plein = (m > 0.5).astype(np.uint8)
            fixe = np.abs(images[i] - _amener(decor, coins0, coins[i], -999.0)).max(2) < 20  # le même que sans la personne
            fixe &= images[i].max(2) > 60
            net = (plein & (reste < 0.5)).astype(np.uint8)
            net = cv2.morphologyEx(net, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
            # Un creux au milieu des cheveux n'est pas l'écran : seul ce qui est vraiment dehors s'en va
            for g in points[i]:
                v = devant._visage(*g)
                if v is not None:
                    t, c = float(np.ptp(v, 0).max()), v.mean(0)
                    k = max(3, int(0.5 * t)) | 1
                    tete = np.zeros_like(net)
                    cv2.circle(tete, tuple(int(x) for x in c), int(2.6 * t), 1, -1)
                    ferme = cv2.morphologyEx(net, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
                    net |= ferme & tete & plein & (cv2.blur(images[i], (3, 3)).max(2) < 60).astype(np.uint8)
            net = _corps_sur(net, points[i], vues[i], fixe, cv2.blur(images[i], (3, 3)).max(2) < 60)
            contours, _ = cv2.findContours(net, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
            bouche = np.zeros_like(net)
            cv2.drawContours(bouche, contours, -1, 1, -1)
            net |= bouche & plein  # un trou fermé, au milieu de la personne
            nb, parts, taille, _ = cv2.connectedComponentsWithStats(net)
            net = np.isin(parts, [k for k in range(1, nb) if taille[k, 4] > 0.15 * taille[1:, 4].max()])
            return cv2.GaussianBlur(net.astype(np.float32), (0, 0), 1.0)

        m = list(p.map(un, range(n)))
        large = list(p.map(lambda i: _alentour(brut[i], points[i]) if points[i] else brut[i], range(n)))
    # Bord calme : la médiane de trois images voisines
    return ([np.median(m[max(0, i - 1): i + 2], axis=0).astype(np.float32) if 0 < i < n - 1 else m[i] for i in range(n)],
            [np.max(large[max(0, i - 2): i + 3], axis=0) for i in range(n)])


# ------------------------------------------------------------ les pièces qui glissent


def _anneau(n):
    a = np.ones((n, n), np.uint8)
    b = max(2, round(n * 0.1))
    a[b:-b, b:-b] = 0
    return a


def _case(toile, x, y, n):
    """Le carré n x n centré sur (x, y), ramené dans la toile, et son coin."""
    h, l = toile.shape[:2]
    x0, y0 = int(np.clip(round(x - n / 2), 0, l - n)), int(np.clip(round(y - n / 2), 0, h - n))
    return toile[y0: y0 + n, x0: x0 + n], x0, y0


def centrer(toile, p, n, sur=0.8):
    """Le milieu de la case autour d'un clic approximatif : là où le tour du carré est le plus uni, sans bout de pièce."""
    flou = cv2.GaussianBlur(toile, (0, 0), max(0.8, n / 60)).astype(np.float32)
    b, pas, tour = max(2, round(n * 0.09)), max(1, n // 32), _anneau(n)
    tour[:b // 2] = tour[-(b // 2):] = 0  # la ligne entre deux cases ne compte pas
    tour[:, :b // 2] = tour[:, -(b // 2):] = 0
    essais = []
    for dy in range(-(n // 4), n // 4 + 1, pas):
        for dx in range(-(n // 4), n // 4 + 1, pas):
            c, x0, y0 = _case(flou, p[0] + dx, p[1] + dy, n)
            essais.append((float(c[tour > 0].std(0).mean()) + 4 * np.hypot(dx, dy) / n, x0 + n / 2, y0 + n / 2))
    v, x, y = min(essais)
    ici = float(_case(flou, *p, n)[0][tour > 0].std(0).mean())
    return np.float64([x, y]) if v < sur * ici else None


def case_vide(toile, x, y, n):
    """Ce qu'on verrait ici sans la pièce : une autre case vide du plateau, de même contour. Sur un croisement
    de lignes (second résultat : vrai), les lignes sont continuées."""
    ici, x0, y0 = _case(toile, x, y, n)
    if (croix := _croisement(ici)) is not None:
        return croix, True
    anneau = _anneau(n)
    e = max(1, n // 24)  # recherche en petit, puis place exacte
    p = lambda im: cv2.resize(im, None, fx=1 / e, fy=1 / e, interpolation=cv2.INTER_AREA) if e > 1 else im
    petite, modele = p(toile), p(ici)
    d = cv2.matchTemplate(petite.astype(np.float32), modele.astype(np.float32), cv2.TM_SQDIFF, mask=np.repeat(_anneau(modele.shape[0])[..., None], 3, 2).astype(np.float32))
    d = np.sqrt(np.maximum(d, 0) / (3 * _anneau(modele.shape[0]).sum()))
    r = max(1, modele.shape[0] // 2)
    cv2.rectangle(d, (x0 // e - r, y0 // e - r), (x0 // e + r, y0 // e + r), 1e6, -1)
    choix = []
    for _ in range(40):
        v, _, (a, b), _ = cv2.minMaxLoc(d)
        if v > 40:
            break
        c = petite[b: b + modele.shape[0], a: a + modele.shape[1]].astype(np.float32)
        choix.append((float(cv2.cvtColor(c.astype(np.uint8), cv2.COLOR_RGB2GRAY).std()), a, b, v))
        cv2.rectangle(d, (a - r, b - r), (a + r, b + r), 1e6, -1)
    if choix:
        # Même tour de case d'abord ; parmi elles, celle où il n'y a rien
        _, a, b, _ = min(c for c in choix if c[3] <= min(x[3] for x in choix) + 8)
        mieux = None
        for yy in range(max(0, b * e - e - 1), min(toile.shape[0] - n, b * e + e + 1) + 1):
            for xx in range(max(0, a * e - e - 1), min(toile.shape[1] - n, a * e + e + 1) + 1):
                c = toile[yy: yy + n, xx: xx + n]
                v = np.abs(c.astype(np.int16) - ici)[anneau > 0].mean()
                if mieux is None or v < mieux[0]:
                    mieux = (v, c)
        if mieux and mieux[0] < 30:
            return mieux[1].copy(), False
    m = np.zeros((n, n), np.uint8)
    cv2.circle(m, (n // 2, n // 2), round(n * 0.42), 1, -1)
    return cv2.inpaint(ici.copy(), m, 5, cv2.INPAINT_TELEA), False


def _croisement(ici):
    """Pièce posée sur un croisement de lignes (fanorona, marelle…) : le fond, et les lignes qui sortent de la pièce menées jusqu'au
    milieu. None : ce n'est pas un croisement."""
    n = ici.shape[0]
    f = cv2.GaussianBlur(ici, (0, 0), max(0.6, n / 160)).astype(np.float32)
    tour = f[_anneau(n) > 0]
    fond = np.median(tour, 0)
    if (np.abs(tour - fond).max(1) < 30).mean() < 0.55:  # bord de case, dessin : pas un fond uni
        return None
    c, traits = (n - 1) / 2, []
    large = np.arange(-0.14 * n, 0.14 * n + 0.5, 0.5)
    for k in range(8):
        d = np.float64([np.cos(k * np.pi / 4), np.sin(k * np.pi / 4)])
        cote, bout = np.float64([-d[1], d[0]]), (0.485 * n) / max(abs(d))
        vus = []
        for loin in np.linspace(0.9, 1.0, 5) * bout:
            p = c + d * loin + large[:, None] * cote
            v = cv2.remap(f, p[:, 0].astype(np.float32)[None], p[:, 1].astype(np.float32)[None], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)[0]
            e = np.abs(v - fond).max(1)
            plein = e > max(35.0, 0.5 * e.max())
            if not plein.any() or np.ptp(large[plein]) > 0.13 * n:  # rien, ou trop large pour une ligne
                continue
            vus.append((large[plein].mean(), max(1.0, np.ptp(large[plein]) + 0.5), v[e.argmax()]))
        if len(vus) >= 4:
            traits.append((d, bout, *(np.median(np.array([x[j] for x in vus]), 0) for j in range(3))))
    if sum(min(abs(d)) < 0.1 for d, *_ in traits) < 2:  # au moins deux lignes droites ; les coins d'une case n'en sont pas
        return None
    # Le croisement : le point le plus proche de toutes les lignes
    A, b = np.zeros((2, 2)), np.zeros(2)
    for d, bout, ecart, _, _ in traits:
        cote = np.float64([-d[1], d[0]])
        P = np.outer(cote, cote)
        A, b = A + P, b + P @ (c + d * bout + cote * ecart)
    centre = np.linalg.solve(A, b) if np.linalg.cond(A) < 50 else np.float64([c, c])
    if np.abs(centre - c).max() > 0.2 * n:
        return None
    vide = np.repeat(np.repeat(fond[None, None], n, 0), n, 1).astype(np.float32)
    vide += cv2.resize(np.random.default_rng(1).normal(0, 1, (n, n, 1)).astype(np.float32), (n, n))[..., None] * float(np.median(np.abs(tour - fond)))
    for d, bout, ecart, epais, couleur in traits:
        m = np.zeros((n, n), np.uint8)
        fin = c + d * bout * 1.1 + np.float64([-d[1], d[0]]) * ecart
        cv2.line(m, tuple(int(round(v * 16)) for v in centre), tuple(int(round(v * 16)) for v in fin), 255, max(1, int(round(epais - 0.8))), cv2.LINE_AA, 4)
        a = (m / 255.0)[..., None]
        vide = vide * (1 - a) + couleur * a
    return vide.clip(0, 255).round().astype(np.uint8)


def decouper_piece(ici, vide, e):
    """Opacité de la pièce : ce qui diffère de la case vide, trous remplis, au milieu de la case. None : il n'y en a pas."""
    n = ici.shape[0]
    d = (np.abs(cv2.GaussianBlur(ici, (0, 0), 0.6 * e).astype(np.int16) - cv2.GaussianBlur(vide, (0, 0), 0.6 * e)).sum(2) > 70).astype(np.uint8)
    b = max(2, round(n * 0.05))
    d[:b] = d[-b:] = 0
    d[:, :b] = d[:, -b:] = 0
    d = cv2.morphologyEx(d, cv2.MORPH_CLOSE, np.ones((2 * round(1.5 * e) + 1,) * 2, np.uint8))
    contours, _ = cv2.findContours(d, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    m, gros = np.zeros((n, n), np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (max(3, n // 9),) * 2)
    for c in contours:
        un = np.zeros((n, n), np.uint8)
        cv2.drawContours(un, [c], -1, 1, -1)
        if cv2.morphologyEx(un, cv2.MORPH_OPEN, gros).any():  # une ligne du plateau est fine, une pièce ne l'est pas
            m |= un
    if m.sum() < 0.05 * n * n:
        return None
    return cv2.GaussianBlur(m.astype(np.float32), (0, 0), 0.5 * e)


def _caler(toile, depart, arrivee, n):
    """La place d'arrivée remise au milieu de sa case, ou au croisement de lignes (fanorona) comme la pièce au départ."""
    if (c := centrer(toile, arrivee, n, 0.4)) is not None:
        return c
    g = cv2.cvtColor(toile, cv2.COLOR_RGB2GRAY).astype(np.float32)
    g = cv2.GaussianBlur(cv2.magnitude(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1)), (0, 0), max(1.0, n / 40))
    r, s = round(n * 0.6), round(n * 0.3)
    prendre = lambda p, k: cv2.copyMakeBorder(g, k, k, k, k, cv2.BORDER_CONSTANT)[round(p[1]): round(p[1]) + 2 * k, round(p[0]): round(p[0]) + 2 * k]
    m = np.ones((2 * r, 2 * r), np.float32)
    cv2.circle(m, (r, r), round(n * 0.42), 0, -1)
    zone, modele = prendre(arrivee, r + s), prendre(depart, r)
    if zone.shape != (2 * (r + s),) * 2 or modele.shape != m.shape:
        return arrivee
    c = np.nan_to_num(cv2.matchTemplate(zone, modele, cv2.TM_CCORR_NORMED, mask=m), nan=0, posinf=0, neginf=0)
    _, v, _, (x, y) = cv2.minMaxLoc(c)
    return arrivee + np.float64([x - s, y - s]) if v > 0.6 and v > 1.15 * np.median(c) else arrivee


class Pieces:
    """Les coups choisis, joués l'un après l'autre sur l'image du début redressée."""

    def __init__(self, toile, coups, n, e):
        self.etapes, fond, libre = [], toile.copy(), -1e3
        for de, vers, t in sorted(coups, key=lambda c: c[2]):
            de = np.float64(de) if (c := centrer(fond, de, n)) is None else c
            ici, x0, y0 = _case(fond, *de, n)
            vide, lignes = case_vide(fond, *de, n)
            a = decouper_piece(ici, vide, e)
            if a is not None and lignes:  # posée sur un croisement : son milieu est le croisement
                x, y, u, v = cv2.boundingRect((a > 0.5).astype(np.uint8))
                de = np.float64([x0 + x + u / 2, y0 + y + v / 2])
                ici, x0, y0 = _case(fond, *de, n)
                vide = case_vide(fond, *de, n)[0]
                a = decouper_piece(ici, vide, e)
            if a is None:
                raise ValueError(f"Aucune pièce n'a été trouvée à l'endroit choisi (déplacement à {t:.1f} s). Cliquez au milieu de la pièce et réglez la taille d'une case.")
            piece = ici.copy()
            vers = _caler(fond, np.float64(de), np.float64(vers), n)
            sans = fond.copy()
            sans[y0: y0 + n, x0: x0 + n] = self._fondre(ici, vide, a)
            x1, y1 = x0 + vers[0] - de[0], y0 + vers[1] - de[1]
            # Une pièce déjà là est prise : elle s'en va quand l'autre arrive
            libere = sans.copy()
            la, xa, ya = _case(sans, x1 + n / 2, y1 + n / 2, n)
            vide = case_vide(sans, x1 + n / 2, y1 + n / 2, n)[0]
            prise = decouper_piece(la, vide, e)
            if prise is not None:
                libere[ya: ya + n, xa: xa + n] = self._fondre(la, vide, prise)
            debut = max(float(t), libre)
            libre = debut + GLISSE_S
            fond = self._poser(libere, piece, a, x1, y1)
            self.etapes.append((debut, sans, libere, fond, piece, a, (x0, y0), (x1, y1)))
        self.debut = toile

    @staticmethod
    def _fondre(ici, vide, a):
        k = max(3, ici.shape[0] // 12) | 1
        m = cv2.GaussianBlur(cv2.dilate(a, np.ones((k, k), np.uint8)), (0, 0), k / 4)[..., None]
        return (ici * (1 - m) + vide * m).round().astype(np.uint8)

    @staticmethod
    def _poser(fond, piece, a, x, y):
        h, l = fond.shape[:2]
        M = np.float64([[1, 0, x], [0, 1, y]])
        p = cv2.warpAffine(piece, M, (l, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
        m = cv2.warpAffine(a, M, (l, h), flags=cv2.INTER_LINEAR)
        out, (ys, xs) = fond.copy(), np.where(m > 0)
        k = m[ys, xs][:, None]
        out[ys, xs] = (fond[ys, xs] * (1 - k) + p[ys, xs] * k).round()
        return out

    def image(self, t):
        fond = self.debut
        for debut, sans, libere, apres, piece, a, (x0, y0), (x1, y1) in self.etapes:
            if t < debut:
                return fond
            k = min(1.0, (t - debut) / GLISSE_S)
            if k < 1:
                s = k * k * (3 - 2 * k)
                return self._poser(libere if k > 0.75 else sans, piece, a, x0 + (x1 - x0) * s, y0 + (y1 - y0) * s)
            fond = apres
        return fond


# ------------------------------------------------------------ le travail


def instants(video, l, h, places, total, fps):
    """Quand jouer : au moment où un doigt touche l'échiquier, sinon après un court temps ; puis un coup à la fois jusqu'à la fin.
    Rend aussi si un doigt a vraiment touché."""
    import devant

    pas, vus = max(1, round(fps / 5)), []
    for i, image in enumerate(images_de(video, l, h)):
        if i >= total or i % pas:
            continue
        q = places[i].astype(np.float32)
        d = [(cv2.pointPolygonTest(q, (float(x), float(y)), True), float(x), float(y)) for pts, conf in devant.gens(image) for k in (95, 99, 116, 120) for x, y, s in [(*pts[k], conf[k])] if s > 0.4]
        vus.append((i / fps, max(d, default=(-1.0, 0.0, 0.0))))
    dedans = [k for k, (_, d) in enumerate(vus) if d[0] > 0]
    fin, premier, doigt = total / fps, None, False
    if dedans and len(dedans) < 0.7 * len(vus):  # une main toujours là ne montre rien
        suite = [k for n, k in enumerate(dedans) if all(b - a == 1 for a, b in zip(dedans[:n], dedans[1: n + 1]))]
        if len(suite) > 1 or len(dedans) == 1:
            # Le doigt appuie quand il s'arrête
            vite = lambda k: min(np.hypot(vus[k][1][1] - vus[j][1][1], vus[k][1][2] - vus[j][1][2]) for j in (k - 1, k + 1) if 0 <= j < len(vus))
            premier, doigt = vus[min(suite, key=vite)][0] + 0.1, True
    if premier is None or premier > fin - GLISSE_S - 0.2:
        premier, doigt = min(1.2, 0.3 * fin), False
    return [float(t) for t in (premier, *np.arange(premier + 2.0, fin - GLISSE_S - 0.5, 2.0))], doigt


class Souris:
    """Le même jeu avec la flèche de la souris : elle va à la pièce, la prend et la pose. Pour un ordinateur ; un téléphone se touche."""

    def __init__(self, jeu, trajets, haut):
        """trajets : [(instant, durée, départ, arrivée)] des coups de la personne, en pixels de l'image à plat ; haut : taille de la flèche."""
        self.jeu, self.debut, self.trajets = jeu, jeu.debut, trajets
        h, l = jeu.debut.shape[:2]
        # Au repos, elle attend un peu à côté de la première pièce, dans l'image
        (x, y), k = trajets[0][2], 2.2 * haut
        self.repos = np.float64([x + k if x + 2 * k < l else x - k, y + k if y + 2 * k < h else y - k])
        dessin = np.float64([[0, 0], [0, 0.80], [0.19, 0.63], [0.31, 0.93], [0.44, 0.87], [0.32, 0.58], [0.57, 0.58]])
        c, S = int(np.ceil(1.15 * haut)) + 4, 4
        p = ((dessin * haut + 2) * S * 16).round().astype(np.int32)
        plein, bord = np.zeros((c * S, c * S), np.uint8), np.zeros((c * S, c * S), np.uint8)
        cv2.fillPoly(plein, [p], 255, cv2.LINE_AA, 4)
        cv2.polylines(bord, [p], True, 255, max(2, round(0.07 * haut * S)), cv2.LINE_AA, 4)
        plein, bord = (cv2.resize(m, (c, c), interpolation=cv2.INTER_AREA).astype(np.float32) / 255 for m in (plein, bord))
        self.voile = np.maximum(plein, bord)[..., None]
        self.fleche = (255.0 * (1 - bord))[..., None].repeat(3, 2)

    def ou(self, t):
        """La pointe de la flèche à l'instant t."""
        doux = lambda k: k * k * (3 - 2 * k)
        avant, fin = self.repos, -1e6
        for debut, duree, de, vers in self.trajets:
            de, vers = np.float64(de), np.float64(vers)
            part = max(fin, debut - 0.75)  # elle part, arrive juste avant de prendre
            if t < part:
                return avant
            if t < debut:
                return avant + (de - avant) * doux(min(1.0, (t - part) / max(0.05, debut - 0.08 - part)))
            if t < debut + duree:
                return de + (vers - de) * doux((t - debut) / duree)
            avant, fin = vers, debut + duree
        return avant

    def image(self, t):
        fond = self.jeu.image(t)
        x, y = self.ou(t) - 2
        c, (h, l) = self.voile.shape[0], fond.shape[:2]
        X, Y = int(np.floor(x)), int(np.floor(y))
        M = np.float64([[1, 0, x - X], [0, 1, y - Y]])
        f, v = cv2.warpAffine(self.fleche, M, (c + 1, c + 1), borderMode=cv2.BORDER_REPLICATE), cv2.warpAffine(self.voile, M, (c + 1, c + 1))[..., None]
        x0, y0, x1, y1 = max(X, 0), max(Y, 0), min(X + c + 1, l), min(Y + c + 1, h)
        if x1 <= x0 or y1 <= y0:
            return fond
        z = (slice(y0 - Y, y1 - Y), slice(x0 - X, x1 - X))
        out = fond.copy()
        out[y0:y1, x0:x1] = (fond[y0:y1, x0:x1] * (1 - v[z]) + f[z] * v[z]).round()
        return out


class EcranUniPerdu(ValueError):
    """La couleur unie n'est plus sur l'écran : le clip doit être refait avec l'écran de la photo."""


def incruster_perdu():
    return EcranUniPerdu("L'écran uni n'a pas été gardé par le moteur vidéo.")


def _voiles(entree_video, l, h, places, cle):
    """Ce qui est devant l'écran uni, image par image."""
    import incruster

    for image, q in zip(images_de(entree_video, l, h), places):
        v = incruster.voile(image, q, cle)
        yield np.zeros((h, l), np.float32) if v is None else 1 - v[0]


def _fin_de(jeu):
    """Moment de la dernière image sûre d'un enregistrement (certains fichiers annoncent une image de trop)."""
    v = cv2.VideoCapture(jeu)
    n, c = v.get(cv2.CAP_PROP_FRAME_COUNT), v.get(cv2.CAP_PROP_FPS)
    v.release()
    return max(0.0, (n - 3) / c) if n > 0 and c > 0 else float("inf")


def _au_doigt(entree_video, jeu, l, h, fps, places, rect, total, depart, cle, mode, traine):
    """L'instant de l'enregistrement à montrer à chaque image, ou None quand il se joue seul ; et les gestes lus."""
    import gestes

    if mode == "seul":
        return None, []
    p = gestes.bouts(images_de(entree_video, l, h), places, rect, total, _voiles(entree_video, l, h, places, cle) if cle else None)
    gl, gh, _ = _taille_cadence(jeu)
    pl, ph = max(64, 2 * round(120 * gl / min(gl, gh))), max(64, 2 * round(120 * gh / min(gl, gh)))
    petites = [cv2.cvtColor(x, cv2.COLOR_RGB2GRAY) for _, x in zip(range(gestes.LIRE_S * gestes.CADENCE), images_de(jeu, pl, ph, f"fps={gestes.CADENCE}", f"scale={pl}:{ph}:flags=area", avant=("-ss", f"{max(0.0, depart):.3f}")))]
    if len(petites) < 3:
        return None, []
    liste, seul = gestes.evenements(petites)
    attendu = next((e["sens"] for e in liste if e["genre"] == "defile"), None)
    faits = gestes.lire(p, tuple(int(v) for v in rect[2]), fps, attendu)
    if mode != "doigt" and (seul or not faits):
        return None, []
    t, bref = gestes.horloge(faits, liste, total, fps, traine=traine)
    return t, bref


def _a_l_instant(flux, instants_, cadence):
    """Les images d'une vidéo lue à « cadence », aux instants voulus (jamais en arrière)."""
    image, k = next(flux, None), 0
    for t in instants_:
        while image is not None and k < round(t * cadence):
            suivante = next(flux, None)
            if suivante is None:
                break
            image, k = suivante, k + 1
        yield image


def montrer(entree_video, sortie, coins, jeu=None, depart=0.0, remplir=False, coups=(), case=0.0, avancer=lambda pct: None, partie=None, interface=None, caler=False, cle=None, photo=None, mode="auto", traine=True, surs=False):
    """coins : [[x, y]] x 4 (haut gauche, haut droite, bas droite, bas gauche) de 0 à 1 dans la première image. jeu : la vidéo du vrai
    jeu ; sinon coups : [(de, vers, t)] de 0 à 1 et case : côté d'une case, en part de la largeur. partie : échiquier lu par echecs.py
    (coins est le bord des 64 cases) ou dominos lus par dominos.py ; ses coups sont choisis ici, au moment où le doigt touche l'écran.
    interface : {touches: [{boite, genre}], tactile} : l'écran de la photo, qui répond quand on le touche (interface.py). caler : les
    coins sont approximatifs (donnés par l'IA texte), ils sont ramenés sur les bords de l'écran. cle : l'écran a été peint de cette
    couleur avant le calcul (incruster.py) ; photo : l'image de départ, son écran encore là. mode : comment la vidéo du jeu avance
    avec caler (traine : voir gestes.horloge) : « doigt » (la page suit le doigt, gestes.py), « seul » (elle se joue), « auto » (le doigt s'il y en a un)."""
    l, h, fps = _taille_cadence(entree_video)
    q0 = np.float64(coins) * (l, h)
    if not cv2.isContourConvex(q0.astype(np.float32).reshape(-1, 1, 2)) or cv2.contourArea(q0.astype(np.float32)) < 0.002 * l * h:
        raise ValueError("Les quatre coins de l'écran ne forment pas un écran. Replacez-les.")
    premiere = next(images_de(entree_video, l, h)).copy()
    import devant
    import interface as ecran_vivant

    if caler and not surs:  # surs : coins laissés par le clip d'avant ; les relire faisait sauter la page au raccord
        q0 = ecran_vivant.caler(premiere, q0)

    gens0 = personnes_devant(premiere, q0)
    cache0 = devant.silhouette(premiere, gens0) if gens0 else np.zeros((h, l), np.float32)
    places, vus = suivre(images_de(entree_video, l, h), q0, cache0)
    if cle:
        import incruster

        if incruster.voile(premiere, q0, cle) is None:
            raise incruster_perdu()
    # Un vrai jeu, ou une partie d'échecs, sur un téléphone tenu en main ; les pièces choisies à la main gardent leur calcul
    mains = _teinte(premiere, cache0, q0) if (jeu or partie or interface) and tenu_en_main(gens0, cache0, q0) else None
    if mains and caler:
        # Le bord du téléphone fait foi : une page qui défile fait perdre ses points, pas lui. L'ancienne page ne revient donc jamais
        places2, _ = suivre(images_de(entree_video, l, h), q0, cache0, dedans=True)
        places = ecran_vivant.par_le_bord(images_de(entree_video, l, h), q0, places2, (h, l))
        vus = np.ones(len(places), bool)
    elif vus.mean() < 0.9:
        # Petit écran tenu en main : autour, il n'y a que des doigts et un décor qui ne le suivent pas
        places2, vus2 = suivre(images_de(entree_video, l, h), q0, cache0, dedans=True)
        if vus2.mean() > vus.mean() + 0.05:
            places, vus = places2, vus2
    elif mains and not jeu:
        # Un téléphone bouge avec la main qui le tient, pas avec le décor : le décor seul, bien suivi, laissait l'écran sur place
        places2, vus2 = suivre(images_de(entree_video, l, h), q0, cache0, dedans=True)
        if vus2.mean() > 0.8:
            places, vus = ecran_vivant.par_le_bord(images_de(entree_video, l, h), q0, places2, (h, l)), vus2
    if cle:
        places = incruster.recaler(images_de(entree_video, l, h), places, cle)
    total = len(places)
    if vus.mean() < 0.15:
        raise ValueError("L'écran n'a pas pu être suivi dans cette vidéo. Replacez les quatre coins sur les bords de l'écran.")
    avancer(10)

    cote = lambda a, b: np.linalg.norm(q0[a] - q0[b])
    e = 1 if jeu else 2  # les pièces sont redressées en double : l'image du plateau ne perd rien
    cl, ch = (max(16, 2 * round((x + y) * e / 4)) for x, y in ((cote(0, 1), cote(3, 2)), (cote(0, 3), cote(1, 2))))
    dominos = None
    if partie and partie.get("jeu") == "dominos":
        import dominos

        cl, ch, _ = dominos.taille_toile(partie, q0)
        quand, doigt = instants(entree_video, l, h, places, total, fps)
    elif partie:  # l'échiquier, à plat : des cases carrées, assez grandes pour bien découper les pièces
        import echecs

        cl = ch = 8 * max(40, round(max(cl, ch) / 8))
        quand, doigt = instants(entree_video, l, h, places, total, fps)
        joues, position = echecs.partie(partie["plateau"], quand, partie.get("texte") or "", partie.get("blancs"))
        ou = lambda c: echecs.place(c, coins, partie.get("retourne"))
        coups = [(ou(c["de"]), ou(c["vers"]), c["t"]) for c in [*({**c, "t": -1e3} for c in partie.get("avant") or []), *joues]]
        if not coups:  # partie finie : la position reste montrée
            raise ValueError("Aucun coup n'est possible dans cette position.")
    rect, touche = np.float32([[0, 0], [cl, 0], [cl, ch], [0, ch]]), []
    droit = cv2.getPerspectiveTransform(q0.astype(np.float32), rect)
    opaque, gestes_lus, quand_, ecart = np.ones((ch, cl), np.float32), [], None, None
    if jeu:
        forme = (lambda x: x[0] / x[1])(_taille_cadence(jeu)[:2]) * ch / cl
        cadre = (f"scale={cl}:{ch}:force_original_aspect_ratio=increase:flags=area,crop={cl}:{ch}" if remplir
                 else f"scale={cl}:{ch}:force_original_aspect_ratio=decrease:flags=area,pad={cl}:{ch}:(ow-iw)/2:(oh-ih)/2")
        if remplir == "auto":  # presque la forme de l'écran : ajustée sans rien couper ; sinon entière, avec des bandes
            cadre = f"scale={cl}:{ch}:flags=area" if 0.82 < forme < 1.22 else f"scale={cl}:{ch}:force_original_aspect_ratio=decrease:flags=area,pad={cl}:{ch}:(ow-iw)/2:(oh-ih)/2"
        if caler:  # enregistrement déjà montré jusqu'au bout par le clip d'avant : son dernier état reste à l'écran
            depart = min(depart, _fin_de(jeu))
        quand_, gestes_lus = _au_doigt(entree_video, jeu, l, h, fps, places, rect, total, depart, cle, mode, traine) if caler else (None, [])
        cadence = fps
        if quand_ is not None:
            import gestes

            cadence = gestes.CADENCE
        flux = images_de(jeu, cl, ch, f"fps={cadence}", cadre, "setsar=1", avant=("-ss", f"{max(0.0, depart):.3f}"))
        toiles = lambda: flux if quand_ is None else _a_l_instant(flux, quand_, cadence)
    else:
        toile = cv2.warpPerspective(premiere if photo is None else photo, droit, (cl, ch), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        pt = lambda p: cv2.perspectiveTransform((np.float64(p) * (l, h)).reshape(1, 1, 2), droit.astype(np.float64)).ravel()
        if dominos:
            etapes, joues, position = dominos.partie(partie, toile, quand, partie.get("texte") or "", partie.get("blancs"), partie.get("avant") or ())
            if not etapes:
                raise ValueError("Aucun domino ne peut être posé.")
            jeu_pieces = dominos.Jeu(partie, toile, etapes)
        elif interface:
            def a_plat(b):
                p = cv2.perspectiveTransform((np.float64([[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]) * (l, h)).reshape(-1, 1, 2), droit.astype(np.float64)).reshape(-1, 2)
                return [*np.clip(p.min(0), 0, [cl, ch]), *np.clip(p.max(0), 0, [cl, ch])]

            elements = [{**x, "boite": a_plat(x["boite"]), **({"vers": a_plat(x["vers"])} if x.get("vers") else {})} for x in interface["touches"]]
            elements = [x for x in elements if min(x["boite"][2] - x["boite"][0], x["boite"][3] - x["boite"][1]) >= 8]
            if not elements:
                raise ValueError("Ce qui est touché n'a pas été trouvé sur l'écran.")
            glisses = [x for x in elements if x.get("geste") in ("scroll", "swipe", "drag")]
            elements = [x for x in elements if x not in glisses]
            import gestes

            bouts = gestes.bouts(images_de(entree_video, l, h), places, rect, total, _voiles(entree_video, l, h, places, cle) if cle else None)
            if glisses:  # la page, ou l'objet, suit le doigt entre le contact et le lever
                sens = {"up": (0, -1), "down": (0, 1), "left": (-1, 0), "right": (1, 0)}.get(glisses[0].get("sens"))
                if glisses[0].get("vers"):
                    a, b = np.float64(glisses[0]["boite"]), np.float64(glisses[0]["vers"])
                    v = (b[:2] + b[2:] - a[:2] - a[2:]) / 2
                    sens = v / max(1e-6, np.linalg.norm(v))
                tire = glisses[0]["geste"] == "drag"
                souris = interface.get("tactile") is False and not mains
                milieu = (np.float64(glisses[0]["boite"][:2]) + glisses[0]["boite"][2:]) / 2
                faits = gestes.lire(bouts, (cl, ch), fps, None if sens is None else np.float64(sens), milieu if tire else None)
                traits = [g for g in faits if g["genre"] == "glisse"]
                if tire and traits:  # l'objet ne suit que le doigt qui le prend
                    traits = traits[int(np.argmin([ecran_vivant.distance(g["trajet"][:1] * min(cl, ch), glisses[0]["boite"], cl) for g in traits])):]
                    traits[0] = gestes.suite(traits, fps)
                    if glisses[0].get("vers"):
                        traits[0] = gestes.lacher(traits[0], np.float64(glisses[0]["vers"]) / min(cl, ch))
                gestes_lus = [gestes._bref(g, fps) for g in faits]
                # Chacun son geste, dans l'ordre ; le dernier prend ceux qui restent
                glisses = [{**x, "gestes": traits[k: k + 1] if k < len(glisses) - 1 else traits[k:]} for k, x in enumerate(glisses)]
                if souris and not any(x["gestes"] for x in glisses):  # personne ne touche l'écran : c'est la souris qui tire ou défile
                    for k, x in enumerate(glisses):
                        x["gestes"] = [ecran_vivant.a_la_souris(x, min(cl, ch), fps, total * (k + (1.6 if elements else 0.9)) / (len(glisses) + (1.6 if elements else 0.9)))]
                # À quelle distance de l'objet le doigt s'est posé (en largeurs d'écran)
                if glisses[0]["geste"] == "drag" and glisses[0]["gestes"]:
                    ecart = ecran_vivant.distance(glisses[0]["gestes"][0]["trajet"][:1] * min(cl, ch), glisses[0]["boite"], cl)
            if elements and not np.isnan(bouts).all():
                ecart = max(ecart or 0.0, *(ecran_vivant.distance(bouts, x["boite"], cl) for x in elements))
            touche = ecran_vivant.contacts(bouts, cl, [x["boite"] for x in elements], fps) if elements else []
            elements, touche = zip(*[(x, c) for x, c in zip(elements, touche) if c]) if any(touche) else ((), ())
            jeu_pieces = ecran_vivant.Interface(toile, [{**x, "t": t, "point": p, "fin": leve} for x, (t, _, p, leve) in zip(elements, touche)], glisses, fps)
            trajets = [(x[0], 0.1, x[2], x[2]) for x in touche] + [x["gestes"][0]["souris"] for x in glisses if x["gestes"] and "souris" in x["gestes"][0]]
            if trajets and not (interface.get("tactile") or mains or any(x[1] for x in touche)):  # un ordinateur : la souris clique
                jeu_pieces = Souris(jeu_pieces, sorted(trajets, key=lambda x: x[0]), max(14.0, 0.045 * cl))
        elif not 12 <= (n := cl // 8 if partie else int(round(case * l * e))) <= min(cl, ch):
            raise ValueError("La taille d'une case ne va pas avec l'écran choisi.")
        else:
            jeu_pieces = Pieces(toile, [(pt(a), pt(b), t) for a, b, t in coups], n, max(1, round(n / 40)) if partie else e)
        # Sur un ordinateur, la souris joue les coups de la personne ; un téléphone, ou un écran vraiment touché, se passe d'elle
        if partie and not (mains or doigt or partie.get("tactile")):
            if dominos:
                trajets, haut = jeu_pieces.trajets(), 0.7 * jeu_pieces.n
            else:  # chacun son tour ; dans une vidéo continuée, c'est peut-être à l'autre
                faits = [x for x in jeu_pieces.etapes if x[0] >= 0][len(partie.get("avant") or []) % 2:: 2]
                trajets, haut = [(x[0], GLISSE_S, np.float64(x[6]) + n / 2, np.float64(x[7]) + n / 2) for x in faits], 0.55 * n
            if trajets:
                jeu_pieces = Souris(jeu_pieces, trajets, haut)
        # La personne de la première image n'est pas un bout du plateau
        # ni, sur un téléphone tenu en main que sa silhouette recouvre, les seuls doigts posés devant
        devant0 = np.zeros((h, l), np.float32) if cle else doigts([premiere], [q0], mains, premiere, q0)[0][0] if mains else cache0
        opaque = 1 - cv2.warpPerspective(devant0, droit, (cl, ch))
        toiles = lambda: (jeu_pieces.image(i / fps) for i in range(total))

    p = subprocess.Popen([_ffmpeg(), "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{l}x{h}", "-r", f"{fps}", "-i", "-", "-i", entree_video, "-map", "0:v", "-map", "1:a?",
                          "-c:v", "libx264", "-crf", "15", "-preset", "medium", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                          "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:a", "copy", "-movflags", "+faststart", sortie], stdin=subprocess.PIPE)

    def composer(args):
        image, toile, q, vu, m, large = args
        if cle:
            out = incruster.poser(image, toile, q, cle, rect)
            if out is None:
                raise incruster_perdu()
            return out
        if not vu:
            return image
        H = cv2.getPerspectiveTransform(rect, q.astype(np.float32))
        x0, y0 = np.maximum(np.floor(q.min(0)).astype(int) - 2, 0)
        x1, y1 = np.minimum(np.ceil(q.max(0)).astype(int) + 2, (l, h))
        if x1 - x0 < 2 or y1 - y0 < 2:
            return image
        T = np.float64([[1, 0, -x0], [0, 1, -y0], [0, 0, 1]]) @ H
        taille = (int(x1 - x0), int(y1 - y0))
        neuf = cv2.warpPerspective(toile, T, taille, flags=cv2.INTER_AREA if e > 1 else cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
        a = cv2.warpPerspective(opaque, T, taille, flags=cv2.INTER_LINEAR)
        garde = m[y0:y1, x0:x1]
        if not jeu:
            # Près de la personne, seules les places où une pièce a bougé sont refaites : ses cheveux et ses mains restent intacts
            bouge = (np.abs(toile.astype(np.int16) - jeu_pieces.debut).max(2) > 6).astype(np.uint8)
            bouge = cv2.dilate(bouge, np.ones((4 * e + 1,) * 2, np.uint8)).astype(np.float32)
            bouge = cv2.warpPerspective(cv2.GaussianBlur(bouge, (0, 0), 1.2 * e), T, taille, flags=cv2.INTER_LINEAR)
            garde = np.maximum(garde, large[y0:y1, x0:x1] * (1 - bouge))
        bord = np.zeros((taille[1], taille[0]), np.uint8)
        cv2.fillConvexPoly(bord, ((q - (x0, y0)) * 16).round().astype(np.int32), 255, cv2.LINE_AA, 4)
        a = (a * (bord / 255.0) * (1 - garde))[..., None]
        out = image.copy()
        out[y0:y1, x0:x1] = (image[y0:y1, x0:x1] * (1 - a) + neuf * a).clip(0, 255).round().astype(np.uint8)
        return out

    source, contenu, derniere, i = images_de(entree_video, l, h), iter(toiles()), None, 0
    try:
        with ThreadPoolExecutor(6) as fils:
            while True:
                lot = [im for _, im in zip(range(min(LOT, total - i)), source)]
                if not lot:
                    break
                bande = []
                for _ in lot:  # jeu plus court que la vidéo : sa dernière image reste
                    derniere = next(contenu, derniere)
                    bande.append(derniere)
                if bande[0] is None:
                    raise RuntimeError("La vidéo du jeu ne peut pas être lue, ou elle commence après sa fin.")
                m, large = ([None] * len(lot),) * 2 if cle else doigts(lot, places[i: i + len(lot)], mains, premiere, q0, autre=caler, vif=caler) if mains else devant_ecran(lot, places[i: i + len(lot)], premiere, cache0, q0)
                if interface and not mains and not cle:
                    m, large = ([np.maximum(a, b) for a, b in zip(x, ecran_vivant.doigts_tendus(lot))] for x in (m, large))
                for im in fils.map(composer, zip(lot, bande, places[i: i + len(lot)], vus[i: i + len(lot)], m, large)):
                    p.stdin.write(np.ascontiguousarray(im).tobytes())
                i += len(lot)
                avancer(10 + 88 * i / total)
    finally:
        p.stdin.close()
        code = p.wait()
    if code:
        raise RuntimeError("La vidéo n'a pas pu être écrite.")
    r = {"images": total, "taille": f"{l}x{h}", "fps": round(fps, 3), "vu": round(float(vus.mean()), 2)}
    if caler:
        r["gestes"] = gestes_lus
        if ecart is not None:
            r["ecart"] = round(float(ecart), 2)
        r["coins_fin"] = (np.asarray(places[-1], np.float64) / (l, h)).round(5).tolist()
    if jeu and caler:
        r["fin"] = round(depart + (float(quand_[-1]) if quand_ is not None else total / fps), 3)
    if touche:
        r["touches"] = [{"t": round(x[0], 2), "fin": round(float(x[3]), 2), "doigt": x[1]} for x in touche]
    return {**r, "partie": {"coups": joues, **position}} if partie else r


def travail(entree):
    """Mode « ecran » du serveur vidéo : aucun modèle à charger."""
    import requests

    from prises import prendre
    from progression import signaler

    with tempfile.TemporaryDirectory() as d:
        video, jeu, sortie = (os.path.join(d, n) for n in ("video.mp4", "jeu", "sortie.mp4"))
        signaler("calcul", 0, "jeu sur l'écran", forcer=True)
        prendre(entree["video_url"], video)
        if entree.get("jeu_url"):
            prendre(entree["jeu_url"], jeu)
        try:
            r = montrer(video, sortie, entree["coins"], jeu if entree.get("jeu_url") else None, float(entree.get("depart") or 0), bool(entree.get("remplir")),
                        [(c["de"], c["vers"], float(c["t"])) for c in entree.get("coups") or []], float(entree.get("case") or 0), lambda pct: signaler("calcul", pct, "jeu sur l'écran"), entree.get("partie"), entree.get("interface"), bool(entree.get("caler")))
        except ValueError as x:  # réglage à revoir : le refaire donnerait la même réponse
            return {"error": str(x)}
        with open(sortie, "rb") as f:
            envoi = requests.put(entree["upload_url"], data=f, headers={"Content-Type": "video/mp4", "x-upsert": "true"}, timeout=600)
    if not envoi.ok:
        return {"error": f"Envoi de la vidéo refusé ({envoi.status_code}) : {envoi.text[:200]}"}
    return {"video_path": entree["video_path"], **r}
