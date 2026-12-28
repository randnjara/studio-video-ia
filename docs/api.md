# API du studio (`/api/v1`)

Pour les programmes du propriétaire du studio. Clés : page « Accès API ». En-tête de chaque requête : `Authorization: Bearer <clé>`.

Une demande est menée par le code même des menus du studio (`api-studio/`) : textes écrits par l'IA, choix du moteur, enchaînement des vidéos, voix, bruitages, contrôles, finition 1080p à 30 images/s. Une amélioration du studio vaut donc aussi pour l'API, sans rien y changer. Les vidéos apparaissent dans le studio comme si le propriétaire les avait demandées.

| Requête | Effet |
|---|---|
| `GET /options` | Tous les types, leurs champs et les valeurs acceptées, et les actions possibles : la référence complète |
| `GET /voix` | Les voix du studio |
| `POST /fichiers?nom=…` | Corps = le fichier tel quel : JPG, PNG, WEBP, MP3, WAV, M4A, OGG, MP4, MOV, WEBM ; 500 Mo au plus. Réponse `{id, genre, duree}` |
| `POST /videos` | Demande `{"type": …, champs}`. Réponse `202 {id, statut}`, ou `400` avec ce qu'il faut corriger |
| `GET /videos`, `GET /videos/{id}` | `statut` : `attente` (avec `devant`), `preparation`, `en_cours` (avec `etape`, `progression`), `a_valider`, `terminee`, `echec` (avec `erreur`), `annulee` ; et `plans`, `resultats` |
| `GET /videos/{id}/fichier` | La vidéo (ou la voix) finie |
| `GET /videos/{id}/resultats/{nom}` | Un des résultats : film, chaque plan, chaque image |
| `POST /videos/{id}/annuler` | Arrête la demande |
| `POST /videos/{id}/reessayer` | Refait seulement ce qui manque |
| `POST /videos/{id}/refaire` | `{"plan": 2, "texte": "…"}` : refait un plan, garde les autres, remonte la vidéo |
| `POST /videos/{id}/valider` | Donne l'accord quand `statut` est `a_valider` |
| `POST /videos/{id}/corriger`, `/remonter` | Zone d'image à corriger (`animation-voix`) ; montage seul (`combat`) |
| `DELETE /videos/{id}` | Met la vidéo à la corbeille du studio (elle peut y être restaurée) |

## Types

| `type` | Menu du studio | L'essentiel |
|---|---|---|
| `creation` | Création rapide, Film & Série, Publicité et les autres genres | `images`, `texte` ; `genre`, `lieux`, `produits`, `audio`, `video_gestes`, `suite`, `duree`, `videos` |
| `lipsync` | Lip-sync | `image`, `audio` ou `paroles` ; `gestes` |
| `animation-voix` | Animation & Voix | `image`, `video` ou `suite` ; `audio`, `texte`, `actions`, `images_cles`, `photo_entiere` (oui si absent : la photo n'est jamais coupée) |
| `combat` | Action & Combat Studio | `texte` ou `sequences` ; `image` ou `personnages` ; `intensite` |
| `clip-musical` | Clip musical | `audio`, `images` ; `texte`, `rythme`, `decors` |
| `interview` | Atelier interview | `personnes`, `audio` ou `sujet` ou `script` |
| `film-long` | Film long | `scenario`, `personnages`, `lieux`, `duree` |
| `montage` | Vidéos assemblées | `videos` (déposées ou faites par l'API), `musique` |
| `voix`, `changer-voix` | Studio d'enregistrement, Changeur de voix | `texte` ; `audio` avec `profil` ou `voix` |

Un champ absent prend le réglage habituel du studio. Dans une demande, un fichier est cité par son numéro. Un champ inconnu est refusé, jamais ignoré.

Restent au site : « Projet étape par étape » et le montage à la main.

## À savoir

- Une demande attend que le studio n'ait plus rien en cours ; elles partent une à la fois.
- Par l'adresse publique, Cloudflare refuse un envoi de plus de 100 Mo. Sur le PC du studio, utiliser `http://127.0.0.1:8000/api/v1`.
- Fichiers et demandes : `api-fichiers` et `api.sqlite`, à côté de `travaux.sqlite`. Rien n'y est effacé tout seul.
- Essai : `python passerelle/essais/test_api.py`.
