-- Inscription libre par e-mail (page « Créer un compte ») : un nouveau compte est inactif tant que le responsable
-- ne l'a pas activé (page Équipe). Le premier compte de la base reste responsable et actif.
-- Les comptes créés depuis la page Équipe (mot de passe ou invitation) sont activés par l'application.

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  personal_ws uuid;
  team_ws uuid;
  first_user boolean;
  base_nom text;
  nom text;
  n int := 1;
begin
  select not exists (select 1 from profiles) into first_user;

  base_nom := coalesce(
    nullif(regexp_replace(lower(coalesce(new.raw_user_meta_data ->> 'username', '')), '[^a-z0-9._-]', '', 'g'), ''),
    nullif(regexp_replace(lower(split_part(coalesce(new.email, ''), '@', 1)), '[^a-z0-9._-]', '', 'g'), ''),
    'membre'
  );
  base_nom := left(base_nom, 26);
  base_nom := base_nom || repeat('0', greatest(0, 3 - length(base_nom)));
  nom := base_nom;
  while exists (select 1 from profiles where username = nom) loop
    n := n + 1;
    nom := base_nom || n;
  end loop;

  insert into profiles (id, display_name, role, username, telephone, active)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)),
    case when first_user then 'responsable'::user_role else 'membre'::user_role end,
    nom,
    coalesce(new.raw_user_meta_data ->> 'telephone', ''),
    -- Inscription libre par e-mail : compte en attente jusqu'à la validation du responsable (page Équipe).
    -- Les comptes créés par le responsable sont activés juste après par l'application.
    first_user
  );

  insert into workspaces (name, kind, owner_id)
  values ('Mon espace', 'personnel', new.id)
  returning id into personal_ws;
  insert into workspace_members (workspace_id, user_id) values (personal_ws, new.id);

  select id into team_ws from workspaces where kind = 'equipe';
  if team_ws is null then
    insert into workspaces (name, kind, owner_id) values ('Équipe', 'equipe', new.id)
    returning id into team_ws;
  end if;
  insert into workspace_members (workspace_id, user_id) values (team_ws, new.id);

  return new;
end;
$function$;
