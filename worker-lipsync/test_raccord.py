"""Raccord d'un lip-sync sur son clip VACE : fin sur la dernière image du clip, couleurs ramenées vers le clip."""

import os
import sys
import tempfile

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from raccord import corriger_couleurs, fondre_fin, raccorder, recadrer  # noqa: E402
from video import ecrire_mp4_muet  # noqa: E402

H, W = 64, 128
rouge = [np.full((H, W, 3), (200, 40, 40), np.uint8) for _ in range(30)]
bleu = [np.full((H, W, 3), (40, 40, 200), np.uint8) for _ in range(40)]

# Fin : la dernière image est celle de la fin du clip source (même plus long), le début n'est pas touché
f = fondre_fin(rouge, bleu, 10)
assert np.array_equal(f[-1], bleu[-1]) and np.array_equal(f[0], rouge[0]) and np.array_equal(f[19], rouge[19])
assert 40 < f[25][0, 0, 2] < 200, "fondu progressif"

# Couleurs : une image trop chaude se rapproche de la référence
chaud = [np.clip(np.full((H, W, 3), (150, 120, 100), np.int16) + np.random.randint(-20, 20, (H, W, 3)), 0, 255).astype(np.uint8)]
ref = [np.clip(np.full((H, W, 3), (110, 120, 140), np.int16) + np.random.randint(-20, 20, (H, W, 3)), 0, 255).astype(np.uint8)]
c = corriger_couleurs(chaud, ref, force=1.0, lissage=0)[0]
assert abs(c.mean(axis=(0, 1)) - ref[0].mean(axis=(0, 1))).max() < abs(chaud[0].mean(axis=(0, 1)) - ref[0].mean(axis=(0, 1))).max()

# Recadrage comme InfiniteTalk : 832×480 → couvre 896×448, coupé au centre
assert recadrer(np.zeros((480, 832, 3), np.uint8), 896, 448).shape == (448, 896, 3)

# De bout en bout avec un vrai fichier : la dernière image rendue ≈ la dernière du clip source
with tempfile.TemporaryDirectory() as d:
    src = os.path.join(d, "s.mp4")
    ecrire_mp4_muet(iter(bleu), len(bleu), W, H, src)
    sortie = raccorder(rouge, src, len(rouge))
    assert len(sortie) == len(rouge) and sortie[-1][..., 2].mean() > 150 and sortie[-1][..., 0].mean() < 90
print("raccord lip-sync / clip VACE · OK")
