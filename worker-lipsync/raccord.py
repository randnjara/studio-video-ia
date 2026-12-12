"""Raccord d'un lip-sync doublé sur un clip « Visage fidèle » (VACE). Sans carte graphique, testable seul.

InfiniteTalk ne reprend l'image du clip source qu'au début de chaque fenêtre de ~3 s ; entre deux, il invente le
mouvement, et ses couleurs dérivent (peau, uniforme, ciel). Deux corrections, image par image :

- couleurs : chaque image prend la moyenne et l'écart-type (espace Lab) de l'image du clip source au même instant,
  lissés dans le temps pour ne pas clignoter ;
- fin du plan : les dernières images glissent vers celles du clip source, pour que le plan finisse exactement sur la
  dernière image du clip VACE, qui est aussi la première du plan suivant (les clips VACE s'enchaînent).
"""

import cv2
import numpy as np

# Images du fondu de fin (0,6 s à 25 images/s)
FONDU_FIN = 15
# Lissage des statistiques de couleur d'une image à l'autre (0 : aucun, proche de 1 : très lissé)
LISSAGE = 0.6
# Force de la correction de couleur (1 : couleurs du clip source)
FORCE_COULEUR = 0.85


def recadrer(image, largeur, hauteur):
    """Comme InfiniteTalk (resize_and_centercrop) : agrandie pour couvrir largeur × hauteur, puis coupée au centre."""
    h, w = image.shape[:2]
    if (w, h) == (largeur, hauteur):
        return image
    echelle = max(hauteur / h, largeur / w)
    nw, nh = int(np.ceil(w * echelle)), int(np.ceil(h * echelle))
    image = cv2.resize(image, (nw, nh), interpolation=cv2.INTER_AREA if echelle < 1 else cv2.INTER_CUBIC)
    x, y = (nw - largeur) // 2, (nh - hauteur) // 2
    return image[y : y + hauteur, x : x + largeur]


def lire_images(chemin, largeur, hauteur):
    """Images RGB uint8 d'une vidéo, cadrées comme le lip-sync (largeur × hauteur)."""
    capture = cv2.VideoCapture(chemin)
    images = []
    while True:
        ok, image = capture.read()
        if not ok:
            break
        images.append(cv2.cvtColor(recadrer(image, largeur, hauteur), cv2.COLOR_BGR2RGB))
    capture.release()
    return images


def _stats(lab):
    l = lab.reshape(-1, 3)
    return l.mean(axis=0), l.std(axis=0) + 1e-3


def corriger_couleurs(images, source, force=FORCE_COULEUR, lissage=LISSAGE):
    """Couleurs de chaque image ramenées vers l'image du clip source au même instant (transfert de Reinhard en Lab)."""
    if not source:
        return images
    sortie = []
    lisse = None
    for i, image in enumerate(images):
        ref = source[min(i, len(source) - 1)]
        lab = cv2.cvtColor(image, cv2.COLOR_RGB2LAB).astype(np.float32)
        m, s = _stats(lab)
        mr, sr = _stats(cv2.cvtColor(ref, cv2.COLOR_RGB2LAB).astype(np.float32))
        cible = np.concatenate([mr - m, sr / s])
        lisse = cible if lisse is None else lissage * lisse + (1 - lissage) * cible
        decalage, echelle = lisse[:3], lisse[3:]
        corrige = (lab - m) * echelle + m + decalage
        corrige = lab + force * (corrige - lab)
        sortie.append(cv2.cvtColor(np.clip(corrige, 0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB))
    return sortie


def fondre_fin(images, source, nombre=FONDU_FIN):
    """Les « nombre » dernières images glissent vers le clip source : la dernière est celle du clip source."""
    if not source or not images:
        return images
    n = min(nombre, len(images), len(source))
    sortie = list(images)
    total = len(images)
    for k in range(n):
        i = total - n + k
        t = (k + 1) / n
        alpha = t * t * (3 - 2 * t)  # départ et arrivée en douceur
        # Alignées sur la fin : la dernière image rendue est la dernière du clip source (départ du plan suivant)
        ref = source[len(source) - n + k].astype(np.float32)
        sortie[i] = np.clip(images[i].astype(np.float32) * (1 - alpha) + ref * alpha, 0, 255).astype(np.uint8)
    return sortie


def raccorder(images, chemin_source, nombre):
    """Lip-sync (liste d'images RGB) recalé sur le clip source : couleurs puis fin. « nombre » : images de la vidéo
    rendue (le clip source, déjà à 25 images/s, est complété par sa dernière image s'il est plus court)."""
    if not images:
        return images
    hauteur, largeur = images[0].shape[:2]
    source = lire_images(chemin_source, largeur, hauteur)
    if not source:
        return images
    images = list(images)[:nombre]
    return fondre_fin(corriger_couleurs(images, source), source)


def lire_natif(chemin):
    """Images RGB uint8 d'une vidéo, à sa taille d'origine."""
    capture = cv2.VideoCapture(chemin)
    images = []
    while True:
        ok, image = capture.read()
        if not ok:
            break
        images.append(cv2.cvtColor(image, cv2.COLOR_BGR2RGB))
    capture.release()
    return images


def doubler_sur_source(images, chemin_source, nombre, cote=None, cadre=None):
    """Plan final d'un lip-sync doublé sur un clip VACE. Une personne : le lip-sync entier, couleurs du clip VACE.
    Plusieurs personnes (« cote », « cadre ») : le lip-sync a été fait sur un recadrage de celle qui parle, et sa
    bouche est reposée sur son visage dans l'image VACE entière (voir bouche.py)."""
    from bouche import boites_visage, incruster_bouche, recaler

    images = list(images)[:nombre]
    if not images:
        return images
    source = lire_natif(chemin_source)
    if not source:
        return images
    if cote and cadre:
        # Plusieurs personnes : le lip-sync a été fait sur un recadrage autour de celle qui parle ; sa bouche revient
        # sur son visage dans l'image entière, les autres restent celles du clip VACE
        x, y, l, h = cadre
        H, W = source[0].shape[:2]
        vace = [im[: H // 2 * 2, : W // 2 * 2] for im in recaler(source, len(images))]
        hauteur, largeur = images[0].shape[:2]
        petites = [recadrer(im[y : y + h, x : x + l], largeur, hauteur) for im in vace]
        final = incruster_bouche(corriger_couleurs(images, petites), vace, cote, boites_visage(vace, cote))
        if final is not None:
            return final
        print("Visage de la personne qui parle introuvable : lip-sync du recadrage gardé")
        return images
    # Une personne : le lip-sync entier, couleurs ramenées sur le clip VACE. Pas de fondu de fin (il superposait deux
    # poses) : le plan suivant part de la dernière image de ce lip-sync (voir poser_depart), le raccord est exact
    hauteur, largeur = images[0].shape[:2]
    return corriger_couleurs(images, lire_images(chemin_source, largeur, hauteur))


def poser_depart(chemin_source, chemin_image, sortie, nombre=3):
    """Clip source dont les « nombre » premières images sont remplacées par l'image de départ (dernière image du
    lip-sync du plan précédent) : InfiniteTalk commence sur elle, donc exactement là où le plan précédent finit. Les
    fenêtres suivantes reprennent les images du clip VACE (visage, tenue, décor)."""
    from video import ecrire_mp4_muet

    source = lire_natif(chemin_source)
    depart = cv2.imread(chemin_image)
    if not source or depart is None:
        return chemin_source
    hauteur, largeur = source[0].shape[:2]
    depart = cv2.cvtColor(recadrer(depart, largeur, hauteur), cv2.COLOR_BGR2RGB)
    images = [depart] * min(nombre, len(source)) + source[nombre:]
    ecrire_mp4_muet(iter(images), len(images), largeur // 2 * 2, hauteur // 2 * 2, sortie, qualite=12)
    return sortie


def bouche_seule(images, chemin_source, nombre, cote=None, cadre=None, secours=False):
    """« Création rapide » avec paroles : le clip d'action garde TOUTES ses images (gestes, coups, décor) ; seul le bas
    du visage de la personne qui parle vient du lip-sync (« cote » / « cadre » : elle a été recadrée quand elles sont
    plusieurs). Visage introuvable ou mal aligné : le clip d'action est gardé tel quel, jamais les gestes inventés par
    le lip-sync."""
    from bouche import boites_visage, incruster_bouche, recaler

    source = lire_natif(chemin_source)
    if not source:
        return list(images)[:nombre]
    H, W = source[0].shape[:2]
    action = [im[: H // 2 * 2, : W // 2 * 2] for im in recaler(source, nombre)]
    images = list(images)[:nombre]
    if not images:
        return action
    hauteur, largeur = images[0].shape[:2]
    if cadre:
        x, y, l, h = cadre
        petites = [recadrer(im[y : y + h, x : x + l], largeur, hauteur) for im in action]
    else:
        petites = [recadrer(im, largeur, hauteur) for im in action]
    final = incruster_bouche(corriger_couleurs(images, petites), action, cote, boites_visage(action, cote))
    if final is None and secours:
        # Page Plans en 720p / 1080p : visage introuvable, on garde le doublage habituel (bouche qui bouge, en 480p)
        print(f"Bouche non posée ({cote or 'visage principal'}) : doublage habituel")
        return doubler_sur_source(images, chemin_source, nombre, cote, cadre)
    if final is None:
        print(f"Bouche non posée ({cote or 'visage principal'}) : clip d'action gardé tel quel")
        return action
    return final
