# Moteur de mouvement Wan 2.2 : audit et plan

28/12/2026. Mesuré ou lu dans le code du studio ; ce qui n'est pas encore essayé est écrit comme tel.

## Ce qui tourne vraiment

| Élément | Valeur | Où |
|---|---|---|
| Image → vidéo | `Wan-AI/Wan2.2-I2V-A14B-Diffusers`, deux experts (bruit fort, bruit faible), bascule à 0,9 | `worker/handler.py` |
| Gestes d'une vidéo, zone peinte | `linoyts/Wan2.2-VACE-Fun-14B-diffusers`, bascule à 0,875 | `worker/handler.py`, `correction.py` |
| Action & Combat | Wan 2.2 T2V et Animate, ComfyUI, fp8 | `worker-comfyui/graphes.py` |
| Version rapide | LoRA lightx2v 4 étapes sur les deux experts, sans guidage | |
| Mouvement fort | 20 étapes, guidage 3,5 sur le premier expert sans LoRA ; le second garde le LoRA | |
| Planificateur | UniPC ordre 2, `flow_shift` **3,0** | dépôt diffusers |
| Précision | poids fp8 (e4m3fn), calcul bf16 ; texte umt5-xxl ; VAE Wan par tuiles | |
| Bibliothèques | torch 2.11 cu128, diffusers 0.40, transformers 5.16, peft 0.21 | image `worker:v13` |
| Taille | 1280 × 720, 720 × 1280 ou 960 × 960, 16 images/s, 81 images pour 5 s | |

Après Wan, dans l'ordre : couleurs ramenées à la photo (suites seulement), **surface des objets imprimés remise** (`fidele.py`), H.264, puis `worker-latentsync` : RIFE vers 25 images/s, LatentSync, RIFE vers la cadence choisie, recadrage, H.264.

## Causes trouvées

1. **Visage coupé en deux, partie figée, lunettes en double : ce n'était pas Wan.** `fidele.py` reposait l'écran de la photo, et la moitié du visage avec. Corrigé par `devant.py` (PR 298), prouvé au processeur avec des gestes simulés.
2. **Le planificateur n'est pas celui du modèle.** L'auteur de Wan 2.2 I2V-A14B utilise un décalage de 5 (`wan_i2v_A14B.py`), l'auteur du LoRA rapide aussi (`wan22_i2v_distill_with_lora.json`, 4 étapes, bascule après la 2e). Le studio utilise 3, valeur du dépôt diffusers. Niveaux de bruit des 4 étapes : 999, 900, 750, 500 au lieu de 999, 937, 833, 625. Moins de travail à bruit fort, là où le mouvement se décide. Effet sur les vidéos : **pas encore mesuré**.
3. **Les 104 vidéos finies d'« Animation & Voix » sont toutes en version rapide.** Le commentaire du code dit déjà que ce LoRA fige le mouvement ; « Fort » n'a pas servi.
4. **Pièces d'échecs qui se dédoublent.** Wan n'a pas de règles de jeu, et la surface remise peut effacer à moitié une pièce claire sur une case claire. Position exacte : animation par programme par-dessus la vidéo.

## Modèles demandés

| Modèle | Licence des poids | Taille | Décision |
|---|---|---|---|
| VACE-Fun A14B | Apache 2.0 | **déjà installé** | Accepte pose, profondeur, contours et **trajectoires** (fiche officielle) : première voie à essayer |
| Animate 14B | Apache 2.0 | **déjà installé** | Gestes humains, déjà dans Action & Combat |
| Fun A14B Control | Apache 2.0 | 57 Go, ou 29 Go en fp8 | Seulement si VACE ne suffit pas |
| Fun Control Camera | Apache 2.0 | 59 Go, ou 31 Go en fp8 | Après les trajectoires |
| SAM 2.1 small | Apache 2.0 | 0,18 Go | Utile pour choisir un sujet à la souris |
| Depth Anything V2 Small | Apache 2.0 | 0,1 Go | Utile pour les passages devant et derrière |
| Depth Anything V2 Large | **CC BY-NC** | 1,3 Go | Écarté : usage commercial interdit |
| CoTracker 3 | **CC BY-NC** | 0,1 Go | Écarté ; flux optique d'OpenCV à la place |
| RAFT, ViTPose, VBench | BSD, Apache 2.0, Apache 2.0 | | Possibles ; DWPose fait déjà la pose humaine |
| ATI | Apache 2.0 | | Poids pour Wan 2.1 : idées seulement |

Place libre sur le disque C: le 28/12/2026 : 34 Go. Les deux modèles Fun ne tiennent pas ensemble.

## Lip Sync

`tests/verrou-lipsync.test.ts` garde l'empreinte des trois moteurs, de leurs images Docker et de la demande faite à LatentSync. Le moindre changement arrête `npm run test:lipsync`.

## Contrôle qualité automatique : premier essai raté

Deux mesures du « visage resté collé » ont été essayées au processeur sur des clips réels du studio (20 clips, puis 12). Elles ne séparent pas les deux clips au visage coupé (0,025 et 0,027) de clips au visage sain (jusqu'à 0,027). Rien n'a été ajouté au studio : un contrôle qui se trompe ferait refaire de bonnes vidéos. Quatre clips sains regardés à l'œil, sans écran derrière la personne, ont un visage entier : cela va dans le sens de la cause 1.

## Suite, dans l'ordre

1. **Base de Wan** : décalage 3 contre 5, mêmes photos, mêmes graines, un seul réglage changé. Six scènes : femme à lunettes qui tourne la tête, gestes de présentation, marche, oiseau, voiture, fleurs au vent. Durée mesurée sur ce PC : 2,3 à 14,5 min par clip de 5 s en 720p, 6,4 en moyenne.
2. Si le résultat est validé à l'œil par la personne : réglage par défaut, retour possible à 3.
3. **Trajectoires avec VACE**, déjà installé : un objet déplacé, une voiture, un oiseau. Puis le pinceau de mouvement dans le menu, seulement si le modèle suit vraiment le tracé.
4. Choix d'un sujet (SAM 2.1 small), devant et derrière (Depth Anything V2 Small) : téléchargements à faire accepter.
5. Caméra (Fun Control Camera) : seulement avec de la place sur le disque.
6. Contrôle qualité : nouvelle tentative avec les clips du point 1, bons et mauvais.

## Essai du 29/12/2026 : décalage 5 contre 3, un seul clip

Même photo (femme devant un écran d'échecs), même graine, même consigne, 720p, 4 étapes. Amplitude de la tête 0,08 contre 0,08 et des mains 0,27 / 0,17 contre 0,28 / 0,18 (en largeurs de visage) : aucune différence utile. Les pièces d'échecs sont fausses dans les deux. Le décalage reste à 3 ; un seul clip ne dit rien des autres scènes. Le visage n'est plus coupé (cause 1 corrigée). Lettres en double près de la personne, vues sur ce clip : corrigées dans `devant.py` et `fidele.py`.

## Fond fixe (29/12/2026)

Menu « Animation & Voix », choix « Arrière-plan : fixe, identique à la photo ». Code : `worker/fond.py`, appelé par `deposer_video` ; sans ce choix, rien ne change.

Wan redessine toute l'image. Pour chaque image du clip : décor suivi par flux optique et ramené au cadrage de la photo, lumière d'ensemble recalée, personne détourée (DWPose et GrabCut, déjà installés), puis tout ce qui n'est ni la personne, ni ce qu'elle tient, ni la place quittée redevient le pixel de la photo. Une image finale avec un autre décor : chaque décor reste exact, le changement se fait d'un coup. Aucun modèle ajouté, calcul au processeur, 15 à 70 s par clip de 5 s selon la taille et la charge.

Écart moyen avec la photo, loin de la personne (0 à 255), avant et après, sur des clips du studio :

| Clip | Avant | Après |
|---|---|---|
| Présentatrice devant un écran plein de texte | 9,62 | 0,11 |
| Homme debout | 7,09 | 0,00 |
| Homme qui parle | 5,16 | 0,00 |
| Mains jointes puis ouvertes | 19,76 | 0,00 |
| Boîte prise, montrée, reposée | 2,87 | 0,00 |
| Femme dans un parc (feuillage) | 48,1 | 2,58 |

Refus dits à la personne : aucune personne trouvée, caméra trop déplacée (femme qui avance vers la caméra), décor de départ différent de la photo. Limites : une seule famille de sujets, les personnes (véhicules, animaux : il faut un modèle de segmentation, SAM 2.1 small, 0,18 Go, Apache 2.0) ; petites lettres collées à l'épaule encore imparfaites ; un écran dont le contenu doit bouger se fige.
