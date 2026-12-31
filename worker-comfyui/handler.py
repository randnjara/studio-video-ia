"""Serveur « Action & Combat Studio » : Wan 2.2 T2V 14B et Wan 2.2 Animate 14B, calculés par ComfyUI (graphes.py).

Entrée :
- mode « t2v » : prompt, negative_prompt, width, height, duration (s), seed, qualite (« rapide » 4 étapes, « haute » 20) ;
- mode « animate » : image_url (la personne), reference_video_url (les gestes), personne (« gauche », « droite » ou rien :
  la plus grande), prompt, negative_prompt, width, height, duration, debut (s dans la référence), seed ;
- mode « r2v » : reference_urls (1 à 4 images : personnes, objets, lieu), prompt, width, height, duration, seed, etapes ;
- mode « montage » : clips [{url, vitesse, texte, combat, coupe}], format, hauteur, fps, bruitage, son_url (montage.py) ;
- upload_url, video_path, last_frame_upload_url, last_frame_path.
ComfyUI charge et décharge lui-même les modèles selon la mémoire de la carte ; tout est lu dans /hf/comfyui, sans Internet.
"""

import asyncio
import json
import os
import shutil
import subprocess
import threading
import time
import traceback
import urllib.error
import urllib.request
import uuid
from io import BytesIO

import cv2
import imageio_ffmpeg
import numpy as np
import requests

import graphes
import raccord
from progression import commencer, signaler

COMFY = "/app/ComfyUI"
POIDS = os.environ.get("COMFY_POIDS", "/hf/comfyui")
ADRESSE = "127.0.0.1:8188"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
TETE = 8  # images ôtées au début d'un long T2V
SERVEUR = {"p": None}


def manquants(mode):
    return [f"{d}/{n}" for d, n in (graphes.FICHIERS[k] for k in graphes.BESOINS[mode]) if not os.path.isfile(os.path.join(POIDS, d, n))]


def appel(chemin, corps=None, delai=30):
    q = urllib.request.Request(f"http://{ADRESSE}{chemin}", data=None if corps is None else json.dumps(corps).encode(), headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(q, timeout=delai) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"ComfyUI a refusé la demande : {e.read().decode(errors='replace')[:400]}")


def demarrer():
    if SERVEUR["p"] and SERVEUR["p"].poll() is None:
        return
    with open("/tmp/modeles.yaml", "w") as f:
        f.write(f"studio:\n  base_path: {POIDS}\n" + "".join(f"  {d}: {d}\n" for d in sorted({d for d, _ in graphes.FICHIERS.values()})))
    hote, port = ADRESSE.split(":")
    SERVEUR["p"] = subprocess.Popen(["python3", "-u", "main.py", "--listen", hote, "--port", port, "--extra-model-paths-config", "/tmp/modeles.yaml", "--front-end-root", "/app/sans-interface",
                                     "--disable-api-nodes", "--disable-all-custom-nodes", "--preview-method", "none", *os.environ.get("COMFY_OPTIONS", "").split()], cwd=COMFY)
    for _ in range(180):
        if SERVEUR["p"].poll() is not None:
            raise RuntimeError("ComfyUI s'est arrêté au démarrage.")
        try:
            s = appel("/system_stats", delai=3)
            print("ComfyUI", s["system"].get("comfyui_version"), "·", ", ".join(f"{d['name']} {d['vram_total'] / 2**30:.0f} Go" for d in s["devices"]), flush=True)
            return
        except Exception:
            time.sleep(1)
    raise RuntimeError("ComfyUI ne répond pas.")


async def _ecouter(client, etat):
    import aiohttp

    async with aiohttp.ClientSession() as s, s.ws_connect(f"ws://{ADRESSE}/ws?clientId={client}", max_msg_size=0) as ws:
        etat["pret"].set()
        async for m in ws:
            if m.type != aiohttp.WSMsgType.TEXT:
                continue
            d = json.loads(m.data)
            x = d.get("data") or {}
            if d["type"] == "progress" and etat["pas"].get(str(x.get("node"))):
                debut, total = etat["pas"][str(x["node"])]
                signaler("calcul", 100 * (debut + x["value"]) / total, f"étape {debut + x['value']}/{total}")
            elif d["type"] == "executing" and x.get("node") and etat["types"].get(str(x["node"])) in ("UNETLoader", "CLIPLoader"):
                signaler("calcul", None, "chargement du modèle")
            if etat["fin"].is_set():
                return


def calculer(g):
    """Envoie le workflow, suit les vraies étapes de calcul, rend le chemin du MP4."""
    client = uuid.uuid4().hex
    pas, total = {}, 0
    for nom, n in g.items():
        if n["class_type"].startswith("KSampler"):
            e = n["inputs"]
            pas[nom] = total
            total += e["end_at_step"] - e["start_at_step"] if "end_at_step" in e else e["steps"]
    # KSamplerAdvanced compte ses étapes depuis le début du calcul complet ou depuis les siennes : on part des siennes
    etat = {"pas": {k: (v, total) for k, v in pas.items()}, "types": {k: v["class_type"] for k, v in g.items()}, "fin": threading.Event(), "pret": threading.Event()}

    def ecoute():
        try:
            asyncio.run(_ecouter(client, etat))
        except Exception as e:  # le suivi ne bloque jamais le calcul
            print("Suivi ComfyUI :", e)

    threading.Thread(target=ecoute, daemon=True).start()
    etat["pret"].wait(5)
    r = appel("/prompt", {"prompt": g, "client_id": client})
    id_ = r["prompt_id"]
    if r.get("node_errors"):
        raise RuntimeError(f"Workflow refusé : {str(r['node_errors'])[:300]}")
    try:
        while True:
            if SERVEUR["p"].poll() is not None:
                raise RuntimeError("ComfyUI s'est arrêté pendant le calcul (mémoire insuffisante ?).")
            h = appel(f"/history/{id_}").get(id_)
            if h and h["status"].get("completed"):
                break
            if h and h["status"].get("status_str") == "error":
                faute = next((m[1] for m in h["status"]["messages"] if m[0] == "execution_error"), {})
                raise RuntimeError(f"{faute.get('node_type')} : {faute.get('exception_message', 'erreur inconnue')}"[:400])
            time.sleep(1)
    finally:
        etat["fin"].set()
    for sortie in h["outputs"].values():
        for x in sortie.get("images", []) + sortie.get("video", []):
            # Les vidéos lues en entrée sont aussi listées ici : seule la vidéo enregistrée compte
            if x["filename"].endswith(".mp4") and x.get("type", "output") == "output":
                return os.path.join(COMFY, "output", x.get("subfolder", ""), x["filename"])
    raise RuntimeError("ComfyUI n'a rendu aucune vidéo.")


def ecrire(chemin, images, l, h):
    p = subprocess.Popen([FFMPEG, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{l}x{h}", "-r", str(graphes.IPS), "-i", "-", "-c:v", "libx264", "-crf", "8", "-pix_fmt", "yuv420p", chemin], stdin=subprocess.PIPE)
    for im in images:
        p.stdin.write(im.tobytes())
    p.stdin.close()
    if p.wait():
        raise RuntimeError("Écriture de la vidéo de contrôle impossible.")


def remplir(im, l, h):
    """Image recadrée au centre pour remplir l × h."""
    e = max(l / im.shape[1], h / im.shape[0])
    im = cv2.resize(im, (max(l, round(im.shape[1] * e)), max(h, round(im.shape[0] * e))), interpolation=cv2.INTER_AREA if e < 1 else cv2.INTER_CUBIC)
    y, x = (im.shape[0] - h) // 2, (im.shape[1] - l) // 2
    return np.ascontiguousarray(im[y : y + h, x : x + l])


def sur_blanc(im, l, h):
    """Image entière, centrée sur fond blanc à la taille l × h : ce que SkyReels attend pour ses références."""
    e = min(l / im.shape[1], h / im.shape[0])
    im = cv2.resize(im, (max(1, round(im.shape[1] * e)), max(1, round(im.shape[0] * e))), interpolation=cv2.INTER_AREA if e < 1 else cv2.INTER_CUBIC)
    toile = np.full((h, l, 3), 255, np.uint8)
    y, x = (h - im.shape[0]) // 2, (l - im.shape[1]) // 2
    toile[y : y + im.shape[0], x : x + im.shape[1]] = im
    return toile


def controles(video, l, h, debut, secondes, personne, dossier, photo):
    """Squelette et visage de la personne choisie, image par image à 16 images/s. Les gestes partent de sa place sur la photo. Rend le nombre d'images."""
    import pose

    cap = cv2.VideoCapture(video)
    source = cap.get(cv2.CAP_PROP_FPS) or 25
    voulues, squelettes, visages, avant, boite_visage, i, vues = round(secondes * graphes.IPS), [], [], None, None, -1, 0
    while len(squelettes) < voulues:
        ok, im = cap.read()
        if not ok:
            break
        i += 1
        if i / source < debut + len(squelettes) / graphes.IPS - 1e-6:
            continue
        im = remplir(im, l, h)
        gens = pose.personnes(im)
        centre = lambda b: ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)
        if gens and avant is None:
            grandes = [b for b in gens if (b[3] - b[1]) > 0.5 * (gens[0][3] - gens[0][1])]
            avant = min(grandes, key=lambda b: centre(b)[0]) if personne == "gauche" else max(grandes, key=lambda b: centre(b)[0]) if personne == "droite" else gens[0]
        elif gens:  # la même personne d'une image à l'autre : la boîte la plus proche
            avant = min(gens, key=lambda b: sum(abs(a - c) for a, c in zip(b, avant)))
        pts, conf = pose.points(im, avant) if gens else (None, None)
        vues += bool(gens)
        squelettes.append([(pts, conf)] if gens else [])
        if gens and (conf[23:91] > 0.3).sum() > 20:
            v = pts[23:91][conf[23:91] > 0.3]
            c, t = (v.min(0) + v.max(0)) / 2, max(24, float((v.max(0) - v.min(0)).max()) * 1.3)
            boite_visage = (c, t) if boite_visage is None else (0.5 * c + 0.5 * boite_visage[0], 0.7 * boite_visage[1] + 0.3 * t)
        if boite_visage is None:
            visages.append(np.zeros((512, 512, 3), np.uint8))
        else:
            (cx, cy), t = boite_visage
            visages.append(cv2.cvtColor(cv2.warpAffine(im, np.float32([[512 / t, 0, 256 - cx * 512 / t], [0, 512 / t, 256 - cy * 512 / t]]), (512, 512), borderMode=cv2.BORDER_REPLICATE), cv2.COLOR_BGR2RGB))
        if len(squelettes) % 8 == 0:
            signaler("preparation", 100 * len(squelettes) / voulues, f"lecture des gestes, image {len(squelettes)}/{voulues}")
    cap.release()
    if len(squelettes) < 5:
        raise RuntimeError("La vidéo de référence est trop courte ou illisible.")
    if vues < 0.5 * len(squelettes):
        raise RuntimeError("Personne n'est bien visible dans la vidéo de référence.")
    squelettes = pose.caler(squelettes, photo, (l, h))
    ecrire(os.path.join(dossier, "pose.mp4"), [pose.dessiner((l, h), gens, visage=False) for gens in squelettes], l, h)
    ecrire(os.path.join(dossier, "visage.mp4"), visages, 512, 512)
    return len(squelettes)


def deposer(url, donnees, genre):
    r = requests.put(url, data=donnees, headers={"Content-Type": genre, "x-upsert": "true"}, timeout=600)
    if not r.ok:
        raise RuntimeError(f"Envoi refusé ({r.status_code}) : {r.text[:200]}")


def monter(e):
    import tempfile

    import montage

    debut = time.time()
    if not e.get("clips"):
        return {"error": "Aucune séquence à assembler."}
    with tempfile.TemporaryDirectory() as d:
        def prendre(url, nom):
            r = requests.get(url, timeout=300)
            r.raise_for_status()
            with open(os.path.join(d, nom), "wb") as f:
                f.write(r.content)
            return os.path.join(d, nom)

        signaler("preparation", None, "lecture des séquences", forcer=True)
        clips = [{**c, "fichier": prendre(c["url"], f"{k}.mp4"), "vitesse": max(0.25, min(3.0, float(c.get("vitesse") or 1)))} for k, c in enumerate(e["clips"])]
        son = prendre(e["son_url"], "son") if e.get("son_url") else None
        sortie = os.path.join(d, "final.mp4")
        r = montage.monter(clips, sortie, d, ips=int(e.get("fps") or 30), format_=e.get("format"), cote=max(360, min(1080, int(e.get("hauteur") or 1080))), bruitage=e.get("bruitage", True), son=son,
                           graine=int(e.get("seed") or 0) % 2**31, avancer=lambda p: signaler("montage", p, "assemblage"))
        signaler("envoi", None, "dépôt de la vidéo", forcer=True)
        with open(sortie, "rb") as f:
            deposer(e["upload_url"], f, "video/mp4")
    return {"video_path": e.get("video_path"), **r, "secondes": round(time.time() - debut, 1)}


def travail(e):
    debut, mode = time.time(), e.get("mode") or "t2v"
    if mode == "montage":
        return monter(e)
    if mode not in graphes.BESOINS:
        return {"error": f"Métier inconnu : {mode}"}
    if absents := manquants(mode):
        return {"error": f"Modèle pas encore installé : {', '.join(absents)}"}
    l, h = graphes.multiple(int(e.get("width") or 832)), graphes.multiple(int(e.get("height") or 480))
    secondes, seed = max(1.0, float(e.get("duration") or 5)), int(e.get("seed") or 0) % 2**32
    # Images calculées par seconde de vidéo, en multiple des 16 du modèle (intensité des gestes) ; 161 images au plus en T2V
    rythme = max(0.75, min(2.0, float(e.get("rythme") or 1)))
    if mode == "t2v":
        rythme = min(rythme, max(1.0, 10 / secondes))
    signaler("demarrage", None, "démarrage de ComfyUI", forcer=True)
    demarrer()
    entrees = os.path.join(COMFY, "input", uuid.uuid4().hex)
    os.makedirs(entrees)
    fichier = None
    try:
        tete = 0
        if mode == "t2v":
            # Au-delà de 81 images, Wan rend les premières trop contrastées (essai du 26/12/2026) : calculées en plus, puis ôtées
            tete = TETE if graphes.longueur(secondes * rythme) > 81 else 0
            g = graphes.t2v(e.get("prompt") or "", e.get("negative_prompt") or "", l, h, secondes, seed, rapide=e.get("qualite") != "haute", rythme=rythme, marge=tete + (raccord.MARGE if e.get("raccord") else 0))
        elif mode == "r2v":
            d, noms = os.path.basename(entrees), []
            for k, url in enumerate((e.get("reference_urls") or [])[:4]):
                im = cv2.imdecode(np.frombuffer(requests.get(url, timeout=60).content, np.uint8), cv2.IMREAD_COLOR)
                if im is None:
                    return {"error": f"Image de référence {k + 1} illisible."}
                cv2.imwrite(os.path.join(entrees, f"ref{k}.png"), sur_blanc(im, l, h))
                noms.append(f"{d}/ref{k}.png")
            if not noms:
                return {"error": "Aucune image de référence."}
            rythme = 24 / graphes.IPS  # 24 images par seconde : le rythme propre de ce modèle
            g = graphes.r2v(e.get("prompt") or "", l, h, min(secondes, 10), seed, noms, max(4, min(50, int(e.get("etapes") or 8))))
        else:
            photo = cv2.imdecode(np.frombuffer(requests.get(e["image_url"], timeout=60).content, np.uint8), cv2.IMREAD_COLOR)
            if photo is None:
                return {"error": "Photo illisible."}
            photo = remplir(photo, l, h)
            cv2.imwrite(os.path.join(entrees, "photo.png"), photo)
            video = os.path.join(entrees, "reference")
            with open(video, "wb") as f:
                f.write(requests.get(e["reference_video_url"], timeout=300).content)
            depart = float(e.get("debut") or 0)
            if rythme > 1:  # une vidéo de gestes trop courte ne raccourcit pas le clip : ses gestes gardent leur vitesse
                lue = cv2.VideoCapture(video)
                reste = lue.get(cv2.CAP_PROP_FRAME_COUNT) / (lue.get(cv2.CAP_PROP_FPS) or 25) - depart
                lue.release()
                rythme = max(1.0, min(rythme, reste / secondes))
            n = controles(video, l, h, depart, secondes * rythme, e.get("personne"), entrees, photo)
            d = os.path.basename(entrees)
            g = graphes.animate(e.get("prompt") or "a person moving", e.get("negative_prompt") or "", l, h, n, seed, f"{d}/photo.png", f"{d}/pose.mp4", f"{d}/visage.mp4", rythme)
        fichier = calculer(g)
        if mode == "t2v" and (tete or e.get("raccord")):
            garde = graphes.longueur(secondes * rythme)
            if e.get("raccord"):  # une autre séquence part de la dernière image : les visages doivent s'y voir
                lue, toutes = cv2.VideoCapture(fichier), []
                while (im := lue.read())[0]:
                    toutes.append(im[1])
                lue.release()
                garde = raccord.fin(toutes[tete:], garde - 1) + 1
            lue = cv2.VideoCapture(fichier)
            ips = round(lue.get(cv2.CAP_PROP_FPS), 3)  # sans lui, ffmpeg repasse à 25 images par seconde après la coupe
            lue.release()
            court = fichier[:-4] + "-court.mp4"
            subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-nostdin", "-i", fichier, "-vf", f"trim=start_frame={tete}:end_frame={tete + garde},setpts=PTS-STARTPTS,fps={ips}", "-an", "-c:v", "libx264", "-crf", "10", "-pix_fmt", "yuv420p", court], check=True)
            os.replace(court, fichier)
        signaler("envoi", None, "dépôt de la vidéo", forcer=True)
        with open(fichier, "rb") as f:
            deposer(e["upload_url"], f, "video/mp4")
        cap, derniere, images = cv2.VideoCapture(fichier), None, 0
        while (lu := cap.read())[0]:
            derniere, images = lu[1], images + 1
        cap.release()
        r = {"video_path": e.get("video_path"), "taille": f"{l}x{h}", "duree": round(images / graphes.IPS / rythme, 2), "images": images, "seed": seed, "secondes": round(time.time() - debut, 1)}
        pas = [x["inputs"] for x in g.values() if x["class_type"].startswith("KSampler")]
        r["fiche"] = {"moteur": "ComfyUI", "largeur": l, "hauteur": h, "images": images, "ips_natif": graphes.IPS, "rythme": round(rythme, 3), "images_sortie": images, "ips_sortie": round(graphes.IPS * rythme, 2), "duree": r["duree"],
                      "etapes": pas[0]["steps"], "guidage": [x["cfg"] for x in pas], "negatif_lu": any(x["cfg"] > 1 for x in pas), "planificateur": f'{pas[0]["sampler_name"]} / {pas[0]["scheduler"]}',
                      "decalage": next(x["inputs"]["shift"] for x in g.values() if "shift" in x["inputs"])}
        r["workflow"] = g  # exactement ce que ComfyUI a exécuté
        if e.get("last_frame_upload_url") and e.get("last_frame_path") and derniere is not None:
            deposer(e["last_frame_upload_url"], BytesIO(cv2.imencode(".jpg", derniere, [cv2.IMWRITE_JPEG_QUALITY, 97])[1].tobytes()), "image/jpeg")
            r["last_frame_path"] = e["last_frame_path"]
        return r
    finally:
        shutil.rmtree(entrees, ignore_errors=True)
        if fichier and os.path.exists(fichier):
            os.remove(fichier)


def handler(job):
    commencer(job)
    try:
        return travail(job["input"])
    except Exception as x:
        traceback.print_exc()
        return {"error": str(x)[:500] or type(x).__name__}
