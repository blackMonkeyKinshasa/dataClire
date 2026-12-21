-- Travail d'un projet cloud retrouvé sur un autre appareil (ADR 0028).
--
-- Jusqu'ici seule la version RAW partait dans le cloud (ADR 0012) : dictionnaire, règles,
-- corrections, variables dérivées, journal et rapport restaient sur l'appareil. Une ligne
-- par projet garde désormais cet état de travail (JSON, sans aucune ligne de données) et
-- le chemin du CSV RAW courant dans le bucket « datasets ».
--
--   - lecture : qui lit le projet (can_read_project) ; écriture : chercheur et plus ;
--   - `revision` augmente à chaque enregistrement : l'application n'écrase que la
--     révision qu'elle a lue (deux appareils ne s'écrasent pas sans le savoir) ;
--   - `saved_at` / `saved_by` posés par la base, jamais par le client.

create table public.project_workspaces (
  project_id uuid primary key,
  org_id uuid not null,
  revision integer not null default 1 check (revision >= 1),
  state jsonb not null check (jsonb_typeof(state) = 'object' and pg_column_size(state) < 8388608),
  raw_path text check (char_length(raw_path) <= 400),
  raw_sha256 text check (raw_sha256 ~ '^[0-9a-f]{64}$'),
  row_count bigint check (row_count >= 0),
  saved_at timestamptz not null default now(),
  saved_by uuid default auth.uid() references public.profiles (id) on delete set null,
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade,
  constraint project_workspaces_raw_pair check ((raw_path is null) = (raw_sha256 is null)),
  constraint project_workspaces_raw_in_project
    check (raw_path is null or raw_path like 'org/' || org_id::text || '/projects/' || project_id::text || '/%')
);
create index project_workspaces_org_idx on public.project_workspaces (org_id);
create index project_workspaces_saved_by_idx on public.project_workspaces (saved_by) where saved_by is not null;

create function public.project_workspaces_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.revision := 1;
  else
    if new.project_id <> old.project_id or new.org_id <> old.org_id then
      raise exception 'project_workspaces: projet immuable' using errcode = '22023';
    end if;
    new.revision := old.revision + 1;
  end if;
  new.saved_at := now();
  new.saved_by := (select auth.uid());
  return new;
end;
$$;

create trigger project_workspaces_stamp
  before insert or update on public.project_workspaces
  for each row execute function public.project_workspaces_stamp();

alter table public.project_workspaces enable row level security;

create policy project_workspaces_select on public.project_workspaces for select to authenticated
  using (public.can_read_project(org_id, project_id));
create policy project_workspaces_insert on public.project_workspaces for insert to authenticated
  with check (public.has_org_role(org_id, 'researcher') and public.can_read_project(org_id, project_id));
create policy project_workspaces_update on public.project_workspaces for update to authenticated
  using (public.has_org_role(org_id, 'researcher') and public.can_read_project(org_id, project_id))
  with check (public.has_org_role(org_id, 'researcher'));
create policy project_workspaces_delete on public.project_workspaces for delete to authenticated
  using (public.has_org_role(org_id, 'admin'));

revoke all on public.project_workspaces from anon;
grant select, insert, update, delete on public.project_workspaces to authenticated;
revoke execute on function public.project_workspaces_stamp() from public, anon, authenticated;
