"""Les workflows sont-ils acceptés par le vrai ComfyUI ? (sur le processeur, avec des fichiers de poids vides : seuls les
nœuds, leurs réglages et leurs liaisons sont vérifiés, aucune vidéo n'est calculée)
docker run --rm -v <dossier>:/t:ro studio-comfyui:v1 python3 /t/test_graphes.py"""
import asyncio, os, subprocess, sys
sys.path[:0] = ["/t", "/app/ComfyUI"]
import graphes as gr
import imageio_ffmpeg
FF = imageio_ffmpeg.get_ffmpeg_exe()
assert [gr.passages(n) for n in (1, 77, 78, 149, 150)] == [1, 1, 2, 2, 3] and gr.longueur(5) == 81 and gr.multiple(853) == 848
M, E = "/app/ComfyUI/models", "/app/ComfyUI/input"
for dossier, nom in gr.FICHIERS.values():
    os.makedirs(f"{M}/{dossier}", exist_ok=True); open(f"{M}/{dossier}/{nom}", "wb").close()
os.makedirs(E, exist_ok=True)
for n in ("pose.mp4", "visage.mp4"): subprocess.run([FF, "-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=s=128x128:r=16:d=1", f"{E}/{n}"], check=True)
subprocess.run([FF, "-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=s=128x128", "-frames:v", "1", f"{E}/photo.png"], check=True)
sys.argv = ["main.py", "--cpu"]
os.chdir("/app/ComfyUI")
import comfy.options; comfy.options.enable_args_parsing()
import nodes, execution
asyncio.run(nodes.init_extra_nodes(init_custom_nodes=False))
essais = {"t2v rapide": gr.t2v("two men fight", "", 832, 480, 5, 1), "t2v qualité": gr.t2v("x", "blur", 480, 832, 5, 1, rapide=False),
          "animate 1 passage": gr.animate("a fighter", "", 832, 480, 60, 1, "photo.png", "pose.mp4", "visage.mp4"), "animate 3 passages": gr.animate("a fighter", "", 480, 832, 200, 1, "photo.png", "pose.mp4", "visage.mp4")}
for n in (1, 4):
    essais[f"r2v {n} image(s)"] = gr.r2v("a woman in a kitchen", 1280, 720, 5, 1, ["photo.png"] * n)
rate = 0
for nom, g in essais.items():
    r = asyncio.run(execution.validate_prompt("x", dict(g), None))
    print("OK   " if r[0] and not r[3] else "ECHEC", nom, len(g), "noeuds", "" if r[0] and not r[3] else (r[1], r[3])); rate += not (r[0] and not r[3])
faux = gr.t2v("x", "", 832, 480, 5, 1); faux["1"]["inputs"]["type"] = "nimporte"
r = asyncio.run(execution.validate_prompt("x", faux, None)); print("OK   " if not r[0] or r[3] else "ECHEC", "un mauvais réglage est bien refusé"); rate += bool(r[0] and not r[3])
sys.exit(rate)
