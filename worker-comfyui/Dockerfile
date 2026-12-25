# ComfyUI (GPL-3.0, sans interface) : Wan 2.2 T2V 14B et Wan 2.2 Animate 14B du menu « Action & Combat Studio ».
# Partage les couches de l'image du serveur vidéo (torch, OpenCV, ffmpeg, DWPose). Poids dans /hf/comfyui : rien n'est
# téléchargé au démarrage, tout marche sans Internet.
FROM ghcr.io/randnjara/studio-video-ia-worker:v13
ADD https://github.com/Comfy-Org/ComfyUI.git#v0.50.0 /app/ComfyUI
RUN grep -vE "^(torch|torchvision|numpy|comfyui-frontend-package|comfyui-workflow-templates|comfyui-embedded-docs)([>=~ ].*)?$" /app/ComfyUI/requirements.txt > /tmp/r.txt \
 && python3 -c "import torch, torchvision, numpy; print(f'torch=={torch.__version__}\ntorchvision=={torchvision.__version__}\nnumpy=={numpy.__version__}')" > /tmp/c.txt \
 && python3 -m pip install --no-cache-dir --break-system-packages -r /tmp/r.txt -c /tmp/c.txt \
 && mkdir -p /app/sans-interface && echo ComfyUI > /app/sans-interface/index.html
COPY *.py /app/
WORKDIR /app
