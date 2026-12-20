"""Serveur vidéo « LTX-2.3 » du studio (Lightricks, poids sous LTX-2 Community License, code Apache-2.0).

Moteur ajouté à côté de Wan, pour l'action : il fait la vidéo à 24 images/s d'un coup (pas d'images inventées entre deux,
donc pas de jambe transparente pendant un coup de pied) et crée aussi le son (coups, pas, souffle, décor).

Même travail que le serveur vidéo Wan (worker/handler.py) : image_url, prompt, duration, format, resolution, seed,
upload_url + video_path, last_frame_upload_url + last_frame_path. Même réponse : video_path, secondes, taille,
last_frame_path.

La génération passe par la commande officielle « python3 -m ltx_pipelines.distilled » (2 passes : 8 étapes à mi-taille,
agrandissement ×2, 3 étapes), lancée une fois par vidéo : le pipeline recharge ses modèles à chaque appel de toute façon.
Poids dans le volume des modèles : /hf/ltx-2.3 (modèle distillé 22B, encodeur de texte Gemma 3 12B, agrandisseur ×2).
"""

import json
import os
import sys
import re
import subprocess
import tempfile
import time
import traceback
from io import BytesIO

import av
import requests
from PIL import Image, ImageOps

from progression import commencer, signaler

POIDS = os.environ.get("LTX_POIDS", "/hf/ltx-2.3")
MODELE = f"{POIDS}/ltx-2.3-22b-distilled-1.1.safetensors"
# Fianarana an'alina (LoRA « mouvement » : ady, dihy, fandehanana…) : ampiasaina raha misy ilay rakitra.
# Ny hery dia vakiana ao amin'ny force.txt isaky ny video (ovaina tsy mila mamerina mandefa ; 0 = tsy ampiasaina).
LORA = f"{POIDS}/lora/mouvement_v1.safetensors"
LORA_FORCE = f"{POIDS}/lora/force.txt"


def lora_args():
    try:
        force = float(open(LORA_FORCE).read().strip() or 0)
    except (OSError, ValueError):
        force = 0.0
    if force <= 0 or not os.path.isfile(LORA):
        return []
    print(f"LoRA mouvement_v1, force {force}", flush=True)
    return ["--lora", LORA, str(force)]
GEMMA = f"{POIDS}/gemma-3-12b-it"
AGRANDISSEUR = f"{POIDS}/ltx-2.3-spatial-upscaler-x2-1.1.safetensors"
IMAGES_PAR_SECONDE = 24
# Tailles multiples de 64 (la première passe travaille à mi-taille, en blocs de 32)
TAILLES = {
    # 1080p par défaut depuis le 15/12/2026 : bras et jambes nets dans les combats (≈ 2,5 min pour 6 s)
    "1080p": {"16:9": (1920, 1088), "9:16": (1088, 1920), "1:1": (1408, 1408)},
    "720p": {"16:9": (1280, 704), "9:16": (704, 1280), "1:1": (960, 960)},
    "480p": {"16:9": (832, 448), "9:16": (448, 832), "1:1": (640, 640)},
}
# Étapes affichées dans la frise du studio, repérées dans le journal du pipeline
ETAPES = [
    ("Building text encoder", 5, "lecture du texte (Gemma)"),
    ("Prompt encoding complete", 15, "texte compris"),
    ("Running denoising loop (8 steps", 25, "première passe (mouvement et son)"),
    ("spatial upsampler", 60, "agrandissement ×2"),
    ("Running denoising loop (3 steps", 70, "seconde passe (détails)"),
    ("Building video decoder", 85, "décodage de la vidéo"),
    ("audio decoder", 92, "décodage du son"),
    ("Video saved", 98, "vidéo prête"),
]


def nombre_images(duree):
    """Durée en secondes → nombre d'images de la forme 8k+1 (exigé par LTX)."""
    try:
        d = float(duree)
    except (TypeError, ValueError):
        d = 5.0
    d = max(1.0, min(10.0, d))
    return 8 * max(1, round(d * IMAGES_PAR_SECONDE / 8)) + 1


def telecharger_image(url):
    reponse = requests.get(url, timeout=60)
    reponse.raise_for_status()
    return ImageOps.exif_transpose(Image.open(BytesIO(reponse.content))).convert("RGB")


def derniere_image(chemin, avec_recul=False, retirer=0):
    """Image de départ de la vidéo suivante : la plus nette des 8 dernières (une image floue en plein mouvement
    ferait dériver visages et vêtements dans la vidéo suivante)."""
    import numpy as np

    fin = []
    with av.open(chemin) as c:
        for image in c.decode(video=0):
            fin.append(image.to_image())
            fin = fin[-8 - retirer:]
    if retirer and len(fin) > retirer:
        fin = fin[:-retirer]
    if not fin:
        return None

    def nettete(img):
        g = np.asarray(img.convert("L").resize((480, 270)), dtype=np.float32)
        return float(np.var(g[1:-1, 1:-1] * 4 - g[:-2, 1:-1] - g[2:, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:]))

    if avec_recul:
        k = max(range(len(fin)), key=lambda i: (nettete(fin[i]), i))
        return fin[k], len(fin) - 1 - k + retirer
    return max(reversed(fin), key=nettete)


def son_du_combat(chemin, vitesse, dossier, prompt="", graine=0, cris=True):
    """Le son du clip accéléré, refait à vitesse normale avec les coups bien entendus (son_combat.py), ou None."""
    import wave

    import numpy as np

    from son_combat import TAUX, son_combat

    try:
        morceaux = []
        with av.open(chemin) as c:
            reech = av.AudioResampler(format="fltp", layout="stereo", rate=TAUX)
            for trame in c.decode(c.streams.audio[0]):
                morceaux += [t.to_ndarray() for t in reech.resample(trame)]
        touches = None
        try:
            # À part : un plantage de la lecture d'image ne doit jamais faire perdre la vidéo
            r = subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "contacts.py"), "--json", chemin, str(vitesse)],
                               capture_output=True, text=True, timeout=180)
            vus = json.loads(r.stdout.strip().splitlines()[-1])
            touches = [(t / vitesse, cote, genre) for t, cote, genre in vus] if vus else None
        except Exception as e:
            print(f"Coups non cherchés sur l'image : {e}", flush=True)
        son, chocs = son_combat(np.concatenate(morceaux, axis=1), vitesse, prompt, graine, cris, touches)
        sortie = os.path.join(dossier, "combat.wav")
        with wave.open(sortie, "wb") as w:
            w.setnchannels(2)
            w.setsampwidth(2)
            w.setframerate(TAUX)
            w.writeframes((son.T * 32767).astype("<i2").tobytes())
        print(f"Son du combat : coups à {', '.join(f'{t:.2f}' for t in chocs) or 'aucun'} s ({'vus sur l image' if touches else 'entendus'})", flush=True)
        return sortie
    except Exception as e:
        print(f"Son du combat non refait : {e}", flush=True)
        return None


def accelerer(chemin, vitesse, dossier, combat=True, prompt="", graine=0, cris=True):
    """LTX fait les grands gestes au ralenti (un saut de chien : 1,4 s en l'air au lieu de 0,5). Le clip
    est généré plus long puis joué plus vite, toutes les images gardées (x3 : 72 images/s) ; la finition en tire
    30 images/s régulières. Un échec rend le clip tel quel."""
    sortie = chemin[:-4] + "-rapide.mp4"  # un fichier par essai : le meilleur est gardé à la fin
    # Au-delà de x2, atempo saute des morceaux de son : deux passages
    son = f"atempo={vitesse}" if vitesse <= 2 else f"atempo=2,atempo={vitesse / 2}"
    refait = son_du_combat(chemin, vitesse, dossier, prompt, graine, cris) if combat else None
    try:
        import imageio_ffmpeg

        r = subprocess.run(
            [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-v", "error", "-i", chemin,
             *(["-i", refait, "-map", "0:v:0", "-map", "1:a:0"] if refait else ["-af", son]),
             "-vf", f"setpts=PTS/{vitesse}", "-r", f"{IMAGES_PAR_SECONDE * vitesse:g}",
             "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", sortie],
            capture_output=True, text=True, timeout=300)
        if r.returncode == 0 and os.path.getsize(sortie) > 0:
            return sortie
        print(f"Clip non accéléré : {r.stderr[-300:]}", flush=True)
    except Exception as e:
        print(f"Clip non accéléré : {e}", flush=True)
    return chemin


SORTIE_VOULUE = re.compile(r"\b(?:leaves?|exits?|disappears?|vanish\w*|out of (?:the )?(?:frame|picture|view|sight)|walks? (?:away|off|out)|runs? (?:away|off|out)|drives? (?:away|off)|dives? (?:in|under)\w*|underwater|hides?)\b", re.I)


CHUTE_VOULUE = re.compile(r"\b(?:falls?|falling|fell|collaps\w*|drops?|knocked|knees?|kneel\w*|ground|floor|lies|lying|crouch\w*|sits?|bends?|ducks?|rolls?)\b", re.I)


def garder_visibles(chemin, prompt, dossier, combat=False):
    """(clip, vrai si quelqu'un manque trop tôt). Une personne cachée dans les dernières images : la fin est coupée avant."""
    if SORTIE_VOULUE.search(prompt):
        return chemin, False
    try:
        from personnes import PART_GARDEE, perdue

        coupe, duree = perdue(chemin)
        if coupe is None and combat and not CHUTE_VOULUE.search(prompt):
            coupe, duree = perdue(chemin, debout=True)
            if coupe is not None and coupe < 0.5 * duree:
                coupe = None  # tombé tôt : le clip est gardé entier
            part = 0.5
        else:
            part = PART_GARDEE
        if coupe is None:
            return chemin, False
        if coupe < part * duree:
            print(f"Quelqu'un disparaît dès {coupe:.2f} s", flush=True)
            return chemin, True
        import imageio_ffmpeg

        sortie = chemin[:-4] + "-visible.mp4"
        r = subprocess.run(
            [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-v", "error", "-i", chemin, "-t", f"{coupe:.3f}", "-af", f"afade=t=out:st={max(0, coupe - 0.08):.3f}:d=0.08",
             "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", sortie],
            capture_output=True, text=True, timeout=300)
        if r.returncode == 0 and os.path.getsize(sortie) > 0:
            print(f"Fin coupée à {coupe:.2f} s : quelqu'un n'était plus visible", flush=True)
            return sortie, False
        print(f"Fin non coupée : {r.stderr[-200:]}", flush=True)
    except Exception as e:
        print(f"Personnes non comptées : {e}", flush=True)
    return chemin, False


def meler_voix(chemin, voix_wav, dossier):
    """Voix du studio (paroles du plan) mêlée au son du clip LTX : la voix devant, l'action et le décor un peu plus bas.
    La vidéo n'est pas réencodée. Un échec rend le clip tel quel (avec son seul son)."""
    import numpy as np

    sortie = os.path.join(dossier, "avec-voix.mp4")
    with av.open(chemin) as entree_c:
        sv = entree_c.streams.video[0]
        sa = entree_c.streams.audio[0] if entree_c.streams.audio else None
        taux = sa.rate if sa else 48000
        fond = None
        if sa is not None:
            reech = av.AudioResampler(format="fltp", layout="stereo", rate=taux)
            morceaux = []
            for trame in entree_c.decode(sa):
                for t in reech.resample(trame):
                    morceaux.append(t.to_ndarray())
            fond = np.concatenate(morceaux, axis=1) if morceaux else None
        duree = float(sv.duration * sv.time_base) if sv.duration else float(entree_c.duration / 1e6)
    n = int(duree * taux)
    with av.open(voix_wav) as cv:
        reech = av.AudioResampler(format="fltp", layout="stereo", rate=taux)
        morceaux = []
        for trame in cv.decode(audio=0):
            for t in reech.resample(trame):
                morceaux.append(t.to_ndarray())
    voix = np.concatenate(morceaux, axis=1)
    mix = np.zeros((2, n), dtype=np.float32)
    if fond is not None:
        mix[:, : min(n, fond.shape[1])] += 0.45 * fond[:, :n]
    # La voix commence presque tout de suite (le premier cri ouvre l'action)
    debut = int(0.15 * taux)
    v = voix[:, : max(0, n - debut)]
    mix[:, debut : debut + v.shape[1]] += 1.0 * v
    crete = float(np.abs(mix).max() or 1.0)
    if crete > 0.98:
        mix *= 0.98 / crete
    with av.open(chemin) as src, av.open(sortie, "w") as dst:
        vs = src.streams.video[0]
        vo = dst.add_stream_from_template(vs)
        ao = dst.add_stream("aac", rate=taux, layout="stereo")
        for paquet in src.demux(vs):
            if paquet.dts is None:
                continue
            paquet.stream = vo
            dst.mux(paquet)
        pas = 1024
        for i in range(0, n, pas):
            trame = av.AudioFrame.from_ndarray(np.ascontiguousarray(mix[:, i : i + pas]), format="fltp", layout="stereo")
            trame.sample_rate = taux
            trame.pts = i
            for paquet in ao.encode(trame):
                dst.mux(paquet)
        for paquet in ao.encode(None):
            dst.mux(paquet)
    return sortie


# Clip figé : refait tout seul avec une autre graine, avant la finition et avant les plans qui partent de lui. La photo
# d'origine rappelée (RAPPELS : sa force à chaque essai) tient visages et vêtements, mais LTX peut recopier sa pose et ne plus
# bouger (19/12/2026 : coup de pied sur la photo et dans l'action ; sans rappel, le même clip bouge). Le premier essai ne change pas.
RAPPELS = (1.0, 0.5, 0.0)
# Photo rappelée placée 2 s avant le plan, pas juste avant : collée à lui, LTX en recopiait la pose dès la 2e image et les
# personnes sautaient d'un endroit à l'autre (19/12/2026 : écart au départ 36 contre 5 d'habitude, puis 24 pour un vrai élan)
RAPPEL_POSITION = -49
# Ajouté seulement quand le premier essai s'est figé
RELANCE = " Nobody holds a pose: after the hit, the arm or the leg comes back at once, and they keep fighting at close range, within arm's reach of each other, until the end."
# Autres sujets (personne, animal, véhicule, objet…) : aucun mot sur ce qu'ils font, le texte de l'utilisateur le dit
RELANCE_CALME = " The action starts at once and goes on without a pause."
ARRETE = 4  # sous ce score, même le meilleur essai est une image fixe


def clip_fige(video, combat, vitesse=3):
    try:
        from mouvement import fige

        return fige(video, combat, vitesse)
    except Exception as e:
        print(f"Mouvement non mesuré : {e}", flush=True)
        return False, 99.0


def saut_au_depart(video):
    try:
        from mouvement import depart_saute

        return depart_saute(video)[0]
    except Exception as e:
        print(f"Départ non mesuré : {e}", flush=True)
        return False


def une_partie(entree, dossier, depart, rappel, prompt, graine, vitesse, combat, n, largeur, hauteur, nom="clip"):
    """Un clip LTX contrôlé et refait tout seul s'il est raté : son chemin, ou {"error": …}."""
    forces = [float(entree["rappel_force"])] * 3 if entree.get("rappel_force") is not None else RAPPELS
    essais = len(forces) if combat else 2  # plan calme : deux essais, comme avant
    gardes = []
    for essai, force in enumerate(forces[:essais]):
        # Image posée avant le plan : LTX la regarde tout du long sans l'afficher
        rappelee = ["--image", rappel, str(int(entree.get("rappel_position", RAPPEL_POSITION))), str(force), "guide"] if rappel and force > 0 else []
        sortie = os.path.join(dossier, f"{nom}{essai}.mp4")
        commande = [
            "python3", "-m", "ltx_pipelines.distilled",
            "--distilled-checkpoint-path", MODELE,
            "--gemma-root", GEMMA,
            "--spatial-upsampler-path", AGRANDISSEUR,
            "--quantization", "fp8-cast",
            "--image", depart, "0", "1.0", *rappelee,
            "--height", str(hauteur), "--width", str(largeur),
            "--num-frames", str(n), "--frame-rate", str(IMAGES_PAR_SECONDE),
            "--seed", str((graine + essai * 7919) % 2**31),
            "--prompt", str(prompt)[:4000] + ((RELANCE if combat else RELANCE_CALME) if essai else ""),
            "--output-path", sortie,
        ] + lora_args()
        journal = []
        with subprocess.Popen(commande, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace") as p:
            for ligne in p.stdout:
                ligne = ligne.rstrip()
                if "it/s" in ligne or "s/it" in ligne:
                    continue
                print(ligne, flush=True)
                journal = (journal + [ligne])[-30:]
                for repere, pct, message in ETAPES:
                    if repere in ligne:
                        signaler("calcul", pct, message, forcer=True)
        if p.returncode != 0 or not os.path.isfile(sortie):
            fin = " | ".join(l for l in journal if l.strip())[-400:]
            if "OutOfMemory" in fin or "out of memory" in fin:
                return {"error": "Carte graphique pleine pendant la vidéo LTX : réessayez plus court ou en 480p."}
            return {"error": f"LTX-2.3 a échoué (code {p.returncode}) : {fin}"}
        if vitesse > 1:
            sortie = accelerer(sortie, vitesse, dossier, combat, str(prompt), graine + essai, not entree.get("voix_url"))
        immobile, score = clip_fige(sortie, combat, vitesse)
        manque = False
        # Une voix est posée sur toute la durée : le clip n'est pas raccourci
        if not immobile and not entree.get("voix_url"):
            sortie, manque = garder_visibles(sortie, str(prompt), dossier, combat)
        saute = not immobile and not manque and saut_au_depart(sortie)
        if not immobile and not manque and not saute:
            break
        # Le moins mauvais d'abord : départ brusque, puis personne cachée, puis clip figé
        gardes.append((0 if immobile else 1 if manque else 2, score, sortie))
        defaut = "personne ne bouge" if immobile else "quelqu'un disparaît" if manque else "départ brusque"
        print(f"Clip refusé, {defaut} (essai {essai + 1} sur {essais})", flush=True)
        if essai + 1 < essais:
            signaler("calcul", None, f"{defaut} : vidéo refaite toute seule", forcer=True)
    else:
        # Jamais assez vivant : le meilleur essai. Vraie image fixe à chaque fois : échec clair, la suite partirait de lui
        _, meilleur, sortie = max(gardes)
        print(f"Meilleur essai gardé : {meilleur:.1f}", flush=True)
        if combat and meilleur < ARRETE:
            return {"error": "Personne ne bouge dans cette vidéo, même refaite : changez l'action du plan, puis relancez."}
    return sortie


def relier(morceaux, dossier):
    """Parties bout à bout, son compris. morceaux : [(chemin, recul)] ; la partie suivante part de l'image située `recul`
    images avant la fin : celle-ci s'arrête juste avant, rien n'est montré deux fois. Une seule compression pour tout."""
    import imageio_ffmpeg

    sortie, entrees, filtre, noms = os.path.join(dossier, "reliee.mp4"), [], "", ""
    for k, (chemin, recul) in enumerate(morceaux):
        with av.open(chemin) as c:
            cadence = c.streams.video[0].average_rate
            garde = sum(1 for p in c.demux(video=0) if p.size)
        if k + 1 < len(morceaux):
            garde -= recul + 1
        entrees += ["-i", chemin]
        filtre += (f"[{k}:v]trim=end_frame={garde},setpts=PTS-STARTPTS[v{k}];"
                   f"[{k}:a]atrim=end={float(garde / cadence):.5f},asetpts=PTS-STARTPTS[a{k}];")
        noms += f"[v{k}][a{k}]"
    r = subprocess.run(
        [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-v", "error", *entrees, "-filter_complex",
         f"{filtre}{noms}concat=n={len(morceaux)}:v=1:a=1[v][s]", "-map", "[v]", "-map", "[s]", "-r", str(cadence),
         "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", sortie],
        capture_output=True, text=True, timeout=1800)
    if r.returncode != 0 or not os.path.getsize(sortie):
        raise RuntimeError(r.stderr[-300:])
    return sortie


RESERVE = f"{POIDS}/parties"


def reserve_de(entree):
    """Dossier où les parties finies d'une longue vidéo attendent la fin : après une coupure, elle reprend où elle en était."""
    import hashlib
    import shutil

    if not entree.get("suites"):
        return None
    try:
        os.makedirs(RESERVE, exist_ok=True)
        for d in os.listdir(RESERVE):  # vidéos abandonnées
            if time.time() - os.path.getmtime(os.path.join(RESERVE, d)) > 2 * 86400:
                shutil.rmtree(os.path.join(RESERVE, d), ignore_errors=True)
        cle = json.dumps([entree.get(c) for c in ("video_path", "prompt", "suites", "seed", "duration", "vitesse", "resolution", "format")])
        dossier = os.path.join(RESERVE, hashlib.sha1(cle.encode()).hexdigest()[:20])
        os.makedirs(dossier, exist_ok=True)
        return dossier
    except OSError as e:
        print(f"Parties non gardées en réserve : {e}", flush=True)
        return None


def partie_gardee(reserve, k, fabrique):
    """La partie k déjà faite avant une coupure, sinon faite maintenant puis mise en réserve."""
    import shutil

    garde = reserve and os.path.join(reserve, f"{k}.mp4")
    if garde and os.path.isfile(garde):
        print(f"Partie {k + 1} reprise de la réserve", flush=True)
        return garde
    sortie = fabrique()
    if garde and isinstance(sortie, str):
        try:
            shutil.copyfile(sortie, garde + ".tmp")
            os.replace(garde + ".tmp", garde)
        except OSError as e:
            print(f"Partie {k + 1} non gardée : {e}", flush=True)
    return sortie


def generer(entree):
    for champ in ("image_url", "prompt", "upload_url", "video_path"):
        if not entree.get(champ):
            return {"error": f"Champ manquant : {champ}"}
    debut = time.time()
    tailles = TAILLES.get(entree.get("resolution"), TAILLES["1080p"])
    largeur, hauteur = tailles.get(entree.get("format"), tailles["16:9"])
    vitesse = max(1.0, min(3.0, float(entree.get("vitesse") or 1)))
    combat = bool(entree.get("combat", vitesse > 1))  # un chien qui court est joué plus vite sans être un combat
    n = nombre_images(float(entree.get("duration") or 5) * vitesse)
    signaler("demarrage", None, f"LTX-2.3 : {n} images {largeur}x{hauteur}", forcer=True)
    with tempfile.TemporaryDirectory() as dossier:
        depart = os.path.join(dossier, "depart.jpg")
        photo = ImageOps.fit(telecharger_image(entree["image_url"]), (largeur, hauteur), Image.LANCZOS)
        rappel = None
        if entree.get("ancre_url") and entree.get("garder_personnes"):
            try:
                from identite import caler_couleurs

                origine = ImageOps.fit(telecharger_image(entree["ancre_url"]), (largeur, hauteur), Image.LANCZOS)
                photo = caler_couleurs(photo, origine)
                ancre = os.path.join(dossier, "origine.jpg")
                origine.save(ancre, quality=97)
                rappel = ancre
                print("Photo d'origine rappelée (mêmes personnes)", flush=True)
            except Exception as e:
                print(f"Photo d'origine non rappelée : {e}", flush=True)
        photo.save(depart, quality=95)
        graine, reserve = int(entree.get("seed", 0)), reserve_de(entree)
        sortie = partie_gardee(reserve, 0, lambda: une_partie(
            entree, dossier, depart, rappel, entree["prompt"], graine, vitesse, combat, n, largeur, hauteur))
        if isinstance(sortie, dict):
            return sortie
        # Vidéo de plus de 6 s : des parties qui s'enchaînent, chacune à la durée où LTX garde visages et lieu (au-delà,
        # il les perd). Chaque partie part de la dernière image de la précédente, comme d'un plan à l'autre, avec la même
        # photo d'origine rappelée : l'apparence ne dérive pas.
        suites = [s for s in entree.get("suites") or [] if s.get("prompt")]
        morceaux = [(sortie, 0)]
        origine = rappel or depart
        for k, suite in enumerate(suites, 1):
            signaler("calcul", None, f"partie {k + 1} sur {len(suites) + 1}", forcer=True)
            retirer = 0
            try:
                import numpy as np

                from personnes import recul_cadrage

                retirer = recul_cadrage(sortie, np.asarray(Image.open(origine).convert("RGB"))[:, :, ::-1].copy())
                if retirer:
                    print(f"Fin de la partie {k} retirée ({retirer} images) : quelqu'un sortait du cadre", flush=True)
            except Exception as e:
                print(f"Cadrage non mesuré : {e}", flush=True)
            fin, recul = derniere_image(sortie, avec_recul=True, retirer=retirer)
            fin = ImageOps.fit(fin.convert("RGB"), (largeur, hauteur), Image.LANCZOS)
            try:
                from identite import caler_couleurs

                fin = caler_couleurs(fin, Image.open(origine).convert("RGB"))
            except Exception as e:
                print(f"Couleurs non calées : {e}", flush=True)
            relais = os.path.join(dossier, f"relais{k}.jpg")
            fin.save(relais, quality=95)
            suivante = partie_gardee(reserve, k, lambda: une_partie(
                entree, dossier, relais, origine, suite["prompt"], graine + 101 * k, vitesse, bool(suite.get("combat")), n, largeur, hauteur, f"partie{k}-"))
            if isinstance(suivante, dict):
                return {"error": f"Partie {k + 1} sur {len(suites) + 1} : {suivante['error']}"}
            morceaux[-1] = (sortie, recul)
            morceaux.append((suivante, 0))
            sortie = suivante
        if len(morceaux) > 1:
            sortie = relier(morceaux, dossier)
        if entree.get("voix_url"):
            try:
                signaler("calcul", 99, "voix mêlée au son de l'action", forcer=True)
                voix_wav = os.path.join(dossier, "voix.audio")
                reponse = requests.get(entree["voix_url"], timeout=120)
                reponse.raise_for_status()
                with open(voix_wav, "wb") as f:
                    f.write(reponse.content)
                sortie = meler_voix(sortie, voix_wav, dossier)
            except Exception:
                traceback.print_exc()
                print("Voix non mêlée : le clip part avec son seul son", flush=True)
        signaler("envoi", None, "dépôt de la vidéo (avec son)", forcer=True)
        with open(sortie, "rb") as f:
            envoi = requests.put(entree["upload_url"], data=f, headers={"Content-Type": "video/mp4", "x-upsert": "true"}, timeout=300)
        if not envoi.ok:
            return {"error": f"Envoi de la vidéo refusé ({envoi.status_code}) : {envoi.text[:200]}"}
        resultat = {"video_path": entree["video_path"], "secondes": round(time.time() - debut, 1), "taille": f"{largeur}x{hauteur}"}
        if entree.get("last_frame_upload_url") and entree.get("last_frame_path"):
            image = derniere_image(sortie)
            if image is not None:
                tampon = BytesIO()
                image.save(tampon, format="JPEG", quality=95)
                envoi = requests.put(
                    entree["last_frame_upload_url"], data=tampon.getvalue(),
                    headers={"Content-Type": "image/jpeg", "x-upsert": "true"}, timeout=120,
                )
                if envoi.ok:
                    resultat["last_frame_path"] = entree["last_frame_path"]
                else:
                    print(f"Dernière image refusée ({envoi.status_code}) : {envoi.text[:200]}")
        if reserve:
            import shutil

            shutil.rmtree(reserve, ignore_errors=True)
    return resultat


def handler(job):
    try:
        commencer(job)
        entree = job["input"]
        if entree.get("mode", "video") != "video":
            return {"error": f"Métier inconnu pour LTX : {entree.get('mode')}"}
        return generer(entree)
    except Exception as e:
        traceback.print_exc()
        return {"error": f"{type(e).__name__} : {e}"[:500]}


if __name__ == "__main__":
    import runpod

    runpod.serverless.start({"handler": handler})
