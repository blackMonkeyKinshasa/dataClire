-- Datasets, versions, transformations, règles, rapports, tâches, exports (ADR 0004, 0005, 0007).
--
-- Rappels :
--   - aucune donnée tabulaire en base : fichiers et Parquet dans le bucket « datasets »,
--     PostgreSQL ne garde que métadonnées, schéma, résumés et pointeurs ;
--   - version = parent + opérations ; RAW immuable (empreinte SHA-256) ; VALIDATED figée ;
--   - retour arrière = déplacer datasets.current_version_id, jamais de suppression ;
--   - matrice des droits (docs/DATABASE.md) : lire = viewer, lancer analyses et exports =
--     analyst, importer / transformer / figer = researcher, supprimer = admin.
--   - les workers (service_role, ADR 0002) écrivent résultats, statuts et consommation.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

create type public.data_source as enum ('upload', 'collect', 'kobo', 'odk', 'api');
create type public.sensitivity as enum ('public', 'internal', 'confidential', 'restricted');
create type public.version_stage as enum ('raw', 'working', 'validated');
create type public.transformation_status as enum ('proposed', 'approved', 'rejected', 'applied', 'reverted');
create type public.actor_kind as enum ('user', 'agent');
create type public.job_kind as enum ('ingest', 'profile', 'execute', 'validate', 'export', 'sync', 'ai');
create type public.job_status as enum ('queued', 'running', 'succeeded', 'failed', 'cancelled');
create type public.export_format as enum ('csv', 'xlsx', 'parquet', 'sav', 'dta', 'json');

-- ---------------------------------------------------------------------------
-- Datasets et versions
-- ---------------------------------------------------------------------------

create table public.datasets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  source public.data_source not null default 'upload',
  sensitivity public.sensitivity not null default 'confidential',
  -- Enquête d'origine (source = 'collect').
  survey_id uuid references public.surveys (id) on delete set null,
  current_version_id uuid,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (org_id, id),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade
);
create index datasets_project_idx on public.datasets (org_id, project_id, updated_at desc);
create index datasets_survey_idx on public.datasets (survey_id) where survey_id is not null;

create table public.dataset_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  dataset_id uuid not null,
  parent_id uuid references public.dataset_versions (id) on delete restrict,
  stage public.version_stage not null,
  number integer not null default 0,                 -- 1, 2, 3… par dataset (trigger)
  label text check (char_length(label) <= 200),
  storage_prefix text check (storage_prefix like 'org/%'), -- null = non matérialisée
  original_filename text check (char_length(original_filename) <= 255),
  content_sha256 text check (content_sha256 ~ '^[0-9a-f]{64}$'),
  row_count bigint check (row_count >= 0),
  column_count integer check (column_count >= 0),
  schema jsonb not null default '[]'::jsonb check (jsonb_typeof(schema) = 'array' and pg_column_size(schema) < 1048576),
  profile jsonb check (pg_column_size(profile) < 262144),
  dsl_version text not null,
  frozen_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (dataset_id, number),
  unique (org_id, id),
  foreign key (org_id, dataset_id) references public.datasets (org_id, id) on delete cascade,
  check (stage <> 'raw' or (parent_id is null and content_sha256 is not null)),
  check (stage = 'raw' or parent_id is not null),
  check (stage <> 'validated' or frozen_at is not null)
);
create index dataset_versions_dataset_idx on public.dataset_versions (dataset_id, number desc);
create index dataset_versions_parent_idx on public.dataset_versions (parent_id) where parent_id is not null;

alter table public.datasets
  add constraint datasets_current_version_fk foreign key (current_version_id)
  references public.dataset_versions (id) on delete set null deferrable initially deferred;

-- Dictionnaire des variables (type, rôle, plages, sentinelles, catégories).
create table public.codebooks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  dataset_id uuid not null,
  version_id uuid references public.dataset_versions (id) on delete cascade, -- null = dataset courant
  variables jsonb not null default '[]'::jsonb check (jsonb_typeof(variables) = 'array' and pg_column_size(variables) < 1048576),
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (org_id, dataset_id) references public.datasets (org_id, id) on delete cascade
);
create unique index codebooks_dataset_version_uidx on public.codebooks (dataset_id, coalesce(version_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- Opérations (langage versionné, ADR 0004) qui produisent une version à partir d'une autre.
create table public.transformations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  dataset_id uuid not null,
  base_version_id uuid not null references public.dataset_versions (id) on delete cascade,
  result_version_id uuid references public.dataset_versions (id) on delete set null,
  seq integer not null check (seq >= 1),
  operation jsonb not null check (jsonb_typeof(operation) = 'object' and pg_column_size(operation) < 262144),
  dsl_version text not null,
  affected_rows bigint check (affected_rows >= 0),
  status public.transformation_status not null default 'proposed',
  actor_kind public.actor_kind not null default 'user',
  performed_by uuid default auth.uid() references public.profiles (id) on delete set null,
  ai_session_id uuid,
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  rationale text check (char_length(rationale) <= 4000),
  idempotency_key text not null unique check (char_length(idempotency_key) between 8 and 200),
  created_at timestamptz not null default now(),
  unique (base_version_id, seq),
  foreign key (org_id, dataset_id) references public.datasets (org_id, id) on delete cascade,
  -- ADR 0008 : une proposition de l'IA n'est appliquée qu'après accord humain.
  check (actor_kind = 'user' or status in ('proposed', 'rejected') or approved_by is not null)
);
create index transformations_dataset_idx on public.transformations (dataset_id, created_at desc);

-- Règles de nettoyage réutilisables d'un projet (révision incrémentée à chaque changement).
create table public.cleaning_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  operation jsonb not null check (jsonb_typeof(operation) = 'object' and pg_column_size(operation) < 262144),
  dsl_version text not null,
  active boolean not null default true,
  revision integer not null default 1,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade
);
create index cleaning_rules_project_idx on public.cleaning_rules (org_id, project_id);

-- Rapport de contrôle d'une version (résumé en base, détail ligne à ligne en Parquet).
create table public.validation_reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  dataset_id uuid not null,
  version_id uuid not null references public.dataset_versions (id) on delete cascade,
  rules_revision integer,
  summary jsonb not null default '{}'::jsonb check (pg_column_size(summary) < 262144),
  storage_path text check (storage_path like 'org/%'),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (org_id, dataset_id) references public.datasets (org_id, id) on delete cascade
);
create index validation_reports_version_idx on public.validation_reports (version_id, created_at desc);

-- Tâches longues (file PostgreSQL, ADR 0005). Statut et résultat écrits par les workers.
create table public.processing_jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  dataset_id uuid references public.datasets (id) on delete cascade,
  kind public.job_kind not null,
  status public.job_status not null default 'queued',
  input jsonb not null default '{}'::jsonb check (pg_column_size(input) < 262144),
  result jsonb check (pg_column_size(result) < 262144),
  error text check (char_length(error) <= 4000),     -- sans secret ni donnée personnelle
  attempts integer not null default 0,
  idempotency_key text not null unique check (char_length(idempotency_key) between 8 and 200),
  requested_by uuid default auth.uid() references public.profiles (id) on delete set null,
  compute_seconds numeric(12, 3),
  queued_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  heartbeat_at timestamptz,
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade
);
create index processing_jobs_project_idx on public.processing_jobs (org_id, project_id, queued_at desc);
create index processing_jobs_pending_idx on public.processing_jobs (queued_at) where status in ('queued', 'running');

create table public.exports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  dataset_id uuid not null,
  version_id uuid not null references public.dataset_versions (id) on delete cascade,
  format public.export_format not null,
  storage_path text check (storage_path like 'org/%'),
  row_count bigint,
  job_id uuid references public.processing_jobs (id) on delete set null,
  requested_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  foreign key (org_id, dataset_id) references public.datasets (org_id, id) on delete cascade
);
create index exports_dataset_idx on public.exports (dataset_id, created_at desc);

-- Import incrémental des fiches d'une enquête dans un dataset (ADR 0010 §7).
create table public.survey_imports (
  org_id uuid not null,
  survey_id uuid not null references public.surveys (id) on delete cascade,
  dataset_id uuid not null,
  last_seq bigint not null default 0,
  imported_count bigint not null default 0,
  imported_by uuid default auth.uid() references public.profiles (id) on delete set null,
  imported_at timestamptz not null default now(),
  primary key (survey_id, dataset_id),
  foreign key (org_id, dataset_id) references public.datasets (org_id, id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Cohérence
-- ---------------------------------------------------------------------------

create trigger datasets_updated_at before update on public.datasets
  for each row execute function public.set_updated_at();
create trigger cleaning_rules_updated_at before update on public.cleaning_rules
  for each row execute function public.set_updated_at();

-- org_id / project_id recopiés depuis le parent : jamais ceux envoyés par le client.
create function public.copy_dataset_scope()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  ds record;
begin
  select d.org_id, d.project_id into ds from public.datasets d where d.id = new.dataset_id;
  if ds.org_id is null then
    raise exception 'Dataset introuvable' using errcode = '23503';
  end if;
  new.org_id := ds.org_id;
  if tg_table_name = 'dataset_versions' then
    new.project_id := ds.project_id;
  end if;
  return new;
end;
$$;

create trigger dataset_versions_scope before insert on public.dataset_versions
  for each row execute function public.copy_dataset_scope();
create trigger codebooks_scope before insert on public.codebooks
  for each row execute function public.copy_dataset_scope();
create trigger transformations_scope before insert on public.transformations
  for each row execute function public.copy_dataset_scope();
create trigger validation_reports_scope before insert on public.validation_reports
  for each row execute function public.copy_dataset_scope();
create trigger exports_scope before insert on public.exports
  for each row execute function public.copy_dataset_scope();

-- Numéro de version et parent du même dataset.
create function public.dataset_versions_number()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.datasets where id = new.dataset_id for update;
  if new.parent_id is not null and not exists (
    select 1 from public.dataset_versions where id = new.parent_id and dataset_id = new.dataset_id
  ) then
    raise exception 'Version parente d''un autre dataset' using errcode = '22023';
  end if;
  select coalesce(max(number), 0) + 1 into new.number from public.dataset_versions where dataset_id = new.dataset_id;
  return new;
end;
$$;

create trigger dataset_versions_number before insert on public.dataset_versions
  for each row execute function public.dataset_versions_number();

-- Immuabilité : l'identité d'une version ne change jamais ; une version figée ne change
-- plus que par sa (re)matérialisation ; RAW et VALIDATED ne sont jamais supprimées seules.
create function public.dataset_versions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if (old.stage = 'raw' or old.frozen_at is not null)
       and exists (select 1 from public.datasets where id = old.dataset_id) then
      raise exception 'Version RAW ou figée : suppression interdite' using errcode = '42501';
    end if;
    return old;
  end if;
  if (new.org_id, new.project_id, new.dataset_id, new.parent_id, new.number, new.content_sha256, new.dsl_version)
     is distinct from
     (old.org_id, old.project_id, old.dataset_id, old.parent_id, old.number, old.content_sha256, old.dsl_version) then
    raise exception 'Version : identité non modifiable (créer une nouvelle version)' using errcode = '42501';
  end if;
  -- Seul changement de stade permis : working → validated, en figeant (freeze_version).
  if new.stage is distinct from old.stage
     and not (old.stage = 'working' and new.stage = 'validated' and old.frozen_at is null and new.frozen_at is not null) then
    raise exception 'Version : changement de stade interdit' using errcode = '42501';
  end if;
  -- Figée, ou RAW déjà décrite (row_count connu) : le contenu ne bouge plus.
  if (old.frozen_at is not null or (old.stage = 'raw' and old.row_count is not null))
     and (new.frozen_at, new.schema, new.row_count, new.column_count)
         is distinct from (old.frozen_at, old.schema, old.row_count, old.column_count) then
    raise exception 'Version figée : contenu non modifiable' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger dataset_versions_guard before update or delete on public.dataset_versions
  for each row execute function public.dataset_versions_guard();

-- La version courante appartient au dataset.
create function public.datasets_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.current_version_id is not null and not exists (
    select 1 from public.dataset_versions where id = new.current_version_id and dataset_id = new.id
  ) then
    raise exception 'Version courante d''un autre dataset' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (new.org_id, new.project_id) is distinct from (old.org_id, old.project_id) then
    raise exception 'Un dataset ne change pas de projet' using errcode = '22023';
  end if;
  return new;
end;
$$;

create constraint trigger datasets_guard after insert or update on public.datasets
  deferrable initially deferred
  for each row execute function public.datasets_guard();

-- Transformations : version de base du même dataset ; revue humaine tracée.
create function public.transformations_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.dataset_versions where id = new.base_version_id and dataset_id = new.dataset_id) then
    raise exception 'Version de base d''un autre dataset' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    if (new.operation, new.base_version_id, new.seq, new.actor_kind, new.performed_by, new.dsl_version)
       is distinct from (old.operation, old.base_version_id, old.seq, old.actor_kind, old.performed_by, old.dsl_version) then
      raise exception 'Transformation : opération non modifiable (en proposer une autre)' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger transformations_guard before insert or update on public.transformations
  for each row execute function public.transformations_guard();

-- Révision d'une règle : +1 à chaque changement d'opération.
create function public.cleaning_rules_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.operation is distinct from old.operation or new.dsl_version is distinct from old.dsl_version then
    new.revision := old.revision + 1;
  else
    new.revision := old.revision;
  end if;
  return new;
end;
$$;

create trigger cleaning_rules_revision before update on public.cleaning_rules
  for each row execute function public.cleaning_rules_revision();

-- Import d'enquête : enquête et dataset du même projet.
create function public.survey_imports_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.surveys s join public.datasets d on d.project_id = s.project_id and d.org_id = s.org_id
    where s.id = new.survey_id and d.id = new.dataset_id and d.org_id = new.org_id
  ) then
    raise exception 'Import : enquête et dataset du même projet requis' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and new.last_seq < old.last_seq then
    raise exception 'Import : le curseur ne recule pas' using errcode = '22023';
  end if;
  new.imported_at := now();
  return new;
end;
$$;

create trigger survey_imports_guard before insert or update on public.survey_imports
  for each row execute function public.survey_imports_guard();

-- ---------------------------------------------------------------------------
-- Fonctions
-- ---------------------------------------------------------------------------

-- Droit sur un dataset : rôle minimal dans l'organisation ET accès au projet.
create function public.can_on_dataset(p_dataset uuid, p_min public.org_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.datasets d
    where d.id = p_dataset and public.has_org_role(d.org_id, p_min) and public.can_read_project(d.org_id, d.project_id)
  );
$$;

-- Fige une version (stage → validated). Irréversible.
create function public.freeze_version(p_version uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.dataset_versions;
begin
  select * into v from public.dataset_versions where id = p_version for update;
  if v.id is null or not public.can_on_dataset(v.dataset_id, 'researcher') then
    raise exception 'Version introuvable' using errcode = 'P0002';
  end if;
  if v.stage = 'raw' then
    raise exception 'Une version RAW ne se fige pas : elle est déjà immuable' using errcode = '22023';
  end if;
  if v.frozen_at is not null then
    return;
  end if;
  update public.dataset_versions set stage = 'validated', frozen_at = now() where id = v.id;
  perform public.log_audit(v.org_id, 'dataset.version_validated', 'dataset_version', v.id,
    jsonb_build_object('dataset_id', v.dataset_id, 'number', v.number));
end;
$$;

-- Revue humaine d'une transformation proposée (ADR 0008).
create function public.review_transformation(p_transformation uuid, p_approve boolean, p_rationale text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.transformations;
begin
  select * into t from public.transformations where id = p_transformation for update;
  if t.id is null or not public.can_on_dataset(t.dataset_id, 'researcher') then
    raise exception 'Transformation introuvable' using errcode = 'P0002';
  end if;
  if t.status <> 'proposed' then
    raise exception 'Transformation déjà traitée (%)', t.status using errcode = '22023';
  end if;
  update public.transformations
  set status = case when p_approve then 'approved'::public.transformation_status else 'rejected' end,
      approved_by = (select auth.uid()), approved_at = now(),
      rationale = coalesce(p_rationale, rationale)
  where id = t.id;
  perform public.log_audit(t.org_id,
    case when p_approve then 'transformation.approved' else 'transformation.rejected' end,
    'transformation', t.id, jsonb_build_object('actor_kind', t.actor_kind));
end;
$$;

-- Met une tâche en file. Ingestion, exécution, synchro et IA : researcher ; le reste : analyst.
create function public.enqueue_job(
  p_project uuid,
  p_kind public.job_kind,
  p_input jsonb,
  p_idempotency_key text,
  p_dataset uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  job uuid;
  min_role public.org_role := case when p_kind in ('ingest', 'execute', 'sync', 'ai') then 'researcher' else 'analyst' end;
begin
  select p.org_id into org from public.research_projects p where p.id = p_project;
  if org is null or not public.has_org_role(org, min_role) or not public.can_read_project(org, p_project) then
    raise exception 'Projet introuvable ou droits insuffisants' using errcode = '42501';
  end if;
  if p_dataset is not null and not exists (select 1 from public.datasets where id = p_dataset and project_id = p_project) then
    raise exception 'Dataset d''un autre projet' using errcode = '22023';
  end if;
  insert into public.processing_jobs (org_id, project_id, dataset_id, kind, input, idempotency_key, requested_by)
  values (org, p_project, p_dataset, p_kind, coalesce(p_input, '{}'::jsonb), p_idempotency_key, (select auth.uid()))
  on conflict (idempotency_key) do nothing
  returning id into job;
  if job is null then
    -- Même clé : la tâche existe déjà (renvoi après coupure) ; seulement si elle est à nous.
    select id into job from public.processing_jobs
    where idempotency_key = p_idempotency_key and requested_by = (select auth.uid()) and project_id = p_project;
    if job is null then
      raise exception 'Clé d''idempotence déjà utilisée' using errcode = '23505';
    end if;
  end if;
  return job;
end;
$$;

-- Annule une tâche encore en file.
create function public.cancel_job(p_job uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  j public.processing_jobs;
begin
  select * into j from public.processing_jobs where id = p_job for update;
  if j.id is null or not public.can_read_project(j.org_id, j.project_id)
     or not (j.requested_by = (select auth.uid()) or public.has_org_role(j.org_id, 'admin')) then
    raise exception 'Tâche introuvable' using errcode = 'P0002';
  end if;
  update public.processing_jobs set status = 'cancelled', finished_at = now()
  where id = j.id and status = 'queued';
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.datasets enable row level security;
alter table public.dataset_versions enable row level security;
alter table public.codebooks enable row level security;
alter table public.transformations enable row level security;
alter table public.cleaning_rules enable row level security;
alter table public.validation_reports enable row level security;
alter table public.processing_jobs enable row level security;
alter table public.exports enable row level security;
alter table public.survey_imports enable row level security;

create policy datasets_select on public.datasets for select to authenticated
  using (public.can_read_project(org_id, project_id));
create policy datasets_insert on public.datasets for insert to authenticated
  with check (public.has_org_role(org_id, 'researcher') and public.can_read_project(org_id, project_id)
              and created_by = (select auth.uid()));
create policy datasets_update on public.datasets for update to authenticated
  using (public.has_org_role(org_id, 'researcher') and public.can_read_project(org_id, project_id))
  with check (public.has_org_role(org_id, 'researcher'));
create policy datasets_delete on public.datasets for delete to authenticated
  using (public.has_org_role(org_id, 'admin') and public.can_read_project(org_id, project_id));

create policy dataset_versions_select on public.dataset_versions for select to authenticated
  using (public.can_read_project(org_id, project_id));
create policy dataset_versions_insert on public.dataset_versions for insert to authenticated
  with check (public.can_on_dataset(dataset_id, 'researcher') and created_by = (select auth.uid()) and frozen_at is null
              and stage <> 'validated');
create policy dataset_versions_update on public.dataset_versions for update to authenticated
  using (public.can_on_dataset(dataset_id, 'researcher')) with check (public.can_on_dataset(dataset_id, 'researcher'));
create policy dataset_versions_delete on public.dataset_versions for delete to authenticated
  using (public.can_on_dataset(dataset_id, 'admin'));

create policy codebooks_select on public.codebooks for select to authenticated
  using (public.can_on_dataset(dataset_id, 'viewer'));
create policy codebooks_write on public.codebooks for all to authenticated
  using (public.can_on_dataset(dataset_id, 'researcher')) with check (public.can_on_dataset(dataset_id, 'researcher'));

create policy transformations_select on public.transformations for select to authenticated
  using (public.can_on_dataset(dataset_id, 'viewer'));
-- Un humain écrit ses propres opérations ; les propositions de l'IA viennent du serveur.
create policy transformations_insert on public.transformations for insert to authenticated
  with check (public.can_on_dataset(dataset_id, 'researcher') and actor_kind = 'user'
              and performed_by = (select auth.uid()) and status in ('proposed', 'applied'));
create policy transformations_update on public.transformations for update to authenticated
  using (public.can_on_dataset(dataset_id, 'researcher') and actor_kind = 'user')
  with check (public.can_on_dataset(dataset_id, 'researcher'));

create policy cleaning_rules_select on public.cleaning_rules for select to authenticated
  using (public.can_read_project(org_id, project_id));
create policy cleaning_rules_write on public.cleaning_rules for all to authenticated
  using (public.has_org_role(org_id, 'researcher') and public.can_read_project(org_id, project_id))
  with check (public.has_org_role(org_id, 'researcher') and public.can_read_project(org_id, project_id));

create policy validation_reports_select on public.validation_reports for select to authenticated
  using (public.can_on_dataset(dataset_id, 'viewer'));
create policy validation_reports_insert on public.validation_reports for insert to authenticated
  with check (public.can_on_dataset(dataset_id, 'analyst') and created_by = (select auth.uid()));

create policy processing_jobs_select on public.processing_jobs for select to authenticated
  using (public.can_read_project(org_id, project_id));

create policy exports_select on public.exports for select to authenticated
  using (public.can_on_dataset(dataset_id, 'analyst'));
create policy exports_insert on public.exports for insert to authenticated
  with check (public.can_on_dataset(dataset_id, 'analyst') and requested_by = (select auth.uid()));

create policy survey_imports_select on public.survey_imports for select to authenticated
  using (public.can_on_dataset(dataset_id, 'viewer'));
create policy survey_imports_write on public.survey_imports for all to authenticated
  using (public.can_on_dataset(dataset_id, 'researcher')) with check (public.can_on_dataset(dataset_id, 'researcher'));

-- ---------------------------------------------------------------------------
-- Privilèges
-- ---------------------------------------------------------------------------

revoke all on
  public.datasets, public.dataset_versions, public.codebooks, public.transformations, public.cleaning_rules,
  public.validation_reports, public.processing_jobs, public.exports, public.survey_imports
  from anon, authenticated;

grant select on
  public.datasets, public.dataset_versions, public.codebooks, public.transformations, public.cleaning_rules,
  public.validation_reports, public.processing_jobs, public.exports, public.survey_imports
  to authenticated;

grant insert (id, org_id, project_id, name, source, sensitivity, survey_id, created_by) on public.datasets to authenticated;
grant update (name, sensitivity, current_version_id, archived_at) on public.datasets to authenticated;
grant delete on public.datasets to authenticated;
grant insert (id, dataset_id, parent_id, stage, label, storage_prefix, original_filename, content_sha256,
  row_count, column_count, schema, profile, dsl_version, created_by) on public.dataset_versions to authenticated;
grant update (label, storage_prefix, row_count, column_count, schema, profile) on public.dataset_versions to authenticated;
grant delete on public.dataset_versions to authenticated;
grant insert (dataset_id, version_id, variables, updated_by) on public.codebooks to authenticated;
grant update (variables, updated_by, updated_at) on public.codebooks to authenticated;
grant delete on public.codebooks to authenticated;
grant insert (id, dataset_id, base_version_id, result_version_id, seq, operation, dsl_version, affected_rows, status,
  actor_kind, performed_by, rationale, idempotency_key) on public.transformations to authenticated;
grant update (result_version_id, affected_rows, status) on public.transformations to authenticated;
grant insert (org_id, project_id, name, operation, dsl_version, active, created_by) on public.cleaning_rules to authenticated;
grant update (name, operation, dsl_version, active) on public.cleaning_rules to authenticated;
grant delete on public.cleaning_rules to authenticated;
grant insert (dataset_id, version_id, rules_revision, summary, storage_path, created_by) on public.validation_reports to authenticated;
grant insert (dataset_id, version_id, format, storage_path, row_count, requested_by) on public.exports to authenticated;
grant insert (org_id, survey_id, dataset_id, last_seq, imported_count, imported_by) on public.survey_imports to authenticated;
grant update (last_seq, imported_count, imported_by) on public.survey_imports to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.can_on_dataset(uuid, public.org_role),
  public.freeze_version(uuid),
  public.review_transformation(uuid, boolean, text),
  public.enqueue_job(uuid, public.job_kind, jsonb, text, uuid),
  public.cancel_job(uuid)
  to authenticated;
revoke execute on function
  public.copy_dataset_scope(),
  public.dataset_versions_number(),
  public.dataset_versions_guard(),
  public.datasets_guard(),
  public.transformations_guard(),
  public.cleaning_rules_revision(),
  public.survey_imports_guard()
  from authenticated;
