# Serveur vidéo LTX-2.3 du studio (Lightricks) : image du serveur vidéo Wan + paquets LTX-2 (ltx-core 1.6.3).
# Code LTX-2 (Apache-2.0) : archive de github.com/Lightricks/LTX-2 dépliée dans le contexte « ltx » :
#   docker build -t studio-ltx:v1 --build-context ltx=LTX-2 worker-ltx
# Poids (LTX-2 Community License, ≈ 70 Go, volume des modèles /hf/ltx-2.3) : Lightricks/LTX-2.3
# (ltx-2.3-22b-distilled-1.1.safetensors, ltx-2.3-spatial-upscaler-x2-1.1.safetensors) et google/gemma-3-12b-it.
FROM ghcr.io/randnjara/studio-video-ia-worker:v13
COPY --from=ltx . /opt/LTX-2
RUN pip install --no-cache-dir --break-system-packages -e /opt/LTX-2/packages/ltx-core -e /opt/LTX-2/packages/ltx-pipelines
COPY handler.py progression.py son_combat.py banque_sons.npz identite.py mouvement.py personnes.py contacts.py /app/
WORKDIR /app
ENTRYPOINT []
CMD ["python3", "-u", "handler.py"]
