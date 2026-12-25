"""Son d'un combat joué plus vite que généré (x3) : accélérer aussi le son en faisait une bouillie où les coups ne
s'entendaient plus (18/12/2026). Ici rien n'est accéléré :
- le fond (eau, souffle, lieu) est un passage calme du son de LTX, à vitesse normale, discret ;
- chaque choc entendu dans le son de LTX est reposé, à vitesse normale, à l'instant où il tombe dans l'image accélérée,
  avec un vrai bruit de coup (banque) et un coup sourd ajoutés pour qu'on sente qu'il touche ;
- celui qui frappe pousse un cri bref, celui qui est touché un cri de douleur (banque), chacun avec son timbre, le même
  dans toutes les vidéos du film.
La banque (banque_sons.npz) est faite sur ce PC avec LTX-2.3 ; sans elle, le son reste celui d'avant.
Seulement numpy : testable seul (python son_combat.py)."""

import os
import re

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


BANQUE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "banque_sons.npz")
_banque = None


def banque():
    """{"poing": [sons], "pied": …, "cri-h": …, "mal-h": …, "cri-f": …, "mal-f": …}, mono 48 kHz, crête à 1."""
    global _banque
    if _banque is None:
        _banque = {}
        try:
            with np.load(BANQUE) as z:
                for nom in sorted(z.files):  # « mal-h_03 »
                    _banque.setdefault(nom.rsplit("_", 1)[0], []).append(z[nom].astype(np.float32) / 32767)
        except Exception as e:
            print(f"Banque de sons absente : {e}", flush=True)
    return _banque


PERSONNE = re.compile(r"\bthe (?:[\w-]+ )?(man|woman|boy|girl|fighter)\b(?: on the (left|right))?", re.I)
COUP = re.compile(r"\b(?:kick\w*|knees?|punch\w*|jabs?|cross|hooks?|uppercuts?|elbows?|strikes?|fist|headbutts?)\b", re.I)
PIED = re.compile(r"\b(?:kick\w*|knees?|foot|heel|sole)\b", re.I)
LANCE = re.compile(r"\b(?:throws?|launch\w*|deliver\w*|drives?|swings?|fires?|lands? an?|kicks|punches|strikes|jabs|slams?|smash\w*)\b", re.I)


def coups_ecrits(prompt):
    """Les coups du texte, dans l'ordre : [(qui frappe, qui est touché, "pied" ou "poing")], une personne = (sexe, côté).
    Sexe None : enfant, animal, robot… aucun cri d'adulte n'est posé sur lui."""
    def fiche(m):
        return ({"man": "h", "fighter": "h", "woman": "f"}.get(m[1].lower()), (m[2] or "").lower())

    tous = []
    for m in PERSONNE.finditer(prompt):
        if fiche(m) not in tous:
            tous.append(fiche(m))
    coups = []
    for phrase in re.split(r"(?<=[.!?])\s+", prompt.split("Live sound")[0]):
        lance = LANCE.search(phrase)
        if not lance or not COUP.search(phrase):
            continue
        avant = [fiche(m) for m in PERSONNE.finditer(phrase[: lance.start()])]
        if not avant:
            continue
        autre = next((p for p in tous if p != avant[-1]), (None, ""))
        coups.append((avant[-1], autre, "pied" if PIED.search(phrase) else "poing"))
    return coups


def timbre(son, facteur):
    """Voix un peu plus grave (facteur < 1) ou plus aiguë : chaque personne garde la sienne."""
    n = int(len(son) / facteur)
    return np.interp(np.arange(n) * facteur, np.arange(len(son)), son).astype(np.float32)


def dans_le_lieu(son):
    """Quelques reflets brefs : une voix de studio, sèche, paraît collée sur l'image."""
    sortie = np.zeros(len(son) + int(0.12 * TAUX), np.float32)
    for retard, force in ((0, 1.0), (0.019, 0.16), (0.037, 0.12), (0.061, 0.08), (0.097, 0.05)):
        d = int(retard * TAUX)
        sortie[d: d + len(son)] += force * son
    return sortie


def poser(sortie, son, ici, force, cote=""):
    """Ajoute un son mono, un peu du côté de l'image où se trouve la personne."""
    if ici < 0:
        son, ici = son[-ici:], 0
    fin = min(sortie.shape[1], ici + len(son))
    if fin <= ici:
        return
    son = son[: fin - ici].copy()
    queue = min(len(son), int(0.02 * TAUX))
    son[-queue:] *= np.linspace(1, 0, queue)  # jamais de claquement à la fin du clip
    g, d = {"left": (1.0, 0.72), "right": (0.72, 1.0)}.get(cote, (1.0, 1.0))
    sortie[0, ici:fin] += force * g * son
    sortie[1, ici:fin] += force * d * son


def limiter(son, seuil=0.7):
    """Arrondit seulement les crêtes : le fond garde son niveau même quand un coup et un cri tombent ensemble."""
    a = np.abs(son)
    return np.where(a <= seuil, son, np.sign(son) * (seuil + (0.95 - seuil) * np.tanh((a - seuil) / (0.95 - seuil)))).astype(np.float32)


def passage_calme(son, n):
    """n échantillons du son d'origine, là où il est le plus régulier ; bouclé s'il est plus court."""
    if son.shape[1] <= n:
        return np.tile(son, (1, n // max(1, son.shape[1]) + 1))[:, :n]
    db = enveloppe(son.mean(axis=0))
    large = max(1, n // 480)
    debuts = range(0, max(1, len(db) - large), 10)
    d = min(debuts, key=lambda i: np.percentile(db[i: i + large], 98) - np.median(db[i: i + large]))
    return son[:, d * 480: d * 480 + n].copy() if d * 480 + n <= son.shape[1] else son[:, -n:].copy()


def coups_forts(chocs, cretes, coups, touches):
    """Les vrais coups du clip : [(instant dans le clip, numéro du choc entendu ou None, poids, coup écrit ou None)].
    touches : instants vus sur l'image (contacts.py), dans le clip accéléré. Sans eux, les chocs les plus forts du son, pas
    plus que le texte n'en annonce : LTX en met aussi sur un poing dans le vide ou un pas dans l'eau."""
    if touches:
        rang, sortie = {}, []
        for t, cote, genre in touches[:CHOCS_MAX]:
            siens = [c for c in coups if c[0][1] == cote]
            ecrit = siens[min(rang.get(cote, 0), len(siens) - 1)] if siens else None
            if not ecrit and coups:
                # Riposte que le texte ne dit pas : les deux mêmes personnes, rôles inversés
                a, b, _ = coups[0]
                ecrit = (b, a, genre) if b[1] == cote else None
            rang[cote] = rang.get(cote, 0) + 1
            pres = min(range(len(chocs)), key=lambda k: abs(chocs[k] - t), default=None)
            entendu = pres is not None and abs(chocs[pres] - t) < 0.2
            sortie.append((chocs[pres] if entendu else t, pres if entendu else None, 1.0, ecrit or ((None, ""), (None, ""), genre)))
        return sortie
    forts = [k for k in range(len(chocs)) if cretes[k] >= 0.42 * max(cretes)]
    forts = sorted(sorted(forts, key=lambda k: -cretes[k])[: max(1, len(coups)) if coups else CHOCS_MAX])
    return [(chocs[k], k, max(0.5, (cretes[k] / (max(cretes) + 1e-9)) ** 0.8), coups[min(i, len(coups) - 1)] if coups else ((None, ""), (None, ""), "poing"))
            for i, k in enumerate(forts)]


def son_combat(son, vitesse, prompt="", graine=0, cris=True, touches=None):
    """son : (2, échantillons) d'origine, à 48 kHz → (son du clip accéléré, instants des coups dans ce clip).
    cris=False : le plan a déjà des paroles. touches : voir coups_forts."""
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
    sons, coups, hasard = banque(), coups_ecrits(prompt), np.random.default_rng(graine)
    forts = coups_forts([t / vitesse for t in chocs], cretes, coups, touches)
    pris = {k for _, k, _, _ in forts}
    # Ce que LTX a fait entendre : en entier sous un vrai coup, très bas ailleurs (pas, éclat d'eau, poing dans le vide)
    for k, t in enumerate(chocs):
        ici, a = int(t / vitesse * TAUX), max(0, int((t - 0.02) * TAUX))
        vrai = clair[:, a: a + int(0.5 * TAUX)].copy()
        vrai *= np.exp(-np.arange(vrai.shape[1]) / TAUX / 0.22)
        vrai *= 0.5 / (abs(vrai).max() + 1e-6)
        fin = min(n, ici + vrai.shape[1])
        sortie[:, ici:fin] += (1.0 if k in pris else 0.22) * vrai[:, : fin - ici]
    libre = 0  # fin du dernier cri : deux cris ne se marchent pas dessus
    for k, (t, _, poids, (qui, touche, genre)) in enumerate(forts):
        ici = int(t * TAUX)
        if sons.get(genre):
            coup = sons[genre][hasard.integers(len(sons[genre]))]
            poser(sortie, timbre(coup, hasard.uniform(0.88, 1.12)), ici, 0.85 * poids)  # jamais deux fois le même
            poser(sortie, coup_sourd(k), ici, 0.4 * poids)
        else:
            poser(sortie, coup_sourd(k), ici, 0.7 * poids)
        if not cris:
            continue
        # Le cri de celui qui frappe part juste avant le contact, la douleur juste après ; les deux seulement s'il y a la place
        for (sexe, cote), famille, retard, force in ((qui, "cri", -0.10, 0.42), (touche, "mal", 0.07, 0.5)):
            choix = sons.get(f"{famille}-{sexe}")
            debut = ici + int(retard * TAUX)
            if not choix or (famille == "cri" and debut < libre):
                continue
            voix = dans_le_lieu(timbre(choix[hasard.integers(len(choix))], 0.92 if cote == "right" else 1.0))
            poser(sortie, voix, debut, force * poids, cote)
            libre = max(libre, debut + len(voix))
    return limiter(sortie), [float(t) for t, *_ in forts]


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
    P = ("The man on the left in black trousers throws a strong side kick that lands on the ribs of the man on the right. "
         "The woman on the right throws a hook that lands on his jaw. The camera stays still. Live sound recorded on location: the fist or the foot hits.")
    assert coups_ecrits(P)[0] == (("h", "left"), ("h", "right"), "pied") and coups_ecrits(P)[1][0] == ("f", "right") and len(coups_ecrits(P)) == 2, coups_ecrits(P)
    T = [(0.5, "left", "pied"), (2.0, "right", "poing")]
    assert [round(x, 2) for x in son_combat(s, 3, P, touches=T)[1]] == [0.5, 2.0], "coup vu sur l'image, sans choc entendu"
    assert abs(son_combat(s, 3, P, touches=[(1.1, "left", "pied")])[1][0] - 1.0) < 0.02, "calé sur le choc entendu tout près"
    assert coups_forts([], [], coups_ecrits(P)[:1], T)[1][3][:2] == (("h", "right"), ("h", "left")), "riposte non écrite"
    assert len(son_combat(s, 3, P.split(". ")[0] + ".")[1]) == 1, "un seul coup écrit : un seul coup fort"
    assert coups_ecrits("The two men stand apart and stare at each other.") == []
    assert coups_ecrits("The boy on the left throws a punch at the man.")[0][0][0] is None, "pas de cri d'adulte sur un enfant"
    if os.path.isfile(BANQUE):
        b = banque()
        assert all(b.get(k) for k in ("poing", "pied", "cri-h", "mal-h", "cri-f", "mal-f")), sorted(b)
        avec, sans = son_combat(s, 3, P, 5)[0], son_combat(s, 3, P, 5, cris=False)[0]
        assert abs(avec).max() <= 0.95 and np.abs(avec - sans).max() > 0.1, "cris entendus"
        assert np.allclose(avec[:, 100:20000], sans[:, 100:20000]), "le fond ne change pas"
        assert np.allclose(avec, son_combat(s, 3, P, 5)[0]), "même graine, même son"
    print("son du combat : OK")
