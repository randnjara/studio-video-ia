"""Combat à l'épée : le son de métal tombe quand des étincelles jaillissent entre les deux personnes, à hauteur des lames.
Sans étincelles à l'image, aucun son n'est posé : mieux vaut un silence qu'un choc au mauvais moment (essai du 25/12/2026,
un bruit de poing tombait quand deux samouraïs se croisaient). Testable seul : python lames.py [vidéo…]"""

import json
import re
import sys

import numpy as np

TAUX = 48000
LAME = re.compile(r"\b(?:swords?|katanas?|blades?|sabers?|sabres?|daggers?|spears?|axes?)\b", re.I)


def metal(graine=0):
    """Deux lames qui se heurtent : claquement très bref, puis partiels non harmoniques qui s'éteignent, les aigus d'abord."""
    g, n = np.random.default_rng(graine), int(0.9 * TAUX)
    t = np.arange(n) / TAUX
    base, s = g.uniform(850, 1150), np.zeros(n)
    for rapport in (1, 1.58, 2.24, 2.92, 3.76, 4.61, 5.93, 7.4):
        f = base * rapport * g.uniform(0.985, 1.015)
        # Deux lames presque pareilles : un léger battement
        s += (np.sin(2 * np.pi * f * t + g.uniform(0, 6)) + 0.7 * np.sin(2 * np.pi * f * 1.006 * t)) * np.exp(-t * (5 + 2.6 * rapport)) / rapport ** 0.6
    clic = np.diff(g.standard_normal(n), prepend=0) * np.exp(-t / 0.004)
    s = s / abs(s).max() + 0.8 * clic / abs(clic).max()
    return (s * np.minimum(1, t / 0.0006) / abs(s).max()).astype(np.float32)


def jaillissements(suite, ecart=0.35):
    """suite : [(instant, pixels d'étincelles dans la zone des lames)] → instants des départs brusques."""
    sortie = []
    for i in range(1, len(suite)):
        t, n = suite[i]
        avant = max(x for _, x in suite[max(0, i - 4): i])
        if n > 120 and n > 3 * avant and all(t - x > ecart for x in sortie):
            sortie.append(t)
    return sortie


def chocs(video):
    """Instants du fichier où des étincelles jaillissent entre deux personnes."""
    import cv2

    from personnes import personnes

    c, i, suite, grands = cv2.VideoCapture(video), -1, [], []
    cadence = c.get(cv2.CAP_PROP_FPS) or 16
    while True:
        ok, f = c.read()
        if not ok:
            break
        i += 1
        f = cv2.resize(f, (960, 540), interpolation=cv2.INTER_AREA)
        if i % 3 == 0:
            grands = sorted(personnes(f), key=lambda r: (r[0] - r[2]) * (r[3] - r[1]))[:2]
        if len(grands) < 2:
            suite.append((i / cadence, 0))
            continue
        h, l = f.shape[:2]
        haut, bas = min(r[1] for r in grands), max(r[3] for r in grands)
        zone = f[max(0, int((haut - 0.25 * (bas - haut)) * h)): int((haut + 0.55 * (bas - haut)) * h), int(min(r[0] for r in grands) * l): int(max(r[2] for r in grands) * l)]
        t, s, v = cv2.split(cv2.cvtColor(zone, cv2.COLOR_BGR2HSV))
        suite.append((i / cadence, int(((v > 235) & (s > 70) & (t < 30)).sum())))
    c.release()
    return jaillissements(suite)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--json"]:
        print(json.dumps([float(t) for t in chocs(sys.argv[2])]))
        raise SystemExit
    if len(sys.argv) > 1:
        for f in sys.argv[1:]:
            print(f, chocs(f))
        raise SystemExit
    m = metal(1)
    assert abs(m).max() <= 1.001 and abs(m[: 4800]).max() > 5 * abs(m[-4800:]).max(), "le métal s'éteint"
    assert jaillissements([(k / 16, n) for k, n in enumerate([40, 30, 50, 40, 320, 600, 700, 500, 300, 60])]) == [0.25]
    assert jaillissements([(k / 16, 900) for k in range(40)]) == [], "un décor en feu n'est pas un choc"
    assert LAME.search("driving his sword upward") and not LAME.search("throws a punch")
    print("lames : OK")
