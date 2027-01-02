"""L'écran uni des tournages : avant le calcul du clip, l'écran de la photo devient une couleur franche ; après, la vraie interface
y est posée. Le moteur vidéo ne peut donc plus inventer une page, et les doigts n'ont aucun reste de l'ancienne autour d'eux : ils
gardent leur forme entière, leurs ongles, leur flou de mouvement, et leur ombre tombe sur la page. Calcul au processeur."""

import cv2
import numpy as np

CLES = {1: (0, 200, 80), 2: (20, 60, 230)}  # vert ; bleu quand la personne porte du vert


def _force(image, k):
    """De combien la couleur k dépasse les deux autres."""
    a, b = (c for c in range(3) if c != k)
    return image[..., k].astype(np.float32) - np.maximum(image[..., a], image[..., b]).astype(np.float32)


def _polygone(q, taille, large=0.0):
    m = np.zeros(taille, np.uint8)
    cv2.fillConvexPoly(m, (q * 16).round().astype(np.int32), 255, cv2.LINE_AA, 4)
    if large >= 1:
        m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * round(large) + 1,) * 2))
    return m


def _cote(q):
    return float(min(np.linalg.norm(q[0] - q[1]), np.linalg.norm(q[0] - q[3])))


def peindre(photo, q, devant=None, gens=None):
    """La photo (RGB) avec son écran uni. devant : ce qui passe devant l'écran (0 à 1) ; gens : la silhouette des personnes, pour
    choisir une couleur qu'elles ne portent pas. Rend l'image et la couleur."""
    autour = (gens > 0.5) & (_polygone(q, photo.shape[:2], 0.08 * _cote(q)) == 0) if gens is not None else None
    vert = float((_force(photo, 1)[autour] > 45).mean()) if autour is not None and autour.any() else 0.0
    couleur = CLES[2 if vert > 0.02 else 1]
    m = _polygone(q, photo.shape[:2])
    # Coins arrondis et encoche : le noir du cadre qui entre un peu dans l'écran reste
    noir = ((photo.max(2) < 60) & (m > 0)).astype(np.uint8)
    _, parts, stats, _ = cv2.connectedComponentsWithStats(noir)
    bord = (m > 0) & (cv2.erode(m, np.ones((3, 3), np.uint8)) == 0)
    aire = (m > 0).sum()
    garde = np.isin(parts, [n for n in range(1, len(stats)) if stats[n, 4] < 0.04 * aire and (bord & (parts == n)).any()])
    a = m.astype(np.float32) / 255 * (1 - cv2.GaussianBlur(garde.astype(np.float32), (3, 3), 0))
    if devant is not None:
        a = a * (1 - devant)
    a = a[..., None]
    return (photo * (1 - a) + np.float32(couleur) * a).round().clip(0, 255).astype(np.uint8), couleur


def voile(image, q, couleur):
    """(part de l'écran visible en chaque point, sa couleur réelle dans cette image). 1 : l'écran seul ; entre les deux : bord flou d'un
    doigt, ou son ombre. None quand la couleur n'y est plus."""
    k = int(np.argmax(couleur))
    l, zone = _cote(q), _polygone(q, image.shape[:2])
    f = _force(image, k)
    dedans = (zone > 127) & (f > 0.45 * (couleur[k] - max(c for i, c in enumerate(couleur) if i != k)))
    if dedans.sum() < 0.12 * (zone > 127).sum():
        return None
    vraie = np.median(image[dedans], 0).astype(np.float32)
    a = np.clip(f / max(20.0, float(_force(vraie[None, None], k)[0, 0]) * 0.96), 0, 1)
    a[a < 0.04] = 0
    # Un peu plus large que l'écran suivi, sans sauter le cadre
    large = _polygone(q, image.shape[:2], 0.06 * l) > 0
    _, parts = cv2.connectedComponents(((a > 0.3) & large).astype(np.uint8))
    bons = np.unique(parts[dedans])
    pris = np.isin(parts, bons[bons > 0])
    a = a * (cv2.dilate(pris.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0)
    # Une main vient du dehors : ce qui flotte au milieu de l'écran est un dessin du moteur, pas un doigt
    plein = ((a < 0.5) & (zone > 127)).astype(np.uint8)
    nb, parts, stats, _ = cv2.connectedComponentsWithStats(plein)
    bord = (zone > 127) & (cv2.erode(zone, np.ones((5, 5), np.uint8)) < 128)
    touche = np.unique(parts[bord])
    for n in range(1, nb):
        if n not in touche:
            x, y, w, h = stats[n, :4]
            z = (slice(max(0, y - 3), y + h + 3), slice(max(0, x - 3), x + w + 3))
            a[z] = np.where((zone[z] > 127) & (cv2.dilate((parts[z] == n).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0), 1.0, a[z])
    return a, vraie


def recaler(images, places, couleur):
    """Les places suivies, ramenées sur les vrais bords de la couleur unie : rien de l'interface ne passe sous le cadre, rien ne tourne.
    Un bord caché par une main se déduit des autres : un écran garde sa forme."""
    k = int(np.argmax(couleur))
    sortie, ref = np.array(places, np.float64), None
    for i, (image, q) in enumerate(zip(images, sortie)):
        vu = voile(image, q, couleur)
        if vu is None:
            continue
        a = (_force(image, k) / max(20.0, float(_force(vu[1][None, None], k)[0, 0]))).astype(np.float32)
        for _ in range(2):
            bords = [_bord(a, q[c], q[(c + 1) % 4], _cote(q)) for c in range(4)]
            suivi = _meme_forme(ref if ref is not None else q, bords)
            if suivi is None:
                break
            droites = []
            for c, b in enumerate(bords):
                A, B = suivi[c], suivi[(c + 1) % 4]
                droites.append((b[0], b[1]) if b is not None and b[2][1] - b[2][0] > 0.6 else (A, (B - A) / max(1e-6, np.linalg.norm(B - A))))
            neuf = np.array([_croix(droites[c - 1], droites[c]) for c in range(4)])
            if np.linalg.norm(neuf - q, axis=1).max() > 0.2 * _cote(q):
                break
            q = neuf
        else:
            sortie[i] = q
            if ref is None and all(b is not None for b in bords):
                ref = q
    n = len(sortie)
    doux = np.array([np.median(sortie[max(0, i - 1): i + 2], 0) if 0 < i < n - 1 else sortie[i] for i in range(n)])
    return np.array([(doux[max(0, i - 1)] + 2 * doux[i] + doux[min(n - 1, i + 1)]) / 4 for i in range(n)])


def _bord(a, A, B, l):
    """La droite où la couleur s'arrête près du côté AB : (point, sens, part du côté où elle se voit). None s'il est trop caché."""
    u, s = np.arange(-0.09 * l, 0.09 * l + 0.25, 0.5), np.linspace(0.08, 0.92, 64)
    d = (B - A) / max(1e-6, np.linalg.norm(B - A))
    dehors = np.array([d[1], -d[0]])
    p = A + s[:, None, None] * (B - A) + u[None, :, None] * dehors
    v = cv2.remap(a, p[..., 0].astype(np.float32), p[..., 1].astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=9) > 0.5
    bon = v[:, :6].all(1) & ~v[:, -1]  # la couleur d'un côté, le cadre de l'autre
    if bon.mean() < 0.25:
        return None
    s, fin = s[bon], u[np.argmin(v, 1)][bon]
    # La droite qui a le plus de points pour elle : un doigt ou une encoche font des écarts
    x, y = np.meshgrid(np.arange(len(s)), np.arange(len(s)), indexing="ij")
    paire = (s[y] - s[x]) > 0.12
    if not paire.any():
        return None
    x, y = x[paire], y[paire]
    pente = (fin[y] - fin[x]) / (s[y] - s[x])
    ok = np.abs(fin[None] - (fin[x][:, None] + pente[:, None] * (s[None] - s[x][:, None]))) < max(0.75, 0.006 * l)
    ok &= (np.abs(pente) < 0.12 * np.linalg.norm(B - A))[:, None]
    m = ok[ok.sum(1).argmax()]
    if m.sum() < 0.2 * 64:
        return None
    pente, reste = np.polyfit(s[m], fin[m], 1)
    P, Q = (A + t * (B - A) + (reste + pente * t) * dehors for t in (0.0, 1.0))
    return P, (Q - P) / max(1e-6, np.linalg.norm(Q - P)), (float(s[m].min()), float(s[m].max()))


def _croix(d1, d2):
    (p, u), (q, v) = d1, d2
    return p + u * np.linalg.solve(np.column_stack([u, -v]), q - p)[0]


def _meme_forme(ref, bords):
    """L'écran de référence glissé, tourné et agrandi pour passer au mieux par les bords vus. None s'ils ne suffisent pas."""
    vus = [c for c in range(4) if bords[c] is not None]
    if not ({0, 2} & set(vus) and {1, 3} & set(vus)):
        return None
    M, y = [], []
    for c in vus:
        p, d, (s0, s1) = bords[c]
        n = np.array([d[1], -d[0]])
        for t in (s0, s1):
            x = ref[c] + t * (ref[(c + 1) % 4] - ref[c])
            M.append([n[0] * x[0] + n[1] * x[1], -n[0] * x[1] + n[1] * x[0], n[0], n[1]])
            y.append(n @ p)
    M, y = np.array(M), np.array(y)
    if {0, 2} <= set(vus) or {1, 3} <= set(vus):
        g = np.linalg.lstsq(M, y, rcond=None)[0]
    else:  # deux bords voisins ne disent pas la taille : elle ne change pas
        M, y = np.vstack([M, [1e3, 0, 0, 0]]), np.append(y, 1e3)
        g = np.linalg.lstsq(M, y, rcond=None)[0]
    return np.column_stack([g[0] * ref[:, 0] - g[1] * ref[:, 1] + g[2], g[1] * ref[:, 0] + g[0] * ref[:, 1] + g[3]])


def poser(image, toile, q, couleur, rect, vu=None):
    """L'interface (toile) à la place de la couleur unie ; doigts, flou et ombres gardés."""
    vu = vu or voile(image, q, couleur)
    if vu is None:
        return None
    a, vraie = vu
    marge = 0.07 * _cote(q) + 4
    x0, y0 = np.maximum(np.floor(q.min(0) - marge).astype(int), 0)
    x1, y1 = np.minimum(np.ceil(q.max(0) + marge).astype(int), (image.shape[1], image.shape[0]))
    T = np.float64([[1, 0, -x0], [0, 1, -y0], [0, 0, 1]]) @ cv2.getPerspectiveTransform(rect, q.astype(np.float32))
    neuf = cv2.warpPerspective(toile, T, (int(x1 - x0), int(y1 - y0)), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
    ici, b = image[y0:y1, x0:x1].astype(np.float32), a[y0:y1, x0:x1, None]
    reste = ici - b * vraie
    k = int(np.argmax(couleur))
    # Presque toute la couleur est là : c'est l'écran, à peine voilé par le flou d'un geste ou à l'ombre d'une main. L'ombre reste, le voile non
    sur = np.clip((b - 0.55) / 0.25, 0, 1)
    reste *= 1 - sur
    b = b + (np.maximum(b, np.clip(ici[..., k: k + 1] / max(1.0, float(vraie[k])), 0, 1)) - b) * sur
    autres = [c for c in range(3) if c != k]
    bord = (b[..., 0] > 0) & (b[..., 0] < 1)
    reste[..., k] = np.where(bord, np.minimum(reste[..., k], np.maximum(reste[..., autres[0]], reste[..., autres[1]])), reste[..., k])
    out = image.copy()
    out[y0:y1, x0:x1] = (np.maximum(reste, 0) + b * neuf).clip(0, 255).round().astype(np.uint8)
    return out


def _endroit(b, coins):
    """Où est cet élément dans l'écran, en mots."""
    H = cv2.getPerspectiveTransform(np.float32(coins), np.float32([[0, 0], [1, 0], [1, 1], [0, 1]])).astype(np.float64)
    x, y = cv2.perspectiveTransform(np.float64([[(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]]).reshape(1, 1, 2), H).ravel()
    haut, cote = ("upper" if y < 0.36 else "lower" if y > 0.64 else ""), ("left" if x < 0.36 else "right" if x > 0.64 else "")
    return f"the {haut} {cote} part".replace("  ", " ") if haut and cote else f"the {haut} middle part" if haut else f"the {cote} side, at mid height," if cote else "the centre"


def consigne(touches, peint, coins=None, quoi="screen", viser=False, souris=None):
    """Ce qui s'ajoute au texte du clip (en anglais) : le geste clair, et l'écran uni."""
    phrases = []
    if souris and touches:  # un ordinateur : la flèche est dessinée par le studio, la main reste sur la souris
        phrases.append({"touchpad": "The fingertips of one hand stay on the touchpad below the keyboard from the first to the last frame, glide a little on it and tap it.",
                        "mouse": "One hand stays on the mouse from the first to the last frame, slides it a little on the table and clicks."}[souris]
                       + " The other arm stays still. The person only looks at the display; no hand, arm or finger ever comes near it or in front of it.")
        touches = None
    for t in touches or []:
        sens = {"up": "upward", "down": "downward", "left": "to the left", "right": "to the right"}.get(t.get("sens") or "", "upward")
        if t.get("geste") in ("scroll", "swipe"):
            de, vers = {"upward": ("lower part", "top"), "downward": ("upper part", "bottom"), "to the left": ("right side", "left edge"), "to the right": ("left side", "right edge")}[sens]
            phrases.append(f"The tip of the index finger lands on the {de} of the {quoi} and pushes {sens} to the {vers} of the {quoi} in one long {'slow ' if t['geste'] == 'scroll' else ''}swipe, always on the glass. Then the hand lifts off and goes away.")
        elif t.get("geste") == "drag" and coins and viser:
            phrases.append(f"The tip of the index finger goes straight to {_endroit(t['boite'], coins)} of the {quoi}, lands there, then slides {sens} on the glass in one steady movement to {_endroit(t['vers'], coins) if t.get('vers') else 'the far end'} of the {quoi}, stops, lifts off and goes away.")
    tapes = [t for t in touches or [] if not t.get("geste")]
    if tapes and coins and (viser or not peint):
        ou = [_endroit(t["boite"], coins) for t in tapes[:3]]
        phrases.append(f"The fingertip or the pointer goes straight to {ou[0]} of the {quoi}, stops there for a moment" + "".join(f", then goes to {x} of the {quoi} and stops there" for x in ou[1:]) + ".")
    if peint:
        phrases.append(f"The display is one plain, uniform, empty surface of a single flat colour from the first to the last frame: no page, no picture, no text and no icon ever appears on it, and nothing is reflected in it.")
    return " ".join(dict.fromkeys(phrases))
