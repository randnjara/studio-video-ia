# API du studio (`/api/v1`)

Pour les programmes du propriétaire du studio. Clés : page « Accès API ». En-tête de chaque requête : `Authorization: Bearer <clé>`.

| Requête | Effet |
|---|---|
| `POST /fichiers` | Corps = le fichier tel quel (JPG, PNG, WEBP, MP3, WAV, M4A). Réponse `{id, genre, taille}` |
| `POST /videos` | Demande une vidéo (JSON ci-dessous). Réponse `202 {id, statut}` |
| `GET /videos` | Les 100 dernières demandes de cette clé |
| `GET /videos/{id}` | `statut` : `attente` (avec `devant`), `en_cours` (avec `etape`, `progression`), `terminee`, `echec` (avec `erreur`), `annulee` |
| `GET /videos/{id}/fichier` | Le MP4 |
| `POST /videos/{id}/annuler` | Arrête la demande |

Champs de `POST /videos` :

- `type` : `image-video` (Wan 2.2) ou `lipsync` (LongCat) ;
- `image` : numéro d'une image déposée ; `audio` : numéro d'une voix déposée (lipsync) ;
- `texte` : ce qui se passe (obligatoire pour `image-video`), en malgache, français ou anglais ;
- `duree` : 1 à 5,5 s (`image-video` ; un lipsync dure autant que la voix) ;
- `format` : `16:9`, `9:16`, `1:1` ; `qualite` : `haute` (netteté SeedVR2) ou `rapide` (sans netteté) ; toujours 1080p, 30 images/s ; `graine` : nombre entier.

Les demandes passent après celles du studio, une à la fois. Rien n'est effacé tout seul (`api-fichiers`, à côté de `travaux.sqlite`).
