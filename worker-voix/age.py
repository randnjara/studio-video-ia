"""Changeur de voix : la même voix (mêmes mots, même intonation, même rythme, même durée) dite par une personne d'un
autre âge ou d'un autre genre (enfant, jeune, adulte, personne âgée).

Deux choses font l'âge et le genre d'une voix, réglées séparément :
- la hauteur (fréquence fondamentale) : déplacée vers celle du profil voulu ;
- le timbre (les formants, la taille du conduit vocal) : l'enveloppe du spectre est étirée (enfant : conduit court,
  formants plus hauts ; homme : plus bas), sans l'effet « dessin animé » d'un simple changement de hauteur.
Pour une personne âgée : léger chevrotement (tremblement de la hauteur et du volume), un peu de souffle, aigus adoucis.

Calcul sur le processeur (numpy, scipy, librosa), sans modèle : quelques secondes par minute de voix, toutes langues.
Testable seul : python age.py
"""

import numpy as np

# profil : (hauteur visée en Hz, taille du timbre par rapport à un homme adulte, chevrotement, souffle, aigus adoucis)
PROFILS = {
    "enfant": (290.0, 1.34, 0.0, 0.0, 0.0),
    "jeune-homme": (135.0, 1.05, 0.0, 0.0, 0.0),
    "jeune-femme": (235.0, 1.20, 0.0, 0.0, 0.0),
    "homme": (112.0, 1.00, 0.0, 0.0, 0.0),
    "femme": (200.0, 1.15, 0.0, 0.0, 0.0),
    "vieil-homme": (108.0, 0.97, 0.55, 0.35, 0.5),
    "vieille-femme": (180.0, 1.10, 0.6, 0.35, 0.5),
}
TIMBRE_FEMME = 1.15  # timbre d'une voix de femme adulte (homme adulte : 1)
FRONTIERE_HZ = 160.0  # au-dessus : voix plutôt de femme ou d'enfant
TRAME, PAS = 2048, 512


def hauteur_mediane(son, frequence):
    """Hauteur médiane (Hz) des passages voisés ; None s'il n'y a pas de voix."""
    import librosa

    s = librosa.resample(son, orig_sr=frequence, target_sr=16000) if frequence != 16000 else son
    f0 = librosa.yin(s, fmin=60, fmax=500, sr=16000, frame_length=1024, hop_length=256)
    energie = librosa.feature.rms(y=s, frame_length=1024, hop_length=256)[0][: len(f0)]
    voise = (energie > 0.25 * np.median(energie[energie > 0]) if np.any(energie > 0) else energie > 0) & (f0 > 65) & (f0 < 480)
    return float(np.median(f0[voise])) if voise.sum() > 10 else None


def enveloppe(magnitude, coupure):
    """Enveloppe du spectre de chaque trame (cepstre lissé) : magnitude (fréquences x trames) → même forme."""
    log = np.log(np.maximum(magnitude, 1e-7))
    cep = np.fft.irfft(log, axis=0)
    cep[coupure : cep.shape[0] - coupure + 1] = 0
    return np.exp(np.fft.rfft(cep, axis=0).real)


def etirer(env, rapport):
    """Enveloppe étirée en fréquence : la valeur en f devient celle de f / rapport (rapport > 1 : formants plus hauts)."""
    n = env.shape[0]
    source = np.clip(np.arange(n) / rapport, 0, n - 1)
    bas = np.floor(source).astype(int)
    haut = np.minimum(bas + 1, n - 1)
    poids = (source - bas)[:, None]
    return env[bas] * (1 - poids) + env[haut] * poids


def chevroter(son, frequence, force, graine=0):
    """Tremblement d'une voix âgée : la hauteur oscille (retard variable) et le volume aussi, à un rythme irrégulier."""
    rng = np.random.default_rng(graine)
    n = len(son)
    t = np.arange(n) / frequence
    # Rythme de 5 à 6,5 Hz qui dérive lentement : plus naturel qu'une oscillation parfaite
    derive = np.interp(t, np.linspace(0, t[-1] if n else 1, max(2, int(n / frequence) + 2)), rng.uniform(5.0, 6.5, max(2, int(n / frequence) + 2)))
    phase = 2 * np.pi * np.cumsum(derive) / frequence
    ecart = 0.03 * force  # ± 3 % de hauteur à force 1
    retard = ecart * frequence / (2 * np.pi * derive) * np.sin(phase)
    position = np.clip(np.arange(n) - retard - retard.max(), 0, n - 1)
    sortie = np.interp(position, np.arange(n), son)
    return (sortie * (1 + 0.08 * force * np.sin(phase + 0.7))).astype(np.float32)


def souffle(son, frequence, force, graine=0):
    """Un peu d'air dans la voix : bruit des aigus qui suit le volume de la voix."""
    from scipy.signal import butter, sosfilt

    rng = np.random.default_rng(graine + 1)
    bruit = sosfilt(butter(4, [1800, min(7000, frequence / 2 - 200)], btype="band", fs=frequence, output="sos"), rng.standard_normal(len(son)))
    volume = sosfilt(butter(2, 30, fs=frequence, output="sos"), np.abs(son))
    bruit *= volume / (np.sqrt(np.mean(bruit**2)) + 1e-9)
    return (son + 0.22 * force * bruit).astype(np.float32)


def changer_voix(son, frequence, profil, force=1.0, graine=0):
    """La voix donnée, dite avec l'âge et le genre du profil. force : 0 (rien) à 1 (profil complet), jusqu'à 1,5."""
    import librosa
    from scipy.signal import butter, sosfilt

    if profil not in PROFILS:
        raise ValueError(f"Profil de voix inconnu : {profil}")
    son = np.asarray(son, dtype=np.float32)
    force = float(min(max(force, 0.0), 1.5))
    hauteur_voulue, timbre_voulu, chevrotement, air, doux = PROFILS[profil]
    origine = hauteur_mediane(son, frequence)
    if origine is None:
        raise ValueError("Aucune voix n'a été entendue dans cet enregistrement.")
    timbre_origine = 1.0 if origine < FRONTIERE_HZ else TIMBRE_FEMME
    rapport_hauteur = float(np.exp(force * np.log(hauteur_voulue / origine)))
    rapport_timbre = float(np.exp(force * np.log(timbre_voulu / timbre_origine)))
    demi_tons = float(np.clip(12 * np.log2(rapport_hauteur), -14, 18))
    alpha = 2 ** (demi_tons / 12)

    # 1. Hauteur : déplacée (le timbre bouge avec elle, corrigé ensuite)
    decale = librosa.effects.pitch_shift(son, sr=frequence, n_steps=demi_tons) if abs(demi_tons) > 0.05 else son.copy()

    # 2. Timbre : l'enveloppe de la voix d'origine, étirée du rapport voulu, remplace celle de la voix déplacée
    X = librosa.stft(son, n_fft=TRAME, hop_length=PAS)
    Y = librosa.stft(decale, n_fft=TRAME, hop_length=PAS)
    trames = min(X.shape[1], Y.shape[1])
    X, Y = X[:, :trames], Y[:, :trames]
    coupure_x = max(8, int(0.6 * frequence / max(origine, 60)))
    coupure_y = max(8, int(0.6 * frequence / max(origine * alpha, 60)))
    env_voulue = etirer(enveloppe(np.abs(X), coupure_x), rapport_timbre)
    env_decale = enveloppe(np.abs(Y), coupure_y)
    gain = np.clip(env_voulue / np.maximum(env_decale, 1e-7), 0.05, 20.0)
    sortie = librosa.istft(Y * gain, hop_length=PAS, length=len(son)).astype(np.float32)

    # 3. Âge : chevrotement, souffle, aigus adoucis ; un enfant n'a pas le grave d'une poitrine d'adulte
    if chevrotement > 0:
        sortie = chevroter(sortie, frequence, chevrotement * force, graine)
    if air > 0:
        sortie = souffle(sortie, frequence, air * force, graine)
    if doux > 0 and frequence > 12000:
        aigus = sosfilt(butter(2, 5000, btype="high", fs=frequence, output="sos"), sortie)
        sortie = (sortie - 0.45 * doux * force * aigus).astype(np.float32)
    if profil == "enfant":
        sortie = sosfilt(butter(2, 140, btype="high", fs=frequence, output="sos"), sortie).astype(np.float32)

    # Même volume que l'enregistrement d'origine
    rms = lambda x: float(np.sqrt(np.mean(np.square(x)))) + 1e-9  # noqa: E731
    sortie = sortie * (rms(son) / rms(sortie))
    pic = float(np.max(np.abs(sortie))) if sortie.size else 0.0
    if pic > 0.99:
        sortie = sortie * (0.99 / pic)
    return sortie.astype(np.float32), {"hauteur_origine": round(origine, 1), "demi_tons": round(demi_tons, 2), "timbre": round(rapport_timbre, 3)}


def formant_moyen(son, frequence):
    """Centre de gravité du spectre entre 300 et 3500 Hz (monte quand le conduit vocal est plus court) : pour les essais."""
    import librosa

    S = np.abs(librosa.stft(son, n_fft=TRAME, hop_length=PAS)) ** 2
    f = librosa.fft_frequencies(sr=frequence, n_fft=TRAME)
    zone = (f > 300) & (f < 3500)
    e = S[zone].sum(axis=0)
    actives = e > 0.1 * np.median(e[e > 0])
    return float((f[zone][:, None] * S[zone][:, actives]).sum() / S[zone][:, actives].sum())


if __name__ == "__main__":
    # Voix synthétique d'homme (110 Hz, voyelles « a » / « i ») : chaque profil doit arriver à sa hauteur, avec un timbre
    # plus haut pour l'enfant et la femme, la même durée, sans saturer
    fr = 24000
    t = np.arange(int(fr * 2.0)) / fr
    f0 = 110 * (1 + 0.05 * np.sin(2 * np.pi * 1.5 * t))
    phase = 2 * np.pi * np.cumsum(f0) / fr
    source = sum(np.sin(k * phase) / k for k in range(1, 60))
    from scipy.signal import lfilter

    def voyelle(x, formants):
        for f, b in formants:
            r = np.exp(-np.pi * b / fr)
            x = lfilter([1 - r], [1, -2 * r * np.cos(2 * np.pi * f / fr), r * r], x)
        return x

    milieu = len(t) // 2
    homme = np.concatenate([voyelle(source[:milieu], [(730, 90), (1090, 110), (2440, 160)]), voyelle(source[milieu:], [(270, 60), (2290, 120), (3010, 160)])])
    homme = (0.3 * homme / np.max(np.abs(homme))).astype(np.float32)
    base_h = hauteur_mediane(homme, fr)
    base_f = formant_moyen(homme, fr)
    assert 100 < base_h < 122, base_h
    for profil, (cible, timbre, *_r) in PROFILS.items():
        sortie, infos = changer_voix(homme, fr, profil)
        h = hauteur_mediane(sortie, fr)
        assert len(sortie) == len(homme), profil
        assert np.max(np.abs(sortie)) <= 1.0, profil
        assert abs(np.log(h / cible)) < 0.12, (profil, h, cible)
        fm = formant_moyen(sortie, fr)
        if timbre > 1.1:
            assert fm > base_f * 1.04, (profil, fm, base_f)
        print(f"{profil:14s} hauteur {h:6.1f} Hz (visée {cible:.0f})  timbre {fm / base_f:5.2f}  {infos}")
    # Force 0 : la voix ne change pas de hauteur
    meme, _ = changer_voix(homme, fr, "enfant", force=0)
    assert abs(np.log(hauteur_mediane(meme, fr) / base_h)) < 0.05
    print("changeur de voix : OK")
