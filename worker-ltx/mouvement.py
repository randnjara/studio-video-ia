"""Un clip où personne ne bouge est repéré avant d'être livré (18/12/2026 : plan 1 figé, seul le son vivait ; l'utilisateur
l'a découvert après coup, 12 vidéos à refaire). Le déplacement de la caméra est retiré : un lent zoom sur une image fixe ne
compte pas comme un geste. Testable seul : python mouvement.py ; mesure de fichiers : python mouvement.py a.mp4 b.mp4"""

import sys

import numpy as np

# Mesuré sur 38 clips d'action et 7 clips calmes (10 % / 1 % de l'image) : clip figé 0,06 / 0,11 ; combat le plus calme
# 0,57 ; personne qui parle presque immobile 0,12 / 0,41
FIGE_COMBAT = 0.25
FIGE_CALME = 0.2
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


def fige(video, combat):
    """Vrai si personne ne bouge. Combat : gestes amples attendus ; sinon un petit geste (bouche, main) suffit."""
    g, d = gestes(images_reduites(video))
    print(f"Mouvement : {g:.2f} / {d:.2f}", flush=True)
    return g < FIGE_COMBAT if combat else d < FIGE_CALME


if __name__ == "__main__":
    if len(sys.argv) > 1:
        from concurrent.futures import ThreadPoolExecutor

        import cv2

        cv2.setNumThreads(1)
        with ThreadPoolExecutor(8) as x:
            for f, (g, d) in zip(sys.argv[1:], x.map(lambda f: gestes(images_reduites(f)), sys.argv[1:])):
                print(f"{f.split('/')[-1]:24} {g:.2f} / {d:.2f}")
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
    assert gestes(corps)[0] > FIGE_COMBAT, ("corps qui avance", gestes(corps))
    print("mouvement : OK")
