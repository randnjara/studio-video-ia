"""Serveur « vidéo qui parle » du studio : LongCat-Video-Avatar 1.5 (Meituan, licence MIT).

En UNE passe, depuis la photo du plan et la voix : le corps bouge, le visage joue et la bouche dit la voix (comme
PixVerse), sans clip VACE intermédiaire. Une ou deux personnes : à deux, chacune parle sur ses répliques (gauche, droite).

Entrée (mode « lipsync », mêmes champs que le serveur lip-sync InfiniteTalk) :
- image_url : photo de départ du plan (ou dernière image du plan précédent) ;
- audio_url : voix du plan (WAV) ; duration (facultatif) : durée voulue du clip si elle dépasse la voix ;
- parties : dialogue à deux, [{"visage" (ou "cote"): "gauche" | "droite", "segments": [[début, fin], …]}] ;
- visage : « gauche » ou « droite » si une seule des deux personnes parle ;
- prompt, negative_prompt, format (16:9, 9:16, 1:1 : taille Full HD finale), seed, avec_son ;
- video_path / upload_url, last_frame_path / last_frame_upload_url.

Sortie : MP4 à 25 images/s, exactement round(durée × 25) images, voix comprise si avec_son.

Modèle : DiT INT8 (≈ 14 Go) + distillation (8 étapes), chargé une fois et gardé. Il prend presque toute la carte de
48 Go (LM Studio est mis en pause par la passerelle). Des fenêtres de 93 images (3,7 s) s'enchaînent par 80 images.
"""

import datetime
import gc
import math
import os
import sys
import tempfile
import time
import traceback
from io import BytesIO

import librosa
import numpy as np
import requests
import runpod  # noqa: F401  (progress_update, remplacé par l'hôte local)
import torch
from PIL import Image, ImageOps

sys.path.insert(0, "/app/LongCat")

from gpu import verifier_carte  # noqa: E402
from progression import commencer, signaler  # noqa: E402
from sur_source import SurSource, lire  # noqa: E402
from video import ecrire_mp4_muet, nombre_images, poser_son, source_a_25  # noqa: E402

CARTE_OK, CARTE = verifier_carte()
print(f"Carte graphique : {CARTE}")

POIDS_AVATAR = os.environ.get("LONGCAT_AVATAR", "/hf/hub/models--meituan-longcat--LongCat-Video-Avatar-1.5/snapshots/92016c71d5d318d0f5d84e4db30015a571484ab6")
POIDS_BASE = os.environ.get("LONGCAT_BASE", "/hf/hub/models--meituan-longcat--LongCat-Video/snapshots/03b55529b1d1d4045f5fbe14d65c8c6e8116b278")
IMAGES_FENETRE = 93
IMAGES_REPRISE = 13
IPS = 25
# Toujours en Full HD : LongCat calcule en 480p (en 720p, il manque de mémoire sur 48 Go : essai du 14/12), puis Real-ESRGAN (realesr-general-x4v3, BSD) agrandit
# chaque image en 1080p, mélangé à un simple agrandissement pour garder la texture de la peau (comme worker/amelioration.py)
POIDS_NETTETE = os.environ.get("ESRGAN_WEIGHTS", "/app/modeles/realesr-general-x4v3.pth")
PART_NETTETE = float(os.environ.get("ESRGAN_MIX", "0.6"))
TAILLES_1080 = {"16:9": (1920, 1080), "9:16": (1080, 1920), "1:1": (1080, 1080)}
ETAPES = 8
# Plus de plafond (16/12) : à 8 fenêtres (≈ 29 s), une chanson de 4 min restait figée sur sa dernière image après 30 s.
# La vidéo dure toute la voix ; LONGCAT_SEGMENTS_MAX > 0 remet une limite si besoin.
SEGMENTS_MAX = int(os.environ.get("LONGCAT_SEGMENTS_MAX", "0")) or 10**6
NEGATIF = (
    "Close-up, bright tones, overexposed, static, blurred details, subtitles, style, works, paintings, images, static, "
    "overall gray, worst quality, low quality, JPEG compression residue, ugly, incomplete, extra fingers, poorly drawn "
    "hands, poorly drawn faces, deformed, disfigured, misshapen limbs, fused fingers, still picture, messy background, "
    "three legs, many people in the background, walking backwards, profile view while speaking"
)
ETAT = {}


def charger():
    """Les modèles, une seule fois (≈ 2 min). Dossiers « LongCat-Video-Avatar » et « LongCat-Video » côte à côte : le
    code d'origine lit le modèle de base dans « ../LongCat-Video »."""
    if ETAT:
        return
    import torch.distributed as dist
    from transformers import AutoTokenizer, UMT5EncoderModel

    from longcat_video.audio_process import get_audio_encoder, get_audio_feature_extractor
    from longcat_video.context_parallel import context_parallel_util
    from longcat_video.modules.autoencoder_kl_wan import AutoencoderKLWan
    from longcat_video.modules.quantization import load_quantized_dit
    from longcat_video.modules.scheduling_flow_match_euler_discrete import FlowMatchEulerDiscreteScheduler
    from longcat_video.pipeline_longcat_video_avatar import LongCatVideoAvatarPipeline

    debut = time.time()
    signaler("demarrage", None, "chargement de LongCat-Video-Avatar sur la carte graphique", forcer=True)
    racine = "/tmp/longcat"
    for nom, source in (("LongCat-Video-Avatar", POIDS_AVATAR), ("LongCat-Video", POIDS_BASE)):
        dossier = os.path.join(racine, nom)
        os.makedirs(dossier, exist_ok=True)
        for element in os.listdir(source):
            lien = os.path.join(dossier, element)
            if not os.path.exists(lien):
                os.symlink(os.path.join(source, element), lien)
    avatar = os.path.join(racine, "LongCat-Video-Avatar")
    base = os.path.join(racine, "LongCat-Video")

    os.environ.setdefault("RANK", "0")
    os.environ.setdefault("WORLD_SIZE", "1")
    os.environ.setdefault("MASTER_ADDR", "127.0.0.1")
    os.environ.setdefault("MASTER_PORT", "29511")
    torch.cuda.set_device(0)
    if not dist.is_initialized():
        dist.init_process_group(backend="nccl", timeout=datetime.timedelta(hours=24))
    context_parallel_util.init_context_parallel(context_parallel_size=1, global_rank=0, world_size=1)
    split = context_parallel_util.get_optimal_split(1)

    tokenizer = AutoTokenizer.from_pretrained(base, subfolder="tokenizer", torch_dtype=torch.bfloat16)
    text_encoder = UMT5EncoderModel.from_pretrained(base, subfolder="text_encoder", torch_dtype=torch.bfloat16)
    vae = AutoencoderKLWan.from_pretrained(base, subfolder="vae", torch_dtype=torch.bfloat16)
    scheduler = FlowMatchEulerDiscreteScheduler.from_pretrained(avatar, subfolder="scheduler", torch_dtype=torch.bfloat16)
    # INT8 chargé sans copie fp32 en mémoire (longcat_quantization.py), distillation appliquée en direct (8 étapes)
    dit = load_quantized_dit(avatar, subfolder="base_model_int8", cp_split_hw=split).to(0)
    dit.load_lora(os.path.join(avatar, "lora", "dmd_lora.safetensors"), "dmd", multiplier=0.8, lora_network_dim=128, lora_network_alpha=64)
    dit.enable_loras(["dmd"])
    whisper = os.path.join(avatar, "whisper-large-v3")
    pipe = LongCatVideoAvatarPipeline(
        tokenizer=tokenizer,
        text_encoder=text_encoder,
        vae=vae,
        scheduler=scheduler,
        dit=dit,
        audio_encoder=get_audio_encoder(whisper, "avatar-v1.5").to(0),
        audio_feature_extractor=get_audio_feature_extractor(whisper, "avatar-v1.5"),
        model_type="avatar-v1.5",
    )
    pipe.to(0)
    ETAT["pipe"] = pipe
    print(f"LongCat prêt en {time.time() - debut:.0f} s", flush=True)


def telecharger(url, chemin):
    reponse = requests.get(url, timeout=120)
    reponse.raise_for_status()
    with open(chemin, "wb") as f:
        f.write(reponse.content)
    return chemin


def deposer(url, donnees, type_mime, delai=300):
    envoi = requests.put(url, data=donnees, headers={"Content-Type": type_mime, "x-upsert": "true"}, timeout=delai)
    if not envoi.ok:
        raise RuntimeError(f"Envoi refusé ({envoi.status_code}) : {envoi.text[:200]}")


def voix_de_la_partie(voix, segments, frequence=16000, marge=0.08):
    """La voix entière, réduite au silence hors des répliques de cette personne : sa bouche ne bouge que quand elle
    parle (même règle que le serveur lip-sync)."""
    masque = np.zeros(len(voix), dtype=voix.dtype)
    for debut, fin in segments:
        a = max(0, int((float(debut) - marge) * frequence))
        b = min(len(voix), int((float(fin) + marge) * frequence))
        masque[a:b] = 1
    return voix * masque


def segments_pour(nombre):
    """Fenêtres à calculer pour « nombre » images : 93, puis 80 de plus par fenêtre."""
    return max(1, min(SEGMENTS_MAX, 1 + math.ceil(max(0, nombre - IMAGES_FENETRE) / (IMAGES_FENETRE - IMAGES_REPRISE))))


# Plan moyen pour les paroles : LongCat calcule en 480p ; sur un plan large (corps entiers), un visage n'y fait que
# 15 à 20 pixels et sort flou, sans yeux ni bouche nets (essai du 14/12). Le cadre est resserré sur les visages avant
# le calcul, sur demande seulement (il coupe les jambes). RetinaFace (facexlib, MIT) repère les visages.
VISAGE_MIN = float(os.environ.get("LONGCAT_VISAGE_MIN", "0.10"))  # en dessous : on resserre
VISAGE_VISE = float(os.environ.get("LONGCAT_VISAGE_VISE", "0.14"))
ZOOM_MAX = float(os.environ.get("LONGCAT_ZOOM_MAX", "2.4"))


def visages(photo):
    """Boîtes (x0, y0, x1, y1) des visages de la photo (vide si le détecteur manque)."""
    if ETAT.get("detecteur") is None:
        from facexlib.detection import init_detection_model

        ETAT["detecteur"] = init_detection_model("retinaface_resnet50", half=False, device="cuda",
                                                 model_rootpath="/app/modeles/visages")
    import cv2

    image = cv2.cvtColor(np.asarray(photo), cv2.COLOR_RGB2BGR)
    with torch.inference_mode():
        boites = ETAT["detecteur"].detect_faces(image, 0.8)
    return [tuple(map(float, b[:4])) for b in boites if (b[3] - b[1]) > 8]


def cadrer_paroles(photo):
    """Resserre le cadre (même format d'image) pour que les visages soient assez grands. Renvoie (photo, zoom)."""
    try:
        boites = visages(photo)
    except Exception as e:  # sans détecteur : la photo telle quelle
        print(f"Visages non repérés ({e}) : cadre d'origine", flush=True)
        return photo, 1.0
    if not boites:
        return photo, 1.0
    l, h = photo.size
    hauteur_visage = float(np.median([b[3] - b[1] for b in boites])) / h
    if hauteur_visage >= VISAGE_MIN:
        return photo, 1.0
    x0, y0 = min(b[0] for b in boites), min(b[1] for b in boites)
    x1, y1 = max(b[2] for b in boites), max(b[3] for b in boites)
    # Tous les visages gardés, avec de la marge de chaque côté (épaules, gestes)
    largeur_visage = float(np.mean([b[2] - b[0] for b in boites]))
    largeur_min = (x1 - x0) + 4.0 * largeur_visage if len(boites) > 1 else 0
    zoom = min(ZOOM_MAX, VISAGE_VISE / hauteur_visage, l / max(1.0, largeur_min * 1.15) if largeur_min else ZOOM_MAX)
    if zoom < 1.15:
        return photo, 1.0
    cl, ch = l / zoom, h / zoom
    cx = min(max((x0 + x1) / 2, cl / 2), l - cl / 2)
    # Les visages au tiers haut du cadre (de l'air au-dessus de la tête, le buste et les mains visibles)
    cy = min(max((y0 + y1) / 2 + ch * 0.18, ch / 2), h - ch / 2)
    boite = (round(cx - cl / 2), round(cy - ch / 2), round(cx + cl / 2), round(cy + ch / 2))
    print(f"Plan resserré ×{zoom:.2f} : visages de {hauteur_visage:.0%} de la hauteur → ~{hauteur_visage * zoom:.0%}", flush=True)
    return photo.crop(boite).resize((l, h), Image.LANCZOS), zoom


def masques(largeur, hauteur, a_deux):
    """Zones des personnes (moitiés gauche et droite de l'image), comme le code d'origine sans « bbox »."""
    if not a_deux:
        return None
    marge = 0.1
    moitie = largeur // 2
    zones = []
    for x0 in (0, moitie):
        m = torch.zeros([hauteur, largeur])
        m[int(hauteur * marge):int(hauteur * (1 - marge)), x0 + int(moitie * marge):x0 + int(moitie * (1 - marge))] = 1
        zones.append(m)
    fond = torch.where(zones[0] + zones[1] > 0, torch.tensor(0), torch.tensor(1))
    return torch.stack([*zones, fond], dim=0).to(0)


def taille_1080(largeur, hauteur, format_voulu=None):
    """Taille Full HD finale : celle du format du projet, sinon d'après la forme de la vidéo calculée."""
    if format_voulu in TAILLES_1080:
        return TAILLES_1080[format_voulu]
    if largeur > hauteur * 1.2:
        return TAILLES_1080["16:9"]
    if hauteur > largeur * 1.2:
        return TAILLES_1080["9:16"]
    return TAILLES_1080["1:1"]


def en_1080p(images, largeur_finale, hauteur_finale, par_lot=4):
    """Images (n, h, w, 3) en octets → images Full HD, une à une (générateur : un clip de 10 s ne tient pas deux fois
    en mémoire). Agrandies pour couvrir tout le cadre, puis recadrées au centre (quelques pixels en haut et en bas)."""
    import torch.nn.functional as F

    if ETAT.get("nettete") is None:
        from spandrel import ModelLoader

        ETAT["nettete"] = ModelLoader().load_from_file(POIDS_NETTETE).eval().to(torch.device("cuda:0")).half()
    modele = ETAT["nettete"]
    h, w = images.shape[1:3]
    echelle = max(largeur_finale / w, hauteur_finale / h)
    ht, lt = max(hauteur_finale, int(round(h * echelle))), max(largeur_finale, int(round(w * echelle)))
    y, x = (ht - hauteur_finale) // 2, (lt - largeur_finale) // 2
    with torch.inference_mode():
        for i in range(0, len(images), par_lot):
            lot = torch.from_numpy(images[i : i + par_lot]).to(0).permute(0, 3, 1, 2).half() / 255
            net = F.interpolate(modele(lot).clamp(0, 1), size=(ht, lt), mode="bicubic", antialias=True)
            simple = F.interpolate(lot, size=(ht, lt), mode="bicubic")
            fini = (PART_NETTETE * net + (1 - PART_NETTETE) * simple).clamp(0, 1)[:, :, y : y + hauteur_finale, x : x + largeur_finale]
            for image in (fini * 255).round().to(torch.uint8).permute(0, 2, 3, 1).cpu().numpy():
                yield image
            signaler("finition", 100 * min(len(images), i + par_lot) / len(images), "passage en Full HD 1080p")


def liberer_carte():
    """Rend à la carte la mémoire gardée par la vidéo précédente : sans cela, une deuxième vidéo à la suite s'arrêtait
    parfois sur « CUDA driver error: out of memory » (vu du 14 au 22/12/2026)."""
    gc.collect()
    torch.cuda.empty_cache()
    print(f"Carte : {torch.cuda.mem_get_info()[0] / 2**30:.1f} Go libres, {torch.cuda.memory_reserved() / 2**30:.1f} Go réservés", flush=True)


def generer(entree):
    for champ in ("audio_url", "upload_url", "video_path", "image_url"):
        if not entree.get(champ):
            return {"error": f"Champ manquant : {champ}"}
    charger()
    pipe = ETAT["pipe"]
    pipe.scheduler.__dict__.pop("step", None)  # une vidéo précédente coupée en route ne doit rien laisser
    liberer_carte()
    # Calcul en 480p (720p : « CUDA out of memory » sur la carte de 48 Go), puis passage en Full HD
    resolution = os.environ.get("LONGCAT_RESOLUTION", "480p")
    graine = int(entree.get("seed", 42)) % 99_999_999
    debut = time.time()
    with tempfile.TemporaryDirectory() as dossier:
        photo = ImageOps.exif_transpose(Image.open(BytesIO(requests.get(entree["image_url"], timeout=60).content))).convert("RGB")
        # Cadre de la photo gardé tel quel (corps entiers, pieds compris : demande du 14/12) ; plan resserré sur les
        # visages seulement sur demande (« cadre_serre »), car il coupe les jambes d'un plan large
        if entree.get("cadre_serre") is True:
            photo, zoom = cadrer_paroles(photo)
        # Clip déjà fait (la personne prend un objet) : LongCat n'y fait que la bouche, voir sur_source.py
        source = None
        sources = entree.get("source_video_urls") or ([entree["source_video_url"]] if entree.get("source_video_url") else [])
        if sources:
            clip = []
            for k, url in enumerate(sources):
                morceau = lire(source_a_25(telecharger(url, os.path.join(dossier, f"brut{k}.mp4")), os.path.join(dossier, f"source{k}.mp4")))
                clip += morceau[1:] if k else morceau  # chaque clip part de la dernière image du précédent
            photo = Image.fromarray(clip[0])
            visages(photo)  # charge le détecteur
            source = SurSource(pipe, clip, ETAT["detecteur"], graine, entree.get("zone") or "visage", float(entree.get("zone_marge") or 1.15))
        fichier_voix = telecharger(entree["audio_url"], os.path.join(dossier, "voix.wav"))
        voix, _ = librosa.load(fichier_voix, sr=16000, mono=True)
        duree_voix = len(voix) / 16000
        duree = max(duree_voix, float(entree.get("duration") or entree.get("duree") or 0))
        nombre = nombre_images(duree)
        total = segments_pour(nombre)
        utile = IMAGES_FENETRE + (total - 1) * (IMAGES_FENETRE - IMAGES_REPRISE)
        # Voix complétée par du silence jusqu'au bout des fenêtres (+ 1 s, comme le code d'origine)
        longueur = int((utile / IPS + 1.0) * 16000)
        voix = np.concatenate([voix, np.zeros(max(0, longueur - len(voix)), dtype=voix.dtype)])[:longueur].astype(np.float32)

        # Qui parle : deux personnes (chacune sur ses répliques), ou une seule (de ce côté, ou seule à l'image)
        parties = [p for p in (entree.get("parties") or []) if isinstance(p, dict) and p.get("segments")]
        cote = entree.get("visage") if entree.get("visage") in ("gauche", "droite") else None
        if parties:
            pistes = {"gauche": np.zeros_like(voix), "droite": np.zeros_like(voix)}
            for p in parties:
                # Le studio envoie « visage » (comme au serveur InfiniteTalk) : lu sous le seul nom « cote », la personne de
                # gauche disait aussi les répliques de celle de droite (film d'essai du 19/12/2026)
                c = "droite" if (p.get("cote") or p.get("visage")) == "droite" else "gauche"
                pistes[c] = pistes[c] + voix_de_la_partie(voix, p["segments"])
        elif cote:
            pistes = {"gauche": voix if cote == "gauche" else np.zeros_like(voix), "droite": voix if cote == "droite" else np.zeros_like(voix)}
        else:
            pistes = {"seule": voix}
        a_deux = "seule" not in pistes
        signaler("calcul", 0, f"voix de {duree:.2f} s → {nombre} images, {total} fenêtre(s){' · dialogue à deux' if a_deux else ''}", forcer=True)

        def empreinte(piste):
            e = pipe.get_audio_embedding(piste, fps=IPS, device=0, sample_rate=16000, model_type="avatar-v1.5", use_loudness_norm=True)
            if torch.isnan(e).any():
                raise ValueError("Voix illisible pour le modèle (valeurs NaN)")
            return e

        completes = [empreinte(pistes[k]) for k in (("gauche", "droite") if a_deux else ("seule",))]
        voisins = torch.arange(5) - 2

        def fenetre_voix(depart):
            centres = torch.arange(depart, depart + IMAGES_FENETRE).unsqueeze(1) + voisins.unsqueeze(0)
            centres = torch.clamp(centres, min=0, max=completes[0].shape[0] - 1)
            return torch.cat([c[centres][None, ...].to(0) for c in completes])

        zones = masques(*photo.size, a_deux)
        options = {"ref_target_masks": zones} if a_deux else {}
        generateur = torch.Generator(device=0)
        generateur.manual_seed(graine)
        prompt = entree.get("prompt") or "A person talking naturally, expressive face."
        negatif = entree.get("negative_prompt") or NEGATIF

        if source:
            source.poser(0)
        sortie, latent = pipe.generate_ai2v(
            image=photo, prompt=prompt, negative_prompt=negatif, resolution=resolution, num_frames=IMAGES_FENETRE,
            num_inference_steps=ETAPES, text_guidance_scale=1.0, audio_guidance_scale=1.0, output_type="both",
            generator=generateur, audio_emb=fenetre_voix(0), use_distill=True, **options,
        )
        images = (sortie[0] * 255).astype(np.uint8)
        # Images rangées sur le disque au fil des fenêtres (une voix de 4 min = ~6 000 images, trop pour la mémoire vive
        # plafonnée du conteneur si on les gardait toutes, puis les recopiait)
        hauteur_c, largeur_c = images.shape[1:3]
        toutes = np.lib.format.open_memmap(os.path.join(dossier, "images.npy"), mode="w+", dtype=np.uint8,
                                           shape=(max(nombre, utile), hauteur_c, largeur_c, 3))
        rangees = min(len(images), len(toutes))
        toutes[:rangees] = images[:rangees]
        signaler("calcul", 100 / total, f"fenêtre 1/{total}", forcer=True)
        courant = [Image.fromarray(i) for i in images]
        reference = latent[:, :, :1].clone()
        hauteur, largeur = images.shape[1:3]
        depart = 0
        for k in range(1, total):
            depart += IMAGES_FENETRE - IMAGES_REPRISE
            if source:
                source.poser(depart)
            sortie, latent = pipe.generate_avc(
                video=courant, video_latent=latent, prompt=prompt, negative_prompt=negatif, height=hauteur, width=largeur,
                num_frames=IMAGES_FENETRE, num_cond_frames=IMAGES_REPRISE, num_inference_steps=ETAPES,
                text_guidance_scale=1.0, audio_guidance_scale=1.0, generator=generateur, output_type="both",
                use_kv_cache=True, offload_kv_cache=False, enhance_hf=False, audio_emb=fenetre_voix(depart),
                ref_latent=reference, ref_img_index=10, mask_frame_range=0, use_distill=True, **options,
            )
            nouvelles = (sortie[0] * 255).astype(np.uint8)
            suite = nouvelles[IMAGES_REPRISE:][: len(toutes) - rangees]
            toutes[rangees : rangees + len(suite)] = suite
            rangees += len(suite)
            courant = [Image.fromarray(i) for i in nouvelles]
            signaler("calcul", 100 * (k + 1) / total, f"fenêtre {k + 1}/{total}", forcer=True)
            torch.cuda.empty_cache()
        toutes.flush()
        images = toutes[: min(nombre, rangees)]

        chemin = os.path.join(dossier, "clip.mp4")
        calcul_longcat = f"{largeur}x{hauteur}"
        try:
            if source:
                largeur, hauteur = source.l, source.h
                derniere = ecrire_mp4_muet(source.finir(images, en_1080p), nombre, largeur, hauteur, chemin, 14)
            else:
                largeur, hauteur = taille_1080(largeur, hauteur, entree.get("format"))
                derniere = ecrire_mp4_muet(en_1080p(images, largeur, hauteur), nombre, largeur, hauteur, chemin)
        except Exception as e:  # finition ratée : la vidéo part quand même, à sa taille de calcul
            print(f"Passage en 1080p impossible ({e}) : vidéo gardée en {calcul_longcat}", flush=True)
            hauteur, largeur = images.shape[1:3]
            derniere = ecrire_mp4_muet(iter(images), nombre, largeur, hauteur, chemin)
        if entree.get("avec_son"):
            chemin = poser_son(chemin, fichier_voix, os.path.join(dossier, "clip-son.mp4"))
        calcul = time.time() - debut
        signaler("envoi", None, f"dépôt du clip ({nombre} images)", forcer=True)
        with open(chemin, "rb") as f:
            deposer(entree["upload_url"], f, "video/mp4")
    resultat = {
        "video_path": entree["video_path"],
        "images": nombre,
        "duree": round(nombre / IPS, 3),
        "duree_voix": round(duree_voix, 3),
        "taille": f"{largeur}x{hauteur}",
        "taille_calcul": calcul_longcat,
        "secondes": round(calcul, 1),
        "audio": bool(entree.get("avec_son")),
        "moteur": "longcat-avatar-1.5",
    }
    if entree.get("last_frame_upload_url") and entree.get("last_frame_path"):
        tampon = BytesIO()
        Image.fromarray(derniere).save(tampon, format="JPEG", quality=95)
        try:
            deposer(entree["last_frame_upload_url"], tampon.getvalue(), "image/jpeg", 120)
            resultat["last_frame_path"] = entree["last_frame_path"]
        except RuntimeError as e:
            print(f"Dernière image refusée : {e}")
    return resultat


def handler(job):
    try:
        commencer(job)
        if not CARTE_OK:
            signaler("demarrage", None, CARTE, forcer=True)
            return {"error": CARTE}
        entree = job["input"]
        if entree.get("mode", "lipsync") != "lipsync":
            return {"error": f"Métier inconnu : {entree.get('mode')}"}
        return generer(entree)
    except torch.cuda.OutOfMemoryError:
        traceback.print_exc()
        torch.cuda.empty_cache()
        return {"error": "Carte graphique pleine pendant la vidéo qui parle : réessayez (ou un plan plus court)."}
    except Exception as e:
        traceback.print_exc()
        return {"error": f"{type(e).__name__} : {e}"[:500]}


if __name__ == "__main__":
    runpod.serverless.start({"handler": handler})
