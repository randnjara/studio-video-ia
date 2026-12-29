"""Fond verrouillé : le décor de la photo, à l'identique, sur toutes les images d'un clip ; seule la personne vient de Wan.

Wan redessine toute l'image à chaque instant : même caméra fixe, le décor glisse, respire et ses détails changent. Ici chaque
image est ramenée au cadrage de la photo, puis tout ce qui n'est pas la personne (ni ce qu'elle tient, ni la place qu'elle
vient de quitter) redevient le pixel de la photo. Rien n'est inventé : si la caméra a vraiment bougé ou si personne n'est
trouvé, le clip reste tel que Wan l'a fait, et la raison est rendue."""

import time
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

COTE = 640  # grand côté des mesures
GLISSE_MAX = 0.12  # au-delà de cette part de la largeur, la caméra a bougé : pas de verrouillage
MANQUE_MAX = 0.03  # part de la personne sortie du cadre de Wan et visible dans celui de la photo
DUR, DOUX = 26.0, 11.0  # écart de couleur (Lab) : sûrement changé, peut-être changé


def _petite(image, e):
    return cv2.resize(image, None, fx=e, fy=e, interpolation=cv2.INTER_AREA)


def _calage(g0, g1, points):
    """Transformation photo → image mesurée sur le décor seulement. None si elle n'est pas sûre."""
    if points is None or len(points) < 12:
        return None
    p, ok, _ = cv2.calcOpticalFlowPyrLK(g0, g1, points, None, winSize=(21, 21), maxLevel=3)
    r, ok2, _ = cv2.calcOpticalFlowPyrLK(g1, g0, p, None, winSize=(21, 21), maxLevel=3)
    bon = (ok.ravel() == 1) & (ok2.ravel() == 1) & (np.abs(points - r).reshape(-1, 2).max(1) < 0.7)
    if bon.sum() < 12:
        return None
    M, dedans = cv2.estimateAffinePartial2D(points[bon], p[bon], method=cv2.RANSAC, ransacReprojThreshold=1.0)
    return M if M is not None and dedans.sum() >= max(10, 0.4 * bon.sum()) else None


def _glisse(M, l, h):
    """Plus grand déplacement d'un coin, en part de la largeur."""
    c = np.float64([[0, 0], [l, 0], [l, h], [0, h]])
    return float(np.linalg.norm(c @ M[:, :2].T + M[:, 2] - c, axis=1).max() / l)


def _lisser(x, rayon):
    """Moyenne glissante dans le temps, bords tenus."""
    n = len(x)
    return np.stack([np.mean(x[max(0, i - rayon) : i + rayon + 1], axis=0) for i in range(n)])


def _sans_ecart(corps):
    """Un contour qui déborde sur le décor pendant quelques images seulement : ramené à ce que montrent ses voisines."""
    n, c = len(corps), max(corps[0].shape) // 16 | 1
    t = np.stack([cv2.resize(x, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA) for x in corps])
    noyau = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (c // 4 | 1, c // 4 | 1))
    sortie = []
    for i, x in enumerate(corps):
        permis = cv2.dilate(np.median(t[max(0, i - 6) : i + 7], axis=0).astype(np.float32), noyau)
        sortie.append(np.minimum(x, cv2.resize(permis, x.shape[::-1])))
    return sortie


def _lab(image):
    return cv2.cvtColor(cv2.GaussianBlur(image, (0, 0), 1.6).astype(np.float32) / 255, cv2.COLOR_RGB2LAB)


def verrouiller(images, photo, fin=None):
    """images : clip RGB (numpy) ; photo : la photo d'origine au même cadrage ; fin : l'image d'arrivée, s'il y en a une.
    Renvoie (images, compte rendu)."""
    if fin is None:
        return _verrouiller(images, photo)
    # Deux décors (un écran qui passe d'un jeu à l'autre) : chacun reste exact, le changement se fait d'un coup, là où Wan le fait
    petit = lambda im: cv2.GaussianBlur(cv2.resize(im, (96, 96), interpolation=cv2.INTER_AREA), (0, 0), 1).astype(np.float32)
    a, b = petit(photo), petit(fin)
    autre = np.abs(a - b).max(2) > 30
    vers_b = [False] * len(images) if autre.mean() < 0.01 else [np.abs(petit(im) - b)[autre].mean() < np.abs(petit(im) - a)[autre].mean() for im in images]
    if not any(vers_b) or not vers_b[-1]:
        return _verrouiller(images, photo)
    t = len(images) - next(k for k, v in enumerate(reversed(vers_b)) if not v) if not all(vers_b) else 0
    if min(t, len(images) - t) < 4:
        return _verrouiller(images, photo if t else fin)
    un, r1 = _verrouiller(images[:t], photo)
    deux, r2 = _verrouiller(images[t:][::-1], fin)  # à rebours : c'est la dernière image qui a le bon décor
    if not (r1["fait"] and r2["fait"]):
        return images, r1 if not r1["fait"] else r2
    return un + deux[::-1], {**r1, "part_photo": round((r1["part_photo"] * t + r2["part_photo"] * (len(images) - t)) / len(images), 3), "glisse": max(r1["glisse"], r2["glisse"]), "change": t, "secondes": round(r1["secondes"] + r2["secondes"], 1)}


def _verrouiller(images, photo):
    import devant

    debut = time.time()
    h, l = images[0].shape[:2]
    if photo.shape[:2] != (h, l):
        photo = cv2.resize(photo, (l, h), interpolation=cv2.INTER_AREA)
    gens = devant.gens(photo)
    gens = [g for g in gens if (g[1] > devant.SUR).sum() >= 5]
    if not gens:
        return images, {"fait": False, "raison": "personne non trouvée dans la photo"}
    n, e = len(images), COTE / max(h, l)
    lus = {i: devant.gens(images[i]) for i in sorted({*range(0, n, devant.PAS), n - 1})}
    points = devant._suivre(lus, n)
    if any(not p for p in points):
        return images, {"fait": False, "raison": "personne perdue de vue pendant le clip"}
    with ThreadPoolExecutor(6) as ex:
        corps = list(ex.map(lambda i: devant.silhouette(images[i], points[i]), range(n)))
    corps = _sans_ecart(corps)
    corps0, premier = devant.silhouette(photo, gens), np.maximum(corps[0], corps[min(1, n - 1)])
    if np.minimum(corps0, premier).sum() > 0.6 * min(corps0.sum(), premier.sum()):
        # Le clip part de la photo : un morceau de décor pris pour la personne dans l'une ne l'est pas dans l'autre
        corps0 = np.minimum(corps0, premier)

    # 1. Le décor de chaque image, ramené à celui de la photo. Un point caché par la personne ne se retrouve pas : il ne compte pas
    p0 = _petite(photo, e)
    H, L = p0.shape[:2]
    g0 = cv2.cvtColor(p0, cv2.COLOR_RGB2GRAY)
    libre = cv2.erode((cv2.resize(corps0, (L, H)) < 0.05).astype(np.uint8), np.ones((9, 9), np.uint8))
    if libre.mean() < 0.04:
        return images, {"fait": False, "raison": "trop peu de décor visible"}
    pts = cv2.goodFeaturesToTrack(g0, 500, 0.005, 6, mask=libre)
    petites = [_petite(im, e) for im in images]
    Ms = [_calage(g0, cv2.cvtColor(p, cv2.COLOR_RGB2GRAY), pts) for p in petites]
    if sum(M is None for M in Ms) > n / 4 and pts is not None and len(pts) >= 40:
        return images, {"fait": False, "raison": "décor méconnaissable : il a trop changé"}
    fixe = np.float64([[1, 0, 0], [0, 1, 0]])
    Ms = _lisser(np.stack([fixe if M is None else M for M in Ms]), 1)  # un décor uni ne montre pas de glissement non plus
    glisse = max(_glisse(M, L, H) for M in Ms)
    if glisse > GLISSE_MAX:
        return images, {"fait": False, "raison": "la caméra a bougé", "glisse": round(glisse, 4)}
    grandes = Ms.copy()
    grandes[:, :, 2] /= e

    def droite(image, M):
        return cv2.warpAffine(image, M, (image.shape[1], image.shape[0]), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REFLECT_101)

    dans = [cv2.warpAffine(np.ones((H, L), np.float32), M, (L, H), flags=cv2.WARP_INVERSE_MAP) > 0.99 for M in Ms]

    # 2. La lumière d'ensemble de chaque image, ramenée à celle de la photo (mesurée sur le décor)
    ecarts = _lisser(np.stack([np.median((p0.astype(np.float32) - droite(p, M))[(libre > 0) & v], axis=0) for p, M, v in zip(petites, Ms, dans)]), 2)
    lab0 = _lab(p0)

    # 3. Ce qui vient de Wan : la personne, sa place d'origine, et ce qui a changé en la touchant (objet tenu, ombre)
    noyau, rond = np.ones((5, 5), np.uint8), np.ones((3, 3), np.uint8)
    place0 = cv2.resize(corps0, (L, H)) > 0.3

    def portee(i, sujet):
        """Où quelque chose qui vient de Wan est possible : tout près de la personne, et plus loin autour des mains et des pieds."""
        t, inverse, z = 0.0, cv2.invertAffineTransform(Ms[i]), np.zeros((H, L), np.uint8)
        for pts, conf in points[i]:
            v = devant._visage(pts, conf)
            u = float(np.ptp(v, 0).max()) * e if v is not None else float(np.ptp(pts[conf > devant.SUR], 0).max()) * e / 7
            t = max(t, u)
            p = pts * e @ inverse[:, :2].T + inverse[:, 2]
            for m in (range(91, 112), range(112, 133), (9,), (10,), (15,), (16,)):
                q = p[[k for k in m if conf[k] > devant.SUR]]
                if len(q):
                    cv2.circle(z, tuple(int(x) for x in q.mean(0)), int(2.5 * u), 1, -1)
        c = max(3, int(1.2 * t)) | 1
        return (z > 0) | (cv2.dilate(sujet.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (c, c))) > 0)

    def lire(i):
        im = np.clip(droite(petites[i], Ms[i]).astype(np.float32) + ecarts[i], 0, 255).astype(np.uint8)
        d = np.linalg.norm(_lab(im) - lab0, axis=2)
        # Pris pour la personne, mais pareil que le décor de la photo : c'est le décor (une vitre claire derrière elle)
        c = (droite(cv2.resize(corps[i], (L, H)), Ms[i]) > 0.3) & (d > 0.6 * DOUX)
        sujet = cv2.morphologyEx((c | place0).astype(np.uint8), cv2.MORPH_OPEN, noyau) > 0
        pres = cv2.dilate(sujet.astype(np.uint8), noyau) > 0
        zone = cv2.morphologyEx((((d > DOUX) & dans[i]) | sujet).astype(np.uint8), cv2.MORPH_OPEN, rond)
        _, parties = cv2.connectedComponents(zone)
        return parties, pres, (d > DUR) | place0, portee(i, sujet)

    with ThreadPoolExecutor(6) as ex:
        lectures = list(ex.map(lire, range(n)))
    # Une partie changée ne compte que si elle contient un vrai changement et touche la personne, ou prolonge ce qui était
    # gardé juste avant : une boîte posée sur la table reste là quand la main s'en va. Au départ, tout vrai changement compte :
    # il vient du clip précédent.
    gardes, avant = [], None
    for parties, pres, vrai, ici in lectures:
        if avant is not None:
            parties = np.where(ici | avant, parties, 0)
        touche = (pres | avant if avant is not None else np.ones_like(pres)) & (parties > 0)
        nombre = np.bincount(parties[vrai & (parties > 0)], minlength=2)
        utiles = np.intersect1d(np.unique(parties[touche]), np.flatnonzero(nombre > 12))
        premiere = avant is None
        avant = np.isin(parties, utiles) & (parties > 0)
        if premiere and (avant & (libre > 0)).sum() > 0.12 * (libre > 0).sum():
            return images, {"fait": False, "raison": "le décor du départ n'est pas celui de la photo"}
        gardes.append(avant | place0)

    def garder(i):
        m = gardes[i]
        m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
        # Un petit trou au milieu de la personne n'est pas du décor
        nb, trous, tailles, _ = cv2.connectedComponentsWithStats(1 - m)
        for k in range(1, nb):
            if tailles[k, cv2.CC_STAT_AREA] < 0.002 * m.size:
                m[trous == k] = 1
        coupe = float((m > 0)[~dans[i]].sum() / max(1, m.sum()))
        m = cv2.dilate(m, rond).astype(np.float32)
        if not dans[i].all():  # hors du cadre de Wan : comme le pixel visible le plus proche, sinon un pied de la photo réapparaît au bord
            _, noms = cv2.distanceTransformWithLabels((~dans[i]).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
            valeurs = np.zeros(noms.max() + 1, np.float32)
            valeurs[noms[dans[i]]] = m[dans[i]]
            m = np.maximum(valeurs[noms], place0 * (~dans[i]))
        return m, coupe

    with ThreadPoolExecutor(6) as ex:
        masques, coupes = zip(*ex.map(garder, range(n)))
    masques, manque = np.stack(masques), max(coupes)
    if manque > MANQUE_MAX:
        return images, {"fait": False, "raison": "la caméra a trop bougé près de la personne", "glisse": round(glisse, 4), "manque": round(manque, 3)}
    # Un masque qui clignote se verrait : le plus large des voisins, puis adouci dans le temps
    masques = np.stack([masques[max(0, i - 1) : i + 2].max(0) for i in range(n)])
    masques = _lisser(masques, 1)

    fond = photo.astype(np.float32)

    def raccord(i):
        """Petite différence de teinte autour de ce qui vient de Wan, fondue vers l'intérieur : sinon la place laissée par un objet
        garde un contour sur une table unie."""
        sur = ((masques[i] < 0.02) & dans[i]).astype(np.float32)
        d = np.clip(p0.astype(np.float32) - droite(petites[i], Ms[i]) - ecarts[i], -20, 20) * sur[..., None]
        poids = cv2.GaussianBlur(sur, (0, 0), 9)
        teinte = cv2.GaussianBlur(d, (0, 0), 9) / np.maximum(poids, 1e-3)[..., None]
        loin = cv2.distanceTransform((sur < 0.5).astype(np.uint8), cv2.DIST_L2, 5)
        return cv2.GaussianBlur(teinte * np.exp(-loin / 16)[..., None], (0, 0), 2)

    def finir(i):
        a = cv2.resize(cv2.GaussianBlur(masques[i], (0, 0), 1.5), (l, h), interpolation=cv2.INTER_LINEAR)[..., None].clip(0, 1)
        im = np.clip(droite(images[i], grandes[i]).astype(np.float32) + ecarts[i] + cv2.resize(raccord(i), (l, h), interpolation=cv2.INTER_LINEAR), 0, 255)
        return (im * a + fond * (1 - a)).clip(0, 255).round().astype(np.uint8)

    with ThreadPoolExecutor(6) as ex:
        sorties = list(ex.map(finir, range(n)))
    return sorties, {"fait": True, "glisse": round(glisse, 4), "manque": round(manque, 3), "part_photo": round(float((masques < 0.02).mean()), 3), "secondes": round(time.time() - debut, 1)}
