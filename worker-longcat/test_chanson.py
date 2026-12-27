"""python test_chanson.py : moments chantés et temps, sur des sons fabriqués (dans l'image longcat, sans carte)."""
import numpy as np

import chanson

T = 16000
silence, voix = np.zeros(T * 3), 0.2 * np.sin(np.arange(T * 4) * 0.1)
m = chanson.moments_chantes(np.concatenate([silence, voix, silence, voix]) + 0.001, T)
assert len(m) == 2 and abs(m[0][0] - 3) < 0.11 and abs(m[0][1] - 7) < 0.11 and abs(m[1][0] - 10) < 0.11, m
assert chanson.moments_chantes(np.full(T * 5, 0.001), T) == []
t = 22050
son = np.random.default_rng(1).normal(0, 0.001, t * 20)
for k in range(40):  # 120 temps par minute, le premier de chaque mesure plus fort
    i = int(k * 0.5 * t)
    son[i : i + 400] += (1.0 if k % 4 == 0 else 0.35) * np.exp(-np.arange(400) / 80) * np.sin(np.arange(400) * 0.3)
tempo, temps, phase = chanson.temps_forts(son.astype(np.float32), t)
assert 110 < tempo < 130, tempo
debut = temps[phase] % 2
assert min(debut, 2 - debut) < 0.12, (temps[:6], phase)
print("chanson : ok")
