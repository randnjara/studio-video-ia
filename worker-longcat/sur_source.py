"""LongCat sur un clip déjà fait (« source_video_url ») : le clip donne les gestes et les objets, LongCat fait la bouche.

À chaque étape du calcul, tout ce qui n'est pas la bouche est remis à la valeur du clip source : LongCat ne crée que le bas
du visage, accordé à la tête du clip. L'image finale reste celle du clip, sauf la bouche, posée avec un bord fondu.
Après la fin du clip (voix plus longue), LongCat continue seul, depuis la dernière image du clip.
"""

import cv2
import numpy as np
import torch

RAMPE = 6  # images de passage entre « bouche seule » et « LongCat seul »


def lire(chemin):
    c, images = cv2.VideoCapture(chemin), []
    while True:
        ok, image = c.read()
        if not ok:
            break
        images.append(cv2.cvtColor(image, cv2.COLOR_BGR2RGB))
    c.release()
    if not images:
        raise ValueError("Clip source illisible")
    return images


def reperes(images, detecteur, petit=960):
    """Par image : milieu de la bouche, nez, bas et largeur du visage, milieu des yeux (pixels du clip), lissés dans le temps."""
    h, l = images[0].shape[:2]
    e = min(1.0, petit / max(h, l))
    trouves, avant = {}, None
    for i, image in enumerate(images):
        vue = cv2.cvtColor(cv2.resize(image, None, fx=e, fy=e, interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2BGR)
        with torch.inference_mode():
            boites = detecteur.detect_faces(vue, 0.7)
        boites = [np.asarray(b, dtype=float) / e for b in boites if (b[3] - b[1]) > 12]
        if not boites:
            continue
        # Même personne tout du long : le plus grand visage, puis le plus proche du précédent
        b = min(boites, key=lambda b: np.hypot(b[0] - avant[0], b[1] - avant[1])) if avant is not None else max(boites, key=lambda b: b[2] - b[0])
        avant = b
        nez, g, d = b[9:11], b[11:13], b[13:15]
        trouves[i] = [(g[0] + d[0]) / 2, (g[1] + d[1]) / 2, nez[1], b[3], b[2] - b[0], (b[5] + b[7]) / 2, (b[6] + b[8]) / 2]
    if len(trouves) < max(1, len(images) // 2):
        raise ValueError("Visage introuvable sur le clip")
    cles = sorted(trouves)
    t = np.stack([np.interp(range(len(images)), cles, [trouves[k][j] for k in cles]) for j in range(7)], axis=1)
    noyau = np.array([1, 2, 3, 2, 1], dtype=float) / 9
    bord = np.pad(t, ((2, 2), (0, 0)), mode="edge")
    return np.stack([np.convolve(bord[:, j], noyau, mode="valid") for j in range(7)], axis=1)


def masque(repere, hauteur, largeur, marge=1.0, zone="bouche"):
    """Partie du visage faite par LongCat. « visage » : des joues au menton, penchée comme la tête (les yeux restent ceux
    du clip) ; « bouche » : sous le nez jusqu'au menton."""
    x, y, nez, bas, lv, yx, yy = repere
    if zone in ("visage", "entier"):
        d = max(4.0, float(np.hypot(x - yx, y - yy)))  # des yeux à la bouche
        m = np.zeros((hauteur, largeur), np.uint8)
        # « entier » : du front au menton, yeux compris
        milieu, demi_l, demi_h = (0.55, 0.56, 1.45) if zone == "entier" else (1.05, 0.50, 0.80)
        centre = (int(yx + (x - yx) * milieu), int(yy + (y - yy) * milieu))
        angle = float(np.degrees(np.arctan2(y - yy, x - yx))) - 90
        cv2.ellipse(m, centre, (max(2, int(demi_l * lv * marge)), max(2, int(demi_h * d * marge))), angle, 0, 360, 255, -1)
        return m
    haut = nez + 0.25 * (y - nez)
    bas = bas + 0.05 * lv
    m = np.zeros((hauteur, largeur), np.uint8)
    cv2.ellipse(m, (int(x), int((haut + bas) / 2)), (max(2, int(0.40 * lv * marge)), max(2, int((bas - haut) / 2 * marge))), 0, 0, 360, 255, -1)
    return m


def teinte(fond, nouvelle, doux, zone):
    """Écart de teinte entre la peau du clip et celle de LongCat, sur le bord de la zone. Seule la peau compte : un objet
    tenu près du menton, les cheveux ou le décor donnaient leur couleur aux joues (boîte bleue, 22/12/2026).
    Renvoie (écart ou None si trop peu de peau, moyenne simple pour le journal)."""
    bord = (doux > 0.05) & (doux < 0.6)
    if not bord.any():
        return None, np.zeros(3)
    a, b = fond[bord].astype(np.float32), nouvelle[bord].astype(np.float32)
    peau = np.median(fond[zone > 0].astype(np.float32), axis=0)
    ok = (np.abs(a - peau).max(1) < 60) & (np.abs(b - peau).max(1) < 60) & (np.abs(a - b).max(1) < 40)
    if ok.sum() < 200:
        return None, (a - b).mean(0)
    return np.clip(np.median(a[ok] - b[ok], axis=0), -12, 12), (a - b).mean(0)


class SurSource:
    def __init__(self, pipe, images, detecteur, graine, zone="bouche", marge=1.15):
        self.pipe, self.images, self.zone, self.marge = pipe, images, zone, marge
        self.h, self.l = images[0].shape[:2]
        self.reperes = reperes(images, detecteur)
        self.gen = torch.Generator(device=0)
        self.gen.manual_seed(graine + 1)
        self.depart, self.fenetre, self.prepare = 0, 93, None
        self.origine = None

    def geometrie(self, h, l):
        """Clip → taille de calcul : même agrandissement et même recadrage au centre que LongCat."""
        s = max(h / self.h, l / self.l)
        return s, (self.l * s - l) / 2, (self.h * s - h) / 2

    def _preparer(self, h, l):
        from PIL import Image

        n = len(self.images)
        idx = [min(n - 1, self.depart + i) for i in range(self.fenetre)]
        vp = self.pipe.video_processor
        video = vp.preprocess_video(vp, [Image.fromarray(self.images[i]) for i in idx], height=h, width=l, resize_mode="crop")
        video = video.to(device=0, dtype=self.pipe.vae.dtype)
        with torch.inference_mode():
            z = self.pipe.normalize_latents(self.pipe.vae.encode(video).latent_dist.mode()).float()
        lh, ll = z.shape[-2:]
        s, dx, dy = self.geometrie(h, l)
        parimage = []
        for i in range(self.fenetre):
            if self.depart + i >= n:
                parimage.append(np.ones((lh, ll), np.float32))
                continue
            x, y, nez, bas, lv, yx, yy = self.reperes[self.depart + i] * s
            m = masque((x - dx, y - dy, nez - dy, bas - dy, lv, yx - dx, yy - dy), h, l, self.marge, self.zone)
            parimage.append((cv2.resize(m, (ll, lh), interpolation=cv2.INTER_AREA) > 40).astype(np.float32))
        lots = [parimage[:1]] + [parimage[k : k + 4] for k in range(1, self.fenetre, 4)]
        m = torch.from_numpy(np.stack([np.max(x, axis=0) for x in lots])).to(0)[None, None]
        self.prepare = (z, m)

    def poser(self, depart):
        """À appeler avant chaque fenêtre."""
        self.depart, self.prepare = depart, None
        if self.origine is None:
            sch = self.pipe.scheduler
            self.origine = sch.step

            def step(sortie, t, x, **k):
                r = self.origine(sortie, t, x, **k)[0]
                if self.prepare is None:
                    self._preparer(x.shape[-2] * 8, x.shape[-1] * 8)
                z, m = (v[:, :, -x.shape[2] :] for v in self.prepare)
                i = int((sch.timesteps.to(t.device) - t).abs().argmin())
                sigma = float(sch.sigmas[i + 1])
                bruit = torch.randn(z.shape, generator=self.gen, device=0, dtype=torch.float32)
                return ((m * r.float() + (1 - m) * ((1 - sigma) * z + sigma * bruit)).to(r.dtype),)

            sch.step = step

    def liberer(self):
        if self.origine is not None:
            self.pipe.scheduler.step = self.origine
            self.origine = None

    def finir(self, calculees, agrandir):
        """Images de LongCat (taille de calcul) → images du clip avec la nouvelle bouche, à la taille du clip."""
        h, l = calculees.shape[1:3]
        s, dx, dy = self.geometrie(h, l)
        gl, gh, n, ecart = round(l / s), round(h / s), len(self.images), None
        pire = (-1.0, 0, [], [])
        x0, y0 = round(dx / s), round(dy / s)
        for i, g in enumerate(agrandir(calculees, gl, gh)):
            fond = self.images[min(i, n - 1)]
            plein = cv2.resize(fond, (self.l, self.h)) if i < n else cv2.copyMakeBorder(
                g, max(0, y0), max(0, self.h - gh - y0), max(0, x0), max(0, self.l - gl - x0), cv2.BORDER_REPLICATE)[: self.h, : self.l].copy()
            if i >= n:
                yield plein
                continue
            nouvelle = fond.copy()
            zone = nouvelle[max(0, y0) : max(0, y0) + gh, max(0, x0) : max(0, x0) + gl]
            zone[:] = g[: zone.shape[0], : zone.shape[1]]
            m = masque(self.reperes[i], self.h, self.l, 1.0, self.zone)
            flou = max(3, int(self.reperes[i][4] * 0.06)) * 2 + 1
            doux = cv2.GaussianBlur(m, (flou, flou), 0).astype(np.float32) / 255
            # Même teinte de peau : écart mesuré sur le bord de la zone, lissé d'une image à l'autre
            e, naif = teinte(fond, nouvelle, doux, m)
            ecart = (e if e is not None else np.zeros(3)) if ecart is None else ecart if e is None else 0.8 * ecart + 0.2 * e
            pire = max(pire, (float(np.abs(ecart).max()), i, ecart.round(1).tolist(), naif.round(1).tolist()))
            nouvelle = np.clip(nouvelle.astype(np.float32) + ecart, 0, 255)
            if n < len(calculees) and i >= n - RAMPE:  # la voix continue après le clip : passage progressif
                doux = np.maximum(doux, (i - (n - RAMPE) + 1) / (RAMPE + 1))
            d = doux[..., None]
            yield (d * nouvelle + (1 - d) * fond).round().astype(np.uint8)
        print(f"Teinte de peau : correction la plus forte {pire[2]} à l'image {pire[1]} (moyenne simple : {pire[3]})", flush=True)
