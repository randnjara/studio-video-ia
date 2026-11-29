# Studio Vidéo IA

Application web privée pour une équipe (taille libre) : transformer un script et des photos en vidéos de la durée voulue, générées par IA sur des GPU loués à l'usage.

Le cahier des charges complet et le guide pas à pas sont dans le document du projet sur Claude.

## Ce qui fonctionne déjà

- Connexion par **nom d'utilisateur et mot de passe** (ou e-mail, ou téléphone), **sur invitation uniquement** ; lien par e-mail toujours possible. Mot de passe oublié : lien par e-mail et demande transmise au responsable, qui donne un nouveau mot de passe par téléphone. Compte de secours « superadmin » protégé (voir `supabase/super-admin.sql`). Page « Mon compte » pour changer son mot de passe, son nom d'utilisateur et son téléphone. Rôles responsable / membre modifiables.
- Chaque membre a son espace personnel. Tout le monde partage l'espace « Équipe ».
- Chaque projet suit 5 étapes, en onglets (l'étape actuelle est en couleur) :
  1. **Infos** : titre, format, **catégorie** (interview, documentaire, film, promotion, tutoriel, clip : elle règle le découpage en plans), résumé, voix off, style, photos de référence (au minimum le personnage principal), puis « Valider les informations ». Aussi : prochaine étape, historique, corbeille.
  2. **ChatGPT** : télécharger le fichier vide et copier la consigne ; ChatGPT découpe la voix off en plans et remplit le fichier (prompts photo et vidéo compris) ; importer le fichier rempli.
  3. **Plans** : les lignes de 5 s d'un même **plan continu** (🔗) partagent une seule photo de départ, et chaque clip part de la dernière image du précédent, pour qu'une interview ne change pas de plan toutes les 5 s (tout le film est une **prise unique** : chaque clip part de la dernière image du précédent ; un zoom ou un changement de lieu est rare et se fait au milieu du clip, jamais par une coupe) ; vérifier les alertes, photos de départ de 2 façons (créées par notre serveur RunPod, ou faites ailleurs avec les prompts copiés puis importées d'un coup, plan_01.png, plan_02.png…), **🔁 Re-générer** une photo ratée en disant ce qui ne va pas et ce que vous voulez (ajouté à la consigne), cocher les plans à envoyer à la génération. Ajout à la main toujours possible (un plan, ou script + photos d'un coup).
  4. **Clips** : suivre les générations (notification quand c'est prêt), valider un clip, le refuser (le plan repart en modification) ou regénérer.
     Pendant un lot de photos ou de vidéos (onglets Plans et Clips) : **Pause** pour tester ce qui est fait puis **Reprendre**, **Arrêter le lot** (non facturé), et pour le responsable **Arrêter le serveur** RunPod (plus rien n'est facturé) puis le redémarrer.
  5. **Montage** : un vrai banc de montage à pistes (vidéo principale, images par-dessus, voix off, musique), couper / raccourcir / réordonner les plans, durée des images fixes, volume par piste, fondu enchaîné, fondu au noir, zoom lent ; aperçu en direct ; export MP4 480p ou 720p HD calculé dans le navigateur (gratuit). Puis envoyer à valider, valider ou renvoyer en correction.
- **Lip-sync sur la voix off** (comme « image → vidéo + voix » d'ElevenLabs) : la voix off du studio voix est découpée en un morceau par plan (minutage « debut » / « fin » du tableau, recalé sur les silences si besoin), puis le moteur « Lip-sync (voix off) » (InfiniteTalk, serveur RunPod à part, dossier `worker-lipsync/`) anime la bouche exactement sur ce morceau. La vidéo sort muette ; au montage, la voix off d'origine est sur sa propre piste, synchronisée (🔗), et se règle seule (volume, fondus, remplacement, musique, ambiance) sans rien regénérer. Voir docs/INSTALLATION.md, partie 8.
- **Studio voix** (menu Voix, et lien en haut de chaque projet) : texte → voix en malgache et dans plus de 25 autres langues, voix d'une personne copiée à partir de 10 à 30 s d'enregistrement (avec son accord), transformation d'un enregistrement, et une **table de mixage** (hauteur, vitesse, âge, égaliseur, écho, réverbération, radio, téléphone, robot…) calculée par le navigateur. La voix finie va dans le montage (Médias → Voix). Les voix non commerciales sont signalées ⚠.
- Page « Équipe et budget » (responsable) : inviter, changer le rôle, désactiver un membre, fixer le budget GPU du mois, voir l'activité récente.
- Base de données protégée : chacun ne voit que ses espaces, et la génération se bloque quand le budget du mois est atteint.

## Outils

| Rôle | Outil |
| --- | --- |
| Site | Next.js 16 + Tailwind CSS, hébergé sur Cloudflare Workers (OpenNext) |
| Comptes et base | Supabase |
| Stockage des photos et vidéos | Supabase Storage (puis Cloudflare R2 pour les gros volumes) |
| Photos de départ | Qwen-Image-Edit sur notre serveur RunPod, à partir des références du film |
| Montage et export | Mediabunny (libre, WebCodecs) : le film est calculé par le navigateur, sans serveur |
| Voix | Meta MMS (malgache), Kokoro et Chatterbox sur un petit serveur RunPod à part (dossier `worker-voix/`) ; table de mixage Web Audio dans le navigateur |
| Génération vidéo | Wan 2.2 image → vidéo : notre serveur RunPod (dossier `worker/`, version rapide 4 étapes) ou le service tout prêt RunPod (qualité max) |
| Lip-sync | InfiniteTalk sur Wan 2.1 image → vidéo 14B (dossier `worker-lipsync/`), voix off découpée par ffmpeg (+ Whisper) sur le serveur voix |

## Serveur IA local

Tous les calculs IA peuvent aussi tourner sur un PC du studio (carte graphique de 48 Go) au lieu de RunPod : passerelle
compatible RunPod dans `passerelle/`, branchée au site par la variable `GPU_LOCAL_URL`. Voir
[docs/SERVEUR-LOCAL.md](docs/SERVEUR-LOCAL.md). Sans cette variable, le site utilise RunPod comme avant.

## Mise en route

Suivez [docs/INSTALLATION.md](docs/INSTALLATION.md). Comptez environ 30 minutes.

## Pour les développeurs

```bash
cp .env.example .env.local   # puis remplir les valeurs
npm install
npm run dev                  # http://localhost:3000
npm run typecheck
npm run build
```

La structure de la base est dans `supabase/migrations/`.
