"""Place exacte d'un objet dans une photo, par comparaison avec la même photo où il a été retiré.

L'IA qui lit la photo donne une place approchée (parfois décalée d'une demi-boîte) : elle sert seulement à choisir la bonne
zone parmi celles qui ont changé (le retrait retouche parfois un peu le bord d'une table, un reflet…)."""

import numpy as np
from PIL import Image, ImageFilter

LARGEUR = 320
PART_BORD = 0.6
ECART_MAX = 0.16  # distance au plus entre la place approchée et la zone changée (part de la largeur)


def place_exacte(photo, vide, indice):
    """[x0, y0, x1, y1] de 0 à 1000 ; « indice » si aucune zone changée ne convient."""
    h = round(photo.height * LARGEUR / photo.width)

    def petite(image):
        return np.asarray(image.convert("RGB").resize((LARGEUR, h), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.5)), dtype=np.float32)

    a, b = petite(photo), petite(vide)
    # Petit décalage entre les deux images toléré : le plus petit écart parmi les voisins
    d = np.min([np.abs(a - np.roll(b, (y, x), (0, 1))).mean(2) for y in range(-3, 4) for x in range(-3, 4)], axis=0)
    cx, cy = (indice[0] + indice[2]) / 2000 * LARGEUR, (indice[1] + indice[3]) / 2000 * h
    taille = max(indice[2] - indice[0], (indice[3] - indice[1]) * h / LARGEUR) / 1000 * LARGEUR
    proche = np.zeros_like(d, dtype=bool)
    rayon = ECART_MAX * LARGEUR + taille
    proche[max(0, int(cy - rayon)) : int(cy + rayon), max(0, int(cx - rayon)) : int(cx + rayon)] = True
    d = np.where(proche, d, 0)
    if d.max() < 18:
        return list(indice)
    # Fenêtre de la taille annoncée, posée là où l'image a le plus changé : les voisins, à peine déplacés, comptent peu
    l0, h0 = max(4, (indice[2] - indice[0]) / 1000 * LARGEUR), max(4, (indice[3] - indice[1]) / 1000 * h)
    lf, hf = int(round(l0)), int(round(h0))
    somme = np.pad(d, ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    totaux = somme[hf:, lf:] - somme[:-hf, lf:] - somme[hf:, :-lf] + somme[:-hf, :-lf]
    # Deux voisins retirés ensemble : celui que l'IA a désigné l'emporte
    vy, vx = np.mgrid[: totaux.shape[0], : totaux.shape[1]]
    loin = ((vx + lf / 2 - cx) / lf) ** 2 + ((vy + hf / 2 - cy) / (1.5 * hf)) ** 2
    y0, x0 = np.unravel_index(int((totaux * np.exp(-0.5 * loin)).argmax()), totaux.shape)
    y1, x1 = y0 + hf, x0 + lf

    def etendre(profil, a, b, maxi):
        """Bords réels : tant que la colonne (ou la ligne) a changé au moins à moitié autant que le milieu."""
        seuil = PART_BORD * float(np.median(profil[a:b]))
        while a > 0 and b - a < maxi and profil[a - 1] > seuil:
            a -= 1
        while b < len(profil) and b - a < maxi and profil[b] > seuil:
            b += 1
        while b - a > 4 and profil[a] <= seuil:
            a += 1
        while b - a > 4 and profil[b - 1] <= seuil:
            b -= 1
        return a, b

    x0, x1 = etendre(d[y0:y1].mean(0), x0, x1, 1.6 * lf)
    y0, y1 = etendre(d[:, x0:x1].mean(1), y0, y1, 1.6 * hf)
    return [round(1000 * float(v)) for v in (x0 / LARGEUR, y0 / h, x1 / LARGEUR, y1 / h)]


def vers_cadre(boite, photo, cadre):
    """Boîte lue sur la photo d'origine → même endroit dans la vidéo, qui la remplit et en coupe les bords (0 à 1000).
    photo, cadre : (largeur, hauteur)."""
    k = max(cadre[0] / photo[0], cadre[1] / photo[1])
    dx, dy = (photo[0] * k - cadre[0]) / 2, (photo[1] * k - cadre[1]) / 2
    b = [boite[0] * photo[0] * k / 1000 - dx, boite[1] * photo[1] * k / 1000 - dy, boite[2] * photo[0] * k / 1000 - dx, boite[3] * photo[1] * k / 1000 - dy]
    return [min(1000, max(0, round(1000 * v / cadre[i % 2]))) for i, v in enumerate(b)]


def ecart(a, b, largeur=LARGEUR):
    """Différence (0 à 255) de deux images du même cadre, petit décalage toléré. Rend aussi l'échelle utilisée."""
    h = round(a.height * largeur / a.width)
    petite = lambda i: np.asarray(i.convert("RGB").resize((largeur, h), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.5)), dtype=np.float32)  # noqa: E731
    x, y = petite(a), petite(b)
    return np.min([np.abs(x - np.roll(y, (v, u), (0, 1))).mean(2) for v in range(-3, 4) for u in range(-3, 4)], axis=0)


def note_retrait(photo, vide, indice):
    """Le bon objet est-il retiré ? (note : 0 = parfait, place exacte). Un voisin emporté compte peu : « poser_vide » le rend."""
    d = ecart(photo, vide)
    h, l = d.shape
    larg, haut = (indice[2] - indice[0]) * l / 1000, (indice[3] - indice[1]) * h / 1000
    place = place_exacte(photo, vide, indice)
    y0, y1 = int(place[1] * h / 1000), max(int(place[3] * h / 1000), int(place[1] * h / 1000) + 4)
    change = d[y0:y1].mean(0) > 16  # par colonne, à la hauteur de l'objet
    cx, cy = (place[0] + place[2]) * l / 2000, (place[1] + place[3]) * h / 2000
    a = b = min(l - 1, max(0, int(cx)))
    if not change[a]:
        return 9.0, place  # rien n'a été retiré ici
    while a > 0 and change[max(0, a - 2) : a].any():
        a -= 1
    while b < l - 1 and change[b + 1 : b + 3].any():
        b += 1
    autour = change[max(0, int(cx - 4 * larg)) : int(cx + 4 * larg)].sum()
    vise_x, vise_y = (indice[0] + indice[2]) * l / 2000, (indice[1] + indice[3]) * h / 2000
    note = abs(np.log((b - a + 1) / larg)) + 0.2 * max(0, autour - (b - a + 1)) / larg + 0.6 * abs(cx - vise_x) / larg + 0.3 * abs(cy - vise_y) / haut
    return float(note), place


def garder_source(source, image):
    """L'image refaite, là où elle a vraiment changé (le bras, la main) ; partout ailleurs, la source intacte : le visage,
    les vêtements et le décor ne sont jamais redessinés."""
    import cv2

    d = ecart(source, image)
    k = LARGEUR / 40
    m = cv2.morphologyEx((d > 14).astype("uint8"), cv2.MORPH_OPEN, np.ones((3, 3), "uint8"))
    n, zones, tailles, _ = cv2.connectedComponentsWithStats(m)
    for i in range(1, n):
        if tailles[i][4] < 0.0012 * m.size:
            m[zones == i] = 0
    m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(k) | 1, int(k) | 1)))
    m = cv2.GaussianBlur(m.astype("f4"), (0, 0), k / 5)
    m = cv2.resize(m, source.size, interpolation=cv2.INTER_LINEAR)[..., None]
    a, b = np.asarray(source.convert("RGB"), "f4"), np.asarray(image.convert("RGB"), "f4")
    return Image.fromarray((a * (1 - m) + b * m).round().clip(0, 255).astype("uint8"))
