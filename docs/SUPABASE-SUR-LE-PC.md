# Supabase hébergé sur le PC

Depuis décembre 2026, la base, les comptes et les fichiers du studio ne sont plus sur supabase.com mais sur le PC
(Supabase auto-hébergé, Docker).

- Dossier : `C:\Users\ADMIN\serveur-supabase\projet` (fichiers officiels `supabase/supabase/docker`).
  Les secrets (`.env`) restent dans ce dossier, jamais dans le dépôt.
- Adresse publique : `https://supabase.ampandrana-ai.app`, via le tunnel Cloudflare `ia-lmstudio`
  (`~/.cloudflared/config.yml` → `http://127.0.0.1:8100`).
- Ports ouverts uniquement sur le PC (`docker-compose.override.yml`) : 8100 (API), 5432/6543 (Postgres via le pooler).
- Données dans les volumes Docker `supabase_supabase-db-data` et `supabase_supabase-storage-data`.
- Tableau de bord Supabase : http://127.0.0.1:8100 sur le PC (identifiants `DASHBOARD_*` du `.env`).
- Le site lit `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` (`.env.production`) et le secret
  Cloudflare `SUPABASE_SERVICE_ROLE_KEY` (clé `SERVICE_ROLE_KEY` du `.env` du PC).
- Sauvegarde : `C:\Users\ADMIN\serveur-supabase\sauvegarde.ps1`, tâche planifiée « Sauvegarde Supabase Studio » chaque
  jour à 03:30. Base (`base-AAAA-MM-JJ.sql.gz`, pg_dumpall) et fichiers (`fichiers-AAAA-MM-JJ.tar.gz`) dans
  `C:\Users\ADMIN\serveur-supabase\sauvegardes` (7 gardées), puis copiés sur Google Drive par rclone
  (`outils\rclone.exe`, `rclone.conf`, dossier « Sauvegardes Studio Video IA » : 30 bases, 2 archives de fichiers).
  Journal : `sauvegardes\sauvegarde.log`. rclone utilise l'identifiant Google partagé, appelé à disparaître : en cas
  d'échec, créer son propre client_id (https://rclone.org/drive/#making-your-own-client-id).
- E-mails (invitation, lien de connexion, mot de passe oublié) : envoyés par Gmail (smtp.gmail.com:587, mot de passe
  d'application dans `SMTP_*` du `.env` du PC). Starlink bloque le port 25 : pas d'envoi direct depuis le PC.
  Limite Gmail : environ 500 e-mails par jour.
- Si le PC ou sa connexion Internet est coupé, le site ne peut plus se connecter à la base.

Les nouvelles migrations (`supabase/migrations/00xx_...sql`) s'appliquent dans le tableau de bord du PC (SQL Editor),
ou : `docker exec -i supabase-db psql -U postgres -d postgres < fichier.sql`.

## Restaurer après une panne du PC

1. Sur le nouveau PC : Docker Desktop, puis le dossier `serveur-supabase\projet` (fichiers officiels
   `supabase/supabase/docker` + notre `.env` et `docker-compose.override.yml`). Sans l'ancien `.env`, générer de
   nouvelles clés (`sh utils/generate-keys.sh --update-env`) puis mettre à jour `.env.production` et le secret Cloudflare.
2. Télécharger depuis Google Drive (« Sauvegardes Studio Video IA ») la dernière `base-….sql.gz` et `fichiers-….tar.gz`.
3. `docker compose up -d db`, puis : `gunzip -c base-….sql.gz | docker exec -i supabase-db psql -U supabase_admin -d postgres`
4. Fichiers : `docker run --rm -v supabase_supabase-storage-data:/data -v <dossier>:/s alpine tar xzf /s/fichiers-….tar.gz -C /data`
5. `docker compose up -d`, et la règle du tunnel `supabase.ampandrana-ai.app` → `http://127.0.0.1:8100`.
