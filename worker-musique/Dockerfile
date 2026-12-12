# Serveur musique du studio : ACE-Step 1.5 (MIT), musique de fond instrumentale du film fini.
# Construit sur le Dockerfile officiel d'ACE-Step (uv, Python 3.11, CUDA 12.8), à une version fixe :
#   git clone https://github.com/ACE-Step/ACE-Step-1.5 base && git -C base checkout <ACESTEP_COMMIT>
#   docker build -t studio-acestep-base:ca1e85f base
#   docker build -t ghcr.io/randnjara/studio-video-ia-musique:v1 worker-musique
# ACESTEP_COMMIT=ca1e85fe9430179831e6bc6be790c332190a3866
FROM studio-acestep-base:ca1e85f

# « python3 » = celui du projet (la passerelle lance python3 /hote/hote_local.py) ; runpod et requests pour l'hôte local
ENV PATH=/app/.venv/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    TOKENIZERS_PARALLELISM=false
RUN uv pip install --python /app/.venv/bin/python runpod==1.10.1 requests \
 && rm -rf /app/checkpoints && ln -s /hf/acestep-checkpoints /app/checkpoints
WORKDIR /app
COPY handler.py /app/handler.py
ENTRYPOINT []
CMD ["python3", "-u", "handler.py"]
