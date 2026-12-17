# Finition des vidéos du studio (serveur local) : SeedVR2 3B (netteté, détails) puis RIFE 4.25 (mouvement plus fluide).
# Construite sur l'image LTX du PC (PyTorch 2.11 CUDA 12.8, OpenCV, runpod pour hote_local.py) + ffmpeg :
#   docker build -t studio-finition:v1 worker-finition
# Poids (volume des modèles /hf/finition) : numz/SeedVR2_comfyUI (seedvr2_ema_3b_fp16, ema_vae_fp16 ; Apache-2.0)
# et RIFE 4.25 de Practical-RIFE (flownet.pkl + IFNet_HDv3.py dans /hf/finition/rife425 ; MIT).
FROM studio-ltx:v1
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir --break-system-packages "omegaconf>=2.3.0" "rotary_embedding_torch>=0.5.3" gguf
# Code : SeedVR2 en ligne de commande (numz, Apache-2.0) et Practical-RIFE (hzwer, MIT), versions figées
RUN python3 - <<'PY'
import io, tarfile, urllib.request, os
for depot, commit, dest in [("numz/ComfyUI-SeedVR2_VideoUpscaler", "f7362118d67db1045f4374428a0f5c814c7d0b7a", "/opt/seedvr2"),
                            ("hzwer/Practical-RIFE", "bbfd2ea90910789a860ea3e2b32a240cd577b75e", "/opt/rife")]:
    donnees = urllib.request.urlopen(f"https://github.com/{depot}/archive/{commit}.tar.gz", timeout=300).read()
    with tarfile.open(fileobj=io.BytesIO(donnees)) as t:
        t.extractall("/opt/_x", filter="data")
    os.rename("/opt/_x/" + os.listdir("/opt/_x")[0], dest)
os.makedirs("/opt/rife/train_log", exist_ok=True)
PY
COPY handler.py finition.py /app/
WORKDIR /app
ENTRYPOINT []
CMD ["python3", "-u", "/hote/hote_local.py"]
