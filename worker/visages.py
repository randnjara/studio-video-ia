"""Visages plus nets (finitions) : chaque visage du clip est retrouvé (RetinaFace, facexlib, licence MIT), redressé,
restauré par GFPGAN v1.4 (licence Apache 2.0) puis reposé à sa place avec un masque doux. Dans un plan large, les
visages ne font que quelques dizaines de pixels : le modèle vidéo les rend flous ou déformés, l'agrandissement aussi.

Note de licence : les poids de GFPGAN sont publiés sous Apache 2.0, mais ils ont été entraînés sur FFHQ (CC BY-NC-SA) ;
l'effet de ce jeu de données sur un usage commercial n'est pas tranché. VISAGES=0 coupe cette étape."""

import os

import numpy as np
import torch

DOSSIER = os.environ.get("VISAGES_MODELES", "/app/modeles/visages")
ETAT = {}


def _outils():
    if not ETAT:
        from facexlib.utils.face_restoration_helper import FaceRestoreHelper
        from spandrel import ModelLoader

        modele = ModelLoader().load_from_file(os.path.join(DOSSIER, "GFPGANv1.4.pth")).model.eval().to("cuda")
        aide = FaceRestoreHelper(
            1, face_size=512, crop_ratio=(1, 1), det_model="retinaface_resnet50", save_ext="png", use_parse=True,
            device=torch.device("cuda"), model_rootpath=DOSSIER,
        )
        ETAT.update(modele=modele, aide=aide)
    return ETAT["modele"], ETAT["aide"]


@torch.inference_mode()
def restaurer_visages(images, force=0.6, taille_min=6):
    """images : tableaux RVB uint8 (h, w, 3). Renvoie les images, visages restaurés (force : part du visage restauré,
    le reste vient du clip, pour garder la ressemblance et éviter un visage « plastique »). Visage introuvable : l'image
    est gardée telle quelle."""
    if os.environ.get("VISAGES", "1") == "0" or force <= 0:
        return images
    modele, aide = _outils()
    sortie, touches = [], 0
    for image in images:
        bgr = np.ascontiguousarray(image[:, :, ::-1])
        aide.clean_all()
        aide.read_image(bgr)
        aide.get_face_landmarks_5(only_center_face=False, resize=None, eye_dist_threshold=taille_min)
        if not aide.all_landmarks_5:
            sortie.append(image)
            continue
        aide.align_warp_face()
        for visage in aide.cropped_faces:
            x = torch.from_numpy(visage[:, :, ::-1].copy()).permute(2, 0, 1).float().div(255).unsqueeze(0).cuda()
            y = modele((x - 0.5) / 0.5)
            y = (y[0] if isinstance(y, (tuple, list)) else y).clamp(-1, 1).mul(0.5).add(0.5)
            nouveau = (y[0].permute(1, 2, 0).float().cpu().numpy()[:, :, ::-1] * 255).round()
            melange = force * nouveau + (1 - force) * visage.astype(np.float32)
            aide.add_restored_face(melange.clip(0, 255).astype(np.uint8))
        aide.get_inverse_affine(None)
        sortie.append(np.ascontiguousarray(aide.paste_faces_to_input_image()[:, :, ::-1]))
        touches += 1
    print(f"Visages restaurés sur {touches}/{len(images)} images")
    return sortie
