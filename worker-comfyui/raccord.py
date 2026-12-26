"""Où finir une séquence que la suivante continue. La suivante part de la dernière image : un visage caché ou tourné y est
réinventé (essai du 26/12/2026 : un homme penché en avant s'est relevé avec un autre visage). La fin est donc choisie,
autour de la durée voulue, là où les visages se voient le mieux. DWPose sur le processeur.
Même fichier dans worker/ et worker-comfyui/. Testable seul : python raccord.py"""

MARGE = 8  # images calculées en plus, pour pouvoir finir un peu plus tard
AVANT = 16  # images qu'on accepte de retirer
GAIN = 0.12  # en dessous, la durée voulue est gardée


def note(image, attendues):
    """0 à 1 : part des visages attendus bien visibles. Sur les 68 points du visage, la confiance moyenne vaut 0,9 et plus
    quand il se voit, 0,45 quand il est penché ou de dos (nez et yeux seuls restent à 0,6 : trompeur). image : BGR."""
    import cv2
    import pose

    e = 832 / max(image.shape[:2])
    image = cv2.resize(image, None, fx=e, fy=e) if e < 1 else image
    gens = pose.personnes(image)[:attendues]
    return sum(min(1.0, max(0.0, (float(pose.points(image, b)[1][23:91].mean()) - 0.4) / 0.5)) for b in gens) / max(1, attendues)


def choisir(notes, voulue):
    """notes : {place: note}. La place voulue, sauf si une autre montre nettement mieux les visages ; la plus proche d'abord."""
    ici = notes.get(voulue, 0)
    mieux = max(notes, key=lambda k: notes[k] - 0.005 * abs(k - voulue))
    return mieux if notes[mieux] - ici > GAIN else voulue


def fin(images, voulue):
    """Place de la dernière image à garder. images : suite d'images BGR ; voulue : dernière place si la durée est tenue exactement."""
    import pose

    try:
        attendues = min(3, len([b for b in pose.personnes(images[0])]) or 1)
        places = sorted({voulue, *range(max(4, voulue - AVANT), len(images), 2)})
        notes = {k: note(images[k], attendues) for k in places}
        k = choisir(notes, voulue)
        print(f"Raccord : {k + 1} images gardées sur {len(images)}, visages {notes[k]:.2f} (à la durée exacte : {notes[voulue]:.2f})", flush=True)
        return k
    except Exception as x:  # le clip garde sa durée
        print(f"Raccord non choisi : {x}", flush=True)
        return voulue


if __name__ == "__main__":
    assert choisir({10: 0.8, 12: 0.85}, 10) == 10
    assert choisir({4: 0.9, 10: 0.2, 12: 0.9}, 10) == 12
    assert choisir({10: 0.1, 12: 0.15}, 10) == 10
    print("raccord : OK")
