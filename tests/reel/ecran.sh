#!/usr/bin/env bash
# Composition de l'écran sur de vrais clips gardés sur le PC (BANC_ECRAN) : deux lots à la fois, environ deux minutes, sans calcul vidéo
W="$(cd "$(dirname "$0")/../.." && (pwd -W 2>/dev/null || pwd))"; B="${BANC_ECRAN:-C:/Users/ADMIN/serveur-ia-local/qualite-videos/banc-ecran}"
lot(){ MSYS_NO_PATHCONV=1 docker run --rm --gpus all --network none --cpus 5 -v "$W/worker:/w:ro" -v "$W/tests/reel:/t:ro" -v "$B:/d:ro" -v hf-cache:/hf:ro -e HF_HOME=/hf -w /d --entrypoint python3 ghcr.io/randnjara/studio-video-ia-worker:v13 -B /t/ecran.py "$@" 2>/dev/null | grep -E "ok|RATÉ"; return ${PIPESTATUS[0]}; }
lot A-11 C-11 D-11 & a=$!; lot A-22 C-22 D-22 & b=$!
wait $a; x=$?; wait $b; y=$?; [ $x = 0 ] && [ $y = 0 ] && echo "écran réel : ok"
