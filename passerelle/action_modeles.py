"""Modèles du menu « Action & Combat Studio » : ce qui est installé, téléchargement (seulement sur demande) et mémoire du PC.
Une fois les fichiers là, rien n'a plus besoin d'Internet. Sources : dépôts publics Hugging Face, licence Apache 2.0."""

import ctypes
import os
import shutil
import subprocess
import threading
import time

ICI = os.path.dirname(os.path.abspath(__file__))
CONTENEUR = "studio-tel-action"
IMAGE = os.environ.get("IMAGE_COMFYUI", "studio-comfyui:v1")
DISQUE_MIN_GO = float(os.environ.get("DISQUE_MIN_GO", "8"))
W22 = "https://huggingface.co/Comfy-Org/Wan-2.2/resolve/main/split_files/"
KIJAI = "https://huggingface.co/Kijai/"
# dossier, adresse, taille, sha256
FICHIERS = {
    "texte": ("text_encoders", W22 + "text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors", 6735906897, "c3355d30191f1f066b26d93fba017ae9809dce6c627dda5f6a66eaa651204f68"),
    "vae": ("vae", W22 + "vae/wan_2.1_vae.safetensors", 253815318, "2fc39d31359a4b0a64f55876d8ff7fa8d780956ae2cb13463b0223e15148976b"),
    "t2v_lora_haut": ("loras", W22 + "loras/wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors", 1226977424, "698321cb86bd30c4af06c9b84e656a1048c8cb54e06d50694536fb5de37fde41"),
    "t2v_lora_bas": ("loras", W22 + "loras/wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors", 1226977424, "ec95216e614b3c132c11bfb387b11feedf62163150ccc9068bca8a189771e75a"),
    "t2v_haut": ("diffusion_models", W22 + "diffusion_models/wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors", 14293923632, "cad711ae211c8b23455ec68cd6a190a33a3d874234a77eb57266d73f8f0e6c9f"),
    "t2v_bas": ("diffusion_models", W22 + "diffusion_models/wan2.2_t2v_low_noise_14B_fp8_scaled.safetensors", 14293923632, "e71b96d7c82e638694c5e7fb98fac4bfb0e4ddc5fbbb4b1df40da8f0f1278a97"),
    "vision": ("clip_vision", "https://huggingface.co/Comfy-Org/Wan-2.1/resolve/main/split_files/clip_vision/clip_vision_h.safetensors", 1264219396, "64a7ef761bfccbadbaa3da77366aac4185a6c58fa5de5f589b42a65bcc21f161"),
    "animate_lora": ("loras", KIJAI + "WanVideo_comfy/resolve/main/Lightx2v/lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors", 738005744, "85c4a61c30e0497aa44b91d93a893b624708461a56fe5485183b28fa07e2dfb3"),
    "animate_lumiere": ("loras", W22 + "loras/wan2.2_animate_14B_relight_lora_bf16.safetensors", 1436673432, "5f4b6b9d3bc745a86e7bfd511f3880d90cf59c3bded9584d92c028f583fa74a3"),
    "animate": ("diffusion_models", KIJAI + "WanVideo_comfy_fp8_scaled/resolve/main/Wan22Animate/Wan2_2-Animate-14B_fp8_scaled_e4m3fn_KJ_v2.safetensors", 17317143060, "b1cd5a67e968e5bb38fcf84dab58f2fb551e0889fd463acb2a657259a70bbbf6"),
}
COMMUNS = ["texte", "vae"]
# fichiers : gérés ici ; chemin : déjà utilisés par les autres menus, seulement constatés
MODELES = [
    {"id": "t2v", "nom": "Wan 2.2 T2V 14B", "role": "Texte vers vidéo", "fichiers": [*COMMUNS, "t2v_lora_haut", "t2v_lora_bas", "t2v_haut", "t2v_bas"]},
    {"id": "animate", "nom": "Wan 2.2 Animate 14B", "role": "Gestes d'une personne d'une vidéo", "fichiers": [*COMMUNS, "vision", "animate_lora", "animate_lumiere", "animate"]},
    {"id": "i2v", "nom": "Wan 2.2 I2V 14B", "role": "Image vers vidéo", "chemin": "/hf/hub/models--Wan-AI--Wan2.2-I2V-A14B-Diffusers/snapshots"},
    {"id": "vace", "nom": "Wan 2.2 VACE 14B", "role": "Gestes de plusieurs personnes, corrections", "chemin": "/hf/hub/models--linoyts--Wan2.2-VACE-Fun-14B-diffusers/snapshots"},
    {"id": "photo", "nom": "Qwen Image Edit 2511", "role": "Image de départ avec les personnages", "chemin": "/hf/leger/qwen-image-edit-2511-lightning-fp8"},
    {"id": "ltx", "nom": "LTX-2.3", "role": "Secours, avec son", "chemin": "/hf/ltx-2.3"},
]
_verrou = threading.Lock()
_vu = {"quand": 0.0, "tailles": {}}


def lire_volume(docker, volume):
    """Taille de chaque fichier (« .partiel » : en cours), et présence des autres modèles. Une lecture toutes les 10 s au plus."""
    with _verrou:
        if time.time() - _vu["quand"] < 10:
            return _vu["tailles"]
        chemins = " ".join(m["chemin"] for m in MODELES if "chemin" in m)
        ordre = f"cd /hf/comfyui 2>/dev/null && find . -type f -printf '%P|%s\\n'; for c in {chemins}; do [ -n \"$(ls -A $c 2>/dev/null)\" ] && echo \"$c|1\"; done; true"
        r = _docker(docker, "run", "--rm", "--network", "none", "-v", f"{volume}:/hf:ro", "--entrypoint", "bash", IMAGE, "-c", ordre)
        if r.returncode:
            raise RuntimeError(f"Modèles illisibles : {r.stderr[-200:]}")
        _vu["tailles"] = {a: int(b) for a, b in (l.rsplit("|", 1) for l in r.stdout.splitlines() if "|" in l)}
        _vu["quand"] = time.time()
        return _vu["tailles"]


def _docker(docker, *args, delai=60):
    return subprocess.run([docker, *args], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=delai, creationflags=0x08000000 if os.name == "nt" else 0)


def en_marche(docker):
    return _docker(docker, "inspect", "-f", "{{.State.Running}}", CONTENEUR).stdout.strip() == "true"


def etat_modeles(tailles, telecharge):
    sortie = []
    for m in MODELES:
        if "chemin" in m:
            sortie.append({**{k: m[k] for k in ("id", "nom", "role")}, "installe": m["chemin"] in tailles, "geres": False})
            continue
        total = recu = manque = 0
        for k in m["fichiers"]:
            d, url, taille, _ = FICHIERS[k]
            nom = f"{d}/{url.rsplit('/', 1)[1]}"
            la = taille if nom in tailles else min(taille, tailles.get(nom + ".partiel", 0))
            total, recu, manque = total + taille, recu + la, manque + (nom not in tailles)
        sortie.append({**{k: m[k] for k in ("id", "nom", "role")}, "installe": not manque, "geres": True, "total_go": round(total / 1e9, 1), "recu_go": round(recu / 1e9, 1),
                       "source": "huggingface.co (Comfy-Org, Kijai)", "telecharge": bool(manque and telecharge)})
    return sortie


def installer(docker, volume, journal, voulus=None):
    """Lance le téléchargement de ce qui manque. Rend une phrase si c'est impossible, None sinon."""
    if en_marche(docker):
        return None
    noms = list(dict.fromkeys(k for m in MODELES if "fichiers" in m and (not voulus or m["id"] in voulus) for k in m["fichiers"]))
    if not noms:
        return "Ce modèle ne se télécharge pas ici."
    _vu["quand"] = 0
    tailles = lire_volume(docker, volume)
    nom = lambda k: f"{FICHIERS[k][0]}/{FICHIERS[k][1].rsplit('/', 1)[1]}"
    noms = [k for k in noms if nom(k) not in tailles]
    if not noms:
        return None
    if disque()["libre_go"] < DISQUE_MIN_GO + 1:
        return f"Pas assez de place sur le disque du PC ({disque()['libre_go']} Go libres)."
    _docker(docker, "rm", "-f", CONTENEUR)
    r = _docker(docker, "run", "-d", "--name", CONTENEUR, "--cpus", "2", "--memory", "2g", "-v", f"{volume}:/hf", "-v", f"{os.path.join(ICI, 'action_telecharger.py')}:/t/telecharger.py:ro", "--entrypoint", "python3", IMAGE,
                "-u", "/t/telecharger.py", *("|".join(map(str, FICHIERS[k])) for k in noms))
    if r.returncode:
        return f"Téléchargement non lancé : {r.stderr[-200:]}"
    journal.info(f"Modèles d'action : téléchargement de {len(noms)} fichier(s)")
    threading.Thread(target=_surveiller, args=(docker, journal), daemon=True).start()
    return None


def _surveiller(docker, journal):
    """Le disque du PC ne doit jamais être rempli : le téléchargement s'arrête avant (il pourra reprendre)."""
    while en_marche(docker):
        if disque()["libre_go"] < DISQUE_MIN_GO:
            arreter(docker)
            journal.warning("Modèles d'action : téléchargement arrêté, le disque du PC est presque plein")
            return
        time.sleep(10)
    journal.info("Modèles d'action : téléchargement terminé, " + " ; ".join(_docker(docker, "logs", CONTENEUR).stdout.splitlines()))
    _vu["quand"] = 0


def arreter(docker):
    _docker(docker, "stop", "-t", "3", CONTENEUR)
    _vu["quand"] = 0


def disque():
    d = shutil.disk_usage(os.path.splitdrive(ICI)[0] + os.sep)
    return {"libre_go": round(d.free / 2**30, 1), "total_go": round(d.total / 2**30, 1)}


def memoire():
    """Mémoire vive du PC (Windows)."""
    if os.name != "nt":
        return None

    class M(ctypes.Structure):
        _fields_ = [("taille", ctypes.c_ulong), ("charge", ctypes.c_ulong)] + [(n, ctypes.c_ulonglong) for n in ("total", "libre", "ptotal", "plibre", "vtotal", "vlibre", "x")]

    m = M(taille=ctypes.sizeof(M))
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)):
        return None
    return {"utilise_go": round((m.total - m.libre) / 2**30, 1), "total_go": round(m.total / 2**30, 1)}
