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
- Sauvegarde : voir `C:\Users\ADMIN\serveur-supabase\sauvegarde.ps1` (tâche planifiée quotidienne).
- Limite : pas de serveur d'e-mail (SMTP) configuré : les e-mails d'invitation, de lien de connexion et de mot de passe
  oublié ne partent pas. La connexion par nom d'utilisateur et mot de passe fonctionne.
- Si le PC ou sa connexion Internet est coupé, le site ne peut plus se connecter à la base.

Les nouvelles migrations (`supabase/migrations/00xx_...sql`) s'appliquent dans le tableau de bord du PC (SQL Editor),
ou : `docker exec -i supabase-db psql -U postgres -d postgres < fichier.sql`.
