# Serveur IA local (PC du studio)

Ce document explique comment faire tourner tous les calculs IA du studio (photos, vidéos, Visage fidèle, lip-sync, voix)
sur un PC équipé d'une grande carte graphique, à la place de RunPod Serverless. Le site ne change pas d'hébergeur : il
reste chez Cloudflare et appelle le PC par un tunnel Cloudflare.

```
Site (Cloudflare Workers) ──HTTPS──► Cloudflare Tunnel ──► passerelle (PC, port 8000) ──► conteneurs Docker (carte graphique)
                                                                                           │
Supabase Storage ◄────────────── les serveurs déposent eux-mêmes vidéos, images et voix ◄──┘
```

Le PC n'a besoin que d'une connexion sortante : aucun port n'est ouvert sur la box.

## 1. Matériel visé

- Carte graphique d'au moins 48 Go (essayé sur une RTX 4090 48 Go), pilote NVIDIA récent (CUDA 12.8).
- 32 Go de mémoire vive au minimum (64 Go conseillés), 500 Go de disque libre pour les modèles.
- Windows 11 avec WSL2 et Docker Desktop.

En mode local, les serveurs gardent les gros modèles en fp8 sur la carte (`MODE_LOCAL=1`, voir `worker/handler.py`) et le
lip-sync pose ses poids directement sur la carte (`worker-lipsync/handler.py`). La mémoire vive n'a donc pas à contenir un
modèle entier.

## 2. Installation pas à pas

1. **WSL2** : dans PowerShell (administrateur), `wsl --install -d Ubuntu-24.04`, puis redémarrer.
   Limiter la mémoire de WSL dans `%UserProfile%\.wslconfig` (exemple avec 32 Go de mémoire vive) :
   ```
   [wsl2]
   memory=28GB
   swap=64GB
   ```
2. **Docker Desktop** : l'installer (moteur WSL2), puis vérifier la carte graphique :
   `docker run --rm --gpus all nvidia/cuda:12.8.0-base-ubuntu24.04 nvidia-smi`
3. **Python 3.12** pour Windows, puis dans le dossier `passerelle/` : `pip install -r requirements.txt`.
4. **Modèles** : les télécharger une fois dans le volume Docker `hf-cache` (monté en `/hf` dans chaque conteneur) :
   ```
   docker volume create hf-cache
   docker run -d --name hf-telechargeur --restart unless-stopped -v hf-cache:/hf -e HF_HOME=/hf python:3.12-slim sh -c "pip install -q huggingface_hub && huggingface-cli download Wan-AI/Wan2.2-I2V-A14B-Diffusers && huggingface-cli download Qwen/Qwen-Image-Edit-2511 && huggingface-cli download lightx2v/Qwen-Image-Edit-2511-Lightning && huggingface-cli download lightx2v/Wan2.2-Distill-Loras && huggingface-cli download linoyts/Wan2.2-VACE-Fun-14B-diffusers && huggingface-cli download Wan-AI/Wan2.1-I2V-14B-480P && huggingface-cli download MeiGen-AI/InfiniteTalk && huggingface-cli download TencentGameMate/chinese-wav2vec2-base"
   ```
   Environ 400 Go. Le téléchargement reprend tout seul après une coupure de courant (`--restart unless-stopped`).
5. **Réglages de la passerelle** : copier `passerelle/passerelle.env.example` en `passerelle/passerelle.env` (jamais
   commité) et y mettre un jeton long et aléatoire dans `GPU_LOCAL_TOKEN`. Le même jeton ira dans Cloudflare.
6. **Lancer la passerelle** : `python passerelle\passerelle.py`. Vérifier :
   `curl -H "Authorization: Bearer <jeton>" http://localhost:8000/v2/local-voix/health`
7. **Tunnel Cloudflare** : il faut un nom de domaine géré par Cloudflare. Installer `cloudflared` en service Windows
   (Cloudflare Zero Trust → Networks → Tunnels → Create), puis faire pointer `https://gpu.<votre-domaine>` vers
   `http://localhost:8000`. Tester depuis un autre réseau (téléphone en 4G) avec la même commande `curl` sur cette adresse.

## 3. Brancher le site

Dans Cloudflare → Workers → le site → Réglages → Variables et secrets :

| Nom | Valeur |
| --- | --- |
| `GPU_LOCAL_URL` | `https://gpu.<votre-domaine>` (variable) |
| `GPU_LOCAL_TOKEN` | le jeton de `passerelle.env` (**secret**) |
| `GPU_LOCAL_PRIX_SECONDE` | facultatif : coût d'électricité d'une seconde de calcul en $ (défaut 0,00002 ; 0 pour ne rien compter) |

Dès que `GPU_LOCAL_URL` existe, le site est en **mode local** :

- tous les travaux partent vers la passerelle (`local-video`, `local-photo`, `local-vace`, `local-lipsync`, `local-voix`),
  avec le jeton local ; `RUNPOD_API_KEY` n'est plus nécessaire ;
- « Qualité max 720p » (service tout prêt de RunPod) n'est plus proposé ;
- le coût compté est l'électricité ; le budget du mois continue de fonctionner ;
- la page « Équipe et budget » montre l'état de chaque serveur local et garde « Arrêter / Redémarrer le serveur »
  (la file du PC est vidée et les calculs en cours sont annulés) ; la création de serveurs RunPod est cachée.

**Revenir à RunPod** : supprimer `GPU_LOCAL_URL` dans Cloudflare. Les identifiants des serveurs RunPod sont restés dans la
table `reglages` et reprennent leur place. Aucune migration de la base n'est nécessaire.

## 4. Au quotidien

- Démarrage automatique : une tâche planifiée Windows (« Passerelle serveur IA local ») lance un petit script au démarrage
  de la session puis toutes les 5 minutes ; il relance `passerelle.py` si le port 8000 n'écoute plus (et attend que
  Docker réponde). Le tunnel Cloudflare a sa propre surveillance.

- Une seule carte : un travail à la fois. Le conteneur reste chargé 5 minutes après le dernier travail (`GARDER_CHAUD_S`)
  pour enchaîner un lot sans recharger le modèle ; passer de la vidéo au lip-sync ou à la voix demande un rechargement.
- Coupure de courant : la file est gardée sur disque (SQLite). Au redémarrage de la passerelle, les travaux en attente
  repartent ; ceux qui étaient en calcul sont remis en file une fois (coupés une deuxième fois, ils sont marqués échoués).
- Journal : `%UserProfile%\serveur-ia-local\passerelle.log`.
- Les `.py` du dépôt (`worker/`, `worker-lipsync/`, `worker-voix/`) sont montés par-dessus ceux des images : une
  correction du dépôt sert tout de suite, sans republier d'image (`CODE_DEPOT=aucun` pour l'éviter).
