"""Workflows ComfyUI (format API), écrits d'après les modèles officiels Comfy-Org « video_wan2_2_14B_t2v » et
« video_wan2_2_14B_animate ». Sans import de ComfyUI : testable seul."""

NEGATIF = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"
IPS = 16
MORCEAU = 77  # images d'un passage Animate
REPRISE = 5  # images du passage précédent données au suivant

FICHIERS = {
    "texte": ("text_encoders", "umt5_xxl_fp8_e4m3fn_scaled.safetensors"),
    "vae": ("vae", "wan_2.1_vae.safetensors"),
    "t2v_haut": ("diffusion_models", "wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors"),
    "t2v_bas": ("diffusion_models", "wan2.2_t2v_low_noise_14B_fp8_scaled.safetensors"),
    "t2v_lora_haut": ("loras", "wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors"),
    "t2v_lora_bas": ("loras", "wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors"),
    "animate": ("diffusion_models", "Wan2_2-Animate-14B_fp8_scaled_e4m3fn_KJ_v2.safetensors"),
    "animate_lora": ("loras", "lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors"),
    "animate_lumiere": ("loras", "wan2.2_animate_14B_relight_lora_bf16.safetensors"),
    "vision": ("clip_vision", "clip_vision_h.safetensors"),
    "r2v": ("diffusion_models", "Wan21_SkyReelsV3-R2V_fp8_scaled_mixed.safetensors"),
}
BESOINS = {
    "t2v": ["texte", "vae", "t2v_haut", "t2v_bas", "t2v_lora_haut", "t2v_lora_bas"],
    "animate": ["texte", "vae", "animate", "animate_lora", "animate_lumiere", "vision"],
    "r2v": ["texte", "vae", "r2v"],
}


class Graphe(dict):
    def ajouter(self, type_, **entrees):
        nom = str(len(self) + 1)
        self[nom] = {"class_type": type_, "inputs": entrees}
        return lambda k=0: [nom, k]


def multiple(v, pas=16):
    return max(pas, round(v / pas) * pas)


def longueur(secondes, maxi=161):
    """Nombre d'images 4k+1 couvrant la durée à 16 images/s."""
    return min(maxi, max(5, -(-round(secondes * IPS) // 4) * 4 + 1))


def base(g, prompt, negatif):
    texte = g.ajouter("CLIPLoader", clip_name=FICHIERS["texte"][1], type="wan", device="default")
    vae = g.ajouter("VAELoader", vae_name=FICHIERS["vae"][1])
    plus = g.ajouter("CLIPTextEncode", text=prompt, clip=texte())
    moins = g.ajouter("CLIPTextEncode", text=f"{negatif}, {NEGATIF}" if negatif else NEGATIF, clip=texte())
    return vae, plus, moins


def modele(g, nom, loras, decalage):
    m = g.ajouter("UNETLoader", unet_name=FICHIERS[nom][1], weight_dtype="default")
    for lora, force in loras:
        m = g.ajouter("LoraLoaderModelOnly", model=m(), lora_name=FICHIERS[lora][1], strength_model=force)
    return g.ajouter("ModelSamplingSD3", model=m(), shift=decalage)


def enregistrer(g, images, rythme=1.0):
    """rythme : à 1.5, les images sont jouées à 24 par seconde au lieu de 16 (gestes plus rapides, sans image inventée)."""
    video = g.ajouter("CreateVideo", images=images, fps=float(IPS * rythme))
    g.ajouter("SaveVideo", video=video(), filename_prefix="studio/video", format="mp4", codec="h264")


def t2v(prompt, negatif, largeur, hauteur, secondes, seed, rapide=True, rythme=1.0, marge=0):
    """Texte vers vidéo : modèle « bruit fort » (composition, mouvement) puis « bruit faible » (détails)."""
    g = Graphe()
    vae, plus, moins = base(g, prompt, negatif)
    pas, coupe, guidage = (4, 2, 1.0) if rapide else (20, 10, 3.5)
    haut = modele(g, "t2v_haut", [("t2v_lora_haut", 1.0)] if rapide else [], 5.0)
    bas = modele(g, "t2v_bas", [("t2v_lora_bas", 1.0)] if rapide else [], 5.0)
    vide = g.ajouter("EmptyHunyuanLatentVideo", width=multiple(largeur), height=multiple(hauteur), length=longueur(secondes * rythme) + marge, batch_size=1)
    commun = dict(noise_seed=seed, steps=pas, cfg=guidage, sampler_name="euler", scheduler="simple", positive=plus(), negative=moins())
    un = g.ajouter("KSamplerAdvanced", model=haut(), add_noise="enable", latent_image=vide(), start_at_step=0, end_at_step=coupe, return_with_leftover_noise="enable", **commun)
    deux = g.ajouter("KSamplerAdvanced", model=bas(), add_noise="disable", latent_image=un(), start_at_step=coupe, end_at_step=pas, return_with_leftover_noise="disable", **commun)
    enregistrer(g, g.ajouter("VAEDecode", samples=deux(), vae=vae())(), rythme)
    return g


def r2v(prompt, largeur, hauteur, secondes, seed, photos, etapes=8):
    """Images de référence vers vidéo : SkyReels V3 R2V. Réglages de ses auteurs : 8 étapes sans guidage, UniPC, décalage 5,
    24 images par seconde. photos : 1 à 4 noms de fichiers du dossier d'entrée, déjà à la taille de la vidéo sur fond blanc."""
    g = Graphe()
    vae, plus, moins = base(g, prompt, "")
    lues = [g.ajouter("LoadImage", image=p)() for p in photos]
    toutes = lues[0]
    for x in lues[1:]:
        toutes = g.ajouter("ImageBatch", image1=toutes, image2=x)()
    c = g.ajouter("WanPhantomSubjectToVideo", positive=plus(), negative=moins(), vae=vae(), width=multiple(largeur), height=multiple(hauteur), length=-(-round(secondes * 24) // 4) * 4 + 1, batch_size=1, images=toutes)
    e = g.ajouter("KSampler", model=modele(g, "r2v", [], 5.0)(), seed=seed, steps=etapes, cfg=1.0, sampler_name="uni_pc", scheduler="simple", positive=c(0), negative=c(1), latent_image=c(3), denoise=1.0)
    enregistrer(g, g.ajouter("VAEDecode", samples=e(), vae=vae())(), 24 / IPS)
    return g


def passages(images):
    """Nombre de passages Animate pour couvrir ces images : le premier en rend 77, chaque suivant 72 de plus."""
    return 1 if images <= MORCEAU else 1 + -(-(images - MORCEAU) // (MORCEAU - REPRISE))


def animate(prompt, negatif, largeur, hauteur, images, seed, photo, pose, visage, rythme=1.0):
    """La personne de la photo refait les gestes (squelette) et l'expression (visage) de la vidéo de référence.
    Fichiers photo, pose et visage : noms dans le dossier d'entrée de ComfyUI, vidéos à 16 images/s."""
    g = Graphe()
    vae, plus, moins = base(g, prompt, negatif)
    m = modele(g, "animate", [("animate_lora", 1.0), ("animate_lumiere", 1.0)], 8.0)
    photo_ = g.ajouter("LoadImage", image=photo)
    vue = g.ajouter("CLIPVisionEncode", clip_vision=g.ajouter("CLIPVisionLoader", clip_name=FICHIERS["vision"][1])(), image=photo_(), crop="none")
    lues = [g.ajouter("GetVideoComponents", video=g.ajouter("LoadVideo", file=f)()) for f in (pose, visage)]
    suite, morceaux = None, []
    for k in range(passages(images)):
        c = g.ajouter(
            "WanAnimateToVideo", positive=plus(), negative=moins(), vae=vae(), width=multiple(largeur), height=multiple(hauteur), length=MORCEAU, batch_size=1,
            clip_vision_output=vue(), reference_image=photo_(), pose_video=lues[0](), face_video=lues[1](), continue_motion_max_frames=REPRISE,
            video_frame_offset=suite["decalage"] if suite else 0, **({"continue_motion": suite["images"]} if suite else {}))
        e = g.ajouter("KSampler", model=m(), seed=seed + k, steps=6, cfg=1.0, sampler_name="euler", scheduler="simple", positive=c(0), negative=c(1), latent_image=c(2), denoise=1.0)
        sorties = g.ajouter("VAEDecode", samples=g.ajouter("TrimVideoLatent", samples=e(), trim_amount=c(3))(), vae=vae())
        neuves = g.ajouter("ImageFromBatch", image=sorties(), batch_index=c(4), length=4096) if suite else sorties
        morceaux.append(neuves())
        suite = {"images": sorties(), "decalage": c(5)}
    tout = morceaux[0]
    for x in morceaux[1:]:
        tout = g.ajouter("ImageBatch", image1=tout, image2=x)()
    enregistrer(g, g.ajouter("ImageFromBatch", image=tout, batch_index=0, length=images)(), rythme)
    return g
