"""Serveur RunPod du studio, deux métiers (un serveur RunPod par métier, chacun avec son modèle en cache) :

- « video » (par défaut) : transforme une photo en clip avec Wan 2.2 (image → vidéo), en 4 étapes ; sur demande, la
  dernière image du clip est aussi déposée, pour servir de photo de départ au clip suivant d'un même plan continu ;
- « image » : crée une photo de départ avec Qwen-Image-Edit-2511 à partir de 1 à 3 images de référence
  (personnages, lieux), en 4 étapes, pour garder les mêmes visages et tenues d'un plan à l'autre ;
- « vace » : clip avec Wan 2.2 VACE Fun, qui part de la photo donnée (première image gardée telle quelle) et regarde
  en plus la photo du personnage pendant tout le clip, pour que le visage ne change pas d'un clip enchaîné à l'autre.

Un seul modèle tient en mémoire à la fois : il est chargé à la première demande de son métier, et remplacé
si l'autre métier est demandé. Le résultat (MP4 ou JPEG) est déposé directement dans le stockage Supabase
grâce au lien d'envoi fourni par le site.
"""

import gc
import glob
import math
import os
import shutil
import tempfile
import time
import traceback
from io import BytesIO

# Cache gratuit de RunPod (« Model » réglé sur le serveur) : le modèle est déjà sur la machine, en lecture seule.
# Sur le PC local, CACHE_MODELES pointe vers le cache Hugging Face partagé (volume Docker, par ex. /hf/hub).
CACHE_RUNPOD = os.environ.get("CACHE_MODELES", "/runpod-volume/huggingface-cache/hub")
# Mode « PC local » (passerelle/, une carte de 48 Go et 32 Go de mémoire vive) : chaque transformer est chargé
# directement sur la carte, ses LoRA rapides y sont fusionnés, puis ses poids sont gardés en fp8 (deux fois moins de
# place, calcul en bf16). Sans MODE_LOCAL=1, rien ne change pour les serveurs RunPod (cartes de 80 Go).
MODE_LOCAL = os.environ.get("MODE_LOCAL") == "1"
# Sinon, ancien fonctionnement : les poids sont gardés sur le volume réseau s'il existe (payant au mois)
_DOSSIER_VOLUME = os.environ.get("VOLUME_DIR", "/runpod-volume")
VOLUME = _DOSSIER_VOLUME if os.path.isdir(_DOSSIER_VOLUME) and not os.path.isdir(CACHE_RUNPOD) else None
if VOLUME:
    os.environ.setdefault("HF_HOME", f"{VOLUME}/huggingface")

import numpy as np
import requests
import runpod
import torch
from diffusers import (
    FlowMatchEulerDiscreteScheduler,
    QwenImageEditPlusPipeline,
    QwenImageTransformer2DModel,
    WanImageToVideoPipeline,
    WanTransformer3DModel,
    WanVACEPipeline,
    WanVACETransformer3DModel,
)
from diffusers.utils import export_to_video
from huggingface_hub import hf_hub_download, list_repo_files
from PIL import Image, ImageFilter, ImageOps

from amelioration import finitions
from decoupe import avec_marges, ecart, garder_source, note_retrait, vers_cadre
from attention import activer as activer_sage, sans_sage
from gpu import verifier_carte
from prises import travail as travail_de_prise
import raccord
from progression import commencer, signaler

# Carte graphique gérée par le torch de l'image ? Sinon chaque travail répond par un message clair, sans planter
CARTE_OK, CARTE = verifier_carte()
print(f"Carte graphique : {CARTE}")


def carte_refusee(job):
    if CARTE_OK:
        return None
    commencer(job)
    signaler("demarrage", None, CARTE, forcer=True)
    return {"error": CARTE}


def suivi_etapes(total, quoi):
    """Rappel de diffusers à chaque étape : « calcul » avec le % des étapes faites (envoyé au studio)."""

    def rappel(pipe, i, t, kwargs):
        signaler("calcul", (i + 1) / max(1, total) * 100, f"étape {i + 1}/{total} · {quoi}")
        return kwargs

    return rappel


def sans_passe_inutile(pipe, g2, rappel):
    """Diffusers calcule aussi la passe « sans consigne » pour le second expert dès que le premier est guidé, puis elle
    s'annule quand g2 = 1. Le guidage est coupé dès que l'étape suivante revient au second expert : même vidéo, 450 → 292 s."""
    limite = (getattr(pipe.config, "boundary_ratio", None) or 0) * pipe.scheduler.config.num_train_timesteps

    def suite(p, i, t, kwargs):
        temps = p.scheduler.timesteps
        if g2 <= 1 and i + 1 < len(temps) and float(temps[i + 1]) < limite:
            p._guidance_scale = 1.0
        return rappel(p, i, t, kwargs)

    return suite


MODELE = os.environ.get("WAN_MODEL", "Wan-AI/Wan2.2-I2V-A14B-Diffusers")
LORA_REPO = os.environ.get("LORA_REPO", "lightx2v/Wan2.2-Distill-Loras")
ETAPES = int(os.environ.get("STEPS", "4"))
IMAGES_PAR_SECONDE = 16

# Wan 2.2 est publié en 32 bits (126 Go). Sur le volume, on garde une copie en 16 bits (≈ 70 Go) :
# deux fois moins de place, et un démarrage plus rapide.
WAN_LOCAL = f"{VOLUME}/modeles/wan22-i2v-bf16" if VOLUME else None

# Version VACE de Wan 2.2 (deux experts, comme l'image → vidéo), au format diffusers ; elle vient du texte → vidéo :
# la version rapide utilise donc les LoRA 4 étapes « t2v » du même dépôt
VACE_MODELE = os.environ.get("VACE_MODEL", "linoyts/Wan2.2-VACE-Fun-14B-diffusers")
# Force de la photo de départ et de la photo du personnage (1 = valeur conseillée)
VACE_FORCE = float(os.environ.get("VACE_SCALE", "1.0"))
VACE_ETAPES_NORMALES = int(os.environ.get("VACE_STEPS", "20"))
# « Mouvement fort » (combat, course, danse…) : le LoRA rapide 4 étapes fige le mouvement, surtout dans le premier
# expert (bruit fort), celui qui décide des gestes et de la place des corps. En mode fort, ce premier expert travaille
# sans LoRA, avec un vrai guidage (CFG) et plus d'étapes ; le second (détails, netteté) garde son LoRA rapide.
# Environ 3 à 4 fois plus long, toujours sur le PC.
MOUVEMENT_ETAPES = int(os.environ.get("MOUVEMENT_STEPS", "20"))
MOUVEMENT_CFG = float(os.environ.get("MOUVEMENT_CFG", "3.5"))

QWEN_MODELE = os.environ.get("QWEN_MODEL", "Qwen/Qwen-Image-Edit-2511")
QWEN_LORA_REPO = os.environ.get("QWEN_LORA_REPO", "lightx2v/Qwen-Image-Edit-2511-Lightning")
QWEN_LORA = os.environ.get("QWEN_LORA", "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors")
QWEN_ETAPES = int(os.environ.get("QWEN_STEPS", "4"))
# Tailles conseillées pour Qwen-Image ; Wan recadre ensuite la photo au format du clip
TAILLES_PHOTO = {"16:9": (1664, 928), "9:16": (928, 1664), "1:1": (1328, 1328)}
# Réglage du planificateur utilisé pour la version rapide (Qwen-Image-Lightning, shift = 3)
PLANIFICATEUR_RAPIDE = {
    "base_image_seq_len": 256,
    "base_shift": math.log(3),
    "invert_sigmas": False,
    "max_image_seq_len": 8192,
    "max_shift": math.log(3),
    "num_train_timesteps": 1000,
    "shift": 1.0,
    "shift_terminal": None,
    "stochastic_sampling": False,
    "time_shift_type": "exponential",
    "use_beta_sigmas": False,
    "use_dynamic_shifting": True,
    "use_exponential_sigmas": False,
    "use_karras_sigmas": False,
}

# Largeur × hauteur du clip selon la qualité et le format du projet (tailles habituelles du modèle)
TAILLES = {
    "480p": {"16:9": (832, 480), "9:16": (480, 832), "1:1": (624, 624)},
    "720p": {"16:9": (1280, 720), "9:16": (720, 1280), "1:1": (960, 960)},
}


def fichier_lora(fichiers, bruit, genre="i2v"):
    """Choisit le LoRA 4 étapes (image → vidéo, ou texte → vidéo pour VACE) pour l'expert « high » ou « low »
    (ou celui imposé par LORA_HIGH / LORA_LOW, VACE_LORA_HIGH / VACE_LORA_LOW)."""
    impose = os.environ.get(f"{'VACE_' if genre == 't2v' else ''}LORA_{bruit.upper()}")
    if impose:
        return impose
    candidats = sorted(
        f
        for f in fichiers
        if f.endswith(".safetensors")
        and genre in f.lower()
        and f"{bruit}_noise" in f.lower()
        and "4step" in f.lower()
    )
    if not candidats:
        raise RuntimeError(f"Aucun LoRA 4 étapes {genre} « {bruit} noise » trouvé dans {LORA_REPO}")
    return candidats[-1]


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


def fichiers_depot(depot):
    """Fichiers d'un dépôt Hugging Face : lus dans le cache quand il y est (le PC local marche sans Internet), sinon
    demandés à Hugging Face."""
    dossier = dans_cache(depot)
    if dossier:
        fichiers = sorted(
            os.path.relpath(os.path.join(racine, nom), dossier).replace(os.sep, "/")
            for racine, _, noms in os.walk(dossier)
            for nom in noms
        )
        if fichiers:
            return fichiers
    return list_repo_files(depot)


def transformer_fp8(classe, source, sous_dossier, loras, chargeur):
    """Mode PC local : un transformer chargé directement sur la carte (sans passer par la mémoire vive, trop petite),
    ses LoRA rapides fusionnés en bf16, puis ses poids gardés en fp8 (calcul en bf16, couche par couche).

    loras : [(dépôt, fichier), …] ; chargeur : la classe de pipeline, dont les méthodes de classe lisent et convertissent
    les LoRA comme le ferait pipe.load_lora_weights."""
    debut = time.time()
    t = classe.from_pretrained(source, subfolder=sous_dossier, torch_dtype=torch.bfloat16, device_map="cuda")
    for i, (depot, fichier) in enumerate(loras):
        etat = chargeur.lora_state_dict(depot, weight_name=fichier)
        if hasattr(chargeur, "_maybe_expand_t2v_lora_for_i2v"):
            etat = chargeur._maybe_expand_t2v_lora_for_i2v(transformer=t, state_dict=etat)
        chargeur.load_lora_into_transformer(etat, transformer=t, adapter_name=f"rapide{i}")
    if loras:
        t.fuse_lora()
        t.unload_lora()
    t.enable_layerwise_casting(storage_dtype=torch.float8_e4m3fn, compute_dtype=torch.bfloat16)
    gc.collect()
    torch.cuda.empty_cache()
    print(f"{sous_dossier} en fp8 sur la carte en {time.time() - debut:.0f} s ({torch.cuda.memory_allocated() / 1e9:.1f} Go occupés)")
    return t


def t5_a_part(pipe):
    """Mode PC local : l'encodeur de texte (umt5-xxl, ≈ 11 Go) reste en mémoire vive entre deux clips et ne monte sur la
    carte que le temps de lire le prompt. Sans cela, il occupe la carte pendant le calcul et le 720p ne tient pas en 48 Go."""
    pipe.t5_local = pipe.text_encoder
    pipe.text_encoder = None
    pipe.textes_lus = {}


def args_texte(pipe, prompt, negatif, guidage):
    """Arguments de texte du pipeline. Mode PC local : prompts lus par l'encodeur monté sur la carte s'il y a la place
    (sinon par le processeur), puis l'encodeur redescend en mémoire vive ; les derniers textes lus sont gardés."""
    if getattr(pipe, "t5_local", None) is None:
        return {"prompt": prompt, "negative_prompt": negatif}
    cfg = guidage > 1.0
    cle = (prompt, negatif if cfg else None)
    if cle not in pipe.textes_lus:
        t5 = pipe.t5_local
        taille = sum(p.numel() * p.element_size() for p in t5.parameters())
        appareil = torch.device("cuda" if torch.cuda.mem_get_info()[0] > taille + 2 * 1024**3 else "cpu")
        debut = time.time()
        t5.to(appareil)
        pipe.text_encoder = t5
        try:
            with torch.no_grad():
                pe, ne = pipe.encode_prompt(prompt=prompt, negative_prompt=negatif, do_classifier_free_guidance=cfg, device=appareil)
        finally:
            pipe.text_encoder = None
            t5.to("cpu")
            torch.cuda.empty_cache()
        print(f"Prompt lu sur {appareil.type} en {time.time() - debut:.1f} s")
        if len(pipe.textes_lus) >= 16:
            pipe.textes_lus.pop(next(iter(pipe.textes_lus)))
        pipe.textes_lus[cle] = (pe.to("cpu"), ne.to("cpu") if ne is not None else None)
    pe, ne = pipe.textes_lus[cle]
    args = {"prompt_embeds": pe.to("cuda", torch.bfloat16)}
    if ne is not None:
        args["negative_prompt_embeds"] = ne.to("cuda", torch.bfloat16)
    return args


# Les deux experts de Wan 2.2 déjà prêts (LoRA rapide fusionné, fp8) : 29 Go à lire au lieu de 108, et rien à recalculer.
# Les originaux restent utilisés s'ils manquent, et pour le premier expert du mouvement « fort » (sans LoRA).
WAN_LEGER = os.environ.get("WAN_LEGER", "/hf/leger/wan2.2-i2v-a14b-lightning-fp8")


def enregistrer_pret(t, dossier):
    """Écrit un transformer tel que « transformer_fp8 » le laisse, le relit et ne le garde que s'il est identique."""
    import shutil

    from safetensors.torch import load_file, save_file

    debut = time.time()
    essai = dossier + ".en-cours"
    shutil.rmtree(essai, ignore_errors=True)
    os.makedirs(essai)
    t.save_config(essai)
    poids, paquets, taille = t.state_dict(), [{}], 0
    for nom, p in poids.items():  # paquets de 4 Go : la mémoire vive reste libre
        o = p.numel() * p.element_size()
        if taille and taille + o > 4e9:
            paquets.append({})
            taille = 0
        paquets[-1][nom] = p.contiguous()
        taille += o
    vus = 0
    for i, paquet in enumerate(paquets):
        fichier = f"{essai}/modele-{i:02d}.safetensors"
        save_file(paquet, fichier)
        for nom, p in load_file(fichier).items():
            if p.dtype != poids[nom].dtype or not torch.equal(p.view(torch.uint8), poids[nom].contiguous().cpu().view(torch.uint8)):
                raise RuntimeError(f"copie différente : {nom}")
            vus += 1
    if vus != len(poids):
        raise RuntimeError(f"copie incomplète : {vus} sur {len(poids)}")
    os.rename(essai, dossier)
    print(f"Copie légère {dossier} : {vus} tenseurs identiques, en {time.time() - debut:.0f} s")


def expert_wan(source, sous_dossier, loras):
    pret = f"{WAN_LEGER}/{sous_dossier}"
    if loras and os.path.isdir(pret):
        return transformer_pret(WanTransformer3DModel, pret)
    t = transformer_fp8(WanTransformer3DModel, source, sous_dossier, loras, WanImageToVideoPipeline)
    if loras and os.path.exists(f"{WAN_LEGER}.a-faire"):  # demandé à la main, une seule fois
        try:
            enregistrer_pret(t, pret)
        except Exception as e:
            print(f"Copie légère non gardée : {e}")
    return t


def charger_wan_local(fort=False):
    """Wan 2.2 sur une carte de 48 Go : les deux experts en fp8 (≈ 14 Go chacun) restent sur la carte ensemble.
    « fort » : le premier expert sans LoRA rapide (mouvement fort)."""
    debut = time.time()
    source = dans_cache(MODELE) or MODELE
    fichiers = fichiers_depot(LORA_REPO)
    haut, bas = fichier_lora(fichiers, "high"), fichier_lora(fichiers, "low")
    print(f"Wan 2.2 (mode PC local) depuis {source}, LoRA : {haut} / {bas}")
    t1 = expert_wan(source, "transformer", [] if fort else [(LORA_REPO, haut)])
    t2 = expert_wan(source, "transformer_2", [(LORA_REPO, bas)])
    pipe = WanImageToVideoPipeline.from_pretrained(source, transformer=t1, transformer_2=t2, torch_dtype=torch.bfloat16)
    pipe.fort = fort
    t5_a_part(pipe)
    pipe.to("cuda")
    pipe.vae.enable_tiling()
    print(f"Wan 2.2 prêt en {time.time() - debut:.0f} s ({torch.cuda.memory_allocated() / 1e9:.1f} Go occupés)")
    return pipe


# Plans longs en VACE (au-delà de ≈ 6 s, jusqu'à 10 s = 161 images) : avec les deux experts sur la carte (35,5 Go), le
# calcul manquait de place (« CUDA out of memory »). Deux économies, sans rien changer au résultat :
# - les 8 « indices » VACE d'une étape (≈ 0,65 Go chacun pour 10 s) attendent en mémoire vive au lieu de la carte ;
#   diffusers les remonte lui-même au moment de les ajouter (control_hint.to(hidden_states.device)) ;
# - le feed-forward de chaque bloc traite les images par morceaux (il agit image par image, le résultat est le même).
# Les indices ne descendent que pour les plans longs : les clips courts ne perdent pas de temps.
ECONOMIE_VACE = {"active": False}
IMAGES_ECONOMIE = int(os.environ.get("VACE_IMAGES_ECONOMIE", "97"))  # ≈ 6 s
MORCEAU_FFN = int(os.environ.get("MORCEAU_FFN", "16384"))  # positions traitées à la fois par le feed-forward


def ffn_par_morceaux(ffn):
    calcul = ffn.forward

    def forward(x, *args, **kwargs):
        if x.dim() == 3 and x.shape[1] > MORCEAU_FFN:
            return torch.cat([calcul(m, *args, **kwargs) for m in x.split(MORCEAU_FFN, dim=1)], dim=1)
        return calcul(x, *args, **kwargs)

    ffn.forward = forward


def indices_en_memoire_vive(bloc):
    calcul = bloc.forward

    def forward(*args, **kwargs):
        indice, suite = calcul(*args, **kwargs)
        if indice is not None and ECONOMIE_VACE["active"]:
            indice = indice.to("cpu")
        return indice, suite

    bloc.forward = forward


def econome(transformer):
    for bloc in list(transformer.blocks) + list(getattr(transformer, "vace_blocks", [])):
        ffn_par_morceaux(bloc.ffn)
    for bloc in getattr(transformer, "vace_blocks", []):
        indices_en_memoire_vive(bloc)


def charger_vace_local(fort=False):
    debut = time.time()
    source = dans_cache(VACE_MODELE) or VACE_MODELE
    try:
        fichiers = fichiers_depot(LORA_REPO)
        loras = [[(LORA_REPO, fichier_lora(fichiers, "high", "t2v"))], [(LORA_REPO, fichier_lora(fichiers, "low", "t2v"))]]
    except Exception as e:
        print(f"VACE sans LoRA rapide ({e}) : {VACE_ETAPES_NORMALES} étapes")
        loras = [[], []]
    t1 = transformer_fp8(WanVACETransformer3DModel, source, "transformer", [] if fort else loras[0], WanVACEPipeline)
    # Le second expert passe par la carte en bf16 (≈ 35 Go avec les blocs VACE) avant d'être réduit en fp8 : le premier
    # (≈ 18 Go en fp8) attend en mémoire vive le temps du chargement, sinon les deux ne tiennent pas en 48 Go
    t1.to("cpu")
    gc.collect()
    torch.cuda.empty_cache()
    t2 = transformer_fp8(WanVACETransformer3DModel, source, "transformer_2", loras[1], WanVACEPipeline)
    t1.to("cuda")
    econome(t1)
    econome(t2)
    pipe = WanVACEPipeline.from_pretrained(source, transformer=t1, transformer_2=t2, torch_dtype=torch.bfloat16)
    pipe.rapide = bool(loras[0])
    pipe.fort = fort and pipe.rapide
    t5_a_part(pipe)
    pipe.to("cuda")
    pipe.vae.enable_tiling()
    print(f"Wan 2.2 VACE (mode PC local) prêt en {time.time() - debut:.0f} s ({torch.cuda.memory_allocated() / 1e9:.1f} Go occupés)")
    return pipe


# Le transformer déjà prêt (LoRA rapide fusionné, fp8) : 20 Go à lire au lieu de 39, et rien à recalculer
QWEN_LEGER = os.environ.get("QWEN_LEGER", "/hf/leger/qwen-image-edit-2511-lightning-fp8")


def transformer_pret(classe, dossier):
    """Un transformer enregistré tel que « transformer_fp8 » le laisse, relu directement sur la carte."""
    from accelerate import init_empty_weights
    from safetensors.torch import load_file

    debut = time.time()
    with init_empty_weights():
        t = classe.from_config(classe.load_config(dossier))
    poids = {}
    for f in sorted(glob.glob(f"{dossier}/*.safetensors")):
        poids.update(load_file(f, device="cuda"))
    t.load_state_dict(poids, strict=True, assign=True)
    t.eval().requires_grad_(False)
    t.enable_layerwise_casting(storage_dtype=torch.float8_e4m3fn, compute_dtype=torch.bfloat16)
    print(f"transformer déjà prêt lu en {time.time() - debut:.0f} s ({torch.cuda.memory_allocated() / 1e9:.1f} Go occupés)")
    return t


def charger_qwen_local():
    """Qwen-Image-Edit sur une carte de 48 Go : le transformer (20 milliards de paramètres) en fp8 ≈ 20 Go."""
    debut = time.time()
    source = dans_cache(QWEN_MODELE) or QWEN_MODELE
    if os.path.isdir(QWEN_LEGER):
        t = transformer_pret(QwenImageTransformer2DModel, QWEN_LEGER)
    else:
        t = transformer_fp8(QwenImageTransformer2DModel, source, "transformer", [(QWEN_LORA_REPO, QWEN_LORA)], QwenImageEditPlusPipeline)
    planificateur = FlowMatchEulerDiscreteScheduler.from_config(PLANIFICATEUR_RAPIDE)
    pipe = QwenImageEditPlusPipeline.from_pretrained(source, transformer=t, scheduler=planificateur, torch_dtype=torch.bfloat16)
    pipe.to("cuda")
    print(f"Qwen-Image-Edit (mode PC local) prêt en {time.time() - debut:.0f} s ({torch.cuda.memory_allocated() / 1e9:.1f} Go occupés)")
    return pipe


def charger_wan(fort=False):
    if MODE_LOCAL:
        return charger_wan_local(fort)
    debut = time.time()
    cache = dans_cache(MODELE)
    if cache:
        print(f"Wan 2.2 lu dans le cache RunPod : {cache}")
        pipe = WanImageToVideoPipeline.from_pretrained(cache, torch_dtype=torch.bfloat16)
    elif WAN_LOCAL and os.path.isfile(f"{WAN_LOCAL}/model_index.json"):
        pipe = WanImageToVideoPipeline.from_pretrained(WAN_LOCAL, torch_dtype=torch.bfloat16)
    else:
        # Premier démarrage : téléchargement sur le disque de la machine, puis copie allégée sur le volume
        cache = "/tmp/wan-telechargement" if WAN_LOCAL else None
        pipe = WanImageToVideoPipeline.from_pretrained(MODELE, torch_dtype=torch.bfloat16, cache_dir=cache)
        if WAN_LOCAL:
            provisoire = f"{WAN_LOCAL}.partiel"
            shutil.rmtree(provisoire, ignore_errors=True)
            pipe.save_pretrained(provisoire)
            shutil.rmtree(WAN_LOCAL, ignore_errors=True)
            os.rename(provisoire, WAN_LOCAL)
            shutil.rmtree(cache, ignore_errors=True)
            print(f"Copie 16 bits de Wan 2.2 gardée sur le volume en {time.time() - debut:.0f} s")
    fichiers = fichiers_depot(LORA_REPO)
    haut, bas = fichier_lora(fichiers, "high"), fichier_lora(fichiers, "low")
    print(f"LoRA : {haut} / {bas}")
    pipe.load_lora_weights(LORA_REPO, weight_name=haut, adapter_name="rapide")
    pipe.load_lora_weights(LORA_REPO, weight_name=bas, adapter_name="rapide_2", load_into_transformer_2=True)
    pipe.to("cuda")
    print(f"Wan 2.2 prêt en {time.time() - debut:.0f} s")
    return pipe


def charger_vace(fort=False):
    if MODE_LOCAL:
        return charger_vace_local(fort)
    debut = time.time()
    source = dans_cache(VACE_MODELE) or VACE_MODELE
    print(f"Wan 2.2 VACE : {source}")
    pipe = WanVACEPipeline.from_pretrained(source, torch_dtype=torch.bfloat16)
    # Sans LoRA rapide trouvé, VACE tourne en version normale : plus d'étapes et le guidage classique
    pipe.rapide = False
    try:
        fichiers = fichiers_depot(LORA_REPO)
        haut, bas = fichier_lora(fichiers, "high", "t2v"), fichier_lora(fichiers, "low", "t2v")
        pipe.load_lora_weights(LORA_REPO, weight_name=haut, adapter_name="rapide")
        pipe.load_lora_weights(LORA_REPO, weight_name=bas, adapter_name="rapide_2", load_into_transformer_2=True)
        pipe.rapide = True
        print(f"LoRA VACE : {haut} / {bas}")
    except Exception as e:
        print(f"VACE sans LoRA rapide ({e}) : {VACE_ETAPES_NORMALES} étapes")
    # Les deux experts VACE (bien plus gros que ceux de l'image → vidéo) et l'encodeur de texte ne tiennent pas
    # ensemble dans 80 Go (essai MAMAN 2 : mémoire pleine). Chaque morceau monte sur la carte quand il sert, puis en
    # redescend : quelques secondes de plus par clip, et la carte reste libre pour les finitions.
    pipe.enable_model_cpu_offload()
    print(f"Wan 2.2 VACE prêt en {time.time() - debut:.0f} s")
    return pipe


def charger_qwen():
    if MODE_LOCAL:
        return charger_qwen_local()
    debut = time.time()
    planificateur = FlowMatchEulerDiscreteScheduler.from_config(PLANIFICATEUR_RAPIDE)
    source = dans_cache(QWEN_MODELE) or QWEN_MODELE
    print(f"Qwen-Image-Edit lu depuis {source}")
    pipe = QwenImageEditPlusPipeline.from_pretrained(source, scheduler=planificateur, torch_dtype=torch.bfloat16)
    pipe.load_lora_weights(hf_hub_download(QWEN_LORA_REPO, QWEN_LORA))
    pipe.to("cuda")
    print(f"Qwen-Image-Edit prêt en {time.time() - debut:.0f} s (LoRA {QWEN_LORA})")
    return pipe


def telecharger_image(url):
    reponse = requests.get(url, timeout=60)
    reponse.raise_for_status()
    return ImageOps.exif_transpose(Image.open(BytesIO(reponse.content))).convert("RGB")


def image_de_depart(entree, largeur, hauteur):
    """L'image donnée ou, pour la suite d'une vidéo, l'image de son dernier clip au moment exact où elle s'arrête."""
    if not entree.get("depart_video_url"):
        return ImageOps.fit(telecharger_image(entree["image_url"]), (largeur, hauteur), Image.LANCZOS)
    import cv2

    chemin = os.path.join("/tmp", f"suite-{os.getpid()}.mp4")
    try:
        reponse = requests.get(entree["depart_video_url"], timeout=300)
        reponse.raise_for_status()
        with open(chemin, "wb") as f:
            f.write(reponse.content)
        flux = cv2.VideoCapture(chemin)
        voulue = round(float(entree.get("depart_t") or 0) * flux.get(cv2.CAP_PROP_FPS))
        image = None
        for _ in range(voulue + 1):
            lu, suivante = flux.read()
            if not lu:
                break
            image = suivante
        flux.release()
    finally:
        if os.path.exists(chemin):
            os.remove(chemin)
    if image is None:
        raise ValueError("La fin de la vidéo d'avant est illisible.")
    # Même format : remise à la taille sans recadrer (l'écriture du clip arrondit 1080 à 1088, un recadrage ferait un zoom)
    return Image.fromarray(cv2.cvtColor(image, cv2.COLOR_BGR2RGB)).resize((largeur, hauteur), Image.LANCZOS)


def ramener_couleurs(images, depart, calee):
    """Couleurs ramenées peu à peu à celles de la photo, au lieu d'un coup au départ : rien ne se voit au raccord entre
    deux clips, et la dérive ne s'ajoute pas de l'un à l'autre."""
    a, b = (np.asarray(im.convert("RGB"), np.float32).reshape(-1, 3)[::7] for im in (depart, calee))
    pentes = np.float32([np.polyfit(a[:, c], b[:, c], 1) for c in range(3)])
    n = max(1, len(images) - 1)
    sortie = []
    for i, im in enumerate(images):
        x = np.asarray(im, np.float32) * (1 if isinstance(im, Image.Image) else 255)
        x = x + (x * pentes[:, 0] + pentes[:, 1] - x) * (i / n)
        sortie.append(Image.fromarray(x.clip(0, 255).round().astype(np.uint8)) if isinstance(im, Image.Image) else x.clip(0, 255) / 255)
    return sortie if isinstance(images[0], Image.Image) else np.stack(sortie)


def rythme_de(entree):
    """Menu « Action & Combat Studio » : images calculées par seconde de vidéo, en multiple des 16 du modèle. À 1.5, la même
    durée reçoit 24 images par seconde au lieu de 16 : l'action que Wan étale sur 7,5 s se joue en 5 s. Absent : 1."""
    r = max(0.75, min(2.0, float(entree.get("rythme") or 1)))
    return r if r <= 1 else max(1.0, min(r, 10 / max(1.0, float(entree.get("duration") or 5))))  # 161 images au plus


def nombre_images(duree):
    """Le modèle veut 4k + 1 images : 5 s à 16 images/s donnent 81 images.

    Arrondi au-dessus : le clip dure au moins sa réplique (le montage le coupe à la durée exacte du plan), sinon il
    manquait jusqu'à 1/8 s par plan et l'image prenait du retard sur la voix off.
    """
    duree = min(max(float(duree or 5), 1.0), 10.0)
    return 4 * math.ceil(duree * IMAGES_PAR_SECONDE / 4 - 1e-6) + 1


# Attention plus rapide (voir attention.py) : 10 à 25 % de calcul en moins sur la vidéo, images identiques
activer_sage()


def reglages(pipe, rapide=True, entree=None):
    """(étapes, guidage expert 1, guidage expert 2) : mode fort (expert 1 sans LoRA), rapide (4 étapes) ou normal.
    Menu « Animation & Voix » : « etapes » et « guidage » (premier expert) choisis par la personne remplacent ces valeurs."""
    if getattr(pipe, "fort", False):
        etapes, g1, g2 = MOUVEMENT_ETAPES, MOUVEMENT_CFG, 1.0
    else:
        etapes, g1, g2 = (ETAPES, 1.0, 1.0) if rapide else (VACE_ETAPES_NORMALES, 5.0, 5.0)
    if entree and entree.get("etapes"):
        etapes = max(2, min(50, int(entree["etapes"])))
    if entree and entree.get("guidage"):
        g1 = max(1.0, min(10.0, float(entree["guidage"])))
    return etapes, g1, g2


def generer_video(pipe, entree):
    for champ in ("image_url", "prompt", "upload_url", "video_path"):
        if not entree.get(champ):
            return {"error": f"Champ manquant : {champ}"}

    tailles = TAILLES.get(entree.get("resolution"), TAILLES["480p"])
    largeur, hauteur = tailles.get(entree.get("format"), tailles["16:9"])
    photo, d_origine = image_de_depart(entree, largeur, hauteur), entree
    calee = None
    # Clip enchaîné (série, prise unique) : couleurs calées sur la photo d'origine, sinon elles dérivent de clip en clip
    if entree.get("ancre_url") and not (entree.get("couleurs_douces") and entree.get("image_fin_url")):  # l'image finale donne déjà les couleurs
        try:
            from amelioration import caler_couleurs

            calee = caler_couleurs(photo, ImageOps.fit(telecharger_image(entree["ancre_url"]), (largeur, hauteur), Image.LANCZOS))
        except Exception as e:
            print(f"Couleurs de départ non calées : {e}")
    if calee is not None and not entree.get("couleurs_douces"):
        photo, calee = calee, None

    # Image finale voulue (« First Frame + Last Frame ») : Wan rejoint cette image à la fin du clip
    fin = {}
    if entree.get("image_fin_url"):
        fin = {"last_image": ImageOps.fit(telecharger_image(entree["image_fin_url"]), (largeur, hauteur), Image.LANCZOS)}

    photo_nue, cle, objets = photo, None, entree.get("objets")
    if entree.get("interface") and not entree.get("sans_ecran_uni"):
        photo, cle, objets = ecran_uni(entree, photo)
        if cle:
            entree = {**entree, "prompt": (str(entree["interface"].get("neutre") or "") or entree["prompt"]), "objets": objets, "chercher_jeu": False}
    if entree.get("interface"):
        import incruster

        entree = {**entree, "prompt": f"{entree['prompt']} {incruster.consigne(entree['interface'].get('touches'), cle is not None, entree['interface']['coins'], viser=bool(entree['interface'].get('uni')) and not entree['interface'].get('capture_url'), souris=('touchpad' if entree['interface'].get('commande') == 'touchpad' else 'mouse') if entree['interface'].get('uni') and entree['interface'].get('tactile') is False else None)}".strip()}

    etapes, g1, g2 = reglages(pipe, entree=entree)
    n = nombre_images(float(entree.get("duration") or 5) * rythme_de(entree))
    voulues, n = n, n + (raccord.MARGE if entree.get("raccord") else 0)
    debut = time.time()
    images = pipe(
        image=photo,
        **fin,
        **args_texte(pipe, entree["prompt"], entree.get("negative_prompt", ""), max(g1, g2)),
        width=largeur,
        height=hauteur,
        num_frames=n,
        num_inference_steps=etapes,
        callback_on_step_end=sans_passe_inutile(pipe, g2, suivi_etapes(etapes, f"{n} images")),
        # La version rapide se passe du guidage classique (1.0) ; en mode fort, seul le premier expert est guidé
        guidance_scale=g1,
        guidance_scale_2=g2,
        generator=torch.Generator("cuda").manual_seed(int(entree.get("seed", 0)) % 2**32),
    ).frames[0]
    if entree.get("raccord"):  # une autre séquence part de la dernière image : les visages doivent s'y voir
        images = images[: raccord.fin([np.asarray(im.convert("RGB") if isinstance(im, Image.Image) else im)[:, :, ::-1].copy() for im in images], voulues - 1) + 1]
    if calee is not None:
        images = ramener_couleurs(images, photo_nue, calee)
    if cle:
        import ecran

        try:
            return deposer_video(entree, images, time.time() - debut, {**fiche(pipe, (largeur, hauteur), n, etapes, g1, g2), "ecran_uni": True}, cle=cle, photo_ecran=photo_nue)
        except ecran.EcranUniPerdu as x:  # Wan a redessiné une page : le clip est refait avec l'écran de la photo
            print(f"{x} Clip refait sans lui.", flush=True)
            return generer_video(pipe, {**d_origine, "sans_ecran_uni": True})
    # Plan continu : la dernière image devient la photo de départ du clip suivant (un échec ici ne perd pas la vidéo)
    return deposer_video(entree, images, time.time() - debut, fiche(pipe, (largeur, hauteur), n, etapes, g1, g2))


def ecran_uni(entree, photo):
    """L'écran de la photo peint d'une couleur unie quand son contenu sera posé après (enregistrement, page qui défile) : voir
    incruster.py. Rend (photo, couleur ou None, objets imprimés encore à remettre)."""
    voulu, objets = entree["interface"], entree.get("objets")
    # Un fond figé ou une image finale remettraient l'ancienne page par-dessus
    glisse = bool(voulu.get("touches")) and all(t.get("geste") in ("scroll", "swipe") for t in voulu["touches"])
    # « uni » (demandé par le studio) : aussi quand le doigt tape ou déplace un élément ; Wan redessinait et pâlissait la page sous le doigt
    if not (voulu.get("capture_url") or glisse or voulu.get("uni")) or not voulu.get("neutre") or entree.get("fond_url") or entree.get("image_fin_url"):
        return photo, None, objets
    try:
        import devant
        import ecran
        import incruster
        import interface

        a, source = np.asarray(photo.convert("RGB")), telecharger_image(entree["image_url"]).size
        h, l = a.shape[:2]
        q = np.float64(interface.cadrer(voulu, source, (l, h))["coins"]) * (l, h)
        q = q if voulu.get("surs") else interface.caler(a, q)
        gens = ecran.personnes_devant(a, q)
        cache = devant.silhouette(a, gens) if gens else np.zeros((h, l), np.float32)
        teinte = ecran._teinte(a, cache, q) if ecran.tenu_en_main(gens, cache, q) else None
        peinte, cle = incruster.peindre(a, q, ecran.doigts([a], [q], teinte, a, q)[0][0] if teinte else cache, cache)
        x0, y0, x1, y1 = *(q.min(0) / (l, h)), *(q.max(0) / (l, h))
        if objets and entree.get("objets_photo_url"):  # les lettres de l'ancienne page ne reviennent pas
            import fidele

            boites = fidele.cadrer(telecharger_image(entree["objets_photo_url"]), objets, l, h)[1]
            if len(boites) == len(objets):
                objets = [o for o, b in zip(objets, boites) if b[2] <= x0 or b[0] >= x1 or b[3] <= y0 or b[1] >= y1]
            else:
                objets = []
        return Image.fromarray(peinte), cle, objets
    except Exception as x:
        print(f"Écran uni non posé : {type(x).__name__} : {x}", flush=True)
        return photo, None, objets


def fiche(pipe, taille, images, etapes, g1, g2):
    """Réglages réellement donnés au moteur, pour le diagnostic du studio."""
    return {"moteur": type(pipe).__name__, "largeur": taille[0], "hauteur": taille[1], "images": images, "ips_natif": IMAGES_PAR_SECONDE, "etapes": etapes, "guidage": [g1, g2],
            "negatif_lu": max(g1, g2) > 1, "planificateur": type(pipe.scheduler).__name__, "decalage": getattr(pipe.scheduler.config, "flow_shift", None) or getattr(pipe.scheduler.config, "shift", None)}


def sans_perte(images, chemin, fps):
    import subprocess

    from imageio_ffmpeg import get_ffmpeg_exe

    l, h = images[0].size
    p = subprocess.Popen([get_ffmpeg_exe(), "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{l}x{h}", "-r", str(fps), "-i", "-", "-c:v", "libx264rgb", "-qp", "0", "-preset", "ultrafast", chemin], stdin=subprocess.PIPE)
    for im in images:
        p.stdin.write(np.asarray(im.convert("RGB")).tobytes())
    p.stdin.close()
    if p.wait():
        raise RuntimeError("La vidéo n'a pas pu être écrite.")


def deposer_video(entree, images, secondes, fiche=None, cle=None, photo_ecran=None):
    """Finitions demandées par le studio (couleurs, fluidité, netteté), puis dépôt du clip (et de sa dernière image si
    elle est demandée) dans le stockage du studio."""
    debut = time.time()
    signaler("calcul", 100, f"finitions de {len(images)} images (couleurs, fluidité, netteté)", forcer=True)
    video, derniere = finitions(images, entree.get("finitions") or {})
    # « Fond fixe » : le décor de la photo à l'identique, seule la personne vient de Wan (voir fond.py)
    if entree.get("fond_url"):
        try:
            import fond

            signaler("calcul", 100, "arrière-plan de la photo remis", forcer=True)
            cadre = lambda u: np.asarray(ImageOps.fit(telecharger_image(u), video[0].size, Image.LANCZOS))
            images_np, verrou = fond.verrouiller([np.asarray(im.convert("RGB")) for im in video], cadre(entree["fond_url"]), cadre(entree["fond_fin_url"]) if entree.get("fond_fin_url") else None)
            video = [Image.fromarray(im) for im in images_np]
            derniere = video[-1]  # le clip suivant repart du vrai décor
        except Exception as x:  # le clip reste comme Wan l'a fait
            verrou = {"fait": False, "raison": f"{type(x).__name__} : {x}"[:200]}
        print(f"Fond fixe : {verrou}", flush=True)
        fiche = {**(fiche or {}), "fond": verrou}
    if entree.get("objets") and entree.get("objets_photo_url"):
        try:
            import fidele

            signaler("calcul", 100, "textes et logos de la photo remis", forcer=True)
            l, h = video[0].size
            photo, boites = fidele.cadrer(telecharger_image(entree["objets_photo_url"]), entree["objets"], l, h)
            e = max(1.0, float(entree.get("objets_cote") or 0) / min(l, h))
            images_np, parts = fidele.fideliser([np.asarray(im.convert("RGB")) for im in video], photo, boites, (round(l * e / 2) * 2, round(h * e / 2) * 2))
            video = [Image.fromarray(im) for im in images_np]
            derniere = video[-1]  # le clip suivant repart de lettres justes
            print(f"Objets remis (part des images) : {parts}")
        except Exception as x:  # le clip reste comme Wan l'a fait
            print(f"Textes de la photo non remis : {x}")
    if entree.get("chercher_jeu"):  # un échiquier ou des dominos lisibles sur la première image : le studio y jouera une vraie partie à la fin
        try:
            import dominos
            import echecs

            premiere = np.asarray(video[0].convert("RGB"))
            if vu := echecs.analyser(premiere) or dominos.analyser(premiere):
                fiche = {**(fiche or {}), "echecs": vu}
                print(f"Jeu : {vu.get('jeu', 'échecs')} {vu.get('lignes') or vu.get('plateau')} {vu.get('raison', 'lu')}", flush=True)
        except Exception as x:
            print(f"Jeu non cherché : {x}")
    print(f"Finitions en {time.time() - debut:.1f} s : {len(images)} → {len(video)} images, {video[0].width}x{video[0].height}")
    # RIFE double les images : la durée du clip reste la même
    fps = IMAGES_PAR_SECONDE * rythme_de(entree) * (len(video) - 1) / max(1, len(images) - 1)
    with tempfile.TemporaryDirectory() as dossier:
        chemin = os.path.join(dossier, "clip.mp4")
        if cle:
            sans_perte(video, chemin, round(fps))  # les bords des doigts ne passent pas deux fois par la compression
        else:
            export_to_video(video, chemin, fps=round(fps), quality=8)
        # Un écran utilisé (application, site, menu…) : il reste celui de la photo et répond au doigt ou à la souris (interface.py)
        if entree.get("interface") and not (isinstance((fiche or {}).get("echecs"), dict) and "raison" not in fiche["echecs"]):
            try:
                import ecran
                import interface

                signaler("calcul", 100, "l'écran répond", forcer=True)
                vivant = os.path.join(dossier, "ecran.mp4")
                voulu, capture = entree["interface"], None
                if entree.get("image_url"):  # lu sur la photo entière ; la vidéo n'en garde que son format
                    voulu = interface.cadrer(voulu, telecharger_image(entree["image_url"]).size, video[0].size)
                if voulu.get("capture_url"):  # une vraie application, filmée par la personne
                    capture = os.path.join(dossier, "capture")
                    reponse = requests.get(voulu["capture_url"], timeout=300)
                    reponse.raise_for_status()
                    with open(capture, "wb") as f:
                        f.write(reponse.content)
                vu = ecran.montrer(chemin, vivant, voulu["coins"], jeu=capture, depart=float(voulu.get("depart") or 0), remplir="auto", interface=None if capture else voulu, caler=True, surs=bool(voulu.get("surs")), cle=cle, photo=None if photo_ecran is None else np.asarray(photo_ecran.convert("RGB").resize(video[0].size, Image.LANCZOS)), mode=voulu.get("mode") or "auto", traine=not voulu.get("touches") or any(t.get("geste") for t in voulu["touches"]))
                chemin, suivi = vivant, {"fait": True, "touches": vu.get("touches", []), "gestes": vu.get("gestes", []), **{k: vu[k] for k in ("fin", "coins_fin", "ecart") if k in vu}}
                derniere = Image.fromarray(ecran.derniere_image(chemin))  # le clip suivant repart de l'écran tel qu'il est resté
            except Exception as x:  # le clip reste comme Wan l'a fait
                if cle:  # il montre une couleur unie : il ne peut pas rester ainsi
                    raise ecran.EcranUniPerdu(f"L'écran uni n'a pas pu être remplacé ({type(x).__name__} : {x}).") from x
                suivi = {"fait": False, "raison": f"{type(x).__name__} : {x}"[:200]}
            print(f"Écran vivant : {suivi}", flush=True)
            fiche = {**(fiche or {}), "interface": suivi}
        signaler("envoi", None, f"dépôt de la vidéo ({len(video)} images)", forcer=True)
        with open(chemin, "rb") as f:
            envoi = requests.put(
                entree["upload_url"],
                data=f,
                headers={"Content-Type": "video/mp4", "x-upsert": "true"},
                timeout=300,
            )
    if not envoi.ok:
        return {"error": f"Envoi de la vidéo refusé ({envoi.status_code}) : {envoi.text[:200]}"}
    resultat = {"video_path": entree["video_path"], "secondes": round(secondes, 1), "taille": f"{video[0].width}x{video[0].height}"}
    if fiche:
        resultat["fiche"] = {**fiche, "rythme": round(rythme_de(entree), 3), "images_sortie": len(video), "ips_sortie": round(fps), "duree": round(len(video) / round(fps), 2)}
    if entree.get("last_frame_upload_url") and entree.get("last_frame_path"):
        tampon = BytesIO()
        # Dernière image en taille d'origine, couleurs déjà corrigées : la dérive ne passe pas au clip suivant
        derniere.save(tampon, format="JPEG", quality=95)
        envoi = requests.put(
            entree["last_frame_upload_url"],
            data=tampon.getvalue(),
            headers={"Content-Type": "image/jpeg", "x-upsert": "true"},
            timeout=120,
        )
        if envoi.ok:
            resultat["last_frame_path"] = entree["last_frame_path"]
        else:
            print(f"Dernière image refusée ({envoi.status_code}) : {envoi.text[:200]}")
    return resultat


def corriger_zone(pipe, entree):
    """Menu « Animation & Voix » : refait seulement la zone peinte d'une vidéo, entre deux moments (voir correction.py)."""
    import correction

    for champ in ("video_url", "prompt", "upload_url", "video_path"):
        if not entree.get(champ):
            return {"error": f"Champ manquant : {champ}"}
    etapes, g1, g2 = reglages(pipe, pipe.rapide, entree)
    textes = args_texte(pipe, entree["prompt"], entree.get("negative_prompt", ""), max(g1, g2))
    references = [telecharger_image(u) for u in (entree.get("reference_urls") or [])[:3]] or None
    ECONOMIE_VACE["active"] = False

    def calculer(images, masques, largeur, hauteur, quoi):
        return pipe(
            video=images, mask=masques, reference_images=references, conditioning_scale=VACE_FORCE, **textes,
            width=largeur, height=hauteur, num_frames=len(images), num_inference_steps=etapes,
            callback_on_step_end=suivi_etapes(etapes, quoi), guidance_scale=g1, guidance_scale_2=g2,
            generator=torch.Generator("cuda").manual_seed(int(entree.get("seed", 0)) % 2**32),
        ).frames[0]

    return correction.corriger(entree, calculer, signaler)


def generer_vace(pipe, entree):
    """Première image = la photo de départ (gardée, masque noir), les suivantes sont créées (masque blanc) ;
    la ou les photos du personnage guident le visage sur tout le clip."""
    if entree.get("masque_url"):
        return corriger_zone(pipe, entree)
    for champ in ("image_url", "prompt", "upload_url", "video_path"):
        if not entree.get(champ):
            return {"error": f"Champ manquant : {champ}"}
    tailles = TAILLES.get(entree.get("resolution"), TAILLES["480p"])
    largeur, hauteur = tailles.get(entree.get("format"), tailles["16:9"])
    photo = image_de_depart(entree, largeur, hauteur)
    references = [telecharger_image(u) for u in (entree.get("reference_urls") or [])[:3]]
    n = nombre_images(float(entree.get("duration") or 5) * rythme_de(entree))
    ECONOMIE_VACE["active"] = n > IMAGES_ECONOMIE
    gris = Image.new("RGB", (largeur, hauteur), (128, 128, 128))
    garde, cree = Image.new("L", (largeur, hauteur), 0), Image.new("L", (largeur, hauteur), 255)
    suite = [gris] * (n - 1)
    masques = [garde] + [cree] * (n - 1)
    # Contrôle du mouvement : les squelettes d'une vidéo modèle (DWPose) remplacent le gris ; VACE fait bouger les
    # personnes de la photo exactement comme dans la vidéo modèle (combat, danse…)
    if entree.get("pose_url"):
        try:
            import pose
        except ImportError:
            return {"error": "Gestes d'une vidéo : le serveur vidéo doit être relancé sur l'image v11 (OpenCV et DWPose)."}

        signaler("pose", None, "lecture des gestes de la vidéo modèle", forcer=True)
        modele = os.path.join("/tmp", f"modele-{os.getpid()}.mp4")
        with open(modele, "wb") as f:
            f.write(requests.get(entree["pose_url"], timeout=300).content)
        try:
            squelettes = pose.poses_de_video(modele, n, (largeur, hauteur), float(entree.get("pose_debut") or 0),
                np.asarray(photo.convert("RGB"))[:, :, ::-1].copy())
        finally:
            os.remove(modele)
        suite = [Image.fromarray(s) for s in squelettes[1:]]
    # Image clé à la fin du clip : gardée telle quelle, comme la première
    if entree.get("image_fin_url"):
        suite[-1] = ImageOps.fit(telecharger_image(entree["image_fin_url"]), (largeur, hauteur), Image.LANCZOS)
        masques[-1] = garde

    etapes, g1, g2 = reglages(pipe, pipe.rapide, entree)
    debut = time.time()
    images = pipe(
        video=[photo] + suite,
        mask=masques,
        reference_images=references or None,
        conditioning_scale=VACE_FORCE,
        **args_texte(pipe, entree["prompt"], entree.get("negative_prompt", ""), max(g1, g2)),
        width=largeur,
        height=hauteur,
        num_frames=n,
        num_inference_steps=etapes,
        callback_on_step_end=sans_passe_inutile(pipe, g2, suivi_etapes(etapes, f"{n} images, visage fidèle")),
        guidance_scale=g1,
        guidance_scale_2=g2,
        generator=torch.Generator("cuda").manual_seed(int(entree.get("seed", 0)) % 2**32),
    ).frames[0]
    return deposer_video(entree, images, time.time() - debut, fiche(pipe, (largeur, hauteur), n, etapes, g1, g2))


# Lip-sync, prise d'un objet : images faites au plus, note à partir de laquelle on s'arrête, note au-delà de laquelle on renonce
CANDIDATS = 6
NOTE_BONNE = {"retrait": 0.45, "contact": 0.3}
NOTE_MAX = {"retrait": 1.0, "contact": 0.8}

CONSIGNE_RETRAIT = (
    "Remove only one object: {nom}. Where it stood there is only the bare surface and an empty gap. Its neighbours on both sides stay, untouched. "
    "Do not move or change anything else: all the other objects keep their exact places, the person, the hands, the place and the framing stay identical."
)
CONSIGNE_CADRE = (
    "Remove the red frame and the single object inside it. Where that object stood there is only the bare surface and an empty gap. "
    "The neighbours on both sides, outside the frame, stay untouched. Everything else keeps its exact place: the other objects, the person, the hands, the framing."
)
CONSIGNE_CONTACT = (
    "{debut}Move the person's arm on the {cote} side of the picture: that same hand leaves its place and now grips {nom} from above: the fingers touch its top and its front. "
    "Where that hand was before, there is no hand any more, only the clothes or the background behind it. The person has exactly two hands. "
    "{nom} still stands on the surface, at exactly the same place and size as before. "
    "All the objects stay on the surface in the same row and the same order; none is moved, removed or added. "
    "Only one hand touches it; the other hand keeps its pose. The person, the face, the clothes, the place and the framing stay identical."
)


def rangee_changee(source, image, place):
    """Part changée de la rangée d'objets, hors de l'objet touché, en largeurs d'objet (0 : aucun autre n'a bougé)."""
    d = ecart(source, image)
    h, l = d.shape
    x0, x1, larg = place[0] * l / 1000, place[2] * l / 1000, (place[2] - place[0]) * l / 1000
    y0, y1 = round((place[1] + 0.35 * (place[3] - place[1])) * h / 1000), round(place[3] * h / 1000)
    change = d[y0:y1].mean(0) > 22
    change[max(0, int(x0 - 0.35 * larg)) : int(x1 + 0.35 * larg)] = False
    return float(change.sum() / larg)


RESEAUX_POSE = {}


def corps_lu(image):
    """Points du corps et des mains de la personne (pixels) et leur sûreté ; None si personne n'est vu."""
    import cv2
    import pose

    # Sur le processeur : l'OpenCV de cette image n'a pas CUDA
    for modele in (pose.DETECTEUR, pose.POSE):
        if modele not in RESEAUX_POSE:
            RESEAUX_POSE[modele] = cv2.dnn.readNetFromONNX(modele)
    pose._reseaux.update(RESEAUX_POSE)
    bgr = cv2.cvtColor(np.asarray(image.convert("RGB")), cv2.COLOR_RGB2BGR)
    gens = pose.personnes(bgr)
    if len(gens) == 0:
        return None
    pts, conf = pose.points(bgr, gens[0])
    return np.asarray(pts, "f4"), np.asarray(conf, "f4")


def ancienne_main(source, image, avant, apres, cote):
    """Part de l'ancienne main encore là alors que le bras est parti vers l'objet (0 : partie ; 1 : une troisième main)."""
    import cv2

    p, epaule, coude, poignet = (112, 6, 8, 10) if cote == "left" else (91, 5, 7, 9)
    (pa, ca), (pb, cb) = avant, apres
    vus = ca[p : p + 21] > 0.3
    if vus.sum() < 8:
        return 0.0  # main cachée sur la photo : rien à comparer
    a, b = (np.asarray(i.convert("RGB").filter(ImageFilter.GaussianBlur(2)), "f4") for i in (source, image))
    h, l = a.shape[:2]
    main = pa[p : p + 21][vus]
    grand = float(np.ptp(main, 0).max())
    zone, bras = np.zeros((h, l), "uint8"), np.zeros((h, l), "uint8")
    for x, y in main:
        cv2.circle(zone, (int(x), int(y)), max(2, int(0.08 * grand)), 1, -1)
    peau = np.median(a[zone > 0], 0)
    zone = (zone > 0) & (np.abs(a - peau).max(-1) < 60)
    # L'ancienne main est restée telle quelle alors que de la peau est apparue à côté : une main de plus a été dessinée
    x0, y0, x1, y1 = main[:, 0].min(), main[:, 1].min(), main[:, 0].max(), main[:, 1].max()
    cadre = np.s_[max(0, int(y0 - 1.5 * grand)) : int(y1 + 1.5 * grand), max(0, int(x0 - 1.5 * grand)) : int(x1 + 1.5 * grand)]
    neuve = (np.abs(b[cadre] - peau).max(-1) < 60) & (np.abs(a[cadre] - peau).max(-1) > 60)
    neuve = cv2.morphologyEx(neuve.astype("uint8"), cv2.MORPH_OPEN, np.ones((7, 7), "uint8")).sum() / (grand * grand)
    memes = float((np.abs(a - b).max(-1)[zone] < 14).mean())
    print(f"Main d'avant : {memes:.2f} inchangée, {neuve:.3f} de peau nouvelle", flush=True)
    if neuve > 0.03 and memes > 0.7:
        return memes
    # Le bras et la main d'aujourd'hui peuvent passer au même endroit : on n'y regarde pas
    large = max(3, int(0.35 * grand))
    for u, v in ((epaule, coude), (coude, poignet)):
        if cb[u] > 0.3 and cb[v] > 0.3:
            cv2.line(bras, tuple(int(q) for q in pb[u]), tuple(int(q) for q in pb[v]), 1, 2 * large)
    for (x, y), c in zip(pb[p : p + 21], cb[p : p + 21]):
        if c > 0.3:
            cv2.circle(bras, (int(x), int(y)), large, 1, -1)
    libre = zone & (bras == 0)
    if libre.sum() < 0.25 * zone.sum():
        return 0.0
    return float((np.abs(b[libre] - peau).max(-1) < 60).mean())


def main_sur_objet(image, place, cote, source=None, avant=None):
    """La main du bon côté est-elle posée sur l'objet ? (note : 0 = parfait ; distance en largeurs d'objet)"""
    lu = corps_lu(image)
    if lu is None:
        return 9.0
    pts, conf = lu
    l, h = image.size
    x0, y0, x1, y1 = place[0] * l / 1000, place[1] * h / 1000, place[2] * l / 1000, place[3] * h / 1000
    def loin(premier):
        m = np.asarray(pts)[premier + 1 : premier + 21][np.asarray(conf)[premier + 1 : premier + 21] > 0.3]
        if len(m) < 6:
            return 9.0
        # Le quart des points de la main le plus proche du haut de l'objet
        d = np.hypot(np.maximum(0, np.abs(m[:, 0] - (x0 + x1) / 2) - (x1 - x0) / 4), np.maximum(0, np.abs(m[:, 1] - (y0 * 0.7 + y1 * 0.3)) - (y1 - y0) / 4))
        return float(np.sort(d)[: max(3, len(d) // 4)].mean() / (x1 - x0))
    droite, gauche = loin(91), loin(112)  # 91 : main gauche de la personne, à droite de l'image
    bonne, autre = (gauche, droite) if cote == "left" else (droite, gauche)
    reste = ancienne_main(source, image, avant, lu, cote) if avant is not None else 0.0
    if reste > 0.3:
        print(f"Ancienne main encore là ({reste:.2f}) : image refusée", flush=True)
    return bonne + max(0, 0.6 - autre) + (2.0 if reste > 0.3 else 0.0)


def encadrer(image, boite):
    """L'image avec un cadre rouge autour de l'objet désigné : par son nom seul, l'IA en retire parfois un autre."""
    from PIL import ImageDraw

    l, h = image.size
    x0, y0, x1, y1 = boite[0] * l / 1000, boite[1] * h / 1000, boite[2] * l / 1000, boite[3] * h / 1000
    m, copie = 0.06 * (x1 - x0), image.copy()
    ImageDraw.Draw(copie).rectangle([x0 - m, y0 - m, x1 + m, y1 + m], outline=(255, 0, 0), width=max(4, l // 180))
    return copie


TAILLES_CADRE = {"16:9": (1920, 1080), "9:16": (1080, 1920), "1:1": (1080, 1080)}


def generer_main(pipe, entree):
    """Lip-sync, « prends la boîte bleue » : la même image, la main posée sur l'objet demandé, encore sur la table. LongCat
    part de cette image et fait tout le geste. La première image faite (sans l'objet) sert seulement à lire sa place exacte."""
    largeur, hauteur = TAILLES_PHOTO.get(entree.get("format"), TAILLES_PHOTO["16:9"])
    nom, cote, graine = entree.get("nom") or "the object", entree.get("cote"), int(entree.get("seed", 0))
    # La place est lue sur la photo d'origine ; la vidéo en coupe parfois les bords
    cadre_video = TAILLES_CADRE.get(entree.get("format"), TAILLES_CADRE["16:9"])
    boite = vers_cadre(entree["boite"], telecharger_image(entree["photo_url"]).size, cadre_video)
    # Le cadre exact de la vidéo, sans rien couper de plus (l'IA des images travaille à une taille à peine différente)
    source = ImageOps.fit(telecharger_image(entree["reference_urls"][0]), cadre_video, Image.LANCZOS).resize((largeur, hauteur), Image.LANCZOS)
    debut = time.time()

    def une(essai, image, consigne):
        with sans_sage():
            return pipe(
                image=[image],
                prompt=consigne,
                negative_prompt=" ",
                width=largeur,
                height=hauteur,
                num_inference_steps=QWEN_ETAPES,
                callback_on_step_end=suivi_etapes(QWEN_ETAPES, "la main vers l'objet"),
                true_cfg_scale=1.0,
                generator=torch.Generator("cuda").manual_seed((graine + 7919 * essai) % 2**32),
            ).images[0]

    def meilleure(quoi, faire):
        """Plusieurs images, la meilleure gardée : l'IA retire parfois aussi le voisin, ou change de main."""
        gardee = None
        for essai in range(CANDIDATS):
            note, resultat = faire(essai)
            print(f"Image « {quoi} » {essai + 1} : note {note:.2f}", flush=True)
            if gardee is None or note < gardee[0]:
                gardee = (note, resultat)
            if note < NOTE_BONNE[quoi]:
                break
        return gardee[1] if gardee[0] <= NOTE_MAX[quoi] else None

    def retrait(essai):
        # D'abord par son nom, puis l'objet encadré en rouge
        cadre = essai % 3 != 0
        image = une(essai, encadrer(source, boite) if cadre else source, CONSIGNE_CADRE if cadre else CONSIGNE_RETRAIT.format(nom=nom)).resize(source.size, Image.LANCZOS)
        return note_retrait(source, image, boite)

    place = meilleure("retrait", retrait)
    if place is None:
        return {"error": "l'objet demandé n'a pas pu être isolé dans l'image."}

    avant = corps_lu(source)

    def contact(essai):
        cadre = essai % 2 == 0
        dit = CONSIGNE_CONTACT.format(cote=cote, nom=nom, debut="Remove the red frame; it only shows which object is meant. " if cadre else "")
        image = une(essai, encadrer(source, place) if cadre else source, dit).resize(source.size, Image.LANCZOS)
        image = garder_source(source, image, avant, corps_lu(image))
        return main_sur_objet(image, place, cote, source, avant) + 0.25 * rangee_changee(source, image, place), image

    photo = meilleure("contact", contact)
    if photo is None:
        return {"error": "la main n'a pas pu être posée sur l'objet."}
    tampon = BytesIO()
    avec_marges(photo.resize(cadre_video, Image.LANCZOS)).save(tampon, format="JPEG", quality=95)
    signaler("envoi", None, "dépôt de la photo", forcer=True)
    envoi = requests.put(entree["upload_url"], data=tampon.getvalue(), headers={"Content-Type": "image/jpeg", "x-upsert": "true"}, timeout=120)
    if not envoi.ok:
        return {"error": f"Envoi de la photo refusé ({envoi.status_code}) : {envoi.text[:200]}"}
    return {"image_path": entree["image_path"], "boite": [int(v) for v in place], "secondes": round(time.time() - debut, 1)}


def generer_image(pipe, entree):
    if entree.get("choisir") == "main":
        return generer_main(pipe, entree)
    for champ in ("prompt", "upload_url", "image_path"):
        if not entree.get(champ):
            return {"error": f"Champ manquant : {champ}"}
    references = [telecharger_image(u) for u in (entree.get("reference_urls") or [])[:3]]
    if not references:
        return {"error": "Aucune image de référence : ajoutez un personnage ou un lieu cité dans la description."}

    largeur, hauteur = TAILLES_PHOTO.get(entree.get("format"), TAILLES_PHOTO["16:9"])
    debut, change = time.time(), None
    if entree.get("garder"):  # l'image « après » d'une action : le cadre exact de la vidéo, et le décor de l'image de départ (apres.py)
        references[0] = ImageOps.fit(references[0], (largeur, hauteur), Image.LANCZOS)
    with sans_sage():
      photo = pipe(
        image=references,
        prompt=entree["prompt"],
        negative_prompt=entree.get("negative_prompt") or " ",
        width=largeur,
        height=hauteur,
        num_inference_steps=QWEN_ETAPES,
        callback_on_step_end=suivi_etapes(QWEN_ETAPES, "photo de départ"),
        true_cfg_scale=1.0,
        generator=torch.Generator("cuda").manual_seed(int(entree.get("seed", 0)) % 2**32),
    ).images[0]
    secondes = time.time() - debut
    if entree.get("garder"):
        import apres

        gardee, change = apres.garder(np.asarray(references[0]), np.asarray(photo.convert("RGB").resize((largeur, hauteur), Image.LANCZOS)))
        photo = Image.fromarray(gardee)

    tampon = BytesIO()
    photo.save(tampon, format="JPEG", quality=92)
    signaler("envoi", None, "dépôt de la photo", forcer=True)
    envoi = requests.put(
        entree["upload_url"],
        data=tampon.getvalue(),
        headers={"Content-Type": "image/jpeg", "x-upsert": "true"},
        timeout=120,
    )
    if not envoi.ok:
        return {"error": f"Envoi de la photo refusé ({envoi.status_code}) : {envoi.text[:200]}"}
    return {"image_path": entree["image_path"], "secondes": round(secondes, 1), "taille": f"{largeur}x{hauteur}", **({} if change is None else {"change": round(change, 3)})}


METIERS = {
    "video": (charger_wan, generer_video),
    "image": (charger_qwen, generer_image),
    "vace": (charger_vace, generer_vace),
    # Mouvement fort : même modèle, premier expert sans LoRA rapide (voir MOUVEMENT_ETAPES)
    "video-fort": (lambda: charger_wan(True), generer_video),
    "vace-fort": (lambda: charger_vace(True), generer_vace),
}
EN_MEMOIRE = {"metier": None, "pipe": None}


def handler(job):
    try:
        refus = carte_refusee(job)
        if refus:
            return refus
        entree = job["input"]
        commencer(job)
        if entree.get("mode") == "prise":  # contrôle, découpe et montage de la prise d'objet : aucun modèle à charger
            return travail_de_prise(entree)
        if entree.get("mode") == "ecran":  # « Jeu sur l'écran » d'une vidéo finie : aucun modèle à charger non plus
            import ecran

            return ecran.travail(entree)
        if entree.get("mode") == "musique":  # musique de fond d'une vidéo finie : aucun modèle à charger
            import musique

            return musique.travail(entree)
        if entree.get("mode") == "controle":  # mesures et planche d'un clip fini : aucun modèle à charger
            import controle

            return controle.travail(entree)
        metier = entree.get("mode", "video")
        if entree.get("mouvement") == "fort" and MODE_LOCAL and f"{metier}-fort" in METIERS:
            metier = f"{metier}-fort"
        if metier not in METIERS:
            return {"error": f"Métier inconnu : {metier}"}
        charger, generer = METIERS[metier]
        if EN_MEMOIRE["metier"] != metier:
            # Un seul modèle tient sur la carte : on libère l'autre avant de charger celui-ci
            EN_MEMOIRE["pipe"], EN_MEMOIRE["metier"] = None, None
            gc.collect()
            torch.cuda.empty_cache()
            depot = {"video": MODELE, "vace": VACE_MODELE, "image": QWEN_MODELE}[metier.removesuffix("-fort")]
            # Modèle absent du cache RunPod : il est téléchargé (long) ; sinon le serveur démarre en le lisant
            if dans_cache(depot) or (metier.startswith("video") and WAN_LOCAL and os.path.isfile(f"{WAN_LOCAL}/model_index.json")):
                signaler("demarrage", None, f"chargement de {depot.split('/')[-1]} sur la carte graphique", forcer=True)
            else:
                signaler("telechargement", None, f"téléchargement de {depot.split('/')[-1]}", forcer=True)
            EN_MEMOIRE["pipe"], EN_MEMOIRE["metier"] = charger(), metier
            signaler("calcul", 0, "modèle prêt", forcer=True)
        return generer(EN_MEMOIRE["pipe"], entree)
    except Exception as e:
        traceback.print_exc()
        return {"error": f"{type(e).__name__} : {e}"[:500]}


if __name__ == "__main__":
    runpod.serverless.start({"handler": handler})
