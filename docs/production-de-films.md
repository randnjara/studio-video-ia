# Film long

Ajouté au studio existant (choix de l'utilisateur, 19/12/2026) : « Film & Série » → « Film long ». La création habituelle
(« Vidéo courte ») ne change pas.

1. Le site (`src/app/(studio)/films`) enregistre le scénario, les photos des personnages et des lieux, les voix.
2. Le réalisateur du PC (`realisateur/`) lit le scénario par blocs numérotés avec l'IA locale (`src/lib/scenario.ts`) :
   scènes, lieux, personnes présentes, blessures et tenues suivies d'une scène à l'autre. Rien n'est généré avant l'accord.
3. « Générer le film complet » : une partie à la fois (12 vidéos au plus). Image de départ refaite depuis les photos
   d'origine, puis `creerSerie` (`src/lib/serie-rapide.ts`), le même chemin que la création rapide : toutes les
   améliorations du studio valent donc pour les films.
4. Chaque partie est un projet ordinaire : ses plans se refont dans Clips, Plans, Montage.
5. Les parties sont mises bout à bout sans perte. Au-delà de 450 Mo, le site reçoit une copie allégée ; l'original reste
   dans `serveur-ia-local\films\<film>\film-complet.mp4`.

Tables ajoutées : `films`, `film_parties` (migration 0024). Aucune table existante modifiée.

Lancer le réalisateur : `node --no-warnings realisateur/realisateur.mjs` (un seul à la fois, port 8011). Tout l'état est en
base : relancé après une coupure, il continue à la partie en cours. Une partie ratée est marquée « À revoir » et n'arrête
pas le film. Moins de 8 Go libres : le film se met en pause. Journal : `serveur-ia-local\realisateur.log`.

Temps mesurés (19/12/2026), finition comprise : 8 min par vidéo de 5 s, 13 min pour un combat, 12 min pour une parole.
60 minutes ≈ 720 vidéos, 4 à 7 jours de calcul.

Limites : un personnage sans photo peut changer de visage d'une scène à l'autre ; plus de trois personnes dans la même
image est moins sûr ; disque à libérer avant un long film (environ 25 Go pour 60 minutes).
