# Serveur « vidéo qui parle » du studio : LongCat-Video-Avatar 1.5 (Meituan, MIT), en une passe depuis la photo et la voix.
# Base : l'image lip-sync (torch 2.7.1, CUDA 12.8, flash-attn 2.8). Code LongCat à une version fixe :
#   git clone https://github.com/meituan-longcat/LongCat-Video longcat && git -C longcat checkout 58eb336edc5c8c63389838727e40b8c18434e54e
#   docker build -t ghcr.io/randnjara/studio-video-ia-worker:longcat-v2 --build-context longcat=longcat worker-longcat
# Poids (≈ 43 Go, volume des modèles /hf) : meituan-longcat/LongCat-Video-Avatar-1.5 (base_model_int8, lora, whisper-large-v3,
# scheduler) et meituan-longcat/LongCat-Video (tokenizer, text_encoder, vae).
FROM ghcr.io/randnjara/studio-video-ia-worker:lipsync-v5
RUN pip install --no-cache-dir diffusers==0.35.1 audio-separator==0.30.2 onnxruntime-gpu==1.20.2 loguru==0.7.2 ftfy==6.2.0 \
    av==12.0.0 imageio==2.37.0 imageio-ffmpeg==0.6.0 pyloudnorm==0.1.1 soxr scikit-image "huggingface-hub>=0.26,<1.0"
RUN pip install --no-cache-dir spandrel==0.4.2
COPY --from=longcat longcat_video /app/LongCat/longcat_video
# Real-ESRGAN realesr-general-x4v3 (BSD-3) : passage en Full HD 1080p, mêmes poids que le serveur vidéo
COPY --from=ghcr.io/randnjara/studio-video-ia-worker:v13 /app/modeles/realesr-general-x4v3.pth /app/modeles/realesr-general-x4v3.pth
# Chargement INT8 sans copie fp32 de 54 Go en mémoire (voir longcat_quantization.py)
COPY longcat_quantization.py /app/LongCat/longcat_video/modules/quantization.py
COPY handler.py gpu.py progression.py video.py /app/
ENV PYTHONPATH=/app/LongCat
WORKDIR /app
ENTRYPOINT []
CMD ["python3", "-u", "handler.py"]
