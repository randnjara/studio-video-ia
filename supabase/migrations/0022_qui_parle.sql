-- Plusieurs personnes sur la photo du plan (un homme et une femme qui dialoguent) : celle qui dit la réplique du plan.
-- Le lip-sync ne fait parler qu'elle ; vide : une seule personne à l'image (ou la plus grande).
alter table public.scenes add column if not exists qui_parle text;
alter table public.scenes drop constraint if exists scenes_qui_parle_check;
alter table public.scenes add constraint scenes_qui_parle_check check (qui_parle is null or qui_parle in ('gauche', 'droite'));
