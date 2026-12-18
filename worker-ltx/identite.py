"""Garder les mêmes personnes du premier au dernier plan. Chaque clip part de la dernière image du précédent : sans
rappel de la photo d'origine, les petits écarts s'ajoutent (18/12/2026, film de 5 clips : chaussures perdues, peau
assombrie, visages changés). Couleurs de l'image de départ ramenées ici à celles de la photo d'origine ; la photo est aussi
donnée à LTX comme image juste avant le plan (voir handler.py). Testable seul : python identite.py"""

import numpy as np
from PIL import Image

_M = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]])
_BLANC = np.array([0.95047, 1.0, 1.08883])


def vers_lab(image):
    s = np.asarray(image.convert("RGB"), dtype=np.float64) / 255
    xyz = np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4) @ _M.T / _BLANC
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], axis=-1)


def depuis_lab(lab):
    y = (lab[..., 0] + 16) / 116
    f = np.stack([y + lab[..., 1] / 500, y, y - lab[..., 2] / 200], axis=-1)
    xyz = np.where(f**3 > 0.008856, f**3, (f - 16 / 116) / 7.787) * _BLANC
    s = np.clip(xyz @ np.linalg.inv(_M).T, 0, 1)
    s = np.where(s <= 0.0031308, 12.92 * s, 1.055 * np.maximum(s, 1e-9) ** (1 / 2.4) - 0.055)
    return Image.fromarray((np.clip(s, 0, 1) * 255 + 0.5).astype(np.uint8))


def caler_couleurs(image, origine, force=0.8):
    """Moyenne et contraste (Lab) de l'image rapprochés de ceux de la photo d'origine."""
    a, r = vers_lab(image), vers_lab(origine)
    ecart = np.clip((r.std((0, 1)) + 1e-3) / (a.std((0, 1)) + 1e-3), 0.9, 1.1)  # peu : sinon le contraste monte de clip en clip
    vise = (a - a.mean((0, 1))) * ecart + r.mean((0, 1))
    return depuis_lab(a + force * (vise - a))


if __name__ == "__main__":
    g = np.random.default_rng(0)
    photo = Image.fromarray(np.kron(g.integers(40, 200, (20, 30, 3)), np.ones((8, 8, 1))).astype(np.uint8))
    assert np.abs(np.asarray(depuis_lab(vers_lab(photo)), int) - np.asarray(photo, int)).max() <= 1, "aller-retour exact"
    bleue = Image.fromarray(np.clip(np.asarray(photo, float) * [0.8, 0.95, 1.15], 0, 255).astype(np.uint8))
    avant, apres = (np.abs(np.asarray(x, float).mean((0, 1)) - np.asarray(photo, float).mean((0, 1))).max() for x in (bleue, caler_couleurs(bleue, photo)))
    assert apres < avant * 0.35, (avant, apres)
    print("couleurs calées : OK")
