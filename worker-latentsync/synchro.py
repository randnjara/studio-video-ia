"""LatentSync 1.6 : la bouche d'une vidéo déjà faite est refaite d'après une voix. Corps, mains, objets et décor gardés.

Différences avec le code d'origine :
- le visage est repéré par RetinaFace (MIT) puis MediaPipe (Apache-2.0), au lieu d'InsightFace dont les modèles sont
  interdits d'usage commercial ;
- les repères sont lissés dans le temps (sans arrondi) : le visage collé ne tremble pas ;
- une image sans visage visible (tête tournée, main devant) est gardée telle quelle au lieu de tout arrêter ;
- seule la zone de la bouche est reposée sur l'image d'origine : yeux, cheveux et décor restent au pixel près ;
- la bouche donnée en exemple au modèle vient du moment où elle change le plus, comme à l'apprentissage, et non de
  l'image refaite : il recopiait le sourire et la bouche s'ouvrait à peine ;
- la voix ne pousse fort que pendant la première moitié du calcul, qui fixe la forme de la bouche ; poussée jusqu'au bout,
  elle délavait les lèvres fermées (p, b, m) en une tache rose et trouait les dents ;
- une longue vidéo est traitée par tranches de 19 s : la mémoire du PC ne déborde pas.
"""

import os
import sys
from types import SimpleNamespace

LATENTSYNC = os.environ.get("LATENTSYNC_DIR", "/app/LatentSync")
POIDS = os.environ.get("LATENTSYNC_POIDS", "/hf/latentsync-1.6")
sys.path.insert(0, LATENTSYNC)
IPS = 25  # cadence apprise par le modèle
ETAT = {}


class SansVisage(RuntimeError):
    pass


# ------------------------------------------------------------------ visage
def _outils():
    if "retina" not in ETAT:
        import mediapipe as mp
        from facexlib.detection import init_detection_model

        ETAT["retina"] = init_detection_model("retinaface_resnet50", half=False, device="cuda", model_rootpath=os.environ.get("VISAGES_MODELES", "/app/modeles/visages"))
        ETAT["maille"] = mp.solutions.face_mesh.FaceMesh(static_image_mode=True, max_num_faces=1, refine_landmarks=False, min_detection_confidence=0.3)
    return ETAT["retina"], ETAT["maille"]


SOURCIL_G, SOURCIL_D, NEZ = (70, 63, 105, 66, 107), (300, 293, 334, 296, 336), (5, 4, 48, 278)
# Contour du visage (MediaPipe), dans l'ordre ; le menton est le 19e point
CONTOUR = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
MENTON = 18
BOUCHE = [61, 291, 13, 14, 33, 263, 1, 234, 454]  # coins et milieu des lèvres, coins des yeux, nez, joues


def reperes(images):
    """Pour chaque image RGB : 3 points (sourcil gauche, sourcil droit, nez) puis le contour du visage et la bouche, ou None. Suit le même visage du début à la fin."""
    import cv2
    import numpy as np
    import torch

    retina, maille = _outils()
    points, avant = [], None
    for im in images:
        h, l = im.shape[:2]
        e = 640 / max(h, l)
        with torch.no_grad():
            boites = retina.detect_faces(cv2.resize(im[..., ::-1], None, fx=e, fy=e, interpolation=cv2.INTER_AREA), 0.6)
        boites = [np.asarray(b[:4]) / e for b in boites]
        choix = None
        if boites:
            centre = lambda b: np.array([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2])
            if avant is None:
                choix = max(boites, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
            else:
                proche = min(boites, key=lambda b: np.linalg.norm(centre(b) - centre(avant)))
                if np.linalg.norm(centre(proche) - centre(avant)) < 1.2 * (avant[2] - avant[0]):
                    choix = proche
        p = None
        if choix is not None:
            avant = choix
            c, m = (choix[:2] + choix[2:]) / 2, 0.85 * max(choix[2:] - choix[:2])
            x0, y0, x1, y1 = [int(v) for v in (max(0, c[0] - m), max(0, c[1] - m), min(l, c[0] + m), min(h, c[1] + m))]
            r = maille.process(np.ascontiguousarray(im[y0:y1, x0:x1]))
            if r.multi_face_landmarks:
                q = np.array([[k.x * (x1 - x0) + x0, k.y * (y1 - y0) + y0] for k in r.multi_face_landmarks[0].landmark])
                p = np.concatenate([np.stack([q[list(g)].mean(0) for g in (SOURCIL_G, SOURCIL_D, NEZ)]), q[CONTOUR], q[BOUCHE]])
        points.append(p)
    return points


def lisser(points, rayon=2):
    """Trous comblés, puis moyenne pondérée des voisins proches. Rend (points, visible)."""
    import numpy as np

    visible = np.array([p is not None for p in points])
    if not visible.any():
        raise SansVisage("Aucun visage trouvé dans la vidéo.")
    k = np.flatnonzero(visible)
    v = np.stack([points[i].reshape(-1) for i in k])
    plein = np.stack([np.interp(np.arange(len(points)), k, v[:, j]) for j in range(v.shape[1])], 1)
    poids = np.exp(-0.5 * (np.arange(-rayon, rayon + 1) / 1.0) ** 2)
    bord = np.pad(plein, ((rayon, rayon), (0, 0)), mode="edge")
    lisse = np.stack([(bord[i : i + 2 * rayon + 1] * poids[:, None]).sum(0) / poids.sum() for i in range(len(plein))])
    return lisse.reshape(len(plein), -1, 2), visible


def exemple_bouche(points, visible, n=16):
    """Début des n images où la bouche change le plus et s'ouvre bien, visage tourné vers la caméra ; None si elle ne change nulle part."""
    import numpy as np

    if len(points) < 2 * n:
        return None
    g, d, haut, bas, oeil_g, oeil_d, nez, joue_g, joue_d = points[:, 3 + len(CONTOUR) :].transpose(1, 0, 2)
    ecart = lambda a, b: np.linalg.norm(a - b, axis=1)
    yeux, a, b = np.maximum(1e-6, ecart(oeil_g, oeil_d)), ecart(nez, joue_g), ecart(nez, joue_d)
    large, ouvert, tourne = ecart(g, d) / yeux, ecart(haut, bas) / yeux, abs(a - b) / np.maximum(1e-6, a + b)
    debuts = [i for i in range(len(points) - n + 1) if visible[i : i + n].all()]
    if not debuts:
        return None
    cote = {i: tourne[i : i + n].mean() for i in debuts}
    face = min(cote.values()) + 0.12
    change = {i: large[i : i + n].std() + ouvert[i : i + n].std() for i in debuts if cote[i] <= face}
    choix = max(change, key=lambda i: change[i] + ouvert[i : i + n].mean())
    return choix if change[choix] > 0.03 else None


def dans_le_visage(h, l, points):
    """1 dans le contour du visage, 0 dehors, bord adouci vers l'intérieur : la zone refaite est plus large que certains
    visages et laissait une tache de peau sur un fond clair. Le bas descend un peu, pour un menton qui s'ouvre."""
    import cv2
    import numpy as np

    nez, contour = points[2], points[3 : 3 + len(CONTOUR)].copy()
    axe = contour[MENTON] - nez
    bas = np.clip((contour - nez) @ axe / max(1e-6, axe @ axe), 0, 1)
    contour += 0.08 * bas[:, None] ** 2 * axe
    masque = np.zeros((h, l), np.float32)
    cv2.fillPoly(masque, [np.round(contour).astype(np.int32)], 1.0)
    masque = cv2.GaussianBlur(masque, (0, 0), max(1.0, 0.025 * np.ptp(contour[:, 0])))
    return np.clip(2 * masque - 1, 0, 1)


def poser_bouche(origine, refaite, zone, matrice, boite, points):
    """La zone de la bouche de « refaite » sur l'image d'origine. zone : 512x512 (1 = refaite) dans le visage redressé."""
    import cv2
    import numpy as np

    h, l = origine.shape[:2]
    e = np.diag([boite[2] / zone.shape[1], boite[3] / zone.shape[0], 1.0])
    inverse = np.linalg.inv(np.vstack([matrice, [0, 0, 1]])) @ e
    z = cv2.warpAffine(zone, inverse[:2], (l, h), flags=cv2.INTER_LINEAR) * dans_le_visage(h, l, points)
    ys, xs = np.where(z > 0.004)
    if not len(ys):
        return origine
    s = np.s_[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
    sortie = origine.copy()
    a = z[s][..., None]
    sortie[s] = (a * refaite[s] + (1 - a) * origine[s]).round().astype(np.uint8)
    return sortie


# ------------------------------------------------------------------ modèle
FORME = 500  # pas de diffusion (1000 → 0) au-dessus duquel la forme se décide ; en dessous, couleurs et détails


def guider_la_forme(unet):
    """Guidage par la voix gardé au-dessus de FORME ; en dessous, la prédiction avec voix est prise telle quelle."""
    import torch

    calcul = unet.forward

    def forward(x, t, *a, **k):
        r = calcul(x, t, *a, **k)
        if x.shape[0] == 2 and float(t) <= FORME:  # [sans voix, avec voix]
            avec = r.sample[1:]
            r.sample = torch.cat([avec, avec])
        return r

    unet.forward = forward


def charger():
    if "pipe" in ETAT:
        return ETAT["pipe"]
    import cv2
    import numpy as np
    import torch
    from diffusers import AutoencoderKL, DDIMScheduler
    from einops import rearrange
    from omegaconf import OmegaConf
    from torchvision.transforms.functional import InterpolationMode, resize

    os.chdir(LATENTSYNC)
    from latentsync.models.unet import UNet3DConditionModel
    from latentsync.pipelines import lipsync_pipeline as lp
    from latentsync.utils import image_processor as ip
    from latentsync.whisper.audio2feature import Audio2Feature

    ip.FaceDetector = lambda device="cuda": None
    # Les images sont prises en mémoire (self.images) : pas de fichier intermédiaire, donc pas de compression en plus
    lp.write_video = lambda *a, **k: None
    lp.subprocess = SimpleNamespace(run=lambda *a, **k: None)

    class Pipe(lp.LipsyncPipeline):
        def affine_transform_video(self, video_frames):
            points, visible = lisser(reperes(video_frames))
            self.visible, self.points = visible, points
            r = self.image_processor.restorer
            r.p_bias = None
            faces, boxes, matrices = [], [], []
            for im, p in zip(video_frames, points):
                f, m = r.align_warp_face(im.copy(), landmarks3=p[:3], smooth=True)
                boxes.append([0, 0, f.shape[1], f.shape[0]])
                f = cv2.resize(f, (self.image_processor.resolution,) * 2, interpolation=cv2.INTER_LANCZOS4)
                faces.append(rearrange(torch.from_numpy(f), "h w c -> c h w"))
                matrices.append(m)
            faces = torch.stack(faces)
            k = exemple_bouche(points, visible)
            self.exemple = None if k is None else faces[k : k + 16]
            print(f"bouche en exemple : {'image refaite' if k is None else k}", flush=True)
            return faces, boxes, matrices

        def prepare_image_latents(self, images, *a, **k):
            if self.exemple is not None:
                images = (self.exemple[: len(images)].float() / 127.5 - 1).to(images.device, images.dtype)
            return super().prepare_image_latents(images, *a, **k)

        def loop_video(self, whisper_chunks, video_frames):
            # Voix un peu plus longue que la tranche : les visages repartent en arrière. Les images, elles, ne sont pas
            # recopiées (6 Go par tranche en 1080p) : celles en trop ne servent pas
            n, total = len(whisper_chunks), len(video_frames)
            faces, boxes, matrices = self.affine_transform_video(video_frames[:n])
            if n > total:
                k = [i % total if i // total % 2 == 0 else total - 1 - i % total for i in range(n)]
                faces, boxes, matrices = faces[k], [boxes[i] for i in k], [matrices[i] for i in k]
            return video_frames[:n], faces, boxes, matrices

        def restore_video(self, faces, video_frames, boxes, affine_matrices):
            # Image par image, écrite à la place de l'originale : une seule copie de la tranche en mémoire
            n = min(len(faces), len(video_frames))
            # Visage caché : l'image d'origine, avec un passage progressif de 3 images
            v = np.convolve(np.pad(self.visible.astype(float), 3, mode="edge"), np.ones(7) / 7, "valid")
            for i in range(n):
                x1, y1, x2, y2 = boxes[i]
                visage = resize(faces[i], size=(int(y2 - y1), int(x2 - x1)), interpolation=InterpolationMode.BICUBIC, antialias=True)
                refaite = self.image_processor.restorer.restore_img(video_frames[i], visage, affine_matrices[i])
                im = poser_bouche(video_frames[i], refaite, ETAT["zone"], affine_matrices[i].squeeze(0).float().cpu().numpy(), boxes[i], self.points[i])
                if v[i] < 0.999:
                    g = max(0.0, 2 * v[i] - 1)
                    im = (g * im + (1 - g) * video_frames[i]).round().astype(np.uint8)
                video_frames[i] = im
            self.images = video_frames[:n]
            return self.images

    c = OmegaConf.load("configs/unet/stage2_512.yaml")
    audio = Audio2Feature(model_path=f"{POIDS}/whisper/tiny.pt", device="cuda", num_frames=c.data.num_frames, audio_feat_length=c.data.audio_feat_length)
    vae = AutoencoderKL.from_pretrained(f"{POIDS}/vae", torch_dtype=torch.float16)
    vae.config.scaling_factor, vae.config.shift_factor = 0.18215, 0
    unet, _ = UNet3DConditionModel.from_pretrained(OmegaConf.to_container(c.model), f"{POIDS}/latentsync_unet.pt", device="cpu")
    ETAT["pipe"] = Pipe(vae=vae, audio_encoder=audio, unet=unet.to(dtype=torch.float16), scheduler=DDIMScheduler.from_pretrained("configs")).to("cuda")
    guider_la_forme(unet)
    ETAT["config"] = c
    # Zone refaite (0 dans le masque de LatentSync), un peu élargie et adoucie
    garde = cv2.resize(cv2.imread(c.data.mask_image_path, cv2.IMREAD_GRAYSCALE), (512, 512), interpolation=cv2.INTER_AREA)
    zone = cv2.dilate((garde < 128).astype(np.float32), np.ones((9, 9), np.uint8))
    ETAT["zone"] = cv2.GaussianBlur(zone, (0, 0), 9)
    return ETAT["pipe"]


TRANCHE = 480  # images traitées à la fois (19,2 s), multiple des 16 images du modèle


def synchroniser(images, n, voix_wav, vues, etapes=20, guidage=2.5, seed=1247, avancer=None):
    """images : n images RGB à 25 images/s, une par une ; voix_wav : 16 kHz mono. Rend les images une par une avec la nouvelle
    bouche ; vues reçoit, pour chaque image, 1 si le visage est vu, sinon 0."""
    from itertools import islice

    import numpy as np
    import soundfile as sf
    import torch

    pipe = charger()
    from latentsync.pipelines import lipsync_pipeline as lp

    c = ETAT["config"]
    son, hz = sf.read(voix_wav, dtype="float32")
    assert hz == 16000 and son.ndim == 1
    son = np.pad(son, (0, max(0, round(n / IPS * hz) - len(son)) + hz))
    morceau = f"/tmp/latentsync-{os.getpid()}.wav"
    images, debut, tampon = iter(images), 0, None
    while True:
        # Le même emplacement sert à toutes les tranches : en 1080p, chacune pèse 3 Go, et les garder a arrêté une vidéo de 2 min
        taille = 0
        for im in islice(images, TRANCHE):
            if tampon is None:
                tampon = np.empty((min(TRANCHE, n), *im.shape), np.uint8)
            tampon[taille] = im
            taille += 1
        if not taille:
            break
        lot = tampon[:taille]
        sf.write(morceau, son[round(debut / IPS * hz) : round((debut + len(lot)) / IPS * hz) + hz // 5], hz)
        lp.read_video = lambda *a, **k: lot
        lots, faites = -(-len(lot) // 16), [0]

        def rappel(*_):
            faites[0] += 1
            if avancer:
                avancer(100 * (debut + len(lot) * min(1, faites[0] / (lots * etapes))) / n)

        try:
            pipe(video_path="", audio_path=morceau, video_out_path="", num_frames=c.data.num_frames, num_inference_steps=etapes, guidance_scale=guidage,
                 weight_dtype=torch.float16, width=512, height=512, mask_image_path=c.data.mask_image_path, temp_dir="/tmp/latentsync-tmp",
                 generator=torch.Generator("cuda").manual_seed(seed), callback=rappel)
            sortie = pipe.images[: len(lot)]
            vues.extend(pipe.visible[: len(sortie)].astype(float).tolist())
        except SansVisage:  # tranche sans visage (décor, dos) : gardée telle quelle
            sortie = lot[:0]
            vues.extend([0.0] * len(lot))
        pipe.images = None
        for im in lot:  # copie : l'emplacement est réutilisé alors que l'appelant garde encore la dernière image
            yield im.copy()
        debut += len(lot)
