"""Un clip où personne ne bouge est repéré avant d'être livré (18/12/2026 : plan 1 figé, seul le son vivait ; l'utilisateur
l'a découvert après coup, 12 vidéos à refaire). Le déplacement de la caméra est retiré : un lent zoom sur une image fixe ne
compte pas comme un geste. Testable seul : python mouvement.py ; mesure de fichiers : python mouvement.py a.mp4 b.mp4"""

import sys

import numpy as np

# Combat, mesuré sur 18 clips : deux hommes figés devant une cascade 1 à 2 (film du 19/12/2026 : l'eau qui coule passait pour
# un geste), combat presque arrêté 7, vrais combats 25 à 70
FIGE_COMBAT = 12
# Mesuré sur 38 clips d'action et 7 clips calmes (10 % / 1 % de l'image) : clip figé 0,06 / 0,11 ; combat le plus calme
# 0,57 ; personne qui parle presque immobile 0,12 / 0,41
FIGE_CALME = 0.2
# Tout autre sujet : les 0,3 % de l'image qui changent le plus, eau et feuillage effacés. Figés devant une cascade 2 à 4,3
# (combattants, voiture) ; 13 personnes qui parlent 32 à 68 ; 13 clips d'action (chien, danse, cuisine, jus versé…) 73 à 127
FIGE_PARTOUT = 12
SAUT = 18
COTE = 256


def images_reduites(video, par_seconde=8):
    import av
    import cv2

    sortie, suivante = [], 0.0
    with av.open(video) as c:
        for image in c.decode(video=0):
            if image.time is None or image.time + 1e-6 < suivante:
                continue
            suivante += 1 / par_seconde
            petite = cv2.resize(image.to_ndarray(format="gray"), (COTE, COTE), interpolation=cv2.INTER_AREA)
            sortie.append(cv2.GaussianBlur(petite, (0, 0), 2))
    return sortie


def gestes(images):
    """(gestes, détail) : déplacement moyen, en pixels sur 256, des 10 % et des 1 % de l'image qui bougent le plus."""
    import cv2

    y, x = np.mgrid[8:COTE:8, 8:COTE:8]
    plan = np.c_[x.ravel(), y.ravel(), np.ones(x.size)]
    mesures = []
    for a, b in zip(images[:-1], images[1:]):
        flot = cv2.calcOpticalFlowFarneback(a, b, None, 0.5, 4, 25, 3, 7, 1.5, 0)[8:COTE:8, 8:COTE:8].reshape(-1, 2)
        garde = np.ones(len(flot), bool)
        for _ in range(4):  # caméra (déplacement, zoom) : mouvement commun au décor
            camera = np.linalg.lstsq(plan[garde], flot[garde], rcond=None)[0]
            reste = np.linalg.norm(flot - plan @ camera, axis=1)
            garde = reste <= np.median(reste) * 2 + 0.1
        mesures.append((np.percentile(reste, 90), np.percentile(reste, 99)))
    g, d = np.mean(mesures, axis=0) if mesures else (99.0, 99.0)
    return float(g), float(d)


def moyennes(video, duree=0.4, par_seconde=15):
    """Images moyennes de 0,4 s : l'eau, la fumée, les feuilles s'y effacent ; un corps qui bouge y change de place."""
    import av
    import cv2

    k, paquet, sortie, suivante = round(duree * par_seconde), [], [], 0.0
    with av.open(video) as c:
        for image in c.decode(video=0):
            if image.time is None or image.time + 1e-6 < suivante:
                continue
            suivante += 1 / par_seconde
            paquet.append(cv2.resize(image.to_ndarray(format="gray"), (320, 180), interpolation=cv2.INTER_AREA).astype("f4"))
            if len(paquet) == k:
                sortie.append(cv2.GaussianBlur(np.mean(paquet, 0), (0, 0), 2))
                paquet = []
    return sortie


def deplacement(images, part=95):
    """Écart habituel entre deux moyennes qui se suivent, caméra retirée. Médiane : le saut du départ ne compte pas."""
    import cv2

    ecarts = []
    for a, b in zip(images[:-1], images[1:]):
        try:
            _, m = cv2.findTransformECC(a, b, np.eye(2, 3, dtype="f4"), cv2.MOTION_AFFINE, (3, 40, 1e-4), None, 5)
            b = cv2.warpAffine(b, m, (320, 180), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
        except cv2.error:
            pass  # images trop différentes pour être calées : c'est que ça bouge
        ecarts.append(np.percentile(np.abs(a - b)[10:-10, 16:-16], part) / (a.std() + 1) * 50)
    if not ecarts:
        return 99.0
    if part != 95:
        return float(np.median(ecarts))
    # Un combat qui part puis garde la pose (deuxième moitié à 15, bons clips 27 et plus) compte aussi comme figé
    return float(min(np.median(ecarts), 0.6 * np.median(ecarts[len(ecarts) // 2 :])))


def ecart(a, b):
    return float((np.abs(a - b) > 25).mean() * 100)


def depart_saute(video, pas=3):
    """(saut, départ, habituel) : les personnes changent de place d'un coup dans les 3 premières images, au lieu d'y aller.
    Plans enchaînés du 19/12/2026 : sauts 25 à 36 % de l'image, bons départs 0 à 8."""
    import cv2

    c, images = cv2.VideoCapture(video), []
    while len(images) < 400:
        lu, image = c.read()
        if not lu:
            break
        grise = cv2.cvtColor(cv2.resize(image, (320, 180), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
        images.append(cv2.GaussianBlur(grise.astype("f4"), (0, 0), 2))
    c.release()
    if len(images) < 4 * pas + 2:
        return False, 0.0, 0.0
    debut = ecart(images[0], images[pas])
    habituel = float(np.percentile([ecart(images[i], images[i + pas]) for i in range(2 * pas, len(images) - pas)], 98))
    print(f"Départ : {debut:.1f} (habituel {habituel:.1f})", flush=True)
    return debut > SAUT and debut > 1.3 * habituel, debut, habituel


def fige(video, combat, vitesse=3):
    """(figé, score) : personne ne bouge. Combat : gestes amples attendus ; sinon un petit geste (bouche, main) suffit."""
    if combat:
        # Seuil mesuré sur des clips joués x3 (0,4 s = 1,2 s générées) : le même geste est regardé à toute vitesse
        m = deplacement(moyennes(video, 1.2 / vitesse, 5 * vitesse))
        print(f"Mouvement des corps : {m:.1f}", flush=True)
        return m < FIGE_COMBAT, m
    g, d = gestes(images_reduites(video))
    print(f"Mouvement : {g:.2f} / {d:.2f}", flush=True)
    m = deplacement(moyennes(video), 99.7)
    print(f"Mouvement du sujet : {m:.1f}", flush=True)
    return d < FIGE_CALME or m < FIGE_PARTOUT, m


if __name__ == "__main__":
    if len(sys.argv) > 1:
        from concurrent.futures import ThreadPoolExecutor

        import cv2

        cv2.setNumThreads(1)
        with ThreadPoolExecutor(8) as x:
            for f, (g, d, m) in zip(sys.argv[1:], x.map(lambda f: (*gestes(images_reduites(f)), deplacement(moyennes(f))), sys.argv[1:])):
                print(f"{f.split('/')[-1]:24} {g:.2f} / {d:.2f}   corps {m:.1f}")
        raise SystemExit
    import cv2

    h = np.random.default_rng(1)
    fond = cv2.GaussianBlur(h.integers(0, 255, (400, 400), dtype=np.uint8), (0, 0), 4)
    fond = cv2.normalize(fond, None, 0, 255, cv2.NORM_MINMAX)
    zoom = [cv2.resize(fond[i : 300 - i, i : 300 - i], (COTE, COTE), interpolation=cv2.INTER_AREA) for i in range(12)]
    assert gestes(zoom)[1] < FIGE_CALME * 1.5, ("zoom lent sur image fixe", gestes(zoom))
    corps = [z.copy() for z in zoom]
    for i, z in enumerate(corps):
        z[80:200, 60 + 4 * i : 150 + 4 * i] = cv2.resize(fond[300:400, 300:400], (90, 120))
    assert gestes(corps)[0] > 0.25, ("corps qui avance", gestes(corps))
    # De l'eau qui coule derrière deux corps immobiles est un clip figé ; les mêmes corps qui avancent, non
    base = cv2.GaussianBlur(cv2.resize(fond, (320, 180)), (0, 0), 3).astype("f4")
    def scene(pas):
        sortie = []
        for i in range(8):
            f = np.mean([base + cv2.GaussianBlur(h.normal(0, 60, (180, 320)).astype("f4"), (0, 0), 1) for _ in range(6)], 0)
            f[50:160, 60 + pas * i : 110 + pas * i] = 20
            sortie.append(cv2.GaussianBlur(f.astype("f4"), (0, 0), 2))
        return deplacement(sortie)
    assert scene(0) < FIGE_COMBAT < scene(8), ("eau qui coule", scene(0), scene(8))
    print("mouvement : OK")
