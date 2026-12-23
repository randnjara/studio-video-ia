# LatentSync 1.6 (ByteDance, code Apache-2.0, poids OpenRAIL++) : refait la bouche d'une vidéo d'après une voix.
# Poids lus dans le volume partagé (/hf/latentsync-1.6) : rien n'est téléchargé au démarrage.
FROM ghcr.io/randnjara/studio-video-ia-worker:lipsync-v5
RUN git clone -q https://github.com/bytedance/LatentSync /app/LatentSync \
 && git -C /app/LatentSync checkout -q a229c3948406bc2cf6eaf4873e662e70c6a04746 && rm -rf /app/LatentSync/.git
# RIFE 4.25 (cadence de la vidéo) : même code que la finition, poids dans /hf/finition/rife425
COPY --from=studio-finition:v1 /opt/rife/model /opt/rife/model
# Sans dépendances : torch, numpy et opencv de l'image de base ne doivent pas bouger
RUN pip install --no-cache-dir --no-deps omegaconf==2.3.0 antlr4-python3-runtime==4.9.3 kornia==0.8.0 kornia_rs==0.1.8 \
    DeepCache==0.1.1 ffmpeg-python==0.2.0 future==1.0.0 mediapipe==0.10.21 absl-py==2.1.0 flatbuffers==24.3.25 protobuf==4.25.5 \
    matplotlib==3.9.2 contourpy==1.3.0 cycler==0.12.1 fonttools==4.54.1 kiwisolver==1.4.7 pyparsing==3.2.0 python-dateutil==2.9.0.post0 \
    more-itertools==10.5.0 attrs==24.2.0 imageio==2.34.2
WORKDIR /app/LatentSync
# InsightFace (modèles interdits d'usage commercial) n'est pas installé : le visage est repéré dans synchro.py
RUN printf 'class FaceDetector:\n    def __init__(self, device="cuda"):\n        pass\n' > latentsync/utils/face_detector.py
RUN python3 -c "import mediapipe as m; m.solutions.face_mesh.FaceMesh(static_image_mode=True).close()"
WORKDIR /app
