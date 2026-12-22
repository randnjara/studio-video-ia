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
    y0, x0 = np.unravel_index(int(totaux.argmax()), totaux.shape)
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
