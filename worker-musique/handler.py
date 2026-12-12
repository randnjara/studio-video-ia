"""Serveur musique du studio : ACE-Step 1.5 (licence MIT), musique de fond instrumentale pour le film fini.

Entrée : caption (style, instruments, ambiance, en anglais), duree (s, 10 à 600), seed (facultatif).
Sortie : {"audio_b64": MP3 en base64, "duree": s}. Le fichier reste petit (≈ 1 Mo la minute) : il revient par la
passerelle, qui le pose sous les voix du film (film.py), sans passer par le stockage.

Modèle « turbo » (8 étapes), sans le modèle de langue d'ACE-Step : la description suffit pour une musique de fond.
Les poids sont gardés dans le volume des modèles (/hf/acestep-checkpoints, lien /app/checkpoints) : téléchargés une
seule fois, au premier morceau.
"""

import base64
import os
import tempfile
import time
import traceback

os.makedirs(os.environ.get("ACESTEP_CHECKPOINTS", "/hf/acestep-checkpoints"), exist_ok=True)

from acestep.handler import AceStepHandler  # noqa: E402
from acestep.inference import GenerationConfig, GenerationParams, generate_music  # noqa: E402

ETAT = {"dit": None}


def modele():
    if ETAT["dit"] is None:
        debut = time.time()
        dit = AceStepHandler()
        message, ok = dit.initialize_service(project_root="/app", config_path="acestep-v15-turbo", device="cuda")
        if not ok:
            raise RuntimeError(f"ACE-Step non chargé : {message}")
        ETAT["dit"] = dit
        print(f"ACE-Step prêt en {time.time() - debut:.0f} s", flush=True)
    return ETAT["dit"]


def handler(job):
    try:
        entree = job["input"]
        caption = str(entree.get("caption") or "calm cinematic instrumental background music").strip()[:500]
        duree = max(10, min(600, int(round(float(entree.get("duree") or 30)))))
        seed = int(entree.get("seed") or -1)
        params = GenerationParams(
            caption=caption,
            lyrics="[Instrumental]",
            instrumental=True,
            duration=duree,
            inference_steps=8,
            seed=seed,
            thinking=False,
            use_cot_metas=False,
            use_cot_caption=False,
            use_cot_language=False,
        )
        config = GenerationConfig(batch_size=1, use_random_seed=seed < 0, audio_format="mp3")
        debut = time.time()
        with tempfile.TemporaryDirectory(prefix="musique-") as dossier:
            resultat = generate_music(modele(), None, params, config, save_dir=dossier)
            if not resultat.success or not resultat.audios:
                return {"error": f"Musique non créée : {resultat.error or 'aucun son'}"[:500]}
            chemin = resultat.audios[0].get("path")
            if not chemin or not os.path.isfile(chemin):
                return {"error": "Musique créée mais fichier introuvable."}
            with open(chemin, "rb") as f:
                donnees = f.read()
        print(f"Musique de {duree} s en {time.time() - debut:.0f} s ({len(donnees) // 1024} Ko) : {caption[:80]}", flush=True)
        return {"audio_b64": base64.b64encode(donnees).decode(), "duree": duree, "format": "mp3"}
    except Exception as e:
        traceback.print_exc()
        return {"error": f"{type(e).__name__} : {e}"[:500]}


if __name__ == "__main__":
    import runpod

    runpod.serverless.start({"handler": handler})
