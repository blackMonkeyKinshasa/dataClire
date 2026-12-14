-- Connexions Kobo / ODK, assistant IA, consommation (ADR 0007, 0008 ; docs/DATABASE.md).
--
-- Écritures des workers et du serveur (synchros, messages IA, consommation) : service_role
-- uniquement. Les identifiants chiffrés ne sont jamais lisibles par le client.

create type public.source_platform as enum ('kobo', 'odk');
create type public.connection_status as enum ('active', 'error', 'disabled');
create type public.sync_status as enum ('running', 'succeeded', 'failed');
create type public.ai_session_status as enum ('active', 'closed', 'blocked');
create type public.ai_message_role as enum ('user', 'assistant', 'tool', 'system');
create type public.usage_kind as enum ('rows', 'storage_bytes', 'compute_seconds', 'ai_tokens', 'submissions');

-- ---------------------------------------------------------------------------
-- Connexions Kobo / ODK
-- ---------------------------------------------------------------------------

create table public.source_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  platform public.source_platform not null,
  label text not null check (char_length(btrim(label)) between 1 and 120),
  server_url text not null check (server_url ~ '^https://' and char_length(server_url) <= 500),
  -- Chiffré côté serveur (CREDENTIALS_ENCRYPTION_KEY) ; jamais lisible par le client.
  credentials_encrypted bytea,
  credentials_hint text check (char_length(credentials_hint) <= 40),
  status public.connection_status not null default 'active',
  last_checked_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id)
);
create index source_connections_org_idx on public.source_connections (org_id);

create table public.source_forms (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  connection_id uuid not null,
  project_id uuid not null,
  dataset_id uuid references public.datasets (id) on delete set null,
  source_form_id text not null check (char_length(source_form_id) <= 200),
  title text check (char_length(title) <= 300),
  cursor_pk bigint,
  cursor_at timestamptz,
  sensitive_fields text[] not null default '{}',
  auto_sync boolean not null default false,
  created_at timestamptz not null default now(),
  unique (connection_id, source_form_id),
  foreign key (org_id, connection_id) references public.source_connections (org_id, id) on delete cascade,
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade
);
create index source_forms_project_idx on public.source_forms (org_id, project_id);

create table public.sync_runs (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  source_form_id uuid not null references public.source_forms (id) on delete cascade,
  job_id uuid references public.processing_jobs (id) on delete set null,
  status public.sync_status not null default 'running',
  fetched integer not null default 0,
  inserted integer not null default 0,
  message text check (char_length(message) <= 2000),   -- sans secret
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index sync_runs_form_idx on public.sync_runs (source_form_id, started_at desc);

-- ---------------------------------------------------------------------------
-- Assistant IA (propose, n'exécute jamais : ADR 0008)
-- ---------------------------------------------------------------------------

create table public.ai_sessions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  dataset_id uuid references public.datasets (id) on delete set null,
  model text not null check (char_length(model) <= 100),
  prompt_version text not null check (char_length(prompt_version) <= 50),
  status public.ai_session_status not null default 'active',
  tokens_in bigint not null default 0,
  tokens_out bigint not null default 0,
  started_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (org_id, id),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade
);
create index ai_sessions_project_idx on public.ai_sessions (org_id, project_id, created_at desc);

create table public.ai_messages (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  session_id uuid not null,
  role public.ai_message_role not null,
  content text not null check (octet_length(content) <= 262144),
  tool_calls jsonb check (pg_column_size(tool_calls) < 262144),
  -- Empreinte des données envoyées au modèle (jamais les données elles-mêmes).
  input_digest text check (input_digest ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  foreign key (org_id, session_id) references public.ai_sessions (org_id, id) on delete cascade
);
create index ai_messages_session_idx on public.ai_messages (session_id, id);

alter table public.transformations
  add constraint transformations_ai_session_fk foreign key (ai_session_id)
  references public.ai_sessions (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Consommation (base des quotas ; à partitionner par mois quand le volume le demandera)
-- ---------------------------------------------------------------------------

create table public.usage_events (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid,
  job_id uuid references public.processing_jobs (id) on delete set null,
  kind public.usage_kind not null,
  quantity bigint not null check (quantity >= 0),
  at timestamptz not null default now()
);
create index usage_events_org_idx on public.usage_events (org_id, kind, at desc);

create trigger source_connections_updated_at before update on public.source_connections
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Fonctions
-- ---------------------------------------------------------------------------

-- Ouvre une session d'assistant, si la politique IA de l'organisation le permet et si
-- le dataset n'est pas « restricted » (jamais envoyé à un modèle).
create function public.start_ai_session(p_project uuid, p_model text, p_prompt_version text, p_dataset uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  policy public.ai_policy;
  session uuid;
begin
  select p.org_id, o.ai_policy into org, policy
  from public.research_projects p join public.organizations o on o.id = p.org_id
  where p.id = p_project;
  if org is null or not public.has_org_role(org, 'researcher') or not public.can_read_project(org, p_project) then
    raise exception 'Projet introuvable ou droits insuffisants' using errcode = '42501';
  end if;
  if policy = 'off' then
    raise exception 'Assistant IA désactivé pour cette organisation' using errcode = '42501';
  end if;
  if p_dataset is not null and not exists (
    select 1 from public.datasets where id = p_dataset and project_id = p_project and sensitivity <> 'restricted'
  ) then
    raise exception 'Dataset introuvable ou trop sensible pour l''assistant' using errcode = '42501';
  end if;
  insert into public.ai_sessions (org_id, project_id, dataset_id, model, prompt_version, started_by)
  values (org, p_project, p_dataset, p_model, p_prompt_version, (select auth.uid()))
  returning id into session;
  perform public.log_audit(org, 'ai.session_started', 'ai_session', session,
    jsonb_build_object('model', p_model, 'policy', policy));
  return session;
end;
$$;

-- Consommation du mois en cours (pour l'écran des quotas).
create function public.current_month_usage(p_org uuid)
returns table (kind public.usage_kind, quantity numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select u.kind, sum(u.quantity)
  from public.usage_events u
  where u.org_id = p_org and public.has_org_role(p_org, 'admin')
    and u.at >= date_trunc('month', now())
  group by u.kind;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.source_connections enable row level security;
alter table public.source_forms enable row level security;
alter table public.sync_runs enable row level security;
alter table public.ai_sessions enable row level security;
alter table public.ai_messages enable row level security;
alter table public.usage_events enable row level security;

-- Connexions : gérées par admin, visibles des researchers (sans identifiants).
create policy source_connections_select on public.source_connections for select to authenticated
  using (public.has_org_role(org_id, 'researcher'));
create policy source_connections_write on public.source_connections for all to authenticated
  using (public.has_org_role(org_id, 'admin')) with check (public.has_org_role(org_id, 'admin'));

create policy source_forms_select on public.source_forms for select to authenticated
  using (public.can_read_project(org_id, project_id));
create policy source_forms_write on public.source_forms for all to authenticated
  using (public.has_org_role(org_id, 'researcher') and public.can_read_project(org_id, project_id))
  with check (public.has_org_role(org_id, 'researcher') and public.can_read_project(org_id, project_id));

create policy sync_runs_select on public.sync_runs for select to authenticated
  using (exists (select 1 from public.source_forms f where f.id = sync_runs.source_form_id
                 and public.can_read_project(f.org_id, f.project_id)));

-- Sessions IA : visibles de celui qui l'a ouverte et des admins (contenu potentiellement sensible).
create policy ai_sessions_select on public.ai_sessions for select to authenticated
  using (public.can_read_project(org_id, project_id)
         and (started_by = (select auth.uid()) or public.has_org_role(org_id, 'admin')));
create policy ai_messages_select on public.ai_messages for select to authenticated
  using (exists (select 1 from public.ai_sessions s where s.id = ai_messages.session_id
                 and public.can_read_project(s.org_id, s.project_id)
                 and (s.started_by = (select auth.uid()) or public.has_org_role(s.org_id, 'admin'))));

create policy usage_events_select on public.usage_events for select to authenticated
  using (public.has_org_role(org_id, 'admin'));

-- ---------------------------------------------------------------------------
-- Privilèges
-- ---------------------------------------------------------------------------

revoke all on public.source_connections, public.source_forms, public.sync_runs,
  public.ai_sessions, public.ai_messages, public.usage_events from anon, authenticated;

grant select (id, org_id, platform, label, server_url, credentials_hint, status, last_checked_at,
  created_by, created_at, updated_at) on public.source_connections to authenticated;
grant insert (org_id, platform, label, server_url, credentials_encrypted, credentials_hint, created_by)
  on public.source_connections to authenticated;
grant update (label, server_url, credentials_encrypted, credentials_hint, status) on public.source_connections to authenticated;
grant delete on public.source_connections to authenticated;
grant select on public.source_forms, public.sync_runs, public.ai_sessions, public.ai_messages, public.usage_events
  to authenticated;
grant insert (org_id, connection_id, project_id, dataset_id, source_form_id, title, sensitive_fields, auto_sync)
  on public.source_forms to authenticated;
grant update (dataset_id, title, sensitive_fields, auto_sync) on public.source_forms to authenticated;
grant delete on public.source_forms to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.start_ai_session(uuid, text, text, uuid),
  public.current_month_usage(uuid)
  to authenticated;
