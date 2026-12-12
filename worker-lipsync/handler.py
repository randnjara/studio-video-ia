"""Serveur RunPod lip-sync du studio : InfiniteTalk (MeiGen-AI) sur Wan 2.1 image → vidéo 14B (480p ou 720p).

Entrée (mode « lipsync ») :
- image_url : photo de départ du plan (ou dernière image du clip précédent) ;
- audio_url : morceau de voix off du plan (WAV 16 kHz mono, découpé par le serveur voix) ;
- prompt : gestes, regard, caméra (la parole vient de la voix) ; resolution : 480p ou 720p ; seed ;
- video_path / upload_url : où déposer le MP4 ; last_frame_path / last_frame_upload_url : où déposer la dernière image.

Sortie : un MP4 SANS piste audio, à 25 images/s, avec exactement round(durée de la voix × 25) images, et sa dernière
image en JPEG. Au montage, la voix off d'origine est posée sur sa propre piste, calée sur le clip.

Le modèle est chargé une fois au démarrage de la machine et gardé en mémoire (carte de 80 Go).
"""

import os
import sys
import tempfile
import time
import traceback
from io import BytesIO
from types import SimpleNamespace

sys.path.insert(0, os.environ.get("INFINITETALK_DIR", "/app/InfiniteTalk"))

import librosa  # noqa: E402
import numpy as np  # noqa: E402
import pyloudnorm as pyln  # noqa: E402
import requests  # noqa: E402
import runpod  # noqa: E402
import soundfile as sf  # noqa: E402
import torch  # noqa: E402
from einops import rearrange  # noqa: E402
from huggingface_hub import hf_hub_download  # noqa: E402
from PIL import Image, ImageOps  # noqa: E402

from gpu import verifier_carte  # noqa: E402
from progression import commencer, signaler  # noqa: E402

# Carte graphique gérée par le torch de l'image ? Sinon chaque travail répond par un message clair, sans planter
CARTE_OK, CARTE = verifier_carte()
print(f"Carte graphique : {CARTE}")


def carte_refusee(job):
    if CARTE_OK:
        return None
    commencer(job)
    signaler("demarrage", None, CARTE, forcer=True)
    return {"error": CARTE}
from raccord import bouche_seule, doubler_sur_source, poser_depart  # noqa: E402
from video import duree_video, echantillons_minimum, ecrire_mp4_muet, fenetres, images_max, nombre_images, poser_son, source_a_25  # noqa: E402

# Suivi du calcul : InfiniteTalk avance par fenêtres de 81 images, chacune en ETAPES étapes (barre tqdm) ; chaque étape
# faite est comptée pour donner au studio « images ~60/125 »
SUIVI = {"fait": 0, "total": 1, "images": 0}


def suivi_tqdm(iterable=None, *args, **kwargs):
    for x in iterable if iterable is not None else []:
        yield x
        SUIVI["fait"] += 1
        part = min(1.0, SUIVI["fait"] / max(1, SUIVI["total"]))
        signaler("calcul", part * 100, f"images ~{round(part * SUIVI['images'])}/{SUIVI['images']} · étape {SUIVI['fait']}/{SUIVI['total']}")

CACHE_RUNPOD = os.environ.get("CACHE_MODELES", "/runpod-volume/huggingface-cache/hub")
# MODE_LOCAL=1 : PC du studio (carte de 48 Go, 32 Go de mémoire vive), voir charger_local()
MODE_LOCAL = os.environ.get("MODE_LOCAL") == "1"
WAN = os.environ.get("WAN_MODEL", "Wan-AI/Wan2.1-I2V-14B-480P")
INFINITETALK_REPO = os.environ.get("INFINITETALK_REPO", "MeiGen-AI/InfiniteTalk")
INFINITETALK_FICHIER = os.environ.get("INFINITETALK_FILE", "single/infinitetalk.safetensors")
WAV2VEC = os.environ.get("WAV2VEC_DIR", "/app/poids/chinese-wav2vec2-base")
# Version rapide : LoRA lightx2v (peu d'étapes, guidage réduit). LORA_REPO="" revient à la version normale (40 étapes).
LORA_REPO = os.environ.get("LORA_REPO", "Kijai/WanVideo_comfy")
LORA_FICHIER = os.environ.get("LORA_FILE", "Wan21_T2V_14B_lightx2v_cfg_step_distill_lora_rank32.safetensors")
LORA_FORCE = float(os.environ.get("LORA_SCALE", "1.0"))
RAPIDE = bool(LORA_REPO)
# 8 étapes avec la LoRA rapide (réglage conseillé par InfiniteTalk) : à 6, la bouche bougeait à peine
ETAPES = int(os.environ.get("STEPS", "8" if RAPIDE else "40"))
DECALAGE = float(os.environ.get("SHIFT", "2" if RAPIDE else "7"))
GUIDAGE_TEXTE = float(os.environ.get("TEXT_GUIDE", "1.0" if RAPIDE else "5.0"))
# Guidage par la voix : plus haut = bouche plus fidèle (3 à 5 conseillé sans LoRA, 2 avec)
GUIDAGE_VOIX = float(os.environ.get("AUDIO_GUIDE", "2.0" if RAPIDE else "4.0"))
IMAGES_MOUVEMENT = int(os.environ.get("MOTION_FRAME", "9"))
COULEURS = float(os.environ.get("COLOR_CORRECTION", "1.0"))

ETAT = {"pipe": None, "encodeur": None, "extracteur": None}


def dans_cache(depot):
    """Dossier du modèle dans le cache RunPod, ou None s'il n'y est pas."""
    racine = os.path.join(CACHE_RUNPOD, "models--" + depot.replace("/", "--"))
    instantanes = os.path.join(racine, "snapshots")
    ref = os.path.join(racine, "refs", "main")
    if os.path.isfile(ref):
        with open(ref) as f:
            dossier = os.path.join(instantanes, f.read().strip())
        if os.path.isdir(dossier):
            return dossier
    if os.path.isdir(instantanes):
        versions = sorted(os.listdir(instantanes))
        if versions:
            return os.path.join(instantanes, versions[0])
    return None


def charger():
    """Charge Wan 2.1 + InfiniteTalk (+ LoRA rapide) et l'encodeur de voix, une fois par machine."""
    if ETAT["pipe"] is not None:
        return
    noms_diffusers_manquants()
    import wan
    from transformers import Wav2Vec2FeatureExtractor
    from src.audio_analysis.wav2vec2 import Wav2Vec2Model
    from wan.configs import WAN_CONFIGS

    debut = time.time()
    wan_dir = dans_cache(WAN)
    signaler("demarrage" if wan_dir else "telechargement", None, "chargement de Wan 2.1 et InfiniteTalk" if wan_dir else "téléchargement de Wan 2.1 (réglez « Model » sur le serveur)", forcer=True)
    if not wan_dir:
        from huggingface_hub import snapshot_download

        print(f"{WAN} absent du cache RunPod : téléchargement (réglez le champ « Model » du serveur pour l'éviter)")
        wan_dir = snapshot_download(WAN)
    infinitetalk = hf_hub_download(INFINITETALK_REPO, INFINITETALK_FICHIER)
    lora = [hf_hub_download(LORA_REPO, LORA_FICHIER)] if RAPIDE else None
    print(f"Wan 2.1 : {wan_dir} · InfiniteTalk : {infinitetalk} · LoRA : {lora}")
    if MODE_LOCAL:
        ETAT["pipe"] = charger_local(WAN_CONFIGS["infinitetalk-14B"], wan_dir, infinitetalk, lora)
    else:
        ETAT["pipe"] = wan.InfiniteTalkPipeline(
            config=WAN_CONFIGS["infinitetalk-14B"],
            checkpoint_dir=wan_dir,
            device_id=0,
            rank=0,
            t5_fsdp=False,
            dit_fsdp=False,
            use_usp=False,
            t5_cpu=False,
            lora_dir=lora,
            lora_scales=[LORA_FORCE] if lora else None,
            infinitetalk_dir=infinitetalk,
        )
    encodeur = Wav2Vec2Model.from_pretrained(WAV2VEC, local_files_only=True).to("cpu")
    encodeur.feature_extractor._freeze_parameters()
    ETAT["encodeur"] = encodeur
    ETAT["extracteur"] = Wav2Vec2FeatureExtractor.from_pretrained(WAV2VEC, local_files_only=True)
    # Les étapes de diffusion d'InfiniteTalk passent par tqdm : on les compte pour le studio
    import wan.multitalk as multitalk

    attention_sans_flash_attn()

    multitalk.tqdm = suivi_tqdm
    print(f"InfiniteTalk prêt en {time.time() - debut:.0f} s ({ETAPES} étapes, voix {GUIDAGE_VOIX}, texte {GUIDAGE_TEXTE})")


def noms_diffusers_manquants():
    """wan/multitalk.py fait « from diffusers.models.modeling_utils import no_init_weights, ContextManagers », absents de
    diffusers 0.31.0 (celui de l'image) : sans eux, « import wan » échoue et chaque clip lip-sync aussi. Les mêmes outils
    existent dans transformers 4.49 ; dans cette version d'InfiniteTalk ils servent seulement à bâtir une liste jamais
    utilisée (init_contexts), donc les prêter ne change pas le calcul."""
    import diffusers.models.modeling_utils as utilitaires

    if not hasattr(utilitaires, "no_init_weights"):
        from transformers.modeling_utils import no_init_weights

        utilitaires.no_init_weights = no_init_weights
    if not hasattr(utilitaires, "ContextManagers"):
        from transformers.utils.generic import ContextManagers

        utilitaires.ContextManagers = ContextManagers


class EncodeurTexteVolant:
    """Encodeur de texte T5 (≈ 11 Go) rangé en mémoire vive, posé sur la carte le temps d'encoder le prompt, puis rendu :
    la carte garde la place pour Wan pendant le calcul. S'il ne reste pas assez de place, l'encodage se fait sur le
    processeur (plus lent, même résultat)."""

    class _Immobile:
        """generate_infinitetalk fait « text_encoder.model.to(carte) » avant d'encoder : ignoré, c'est __call__ qui décide."""

        def to(self, *a, **k):
            return self

        def cpu(self):
            return self

    GARDES = 32  # textes déjà encodés gardés en mémoire vive (le prompt négatif, toujours le même, en tête)

    def __init__(self, encodeur, octets):
        self.encodeur = encodeur
        self.model = self._Immobile()
        self.octets = octets
        self.deja = {}

    def encoder(self, textes):
        libre, _ = torch.cuda.mem_get_info()
        if libre < self.octets + 1024**3:
            print(f"T5 sur le processeur ({libre / 1024**3:.1f} Go libres sur la carte, {self.octets / 1024**3:.1f} Go demandés)")
            return [t.cpu() for t in self.encodeur(textes, torch.device("cpu"))]
        self.encodeur.model.to("cuda")
        try:
            return [t.cpu() for t in self.encodeur(textes, torch.device("cuda"))]
        finally:
            self.encodeur.model.to("cpu")
            torch.cuda.empty_cache()

    def __call__(self, textes, device):
        nouveaux = [t for t in dict.fromkeys(textes) if t not in self.deja]
        if nouveaux:
            debut = time.time()
            for texte, contexte in zip(nouveaux, self.encoder(nouveaux)):
                self.deja[texte] = contexte
            print(f"T5 : {len(nouveaux)} texte(s) encodé(s) en {time.time() - debut:.1f} s")
            while len(self.deja) > self.GARDES:
                self.deja.pop(next(iter(self.deja)))
        return [self.deja[t].to(device) for t in textes]


class LineaireFp8(torch.nn.Module):
    """Couche linéaire dont les poids sont gardés en fp8 sur la carte (moitié moins de place) et repassés dans le type du
    calcul (bf16) au moment de servir, couche par couche, comme la « layerwise casting » de diffusers (absente de la
    version 0.31 de l'image)."""

    def __init__(self, lineaire):
        super().__init__()
        self.in_features, self.out_features = lineaire.in_features, lineaire.out_features
        self.register_buffer("poids", lineaire.weight.data.to(torch.float8_e4m3fn))
        self.bias = lineaire.bias

    def forward(self, x):
        biais = None if self.bias is None else self.bias.to(x.dtype)
        return torch.nn.functional.linear(x, self.poids.to(x.dtype), biais)


def poids_fp8(modele, taille_min=1_000_000):
    """Grandes couches linéaires des blocs du modèle (attention, FFN) passées en fp8. Les couches qui lisent la voix
    (audio_cross_attn…), les petites couches, les normes et les entrées/sorties du modèle restent en bf16 : en fp8 sans
    échelle, l'empreinte de la voix perdait sa précision et la bouche ne suivait presque plus les paroles."""
    avant = torch.cuda.memory_allocated()
    n = 0
    # Seulement les modules parents dans la liste : une liste qui garderait aussi les couches bf16 remplacées les
    # empêcherait d'être libérées (la carte déborderait pendant la conversion)
    parents = [
        m
        for nom, m in modele.named_modules()
        if nom.startswith("blocks.") and "audio" not in nom and not isinstance(m, torch.nn.Linear)
    ]
    for parent in parents:
        for enfant in [nom for nom, _ in parent.named_children()]:
            couche = getattr(parent, enfant)
            if type(couche) is torch.nn.Linear and "audio" not in enfant and couche.weight.numel() >= taille_min:
                setattr(parent, enfant, LineaireFp8(couche))
                n += 1
            del couche
        torch.cuda.empty_cache()
    print(f"{n} couches en fp8 : {(avant - torch.cuda.memory_allocated()) / 1024**3:.1f} Go libérés sur la carte")


def charger_local(config, wan_dir, infinitetalk, lora):
    """InfiniteTalk pour le PC du studio : carte de 48 Go, 32 Go de mémoire vive.

    Le chargement d'origine construit le modèle 14B en float32 dans la mémoire vive (≈ 56 Go) avant de le passer en bf16 :
    impossible ici. On construit le modèle « vide » (accelerate.init_empty_weights), puis chaque poids est lu un par un
    dans les fichiers (lecture par morceaux, safe_open) et posé directement sur la carte en bf16 (18,9 G paramètres,
≈ 35 Go). T5 (≈ 11 Go) reste en mémoire vive : voir EncodeurTexteVolant.
    Le reste reprend InfiniteTalkPipeline.__init__ (wan/multitalk.py, version fixée dans le Dockerfile), sans FSDP ni USP.
    """
    import gc
    import json

    import accelerate
    import wan.multitalk as multitalk
    from safetensors import safe_open
    from wan.wan_lora import WanLoraWrapper

    appareil = torch.device("cuda:0")
    bf16 = config.param_dtype
    pipe = multitalk.InfiniteTalkPipeline.__new__(multitalk.InfiniteTalkPipeline)
    pipe.device = appareil
    pipe.config = config
    pipe.rank = 0
    pipe.use_usp = False
    pipe.sp_size = 1
    pipe.num_train_timesteps = config.num_train_timesteps
    pipe.param_dtype = bf16
    pipe.vae_stride = config.vae_stride
    pipe.patch_size = config.patch_size

    with open(os.path.join(wan_dir, "config.json")) as f:
        reglages = json.load(f)
    with accelerate.init_empty_weights():
        modele = multitalk.WanModel(weight_init=False, **reglages)
    attendus = set(modele.state_dict().keys())
    fichiers = sorted(
        os.path.join(wan_dir, n) for n in os.listdir(wan_dir) if n.startswith("diffusion_pytorch_model") and n.endswith(".safetensors")
    )
    fichiers.append(infinitetalk)  # en dernier : ses poids remplacent ceux de Wan, comme merged_state_dict.update
    charges = set()
    for chemin in fichiers:
        morceau = {}
        with safe_open(chemin, framework="pt", device="cpu") as f:
            for cle in f.keys():
                t = f.get_tensor(cle)
                morceau[cle] = t.to(appareil, bf16 if t.is_floating_point() else t.dtype)
                del t
        modele.load_state_dict(morceau, strict=False, assign=True)
        charges |= set(morceau)
        print(f"{os.path.basename(chemin)} : {len(morceau)} poids sur la carte ({torch.cuda.memory_allocated() / 1024**3:.1f} Go)")
        del morceau
        gc.collect()
    manquants = attendus - charges
    if manquants:
        raise RuntimeError(f"{len(manquants)} poids absents des fichiers, par exemple {sorted(manquants)[:3]}")
    modele.init_freqs()
    modele.to(appareil)  # tampons créés hors du « vide » (sur le processeur)
    modele.eval().requires_grad_(False)
    if lora:
        enveloppe = WanLoraWrapper(modele)
        for chemin_lora, force in zip(lora, [LORA_FORCE] * len(lora)):
            enveloppe.apply_lora(enveloppe.load_lora(chemin_lora), force, param_dtype=bf16, device=appareil)
    # Poids du modèle en fp8 (LoRA déjà fusionnés) : ≈ 18 Go au lieu de 35, de quoi garder la place du T5 pour lire le prompt
    # et celle du décodage vidéo (VAE) en fin de clip. LIPSYNC_FP8=0 garde tout en bf16.
    if os.environ.get("LIPSYNC_FP8", "1") != "0":
        poids_fp8(modele)
    pipe.model = modele
    torch.cuda.empty_cache()
    print(f"Wan 2.1 + InfiniteTalk sur la carte : {torch.cuda.memory_allocated() / 1024**3:.1f} Go")

    pipe.vae = multitalk.WanVAE(vae_pth=os.path.join(wan_dir, config.vae_checkpoint), device=appareil)
    pipe.clip = multitalk.CLIPModel(
        dtype=config.clip_dtype,
        device=appareil,
        checkpoint_path=os.path.join(wan_dir, config.clip_checkpoint),
        tokenizer_path=os.path.join(wan_dir, config.clip_tokenizer),
    )
    t5 = multitalk.T5EncoderModel(
        text_len=config.text_len,
        dtype=config.t5_dtype,
        device=torch.device("cpu"),
        checkpoint_path=os.path.join(wan_dir, config.t5_checkpoint),
        tokenizer_path=os.path.join(wan_dir, config.t5_tokenizer),
        shard_fn=None,
    )
    octets_t5 = sum(p.numel() * p.element_size() for p in t5.model.parameters())
    # t5_cpu=False : generate_infinitetalk appelle text_encoder(...) avec la carte ; EncodeurTexteVolant fait l'aller-retour
    pipe.t5_cpu = False
    pipe.text_encoder = EncodeurTexteVolant(t5, octets_t5)
    gc.collect()

    pipe.sample_neg_prompt = config.sample_neg_prompt
    pipe.num_timesteps = 1000
    pipe.use_timestep_transform = True
    pipe.cpu_offload = False
    pipe.model_names = ["model"]
    pipe.vram_management = False
    print(f"Mode PC local prêt : carte {torch.cuda.memory_allocated() / 1024**3:.1f} Go, T5 {octets_t5 / 1024**3:.1f} Go en mémoire vive")
    return pipe


def attention_sans_flash_attn():
    """flash-attn sans code pour cette carte (ex. Blackwell sm_120 avec une roue sans sm_120) : InfiniteTalk passe à
    l'attention de PyTorch (SDPA), un peu plus lente mais juste (un seul clip à la fois, sans remplissage)."""
    import torch

    try:
        import flash_attn

        q = torch.randn(1, 16, 2, 64, device="cuda", dtype=torch.bfloat16)
        flash_attn.flash_attn_func(q, q, q)
        print("flash-attn utilisable sur cette carte")
        return False
    except Exception as e:
        print(f"flash-attn inutilisable ici ({str(e).splitlines()[0][:160]}) : attention de PyTorch")
    import wan.modules.attention as attention
    import wan.modules.multitalk_model as modele

    attention.FLASH_ATTN_2_AVAILABLE = False
    attention.FLASH_ATTN_3_AVAILABLE = False

    def sdpa(q, k, v, q_lens=None, k_lens=None, **options):
        sortie = attention.attention(q, k, v, **{k2: v2 for k2, v2 in options.items() if k2 in ("dropout_p", "causal", "dtype")})
        return sortie.to(q.dtype)

    modele.flash_attention = sdpa
    return True


def telecharger(url, chemin):
    reponse = requests.get(url, timeout=120)
    reponse.raise_for_status()
    with open(chemin, "wb") as f:
        f.write(reponse.content)
    return chemin


def preparer_voix(chemin):
    """Voix à 16 kHz, volume normalisé (comme InfiniteTalk), complétée par du silence si elle est plus courte qu'une
    fenêtre du modèle. Renvoie (voix pour le modèle, durée réelle en secondes)."""
    voix, frequence = librosa.load(chemin, sr=16000, mono=True)
    duree = len(voix) / frequence
    mesure = pyln.Meter(frequence)
    volume = mesure.integrated_loudness(voix) if len(voix) > frequence * 0.4 else -100.0
    if abs(volume) <= 100:
        voix = pyln.normalize.loudness(voix, volume, -23)
    minimum = echantillons_minimum(frequence)
    if len(voix) < minimum:
        voix = np.concatenate([voix, np.zeros(minimum - len(voix), dtype=voix.dtype)])
    return voix.astype(np.float32), duree


def empreinte_voix(voix):
    """Empreinte de la voix image par image (wav2vec2), comme get_embedding d'InfiniteTalk."""
    images = len(voix) / 16000 * 25
    valeurs = np.squeeze(ETAT["extracteur"](voix, sampling_rate=16000).input_values)
    valeurs = torch.from_numpy(valeurs).float().unsqueeze(0)
    with torch.no_grad():
        sorties = ETAT["encodeur"](valeurs, seq_len=int(images), output_hidden_states=True)
    empreinte = torch.stack(sorties.hidden_states[1:], dim=1).squeeze(0)
    return rearrange(empreinte, "b s d -> s b d").cpu().detach()


def deposer(url, donnees, type_mime, delai=300):
    envoi = requests.put(url, data=donnees, headers={"Content-Type": type_mime, "x-upsert": "true"}, timeout=delai)
    if not envoi.ok:
        raise RuntimeError(f"Envoi refusé ({envoi.status_code}) : {envoi.text[:200]}")


def recadrer_sur_personne(chemin, cote, dossier):
    """Clip recadré (portrait 3:4) sur la personne de ce côté. (None, None) si on ne trouve pas deux visages."""
    from bouche import boites_visage, detections, recadrage
    from raccord import lire_natif

    images = lire_natif(chemin)
    if not images:
        return None, None
    trouves = detections(images)
    if max((len(t) for t in trouves), default=0) < 2:
        print("Une seule personne trouvée : lip-sync sur l'image entière")
        return None, None
    boites = boites_visage(images, cote, trouves)
    if boites is None:
        return None, None
    hauteur, largeur = images[0].shape[:2]
    x, y, l, h = recadrage(boites, largeur, hauteur)
    sortie = os.path.join(dossier, "personne.mp4")
    ecrire_mp4_muet(iter([im[y : y + h, x : x + l] for im in images]), len(images), l, h, sortie, qualite=12)
    return (x, y, l, h), sortie


def animer(cond, voix, nombre, entree, seed, resolution, dossier, nom="voix"):
    """Un passage InfiniteTalk : « cond » (clip à 25 images/s) animé par « voix » (16 kHz). Images uint8."""
    empreinte = os.path.join(dossier, f"{nom}.pt")
    torch.save(empreinte_voix(voix), empreinte)
    options = SimpleNamespace(
        use_teacache=False, teacache_thresh=0.2, size=resolution, use_apg=False, apg_momentum=-0.75, apg_norm_threshold=55
    )
    video = ETAT["pipe"].generate_infinitetalk(
        {"prompt": entree.get("prompt") or "A person talking.", "cond_video": cond, "cond_audio": {"person1": empreinte}},
        size_buckget=resolution,
        motion_frame=IMAGES_MOUVEMENT,
        frame_num=81,
        shift=DECALAGE,
        sampling_steps=ETAPES,
        text_guide_scale=GUIDAGE_TEXTE,
        audio_guide_scale=GUIDAGE_VOIX,
        n_prompt=entree.get("negative_prompt") or "",
        seed=seed,
        offload_model=False,
        max_frames_num=images_max(nombre),
        color_correction_strength=COULEURS,
        extra_args=options,
    )
    return ((video.float().clamp(-1, 1) + 1) * 127.5).round().to(torch.uint8).permute(1, 2, 3, 0).cpu().numpy()


def voix_de_la_partie(voix, segments, frequence=16000, marge=0.08):
    """La voix entière, réduite au silence hors des répliques de cette personne : sa bouche ne bouge que quand elle
    parle."""
    masque = np.zeros(len(voix), dtype=voix.dtype)
    for debut, fin in segments:
        a = max(0, int((float(debut) - marge) * frequence))
        b = min(len(voix), int((float(fin) + marge) * frequence))
        masque[a:b] = 1
    return voix * masque


def dialogue_sur_action(source, voix, nombre, parties, entree, seed, resolution, dossier):
    """« Création rapide », dialogue à deux dans le même plan : un passage de lip-sync par personne (recadrée sur son
    côté, voix réduite à ses répliques), et seule sa bouche est posée sur le clip d'action. Les passages s'enchaînent :
    la bouche de la 2e personne est posée sur le clip qui a déjà celle de la 1re. Les gestes ne changent jamais."""
    courant = source
    images = None
    for k, partie in enumerate(parties):
        cote = partie.get("visage") if partie.get("visage") in ("gauche", "droite") else None
        segments = partie.get("segments") or []
        if not segments:
            continue
        sous_dossier = os.path.join(dossier, f"partie-{k}")
        os.makedirs(sous_dossier, exist_ok=True)
        cadre, cond = recadrer_sur_personne(courant, cote, sous_dossier) if cote else (None, None)
        if cote and not cadre:
            cote = None
        signaler("calcul", None, f"bouche {k + 1}/{len(parties)} ({cote or 'visage principal'})", forcer=True)
        lip = animer(cond if cadre else courant, voix_de_la_partie(voix, segments), nombre, entree, seed + k, resolution, sous_dossier, "voix")
        images = bouche_seule(list(lip), courant, nombre, cote, cadre)
        hauteur, largeur = images[0].shape[:2]
        courant = os.path.join(sous_dossier, "avec-bouche.mp4")
        ecrire_mp4_muet(iter(images), nombre, largeur, hauteur, courant, qualite=12)
    return images


def finir(entree, images, nombre, fichier_voix, duree_voix, debut, dossier):
    """Fin d'un clip « dialogue » : MP4 avec la voix, déposé, avec sa dernière image."""
    hauteur, largeur = images[0].shape[:2]
    chemin = os.path.join(dossier, "clip.mp4")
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
        "duree": round(nombre / 25, 3),
        "duree_voix": round(duree_voix, 3),
        "taille": f"{largeur}x{hauteur}",
        "secondes": round(calcul, 1),
        "audio": bool(entree.get("avec_son")),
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


def generer(entree):
    for champ in ("audio_url", "upload_url", "video_path"):
        if not entree.get(champ):
            return {"error": f"Champ manquant : {champ}"}
    # « source_video_url » : clip déjà fait (« Visage fidèle ») à doubler. InfiniteTalk reprend son image à chaque
    # fenêtre de 3 s : visage, tenue et décor restent ceux du clip, seuls la bouche, la tête et le corps suivent la voix.
    if not entree.get("image_url") and not entree.get("source_video_url"):
        return {"error": "Champ manquant : image_url"}
    charger()
    resolution = "infinitetalk-720" if entree.get("resolution") == "720p" else "infinitetalk-480"
    seed = int(entree.get("seed", 0)) % 99_999_999
    debut = time.time()
    with tempfile.TemporaryDirectory() as dossier:
        cote, cadre, cond = None, None, None
        if entree.get("source_video_url"):
            signaler("calcul", 0, "clip Visage fidèle reçu : doublage", forcer=True)
            image = source_a_25(telecharger(entree["source_video_url"], os.path.join(dossier, "source-brut.mp4")), os.path.join(dossier, "source.mp4"))
            # Départ : la dernière image du lip-sync du plan précédent (« depart_url ») remplace le début du
            # clip VACE, pour que ce plan commence exactement là où le précédent finit (raccord sans fondu)
            if entree.get("depart_url"):
                depart = os.path.join(dossier, "depart.jpg")
                with open(depart, "wb") as f:
                    f.write(requests.get(entree["depart_url"], timeout=60).content)
                image = poser_depart(image, depart, os.path.join(dossier, "source-depart.mp4"))
            # Plusieurs personnes à l'image : le lip-sync ne voit que celle qui parle (« visage » : gauche ou droite)
            cote = entree.get("visage") if entree.get("visage") in ("gauche", "droite") else None
            if cote:
                cadre, cond = recadrer_sur_personne(image, cote, dossier)
                if cadre:
                    signaler("calcul", 0, f"personne de {cote} recadrée pour le lip-sync", forcer=True)
                else:
                    cote = None
        else:
            image = os.path.join(dossier, "depart.jpg")
            photo = ImageOps.exif_transpose(Image.open(BytesIO(requests.get(entree["image_url"], timeout=60).content))).convert("RGB")
            photo.save(image, quality=95)
        fichier_voix = telecharger(entree["audio_url"], os.path.join(dossier, "voix.wav"))
        voix, duree = preparer_voix(fichier_voix)
        duree_voix = duree
        # « Création rapide » : la parole est posée sur un clip d'action déjà fait. Une voix plus courte que le clip est
        # complétée par du silence : le clip garde sa durée et sa vitesse (sinon ses gestes seraient accélérés).
        if entree.get("garder_duree_source") and entree.get("source_video_url"):
            duree_source = duree_video(image)
            if duree_source > duree:
                voix = np.concatenate([voix, np.zeros(max(0, int(round(duree_source * 16000)) - len(voix)), dtype=voix.dtype)])
                duree = duree_source
        nombre = nombre_images(duree)
        SUIVI.update(fait=0, total=fenetres(nombre, IMAGES_MOUVEMENT) * ETAPES, images=nombre)
        signaler("calcul", 0, f"voix de {duree:.2f} s → {nombre} images", forcer=True)
        # Dialogue à deux (« Création rapide ») : une bouche par personne, chacune sur ses répliques
        parties = [p for p in (entree.get("parties") or []) if isinstance(p, dict) and p.get("segments")]
        if parties and entree.get("source_video_url"):
            SUIVI.update(fait=0, total=fenetres(nombre, IMAGES_MOUVEMENT) * ETAPES * len(parties), images=nombre)
            images = dialogue_sur_action(image, voix, nombre, parties, entree, seed, resolution, dossier)
            if images is None:
                return {"error": "Aucune réplique à poser sur le clip."}
            return finir(entree, images, nombre, fichier_voix, duree_voix, debut, dossier)
        empreinte = os.path.join(dossier, "voix.pt")
        torch.save(empreinte_voix(voix), empreinte)
        options = SimpleNamespace(
            use_teacache=False, teacache_thresh=0.2, size=resolution, use_apg=False, apg_momentum=-0.75, apg_norm_threshold=55
        )
        video = ETAT["pipe"].generate_infinitetalk(
            {"prompt": entree.get("prompt") or "A person talking.", "cond_video": cond if cote else image, "cond_audio": {"person1": empreinte}},
            size_buckget=resolution,
            motion_frame=IMAGES_MOUVEMENT,
            frame_num=81,
            shift=DECALAGE,
            sampling_steps=ETAPES,
            text_guide_scale=GUIDAGE_TEXTE,
            audio_guide_scale=GUIDAGE_VOIX,
            n_prompt=entree.get("negative_prompt") or "",
            seed=seed,
            offload_model=False,
            max_frames_num=images_max(nombre),
            color_correction_strength=COULEURS,
            extra_args=options,
        )
        # C × T × H × W dans [-1, 1] → images uint8, recoupées à la durée exacte de la voix
        images = ((video.float().clamp(-1, 1) + 1) * 127.5).round().to(torch.uint8).permute(1, 2, 3, 0).cpu().numpy()
        _, hauteur, largeur, _ = images.shape
        if entree.get("source_video_url"):
            # Gestes et corps du clip VACE, bouche du lip-sync : voir bouche.py et raccord.py
            signaler("calcul", None, "bouche du lip-sync posée sur le clip Visage fidèle", forcer=True)
            if entree.get("bouche_seule"):
                # Résolution 720p / 1080p choisie : seule la bouche vient du lip-sync, le clip source garde sa taille
                images = bouche_seule(list(images), image, nombre, cote, cadre if cote else None, secours=True)
            else:
                images = doubler_sur_source(list(images), image, nombre, cote, cadre if cote else None)
            hauteur, largeur = images[0].shape[:2]
        chemin = os.path.join(dossier, "clip.mp4")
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
        "duree": round(nombre / 25, 3),
        "duree_voix": round(duree_voix, 3),
        "taille": f"{largeur}x{hauteur}",
        "secondes": round(calcul, 1),
        "audio": bool(entree.get("avec_son")),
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
        refus = carte_refusee(job)
        if refus:
            return refus
        entree = job["input"]
        commencer(job)
        if entree.get("mode", "lipsync") != "lipsync":
            return {"error": f"Métier inconnu : {entree.get('mode')}"}
        return generer(entree)
    except Exception as e:
        traceback.print_exc()
        return {"error": f"{type(e).__name__} : {e}"[:500]}


if __name__ == "__main__":
    runpod.serverless.start({"handler": handler})
