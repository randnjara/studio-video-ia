-- Film long : un scénario entier découpé en parties ; chaque partie est un projet ordinaire du studio.
-- Tables nouvelles seulement, aucune table existante n'est modifiée. Le projet du film porte son scénario
-- (projects.scenario_text) et ses photos de référence (film_refs).
create table public.films (
  project_id uuid primary key references public.projects (id) on delete cascade,
  etat text not null default 'analyse' check (etat in ('analyse', 'pret', 'en_cours', 'pause', 'assemblage', 'termine', 'erreur')),
  etape text not null default '',
  erreur text not null default '',
  reglages jsonb not null default '{}',
  fiches jsonb not null default '{}',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.film_parties (
  id uuid primary key default gen_random_uuid(),
  film_id uuid not null references public.films (project_id) on delete cascade,
  position int not null,
  titre text not null default '',
  lieu text not null default '',
  decor text not null default '',
  moment text not null default '',
  presents jsonb not null default '[]',
  texte text not null default '',
  clips int not null default 1 check (clips between 1 and 12),
  suite boolean not null default false,
  etat text not null default 'prevue' check (etat in ('prevue', 'ecriture', 'videos', 'faite', 'a_revoir')),
  erreur text not null default '',
  essais int not null default 0,
  image_path text,
  projet_id uuid references public.projects (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index on public.film_parties (film_id, position);
create index on public.film_parties (projet_id);

alter table public.films enable row level security;
alter table public.film_parties enable row level security;
create policy films_all on public.films for all
  using (public.can_access_project(project_id)) with check (public.can_access_project(project_id));
create policy film_parties_all on public.film_parties for all
  using (public.can_access_project(film_id)) with check (public.can_access_project(film_id));
