"""Son d'un combat joué plus vite que généré (x3) : accélérer aussi le son en faisait une bouillie où les coups ne
s'entendaient plus (18/12/2026). Ici rien n'est accéléré :
- le fond (eau, souffle, lieu) est un passage calme du son de LTX, à vitesse normale, discret ;
- chaque choc entendu dans le son de LTX est reposé, à vitesse normale, à l'instant où il tombe dans l'image accélérée,
  avec un claquement et un coup sourd ajoutés pour qu'on sente qu'il touche.
Seulement numpy : testable seul (python son_combat.py)."""

import numpy as np

TAUX = 48000
CHOCS_MAX = 4  # deux coups par vidéo, une chute, un grand éclat d'eau


def enveloppe(mono, pas=480):
    """Force du son (dB) par tranche de 10 ms, sans les basses : un tambour ou un grondement ne compte pas pour un choc."""
    clair = np.diff(mono, prepend=mono[:1])  # coupe les graves (6 dB par octave)
    n = len(clair) // pas
    e = np.sqrt(np.mean(clair[: n * pas].reshape(n, pas) ** 2, axis=1) + 1e-12)
    return 20 * np.log10(e)


def trouver_chocs(mono, ecart_s=0.7):
    """Instants (s) des montées brusques les plus nettes, du plus tôt au plus tard."""
    db = enveloppe(mono)
    if len(db) < 60:
        return []
    avant = np.array([np.median(db[max(0, i - 25): max(1, i - 2)]) for i in range(len(db))])
    montee = db - avant
    montee[:10] = 0
    ordre, gardes = np.argsort(-montee * (db > np.percentile(db, 75))), []
    for i in ordre:
        if montee[i] < 9 or len(gardes) >= CHOCS_MAX:
            break
        if all(abs(i - g) * 0.01 >= ecart_s for g in gardes):
            gardes.append(int(i))
    return sorted(g * 0.01 for g in gardes)


def sans_graves(son, hz):
    """Retire le grondement et les nappes de basses que LTX glisse sous l'action."""
    n = son.shape[1]
    f = np.fft.rfftfreq(n, 1 / TAUX)
    gain = 1 / np.sqrt(1 + (hz / np.maximum(f, 1e-3)) ** 8)
    return np.fft.irfft(np.fft.rfft(son, axis=1) * gain, n=n, axis=1).astype(np.float32)


def coup_sourd(graine=0):
    """Impact d'un poing ou d'un pied sur le corps : claquement bref (peau) et coup sourd (masse)."""
    n = int(0.28 * TAUX)
    t = np.arange(n) / TAUX
    bruit = np.random.default_rng(graine).standard_normal(n)
    lisse = np.convolve(bruit, np.ones(10) / 10, mode="same")  # garde surtout sous 3 kHz
    claque = lisse * np.exp(-t / 0.018)
    phase = 2 * np.pi * np.cumsum(60 + 110 * np.exp(-t / 0.03)) / TAUX
    masse = np.sin(phase) * np.exp(-t / 0.07)
    s = 0.55 * claque / (abs(claque).max() + 1e-9) + 0.6 * masse
    s *= np.minimum(1, t / 0.0015)
    return (s / abs(s).max()).astype(np.float32)


def passage_calme(son, n):
    """n échantillons du son d'origine, là où il est le plus régulier ; bouclé s'il est plus court."""
    if son.shape[1] <= n:
        return np.tile(son, (1, n // max(1, son.shape[1]) + 1))[:, :n]
    db = enveloppe(son.mean(axis=0))
    large = max(1, n // 480)
    debuts = range(0, max(1, len(db) - large), 10)
    d = min(debuts, key=lambda i: np.percentile(db[i: i + large], 98) - np.median(db[i: i + large]))
    return son[:, d * 480: d * 480 + n].copy() if d * 480 + n <= son.shape[1] else son[:, -n:].copy()


def son_combat(son, vitesse):
    """son : (2, échantillons) d'origine, à 48 kHz → (son du clip accéléré, instants des chocs dans ce clip)."""
    n = int(son.shape[1] / vitesse)
    mono = son.mean(axis=0)
    chocs = trouver_chocs(mono)
    clair = sans_graves(son, 220)
    fond = passage_calme(clair, n)
    sortie = fond * (0.06 / (np.sqrt(np.mean(fond ** 2)) + 1e-6))  # environ -24 dB : présent, jamais devant
    sortie = np.clip(sortie, -0.3, 0.3).astype(np.float32)
    bord = min(n // 4, int(0.03 * TAUX))
    sortie[:, :bord] *= np.linspace(0, 1, bord)
    sortie[:, -bord:] *= np.linspace(1, 0, bord)
    # Le coup le plus fort du clip donne la mesure : un pas ou un éclat d'eau reste en dessous, sans coup sourd ajouté
    cretes = [float(abs(clair[:, max(0, int((t - 0.02) * TAUX)): int((t + 0.2) * TAUX)]).max()) for t in chocs]
    for k, t in enumerate(chocs):
        poids = max(0.25, (cretes[k] / (max(cretes) + 1e-9)) ** 0.8)
        ici = int(t / vitesse * TAUX)
        a = max(0, int((t - 0.02) * TAUX))
        vrai = clair[:, a: a + int(0.5 * TAUX)].copy()
        vrai *= np.exp(-np.arange(vrai.shape[1]) / TAUX / 0.22)
        vrai *= 0.5 / (abs(vrai).max() + 1e-6)
        for ajout, force in ((vrai, poids), (np.tile(coup_sourd(k), (2, 1)), 0.7 * poids if poids > 0.5 else 0)):
            fin = min(n, ici + ajout.shape[1])
            if fin > ici:
                sortie[:, ici:fin] += force * ajout[:, : fin - ici]
    crete = float(abs(sortie).max() or 1)
    return (sortie * min(1.0, 0.95 / crete)).astype(np.float32), [t / vitesse for t in chocs]


if __name__ == "__main__":
    g = np.random.default_rng(1)
    s = 0.02 * g.standard_normal((2, 10 * TAUX)).astype(np.float32)
    for t in (3.0, 6.6):
        s[:, int(t * TAUX): int(t * TAUX) + 2400] += 0.5 * g.standard_normal((2, 2400)) * np.exp(-np.arange(2400) / 600)
    r, c = son_combat(s, 3)
    assert r.shape == (2, 160000) and len(c) == 2 and abs(c[0] - 1.0) < 0.02 and abs(c[1] - 2.2) < 0.02, (r.shape, c)
    choc, calme = np.sqrt(np.mean(r[:, 48000:50400] ** 2)), np.sqrt(np.mean(r[:, 70000:90000] ** 2))
    assert 20 * np.log10(choc / calme) > 9 and abs(r).max() <= 0.96, "chocs bien au-dessus du fond"
    assert trouver_chocs(0.1 * g.standard_normal(5 * TAUX)) == [], "pas de choc inventé dans un bruit régulier"
    assert son_combat(s[:, :TAUX], 1.5)[0].shape[1] == 32000
    print("son du combat : OK")
