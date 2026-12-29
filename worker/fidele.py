"""Menu « Animation & Voix » : les textes et logos des objets restent ceux de la photo.

Wan redessine chaque image : les petites lettres changent un peu, et de séquence en séquence elles deviennent illisibles.
Ici chaque objet imprimé de la photo (place donnée par l'IA texte) est suivi image par image, posé ou tenu en main, et sa
vraie surface est remise dessus : la lumière de la vidéo est gardée, ce qui passe devant (doigts, mains) n'est pas touché.
Un objet perdu de vue ou trop tourné reste comme Wan l'a fait. Calcul au processeur, OpenCV seulement.
"""

import time
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

ACCORD = 0.55  # ressemblance minimale entre l'objet suivi et celui de la photo
DESSIN = 0.66  # ressemblance du dessin fin (lettres, logo) qui prouve que l'objet est bien là
MARGE = 0.02  # bord de l'objet laissé à la vidéo


def _coins(l, h):
    return np.float32([[0, 0], [l, 0], [l, h], [0, h]]).reshape(-1, 1, 2)


def _quad(H, l, h):
    return cv2.perspectiveTransform(_coins(l, h), H).reshape(4, 2)


def _plausible(q, l, h, largeur, hauteur):
    """Quadrilatère convexe, taille et forme proches de l'objet, centre dans l'image."""
    if not np.isfinite(q).all() or not cv2.isContourConvex(q.astype(np.float32).reshape(-1, 1, 2)):
        return False
    aire = cv2.contourArea(q.astype(np.float32), True)
    cotes = np.linalg.norm(q - np.roll(q, -1, 0), axis=1) / (l, h, l, h)
    x, y = q.mean(0)
    if np.maximum(cotes[:2] / cotes[2:], cotes[2:] / cotes[:2]).max() > 1.35:  # côtés opposés trop différents : mal calé
        return False
    return 0.25 < aire / (l * h) < 5 and cotes.min() > 0.4 and cotes.max() / cotes.min() < 2.2 and 0 <= x < largeur and 0 <= y < hauteur


class Objet:
    """Un objet de la photo, suivi dans les images (toutes à la taille du calcul)."""

    def __init__(self, photo, boite):
        x0, y0, x1, y1 = boite
        self.x, self.y, self.l, self.h = x0, y0, x1 - x0, y1 - y0
        self.depart = np.float64([[1, 0, x0], [0, 1, y0], [0, 0, 1]])
        self.ref = photo[y0:y1, x0:x1]
        self.lisse = cv2.GaussianBlur(self.ref, (0, 0), 1.3).astype(np.float32)
        self.gris = cv2.cvtColor(self.ref, cv2.COLOR_RGB2GRAY)

    def vue(self, H, image):
        """L'objet de l'image, redressé comme dans la photo."""
        return cv2.warpPerspective(image, H, (self.l, self.h), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)

    def accord(self, H, image):
        """Ressemblance des couleurs et du dessin, de -1 à 1 ; le quart le moins ressemblant (doigts devant) ne compte pas."""
        v = cv2.GaussianBlur(self.vue(H, image), (0, 0), 1.3).astype(np.float32)
        ecart = np.abs((v - np.median(v, (0, 1))) - (self.lisse - np.median(self.lisse, (0, 1)))).sum(2)
        garde = ecart <= np.quantile(ecart, 0.75)
        a, b = self.lisse[garde], v[garde]
        teinte = np.abs(np.median(a, 0) - np.median(b, 0)).max()  # autre objet de même dessin
        a, b = a - a.mean(0), b - b.mean(0)
        return float((a * b).sum() / (np.sqrt((a * a).sum() * (b * b).sum()) + 1e-6)) - max(0.0, teinte - 45) / 100

    def dessin(self, H, image):
        """Ressemblance du dessin fin seul, sans les grandes couleurs : une robe rouge n'est pas une boîte rouge."""
        fin = lambda x: x - cv2.GaussianBlur(x, (0, 0), 8)
        a, b = fin(self.lisse), fin(cv2.GaussianBlur(self.vue(H, image), (0, 0), 1.3).astype(np.float32))
        return float((a * b).sum() / (np.sqrt((a * a).sum() * (b * b).sum()) + 1e-6))

    def ajuster(self, H, image, gris):
        """Place exacte autour de H : l'image redressée est calée sur la photo."""
        for mode, n in ((cv2.MOTION_AFFINE, 25), (cv2.MOTION_HOMOGRAPHY, 20)):
            W = np.eye(3, dtype=np.float32)
            v = cv2.warpPerspective(gris, H, (self.l, self.h), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
            try:
                _, w = cv2.findTransformECC(self.gris, v, W[:2] if mode == cv2.MOTION_AFFINE else W, mode, (3, n, 1e-4), None, 5)
            except cv2.error:
                continue
            W[: w.shape[0]] = w
            essai = H @ W.astype(np.float64)
            if self.bonne(essai, image) and self.accord(essai, image) > self.accord(H, image):
                H = essai / essai[2, 2]
        return H

    def bonne(self, H, image):
        return _plausible(_quad(H, self.l, self.h), self.l, self.h, image.shape[1], image.shape[0])

    def suivant(self, H, avant, gris, image):
        """Place dans l'image d'à côté : déplacement des points de l'objet, puis ajustement sur la photo."""
        essais = [H]
        masque = np.zeros(avant.shape, np.uint8)
        cv2.fillConvexPoly(masque, _quad(H, self.l, self.h).round().astype(np.int32), 255)
        p = cv2.goodFeaturesToTrack(avant, 80, 0.01, 4, mask=masque)
        if p is not None and len(p) >= 6:
            q, ok, _ = cv2.calcOpticalFlowPyrLK(avant, gris, p, None, winSize=(25, 25), maxLevel=4)
            r, ok2, _ = cv2.calcOpticalFlowPyrLK(gris, avant, q, None, winSize=(25, 25), maxLevel=4)
            bons = (ok.ravel() == 1) & (ok2.ravel() == 1) & (np.linalg.norm((p - r).reshape(-1, 2), axis=1) < 1.5)
            if bons.sum() >= 6:
                A, _ = cv2.estimateAffinePartial2D(p[bons], q[bons], ransacReprojThreshold=2.0)
                if A is not None:
                    E = np.vstack([A, [0, 0, 1]]) @ H
                    # Objet immobile : un seul essai suffit
                    essais = [H, E] if np.abs(_quad(E, self.l, self.h) - _quad(H, self.l, self.h)).max() > 0.5 else [H]
        essais = [self.ajuster(e, image, gris) for e in essais if self.bonne(e, image)]
        return max(((self.accord(e, image), e) for e in essais), key=lambda x: x[0], default=(-1.0, H))

    def modeles(self):
        """L'objet de la photo en petit, à plusieurs tailles et inclinaisons, pour le retrouver quand ses lettres ont changé."""
        if not hasattr(self, "_modeles"):
            self._modeles = []
            for e in (0.8, 0.9, 1.0, 1.12, 1.26):
                for angle in (-24, -12, 0, 12, 24):
                    A = cv2.getRotationMatrix2D((self.l / 2, self.h / 2), angle, e / 3)
                    c = cv2.transform(_coins(self.l, self.h), A).reshape(4, 2)
                    A[:, 2] -= c.min(0)
                    taille = tuple(int(v) for v in np.ceil(np.ptp(c, 0)))
                    masque = cv2.warpAffine(np.full(self.gris.shape, 255, np.uint8), A, taille)
                    self._modeles.append((cv2.warpAffine(cv2.GaussianBlur(self.ref, (0, 0), 2), A, taille), (masque > 128).astype(np.uint8), A))
        return self._modeles

    def reconnaitre(self, image, gris, pris):
        """Objet perdu : retrouvé n'importe où dans l'image par sa forme et ses couleurs. Les meilleures places sont essayées,
        sauf celles des autres objets (deux boîtes rouges se ressemblent)."""
        petite = cv2.resize(cv2.GaussianBlur(image, (0, 0), 2), None, fx=1 / 3, fy=1 / 3, interpolation=cv2.INTER_AREA)
        essais = []
        for m, masque, A in self.modeles():
            if m.shape[0] < 12 or m.shape[1] < 12 or m.shape[0] >= petite.shape[0] or m.shape[1] >= petite.shape[1]:
                continue
            c = np.nan_to_num(cv2.matchTemplate(petite, m, cv2.TM_CCOEFF_NORMED, mask=masque), nan=-1, posinf=-1, neginf=-1)
            for _ in range(3):
                _, v, _, (x, y) = cv2.minMaxLoc(c)
                if v < 0.5:
                    break
                essais.append((v, 3 * (A + [[0, 0, x], [0, 0, y]])))
                c[max(0, y - 8): y + 9, max(0, x - 8): x + 9] = -1
        trouves = [(-1.0, None)]
        for _, A in sorted(essais, key=lambda e: -e[0])[:16]:
            H = np.vstack([A, [0, 0, 1]])
            if self.bonne(H, image) and not any(_meme_place(_quad(H, self.l, self.h), q) for q in pris):
                H = self.ajuster(H, image, gris)
                trouves.append((self.accord(H, image), H))
        return max(trouves, key=lambda t: t[0])

    def suivre(self, images, gris, places=None, autres=()):
        """Une place (ou rien) par image, avec sa ressemblance : en avant, puis en arrière dans les trous.
        Second passage (places déjà connues, et celles des autres objets) : une image perdue sur six est fouillée."""
        n = len(images)
        premier = None
        if not places:  # séquence enchaînée : la caméra a pu glisser un peu depuis la photo
            essais = [np.float64([[1, 0, x], [0, 1, y], [0, 0, 1]]) @ self.depart for x in range(-15, 16, 5) for y in range(-15, 16, 5)]
            premier = self.ajuster(max(essais, key=lambda H: self.accord(H, images[0])), images[0], gris[0])
        places = places or [None] * n
        for i in range(n - 1, -1, -6) if premier is None else ():
            if places[i] is None:
                s, e = self.reconnaitre(images[i], gris[i], [q for a in autres if (q := a[i]) is not None])
                if s >= ACCORD + 0.05:
                    places[i] = (s, e)
        for ordre in (range(n), range(n - 1, -1, -1)):
            H, avant = premier, None
            for i in ordre:
                if places[i] is None and H is not None:
                    s, e = self.suivant(H, gris[i if avant is None else avant], gris[i], images[i])
                    if s >= ACCORD:
                        places[i] = (s, e)
                if places[i] is not None:
                    H, avant = places[i][1], i
        return places


def _meme_place(a, b):
    a, b = a.astype(np.float32), b.astype(np.float32)
    return cv2.intersectConvexConvex(a, b)[0] > 0.4 * min(cv2.contourArea(a), cv2.contourArea(b))


def _departager(objets, places):
    """Deux objets au même endroit (boîtes presque pareilles) : seul le plus ressemblant y reste."""
    for i in range(len(places[0]) if places else 0):
        vus = sorted(((p[i][0], k) for k, p in enumerate(places) if p[i]), reverse=True)
        gardes = []
        for _, k in vus:
            q = _quad(places[k][i][1], objets[k].l, objets[k].h)
            if any(_meme_place(q, g) for g in gardes):
                places[k][i] = None
            else:
                gardes.append(q)


def _confirmer(objet, places, images):
    """L'objet pris en main peut être confondu avec un tissu de sa couleur. Une place n'est gardée que si le dessin de
    l'objet y est reconnu, ou l'est juste avant et juste après sans interruption (geste rapide, doigts devant)."""
    n = len(places)
    sur = [bool(p) and objet.dessin(p[1], im) >= DESSIN for p, im in zip(places, images)]
    centre = [_quad(p[1], objet.l, objet.h).mean(0) if p else None for p in places]
    def preuve(i, pas):
        """Distance de l'image sûre la plus proche dans ce sens, sans trou ni saut."""
        for d in range(n):
            j = i + pas * d
            if not 0 <= j < n or places[j] is None or (d and np.linalg.norm(centre[j] - centre[j - pas]) > 0.5 * min(objet.l, objet.h)):
                return n
            if sur[j]:
                return d
        return n
    return [p if p and ((a := preuve(i, -1)) + (b := preuve(i, 1)) <= 16 or min(a, b) <= 1) else None for i, p in enumerate(places)]


def _lisser(places, l, h):
    """Sans tremblement : coins moyennés sur les images voisines, moins quand l'objet va vite. Vitesse en plus (flou)."""
    n = len(places)
    q = np.array([_quad(p[1], l, h) if p else np.full((4, 2), np.nan) for p in places])
    # Un objet ne saute pas de la moitié de sa taille en une image : le suivi est passé sur un autre qui lui ressemble
    saut = [bool(places[i] and places[i - 1]) and np.linalg.norm((q[i] - q[i - 1]).mean(0)) > 0.5 * min(l, h) for i in range(1, n)] + [False]
    coupe = lambda i, j: saut[min(i, j)]  # entre deux images voisines
    sortie = [None] * n
    for i in range(n):
        if places[i] is None:
            continue
        voisins = [q[j] - q[i] for j in (i - 1, i + 1) if 0 <= j < n and places[j] and not coupe(i, j)]
        vitesse = max((np.abs(v).max() for v in voisins), default=0.0)
        sigma = 3.0 if vitesse < 1.0 else 1.2 if vitesse < 4 else 0.6
        poids, somme = 0.0, np.zeros((4, 2))
        for sens in (range(i, n), range(i - 1, -1, -1)):
            for j in sens:
                if places[j] is None or abs(j - i) > 8 or (j != i and coupe(j, j - 1 if j > i else j + 1)):
                    break
                p = np.exp(-((j - i) ** 2) / (2 * sigma**2))
                poids, somme = poids + p, somme + p * q[j]
        depl = np.mean([np.linalg.norm(v.mean(0)) for v in voisins]) if voisins else 0.0
        # L'objet perdu ou retrouvé en cours de clip : ses lettres arrivent et partent en trois images, pas d'un coup
        bord = min((abs(j - i) for j in range(max(0, i - 3), min(n, i + 4)) if places[j] is None or (j != i and coupe(j, j - 1 if j > i else j + 1))), default=4)
        sortie[i] = (somme / poids, depl, min(1.0, bord / 4))
    return sortie


def _ecriture(objet, fond, e):
    """0 à 1 : là où l'écriture de la photo se lit encore dans l'image (contour de la personne trop large d'un côté). Des cheveux ou
    une main passés devant ne ressemblent plus à la photo : ils restent."""
    a, b = (cv2.GaussianBlur(cv2.cvtColor(x.clip(0, 255).astype(np.uint8), cv2.COLOR_RGB2GRAY).astype(np.float32), (0, 0), 1.2 * e) for x in (objet, fond))
    m = lambda x: cv2.GaussianBlur(x, (0, 0), 6 * e)
    ma, mb = m(a), m(b)
    va, vb = m(a * a) - ma * ma, m(b * b) - mb * mb
    accord = (m(a * b) - ma * mb) / np.sqrt(np.maximum(va * vb, 1e-3))
    vu = ((accord > 0.6) & (va > 60) & (vb > 60)).astype(np.float32)
    return cv2.GaussianBlur(cv2.dilate(vu, np.ones((5, 5), np.uint8)), (0, 0), 1.5)


def _poser(image, grand, coins, depl, force, echelle, caches=None):
    """La surface de la photo remise sur l'objet : (zone, couleurs, opacité). caches : la personne devant l'objet, dans la photo
    (à la place de l'objet) et dans l'image, puis leurs têtes ; rien n'est remis à ces endroits, sauf l'écriture encore visible."""
    hr, lr = grand.shape[:2]
    H = cv2.getPerspectiveTransform(_coins(lr, hr).reshape(4, 2), (coins * echelle).astype(np.float32))
    H2, L2 = image.shape[:2]
    c = coins * echelle
    x0, y0 = np.maximum(np.floor(c.min(0)).astype(int) - 24, 0)
    x1, y1 = np.minimum(np.ceil(c.max(0)).astype(int) + 24, (L2, H2))
    if x1 - x0 < 8 or y1 - y0 < 8:
        return None
    vite = depl * float(echelle.mean())
    T = np.float64([[1, 0, -x0], [0, 1, -y0], [0, 0, 1]]) @ H
    taille = (int(x1 - x0), int(y1 - y0))
    objet = cv2.warpPerspective(grand, T, taille, flags=cv2.INTER_AREA if np.ptp(c, 0).max() < max(lr, hr) else cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
    plein = np.zeros((hr, lr), np.float32)
    mx, my = max(1, round(lr * MARGE)), max(1, round(hr * MARGE))
    plein[my:-my, mx:-mx] = 1
    dedans = cv2.warpPerspective(plein, T, taille, flags=cv2.INTER_LINEAR)
    if caches:
        sur_objet = lambda m: cv2.warpPerspective(cv2.resize(m, (lr, hr), interpolation=cv2.INTER_LINEAR), T, taille, flags=cv2.INTER_LINEAR)
        sur_image = lambda m: cv2.resize(m, (L2, H2), interpolation=cv2.INTER_LINEAR)[y0:y1, x0:x1]
        personne = 1 - (1 - sur_objet(caches[0])) * (1 - sur_image(caches[1]))
        tete = np.maximum(sur_objet(caches[2]), sur_image(caches[3]))
        dedans *= 1 - personne * (1 - _ecriture(objet, image[y0:y1, x0:x1], max(L2, H2) / 1080) * (1 - tete))
    if vite > 5:  # geste rapide : aussi flou que l'image de Wan
        objet = cv2.GaussianBlur(objet, (0, 0), min(4.0, vite * 0.12))
    fond = image[y0:y1, x0:x1].astype(np.float32)
    # Ce qui est devant (doigts) : la couleur moyenne, sans les lettres, n'est pas celle de l'objet
    flou = lambda im, s: cv2.GaussianBlur(im, (0, 0), s)
    ecart = flou(fond, 5) - flou(objet, 5)
    sur = dedans > 0.5
    if sur.sum() < 200:
        return None
    teinte = np.median(ecart[sur], 0)
    if np.abs(teinte).max() > 70:  # toute la surface a une autre couleur : l'objet n'est pas là
        return None
    ecart = np.abs(ecart - teinte).max(2)
    libre = np.clip((48 - ecart) / 14, 0, 1) * dedans
    libre = cv2.erode(libre, np.ones((5, 5), np.uint8))
    if libre.sum() < 0.25 * dedans.sum():
        return None
    # Lumière de la vidéo : différence de couleur très lissée, calculée seulement là où l'objet se voit
    # (au quart de la taille : même résultat, bien plus vite)
    petit = lambda im: cv2.resize(im, (max(2, taille[0] // 4), max(2, taille[1] // 4)), interpolation=cv2.INTER_AREA)
    poids = flou(petit(libre), 3.5)[..., None] + 1e-3
    lumiere = cv2.resize(flou(petit((fond - objet) * libre[..., None]), 3.5) / poids, taille, interpolation=cv2.INTER_LINEAR)
    return (x0, y0, x1, y1), objet + lumiere, flou(libre, 1.5) * force


def cadrer(photo, boites, l, h):
    """La photo entière (PIL) au cadrage l x h du clip, sans la réduire (comme ImageOps.fit), et ses boîtes (0 à 1000) dans ce cadre."""
    L, H = photo.size
    cl, ch = min(L, H * l / h), min(H, L * h / l)
    x0, y0 = (L - cl) / 2, (H - ch) / 2
    vue = np.asarray(photo.crop((round(x0), round(y0), round(x0 + cl), round(y0 + ch))))
    return vue, [[(a * L / 1000 - x0) / cl, (b * H / 1000 - y0) / ch, (c * L / 1000 - x0) / cl, (d * H / 1000 - y0) / ch] for a, b, c, d in boites]


def fideliser(images, photo, boites, taille=None):
    """images : liste d'images RGB (numpy) d'un clip ; photo : la photo d'origine, au même cadrage et aussi grande que possible ;
    boites : [x0, y0, x1, y1] de 0 à 1 dans cette photo ; taille : (largeur, hauteur) rendue.
    Renvoie (images, part des images où chaque objet a été remis)."""
    h, l = images[0].shape[:2]
    taille = taille or (l, h)
    echelle = np.float64([taille[0] / l, taille[1] / h])
    petite = cv2.resize(photo, (l, h), interpolation=cv2.INTER_AREA)
    gris = [cv2.cvtColor(im, cv2.COLOR_RGB2GRAY) for im in images]
    debut = time.time()
    objets = []
    for b in boites:
        x0, y0, x1, y1 = (int(round(v * k)) for v, k in zip(b, (l, h, l, h)))
        x0, y0, x1, y1 = max(0, x0), max(0, y0), min(l, x1), min(h, y1)
        if x1 - x0 >= 16 and y1 - y0 >= 16:
            objets.append((Objet(petite, (x0, y0, x1, y1)), photo[round(y0 * photo.shape[0] / h): round(y1 * photo.shape[0] / h), round(x0 * photo.shape[1] / l): round(x1 * photo.shape[1] / l)]))
    with ThreadPoolExecutor(6) as p:
        places = list(p.map(lambda o: o[0].suivre(images, gris), objets))
        seuls = [o for o, _ in objets]
        _departager(seuls, places)
        quads = [[_quad(x[1], o.l, o.h) if x else None for x in pl] for o, pl in zip(seuls, places)]
        manque = [k for k, pl in enumerate(places) if None in pl]
        for k, pl in zip(manque, p.map(lambda k: seuls[k].suivre(images, gris, list(places[k]), quads[:k] + quads[k + 1:]), manque)):
            places[k] = pl
        _departager(seuls, places)
        places = list(p.map(lambda k: _confirmer(seuls[k], places[k], images), range(len(seuls))))
    places = [_lisser(pl, o.l, o.h) for pl, (o, _) in zip(places, objets)]

    # Écran ou affiche derrière quelqu'un : la personne n'est jamais recouverte (un produit tenu en main n'est pas concerné)
    derriere, corps, eux = {}, None, []
    try:
        import devant

        gens = devant.gens(petite) if any(any(pl) for pl in places) else []
        for k, o in enumerate(seuls):
            if g := devant.devant_objet(gens, (o.x, o.y, o.x + o.l, o.y + o.h)):
                eux += g
                derriere[k] = [m[o.y : o.y + o.h, o.x : o.x + o.l] for m in (devant.silhouette(petite, g), devant.tetes(petite, g))]
        if derriere:
            corps, tetes = devant.silhouettes(images, eux)
            print(f"Personne devant {len(derriere)} objet(s) imprimé(s) : laissée comme Wan l'a faite", flush=True)
    except Exception as x:
        print(f"Personne devant l'objet non cherchée : {x}", flush=True)

    suivi = time.time() - debut

    def finir(i):
        im = images[i] if taille == (l, h) else cv2.resize(images[i], taille, interpolation=cv2.INTER_LANCZOS4)
        im = im.copy()
        for k, ((o, grand), pl) in enumerate(zip(objets, places)):
            pose = _poser(im, grand, *pl[i], echelle, (derriere[k][0], corps[i], derriere[k][1], tetes[i]) if k in derriere else None) if pl[i] else None
            if pose:
                (x0, y0, x1, y1), couleurs, a = pose
                a = a[..., None]
                im[y0:y1, x0:x1] = (im[y0:y1, x0:x1] * (1 - a) + couleurs * a).clip(0, 255).round().astype(np.uint8)
        return im

    with ThreadPoolExecutor(6) as p:
        sorties = list(p.map(finir, range(len(images))))
    print(f"Textes de la photo remis : suivi {suivi:.1f} s, pose {time.time() - debut - suivi:.1f} s", flush=True)
    return sorties, [round(sum(x is not None for x in pl) / len(images), 2) for pl in places]
