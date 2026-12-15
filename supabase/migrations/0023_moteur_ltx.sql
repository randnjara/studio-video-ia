-- Moteur « ltx-720 » : LTX-2.3 (Lightricks) sur le PC du studio, ajouté à côté de Wan pour l'action avec son.
alter table public.takes drop constraint if exists takes_moteur_check;
alter table public.takes add constraint takes_moteur_check
  check (moteur = any (array['qualite', 'eco-480', 'eco-720', 'fidele-480', 'lipsync', 'ltx-720']));
