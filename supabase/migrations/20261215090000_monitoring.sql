-- Supervision (ADR 0011) : administration de la plateforme et tableau de bord des
-- propriétaires de compte.
--
-- Deux publics :
--   1. Équipe DataClira (platform_admins) : santé du service, erreurs, tâches, collecte,
--      croissance, organisations. Agrégats et métadonnées SEULEMENT : aucun accès aux
--      fiches, datasets ni contenus de recherche (pas de contournement de la RLS).
--      Rôles : superadmin < support < observer ; double authentification (aal2) exigée.
--   2. Propriétaires et administrateurs d'une organisation : consommation et quotas,
--      activité, membres, collecte terrain, tâches, erreurs et alertes de LEUR organisation.
--
-- Écritures techniques (événements, contrôles de santé) : service_role (serveur, workers,
-- Edge Functions planifiées). Toutes les fonctions ont search_path = ''.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

-- L'ordre de déclaration est l'ordre des privilèges.
create type public.platform_role as enum ('superadmin', 'support', 'observer');
create type public.event_level as enum ('debug', 'info', 'warn', 'error', 'critical');
create type public.event_source as enum ('web', 'api', 'worker', 'edge', 'db', 'collect', 'auth');
create type public.health_status as enum ('ok', 'degraded', 'down');
create type public.incident_severity as enum ('minor', 'major', 'critical');
create type public.incident_status as enum ('investigating', 'identified', 'monitoring', 'resolved');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- Limites de chaque offre (référence des quotas quand organizations.quota_* est null).
create table public.plan_limits (
  plan public.plan_id primary key,
  max_members integer,
  max_projects integer,
  rows bigint,
  storage_bytes bigint,
  compute_seconds_month bigint,
  ai_tokens_month bigint,
  submissions_month bigint
);
insert into public.plan_limits values
  ('free', 1, 3, 2000000, 1073741824, 3600, 0, 5000),
  ('pro', 1, null, 20000000, 21474836480, 72000, 2000000, 100000),
  ('team', 50, null, 200000000, 214748364800, 720000, 20000000, 1000000);

-- Équipe DataClira. Aucune écriture par l'API : le premier superadmin est ajouté en SQL
-- (service_role), les suivants par platform_set_admin().
create table public.platform_admins (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  role public.platform_role not null,
  granted_by uuid references public.profiles (id) on delete set null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz
);

-- Journal des actions de l'équipe DataClira (ajout seul).
create table public.platform_audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  target_org_id uuid,
  payload jsonb not null default '{}'::jsonb check (pg_column_size(payload) < 65536),
  at timestamptz not null default now()
);
create index platform_audit_logs_at_idx on public.platform_audit_logs (at desc);

-- Événements techniques : erreurs, avertissements, faits marquants. JAMAIS de donnée
-- personnelle ni de contenu de recherche dans message / context (règle des émetteurs).
create table public.app_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  level public.event_level not null,
  source public.event_source not null,
  code text not null check (code ~ '^[a-z0-9_.:-]{1,80}$'),
  message text not null check (char_length(message) <= 2000),
  org_id uuid,
  user_id uuid,
  request_id text check (char_length(request_id) <= 100),
  release text check (char_length(release) <= 60),
  context jsonb not null default '{}'::jsonb check (pg_column_size(context) < 16384)
);
create index app_events_at_idx on public.app_events (at desc);
create index app_events_level_idx on public.app_events (level, at desc) where level >= 'warn';
create index app_events_org_idx on public.app_events (org_id, at desc) where org_id is not null;
create index app_events_user_idx on public.app_events (user_id, at desc) where user_id is not null;

-- Contrôles de santé (Edge Function planifiée, workers, sonde externe).
create table public.health_checks (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  component text not null check (component ~ '^[a-z0-9_-]{1,40}$'),
  status public.health_status not null,
  latency_ms integer check (latency_ms >= 0),
  details jsonb not null default '{}'::jsonb check (pg_column_size(details) < 16384)
);
create index health_checks_component_idx on public.health_checks (component, at desc);

-- Incidents (page d'état et bandeau dans l'application).
create table public.platform_incidents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  severity public.incident_severity not null,
  status public.incident_status not null default 'investigating',
  components text[] not null default '{}',
  public_message text check (char_length(public_message) <= 2000),
  internal_notes text check (char_length(internal_notes) <= 10000),
  started_at timestamptz not null default now(),
  resolved_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  check ((status = 'resolved') = (resolved_at is not null))
);
create index platform_incidents_open_idx on public.platform_incidents (started_at desc) where status <> 'resolved';

create trigger platform_incidents_updated_at before update on public.platform_incidents
  for each row execute function public.set_updated_at();

create trigger platform_audit_logs_no_update before update or delete on public.platform_audit_logs
  for each row execute function public.audit_logs_append_only();
create trigger platform_audit_logs_no_truncate before truncate on public.platform_audit_logs
  for each statement execute function public.audit_logs_append_only();

-- ---------------------------------------------------------------------------
-- Fonctions d'aide
-- ---------------------------------------------------------------------------

-- Membre actif de l'équipe DataClira avec un rôle au moins égal à p_min, connecté avec
-- double authentification (jeton aal2).
create function public.is_platform_admin(p_min public.platform_role default 'observer')
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
     and exists (
       select 1 from public.platform_admins a
       where a.user_id = (select auth.uid()) and a.revoked_at is null and a.role <= p_min
     );
$$;

create function public.assert_platform_admin(p_min public.platform_role default 'observer')
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin(p_min) then
    raise exception 'Réservé à l''équipe DataClira (double authentification requise)' using errcode = '42501';
  end if;
end;
$$;

create function public.assert_org_admin(p_org uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_org_role(p_org, 'admin') then
    raise exception 'Réservé aux propriétaires et administrateurs de l''organisation' using errcode = '42501';
  end if;
end;
$$;

-- Octets stockés par une organisation (métadonnées Storage).
create function public.org_storage_bytes(p_org uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
  from storage.objects o
  where o.bucket_id = 'datasets' and o.name like 'org/' || p_org::text || '/%';
$$;

-- Limites effectives d'une organisation : valeur propre, sinon celle de l'offre.
create function public.org_limits(p_org uuid)
returns table (rows bigint, storage_bytes bigint, compute_seconds_month bigint, ai_tokens_month bigint,
               submissions_month bigint, max_members integer, max_projects integer)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(o.quota_rows, l.rows), coalesce(o.quota_storage_bytes, l.storage_bytes),
         coalesce(o.quota_compute_seconds_month, l.compute_seconds_month),
         coalesce(o.quota_ai_tokens_month, l.ai_tokens_month), l.submissions_month, l.max_members, l.max_projects
  from public.organizations o join public.plan_limits l on l.plan = o.plan
  where o.id = p_org and public.has_org_role(p_org, 'viewer');
$$;

-- ---------------------------------------------------------------------------
-- Événements émis par le navigateur (erreurs de l'application)
-- ---------------------------------------------------------------------------

-- Erreur remontée par le navigateur d'un utilisateur connecté : 30 par heure au plus.
-- Le message ne doit contenir aucune donnée (le client n'envoie que code + texte d'erreur).
create function public.report_client_event(
  p_level public.event_level,
  p_code text,
  p_message text,
  p_org uuid default null,
  p_context jsonb default '{}'::jsonb,
  p_release text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null then
    raise exception 'Connexion requise' using errcode = '42501';
  end if;
  if p_level < 'warn' then
    return;                                   -- seulement warn, error, critical
  end if;
  if (select count(*) from public.app_events where user_id = caller and at > now() - interval '1 hour') >= 30 then
    return;                                   -- au-delà : ignoré sans erreur
  end if;
  insert into public.app_events (level, source, code, message, org_id, user_id, release, context)
  values (
    least(p_level, 'error'::public.event_level),        -- « critical » réservé au serveur
    'web', p_code, left(coalesce(p_message, ''), 2000),
    case when p_org is not null and public.has_org_role(p_org, 'viewer') then p_org end,
    caller, left(p_release, 60),
    case when pg_column_size(p_context) < 4096 then coalesce(p_context, '{}'::jsonb) else '{}'::jsonb end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Supervision de la plateforme (équipe DataClira)
-- ---------------------------------------------------------------------------

-- Indicateurs globaux.
create function public.platform_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_platform_admin('observer');
  return jsonb_build_object(
    'generated_at', now(),
    'users', jsonb_build_object(
      'total', (select count(*) from public.profiles where deleted_at is null),
      'new_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
      'active_7d', (select count(*) from auth.users where not coalesce(is_anonymous, false)
                    and last_sign_in_at > now() - interval '7 days'),
      'anonymous_sessions_7d', (select count(*) from auth.users where coalesce(is_anonymous, false)
                                and created_at > now() - interval '7 days')),
    'organizations', jsonb_build_object(
      'personal', (select count(*) from public.organizations where kind = 'personal'),
      'team', (select count(*) from public.organizations where kind = 'team'),
      'by_plan', (select coalesce(jsonb_object_agg(plan, n), '{}'::jsonb)
                  from (select plan, count(*) n from public.organizations group by plan) x)),
    'projects', (select count(*) from public.research_projects where archived_at is null),
    'datasets', (select count(*) from public.datasets where archived_at is null),
    'storage_bytes', (select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects),
    'collect', jsonb_build_object(
      'surveys_open', (select count(*) from public.surveys where status = 'open'),
      'public_links', (select count(*) from public.surveys where public_enabled),
      'field_agents_active_7d', (select count(*) from public.field_agents
                                 where revoked_at is null and last_seen_at > now() - interval '7 days'),
      'submissions_24h', (select count(*) from public.submissions where received_at > now() - interval '24 hours'),
      'submissions_7d', (select count(*) from public.submissions where received_at > now() - interval '7 days'),
      'access_failures_24h', (select count(*) from public.field_access_attempts
                              where not succeeded and at > now() - interval '24 hours')),
    'jobs', jsonb_build_object(
      'queued', (select count(*) from public.processing_jobs where status = 'queued'),
      'running', (select count(*) from public.processing_jobs where status = 'running'),
      'stalled', (select count(*) from public.processing_jobs
                  where status = 'running' and coalesce(heartbeat_at, started_at) < now() - interval '10 minutes'),
      'failed_24h', (select count(*) from public.processing_jobs
                     where status = 'failed' and finished_at > now() - interval '24 hours'),
      'oldest_queued_seconds', (select extract(epoch from now() - min(queued_at))::bigint
                                from public.processing_jobs where status = 'queued')),
    'errors', jsonb_build_object(
      'error_24h', (select count(*) from public.app_events where level = 'error' and at > now() - interval '24 hours'),
      'critical_24h', (select count(*) from public.app_events where level = 'critical' and at > now() - interval '24 hours')),
    'health', (select coalesce(jsonb_object_agg(component, jsonb_build_object('status', status, 'at', at, 'latency_ms', latency_ms)), '{}'::jsonb)
               from (select distinct on (component) component, status, at, latency_ms
                     from public.health_checks order by component, at desc) h),
    'open_incidents', (select count(*) from public.platform_incidents where status <> 'resolved')
  );
end;
$$;

-- Une ligne par organisation : taille, activité, consommation. Aucune donnée de recherche.
create function public.platform_org_stats(p_search text default null, p_limit integer default 50, p_offset integer default 0)
returns table (
  org_id uuid, name text, kind public.org_kind, plan public.plan_id, created_at timestamptz,
  members bigint, projects bigint, datasets bigint, surveys_open bigint, submissions_30d bigint,
  storage_bytes bigint, compute_seconds_month numeric, ai_tokens_month numeric,
  jobs_failed_7d bigint, errors_7d bigint, last_activity_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_platform_admin('observer');
  return query
  select o.id, o.name, o.kind, o.plan, o.created_at,
    (select count(*) from public.organization_members m where m.org_id = o.id),
    (select count(*) from public.research_projects p where p.org_id = o.id and p.archived_at is null),
    (select count(*) from public.datasets d where d.org_id = o.id and d.archived_at is null),
    (select count(*) from public.surveys s where s.org_id = o.id and s.status = 'open'),
    (select count(*) from public.submissions sb where sb.org_id = o.id and sb.received_at > now() - interval '30 days'),
    public.org_storage_bytes(o.id),
    (select coalesce(sum(u.quantity), 0) from public.usage_events u
      where u.org_id = o.id and u.kind = 'compute_seconds' and u.at >= date_trunc('month', now())),
    (select coalesce(sum(u.quantity), 0) from public.usage_events u
      where u.org_id = o.id and u.kind = 'ai_tokens' and u.at >= date_trunc('month', now())),
    (select count(*) from public.processing_jobs j
      where j.org_id = o.id and j.status = 'failed' and j.finished_at > now() - interval '7 days'),
    (select count(*) from public.app_events e
      where e.org_id = o.id and e.level >= 'error' and e.at > now() - interval '7 days'),
    greatest((select max(a.at) from public.audit_logs a where a.org_id = o.id),
             (select max(sb.received_at) from public.submissions sb where sb.org_id = o.id))
  from public.organizations o
  where p_search is null or o.name ilike '%' || p_search || '%' or o.slug ilike '%' || p_search || '%'
  order by o.created_at desc
  limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0);
end;
$$;

-- Tâches par type et statut sur une période (durées en secondes).
create function public.platform_job_stats(p_hours integer default 24)
returns table (kind public.job_kind, status public.job_status, jobs bigint, avg_seconds numeric, p95_seconds numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_platform_admin('observer');
  return query
  select j.kind, j.status, count(*),
    round(avg(extract(epoch from j.finished_at - j.started_at))::numeric, 1),
    round((percentile_cont(0.95) within group (order by extract(epoch from j.finished_at - j.started_at)))::numeric, 1)
  from public.processing_jobs j
  where j.queued_at > now() - make_interval(hours => least(greatest(p_hours, 1), 24 * 90))
  group by j.kind, j.status
  order by j.kind, j.status;
end;
$$;

-- Erreurs regroupées par source et code.
create function public.platform_error_summary(p_hours integer default 24, p_min_level public.event_level default 'warn')
returns table (source public.event_source, code text, level public.event_level, events bigint,
               organizations bigint, users bigint, first_at timestamptz, last_at timestamptz, sample_message text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_platform_admin('observer');
  return query
  select e.source, e.code, max(e.level), count(*), count(distinct e.org_id), count(distinct e.user_id),
         min(e.at), max(e.at), (array_agg(e.message order by e.at desc))[1]
  from public.app_events e
  where e.at > now() - make_interval(hours => least(greatest(p_hours, 1), 24 * 90)) and e.level >= p_min_level
  group by e.source, e.code
  order by count(*) desc
  limit 200;
end;
$$;

-- Série horaire : fiches reçues, tâches, erreurs, inscriptions.
create function public.platform_timeseries(p_hours integer default 48)
returns table (bucket timestamptz, submissions bigint, jobs bigint, jobs_failed bigint, errors bigint, signups bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  hours integer := least(greatest(p_hours, 1), 24 * 31);
begin
  perform public.assert_platform_admin('observer');
  return query
  select b,
    (select count(*) from public.submissions s where s.received_at >= b and s.received_at < b + interval '1 hour'),
    (select count(*) from public.processing_jobs j where j.queued_at >= b and j.queued_at < b + interval '1 hour'),
    (select count(*) from public.processing_jobs j where j.status = 'failed' and j.finished_at >= b and j.finished_at < b + interval '1 hour'),
    (select count(*) from public.app_events e where e.level >= 'error' and e.at >= b and e.at < b + interval '1 hour'),
    (select count(*) from public.profiles p where p.created_at >= b and p.created_at < b + interval '1 hour')
  from generate_series(date_trunc('hour', now()) - make_interval(hours => hours - 1), date_trunc('hour', now()), interval '1 hour') b
  order by b;
end;
$$;

-- Ajoute, change ou retire un membre de l'équipe DataClira (superadmin).
create function public.platform_set_admin(p_user uuid, p_role public.platform_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_platform_admin('superadmin');
  if p_role is null then
    if p_user = (select auth.uid()) then
      raise exception 'Un superadmin ne se retire pas lui-même' using errcode = '22023';
    end if;
    update public.platform_admins set revoked_at = now() where user_id = p_user and revoked_at is null;
  else
    insert into public.platform_admins (user_id, role, granted_by) values (p_user, p_role, (select auth.uid()))
    on conflict (user_id) do update set role = excluded.role, granted_by = excluded.granted_by,
      granted_at = now(), revoked_at = null;
  end if;
  insert into public.platform_audit_logs (actor_id, action, payload)
  values ((select auth.uid()), 'platform.admin_changed', jsonb_build_object('user_id', p_user, 'role', p_role));
end;
$$;

-- Crée ou met à jour un incident (support et plus).
create function public.platform_upsert_incident(
  p_id uuid,
  p_title text,
  p_severity public.incident_severity,
  p_status public.incident_status,
  p_components text[] default '{}',
  p_public_message text default null,
  p_internal_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  incident uuid;
begin
  perform public.assert_platform_admin('support');
  if p_id is null then
    insert into public.platform_incidents (title, severity, status, components, public_message, internal_notes,
                                           resolved_at, created_by)
    values (p_title, p_severity, p_status, coalesce(p_components, '{}'), p_public_message, p_internal_notes,
            case when p_status = 'resolved' then now() end, (select auth.uid()))
    returning id into incident;
  else
    update public.platform_incidents
    set title = p_title, severity = p_severity, status = p_status, components = coalesce(p_components, '{}'),
        public_message = p_public_message, internal_notes = p_internal_notes,
        resolved_at = case when p_status = 'resolved' then coalesce(resolved_at, now()) end
    where id = p_id
    returning id into incident;
    if incident is null then
      raise exception 'Incident introuvable' using errcode = 'P0002';
    end if;
  end if;
  insert into public.platform_audit_logs (actor_id, action, payload)
  values ((select auth.uid()), 'incident.updated', jsonb_build_object('incident_id', incident, 'status', p_status));
  return incident;
end;
$$;

-- Incidents en cours, pour le bandeau de l'application (tout utilisateur connecté).
create function public.active_incidents()
returns table (id uuid, title text, severity public.incident_severity, status public.incident_status,
               components text[], public_message text, started_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.title, i.severity, i.status, i.components, i.public_message, i.started_at
  from public.platform_incidents i
  where i.status <> 'resolved'
  order by i.started_at desc;
$$;

-- Purge des données techniques anciennes (tâche planifiée, service_role).
create function public.purge_monitoring(p_events_days integer default 90, p_health_days integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  events bigint;
  checks bigint;
  attempts bigint;
begin
  delete from public.app_events where at < now() - make_interval(days => greatest(p_events_days, 7));
  get diagnostics events = row_count;
  delete from public.health_checks where at < now() - make_interval(days => greatest(p_health_days, 7));
  get diagnostics checks = row_count;
  delete from public.field_access_attempts where at < now() - interval '30 days';
  get diagnostics attempts = row_count;
  return jsonb_build_object('app_events', events, 'health_checks', checks, 'field_access_attempts', attempts);
end;
$$;

-- ---------------------------------------------------------------------------
-- Tableau de bord du propriétaire (owner / admin de l'organisation)
-- ---------------------------------------------------------------------------

-- Vue d'ensemble : équipe, contenus, consommation face aux limites, collecte, tâches.
create function public.org_overview(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  lim record;
begin
  perform public.assert_org_admin(p_org);
  select * into lim from public.org_limits(p_org);
  return jsonb_build_object(
    'generated_at', now(),
    'organization', (select jsonb_build_object('name', name, 'kind', kind, 'plan', plan, 'ai_policy', ai_policy,
                                               'created_at', created_at)
                     from public.organizations where id = p_org),
    'team', jsonb_build_object(
      'by_role', (select coalesce(jsonb_object_agg(role, n), '{}'::jsonb)
                  from (select role, count(*) n from public.organization_members where org_id = p_org group by role) x),
      'members', (select count(*) from public.organization_members where org_id = p_org),
      'max_members', lim.max_members,
      'pending_invitations', (select count(*) from public.organization_invitations
                              where org_id = p_org and accepted_at is null and revoked_at is null and expires_at > now())),
    'content', jsonb_build_object(
      'projects', (select count(*) from public.research_projects where org_id = p_org and archived_at is null),
      'max_projects', lim.max_projects,
      'datasets', (select count(*) from public.datasets where org_id = p_org and archived_at is null),
      'versions', (select count(*) from public.dataset_versions where org_id = p_org),
      'rows', (select coalesce(sum(v.row_count), 0) from public.datasets d
               join public.dataset_versions v on v.id = d.current_version_id where d.org_id = p_org)),
    'usage', jsonb_build_object(
      'storage_bytes', jsonb_build_object('used', public.org_storage_bytes(p_org), 'limit', lim.storage_bytes),
      'compute_seconds_month', jsonb_build_object(
        'used', (select coalesce(sum(quantity), 0) from public.usage_events
                 where org_id = p_org and kind = 'compute_seconds' and at >= date_trunc('month', now())),
        'limit', lim.compute_seconds_month),
      'ai_tokens_month', jsonb_build_object(
        'used', (select coalesce(sum(quantity), 0) from public.usage_events
                 where org_id = p_org and kind = 'ai_tokens' and at >= date_trunc('month', now())),
        'limit', lim.ai_tokens_month),
      'submissions_month', jsonb_build_object(
        'used', (select count(*) from public.submissions where org_id = p_org and received_at >= date_trunc('month', now())),
        'limit', lim.submissions_month)),
    'collect', jsonb_build_object(
      'surveys_open', (select count(*) from public.surveys where org_id = p_org and status = 'open'),
      'public_links', (select count(*) from public.surveys where org_id = p_org and public_enabled),
      'field_agents', (select count(*) from public.field_agents where org_id = p_org and revoked_at is null),
      'field_agents_active_7d', (select count(*) from public.field_agents
                                 where org_id = p_org and revoked_at is null and last_seen_at > now() - interval '7 days'),
      'submissions_24h', (select count(*) from public.submissions where org_id = p_org and received_at > now() - interval '24 hours'),
      'submissions_7d', (select count(*) from public.submissions where org_id = p_org and received_at > now() - interval '7 days'),
      'submissions_review', (select count(*) from public.submissions where org_id = p_org and status = 'review'),
      'not_imported', (select count(*) from public.submissions s where s.org_id = p_org
                       and s.seq > coalesce((select max(i.last_seq) from public.survey_imports i where i.survey_id = s.survey_id), 0))),
    'jobs_30d', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
                 from (select status, count(*) n from public.processing_jobs
                       where org_id = p_org and queued_at > now() - interval '30 days' group by status) x),
    'errors_7d', (select count(*) from public.app_events where org_id = p_org and level >= 'error' and at > now() - interval '7 days'),
    'last_activity_at', (select max(at) from public.audit_logs where org_id = p_org)
  );
end;
$$;

-- Activité quotidienne : fiches, tâches, actions, personnes actives.
create function public.org_activity(p_org uuid, p_days integer default 30)
returns table (day date, submissions bigint, jobs bigint, jobs_failed bigint, actions bigint, active_members bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  days integer := least(greatest(p_days, 1), 366);
begin
  perform public.assert_org_admin(p_org);
  return query
  select d::date,
    (select count(*) from public.submissions s where s.org_id = p_org and s.received_at >= d and s.received_at < d + interval '1 day'),
    (select count(*) from public.processing_jobs j where j.org_id = p_org and j.queued_at >= d and j.queued_at < d + interval '1 day'),
    (select count(*) from public.processing_jobs j where j.org_id = p_org and j.status = 'failed'
       and j.finished_at >= d and j.finished_at < d + interval '1 day'),
    (select count(*) from public.audit_logs a where a.org_id = p_org and a.at >= d and a.at < d + interval '1 day'),
    (select count(distinct a.actor_id) from public.audit_logs a where a.org_id = p_org and a.at >= d and a.at < d + interval '1 day')
  from generate_series(date_trunc('day', now()) - make_interval(days => days - 1), date_trunc('day', now()), interval '1 day') d
  order by d;
end;
$$;

-- Membres : rôle, dernière connexion, dernière action.
create function public.org_member_activity(p_org uuid)
returns table (user_id uuid, full_name text, email text, role public.org_role, joined_at timestamptz,
               last_sign_in_at timestamptz, last_action_at timestamptz, actions_30d bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_org_admin(p_org);
  return query
  select m.user_id, p.full_name, p.email, m.role, m.created_at, u.last_sign_in_at,
    (select max(a.at) from public.audit_logs a where a.org_id = p_org and a.actor_id = m.user_id),
    (select count(*) from public.audit_logs a where a.org_id = p_org and a.actor_id = m.user_id and a.at > now() - interval '30 days')
  from public.organization_members m
  join public.profiles p on p.id = m.user_id
  left join auth.users u on u.id = m.user_id
  where m.org_id = p_org
  order by m.role, p.full_name;
end;
$$;

-- Équipe de terrain : dernière connexion, fiches envoyées, fiches à vérifier.
create function public.org_field_monitoring(p_org uuid, p_project uuid default null)
returns table (agent_id uuid, display_name text, role public.field_role, project_id uuid, project_name text,
               revoked boolean, assigned_surveys bigint, submissions_total bigint, submissions_7d bigint,
               submissions_review bigint, last_seen_at timestamptz, last_submission_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_org_admin(p_org);
  return query
  select a.id, a.display_name, a.role, a.project_id, rp.name, a.revoked_at is not null,
    (select count(*) from public.survey_assignments sa where sa.agent_id = a.id),
    (select count(*) from public.submissions s where s.agent_id = a.id),
    (select count(*) from public.submissions s where s.agent_id = a.id and s.received_at > now() - interval '7 days'),
    (select count(*) from public.submissions s where s.agent_id = a.id and s.status = 'review'),
    a.last_seen_at,
    (select max(s.received_at) from public.submissions s where s.agent_id = a.id)
  from public.field_agents a
  join public.research_projects rp on rp.id = a.project_id
  where a.org_id = p_org and (p_project is null or a.project_id = p_project)
    and public.can_read_project(a.org_id, a.project_id)
  order by rp.name, a.display_name;
end;
$$;

-- Erreurs récentes de l'organisation (sans contexte technique interne).
create function public.org_recent_errors(p_org uuid, p_days integer default 7)
returns table (at timestamptz, level public.event_level, source public.event_source, code text, message text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_org_admin(p_org);
  return query
  select e.at, e.level, e.source, e.code, e.message
  from public.app_events e
  where e.org_id = p_org and e.level >= 'warn' and e.at > now() - make_interval(days => least(greatest(p_days, 1), 90))
  order by e.at desc
  limit 200;
end;
$$;

-- Alertes calculées : quotas, tâches en échec, collecte silencieuse, liens publics pleins,
-- fiches non importées, invitations qui expirent, incidents en cours.
create function public.org_alerts(p_org uuid)
returns table (severity text, code text, message text, entity_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  lim record;
  used bigint;
begin
  perform public.assert_org_admin(p_org);
  select * into lim from public.org_limits(p_org);

  used := public.org_storage_bytes(p_org);
  if lim.storage_bytes is not null and used >= lim.storage_bytes * 0.8 then
    return query select case when used >= lim.storage_bytes then 'critical' else 'warning' end,
      'quota.storage', format('Stockage utilisé à %s %%', round(100.0 * used / lim.storage_bytes)), null::uuid;
  end if;
  select coalesce(sum(quantity), 0) into used from public.usage_events
  where org_id = p_org and kind = 'compute_seconds' and at >= date_trunc('month', now());
  if lim.compute_seconds_month is not null and lim.compute_seconds_month > 0 and used >= lim.compute_seconds_month * 0.8 then
    return query select case when used >= lim.compute_seconds_month then 'critical' else 'warning' end,
      'quota.compute', format('Calcul du mois utilisé à %s %%', round(100.0 * used / lim.compute_seconds_month)), null::uuid;
  end if;
  select count(*) into used from public.submissions where org_id = p_org and received_at >= date_trunc('month', now());
  if lim.submissions_month is not null and used >= lim.submissions_month * 0.8 then
    return query select case when used >= lim.submissions_month then 'critical' else 'warning' end,
      'quota.submissions', format('Fiches du mois : %s sur %s', used, lim.submissions_month), null::uuid;
  end if;

  return query
  select 'warning', 'jobs.failed', format('Tâche « %s » en échec', j.kind), j.id
  from public.processing_jobs j
  where j.org_id = p_org and j.status = 'failed' and j.finished_at > now() - interval '24 hours';

  return query
  select 'warning', 'collect.public_link_full',
    format('Lien public de « %s » : %s fiches sur %s', s.title, n.cnt, s.public_max_submissions), s.id
  from public.surveys s
  cross join lateral (select count(*) cnt from public.submissions sb where sb.survey_id = s.id and sb.source = 'public') n
  where s.org_id = p_org and s.public_enabled and n.cnt >= s.public_max_submissions * 0.9;

  return query
  select 'info', 'collect.agent_silent', format('%s n''a rien envoyé depuis 3 jours', a.display_name), a.id
  from public.field_agents a
  where a.org_id = p_org and a.revoked_at is null and a.role = 'enumerator'
    and exists (select 1 from public.survey_assignments sa join public.surveys s on s.id = sa.survey_id
                where sa.agent_id = a.id and s.status = 'open')
    and coalesce((select max(sb.received_at) from public.submissions sb where sb.agent_id = a.id), a.created_at)
        < now() - interval '3 days';

  return query
  select 'info', 'collect.not_imported', format('« %s » : %s fiches reçues pas encore importées', s.title, n.cnt), s.id
  from public.surveys s
  cross join lateral (
    select count(*) cnt from public.submissions sb
    where sb.survey_id = s.id
      and sb.seq > coalesce((select max(i.last_seq) from public.survey_imports i where i.survey_id = s.id), 0)
      and sb.received_at < now() - interval '7 days'
  ) n
  where s.org_id = p_org and n.cnt > 0;

  return query
  select 'info', 'team.invitation_expiring', format('Invitation de %s : expire bientôt', i.email), i.id
  from public.organization_invitations i
  where i.org_id = p_org and i.accepted_at is null and i.revoked_at is null
    and i.expires_at between now() and now() + interval '2 days';

  return query
  select case when i.severity = 'critical' then 'critical' else 'warning' end, 'platform.incident', i.title, i.id
  from public.platform_incidents i where i.status <> 'resolved';
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS et privilèges
-- ---------------------------------------------------------------------------

alter table public.plan_limits enable row level security;
alter table public.platform_admins enable row level security;
alter table public.platform_audit_logs enable row level security;
alter table public.app_events enable row level security;
alter table public.health_checks enable row level security;
alter table public.platform_incidents enable row level security;

create policy plan_limits_select on public.plan_limits for select to authenticated using (true);
create policy platform_admins_select on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()) or public.is_platform_admin('observer'));
create policy platform_audit_logs_select on public.platform_audit_logs for select to authenticated
  using (public.is_platform_admin('support'));
create policy app_events_select on public.app_events for select to authenticated
  using (public.is_platform_admin('observer'));
create policy health_checks_select on public.health_checks for select to authenticated
  using (public.is_platform_admin('observer'));
create policy platform_incidents_select on public.platform_incidents for select to authenticated
  using (public.is_platform_admin('observer'));

revoke all on public.plan_limits, public.platform_admins, public.platform_audit_logs, public.app_events,
  public.health_checks, public.platform_incidents from anon, authenticated;
grant select on public.plan_limits, public.platform_admins, public.platform_audit_logs, public.app_events,
  public.health_checks, public.platform_incidents to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.is_platform_admin(public.platform_role),
  public.report_client_event(public.event_level, text, text, uuid, jsonb, text),
  public.platform_overview(),
  public.platform_org_stats(text, integer, integer),
  public.platform_job_stats(integer),
  public.platform_error_summary(integer, public.event_level),
  public.platform_timeseries(integer),
  public.platform_set_admin(uuid, public.platform_role),
  public.platform_upsert_incident(uuid, text, public.incident_severity, public.incident_status, text[], text, text),
  public.active_incidents(),
  public.org_limits(uuid),
  public.org_overview(uuid),
  public.org_activity(uuid, integer),
  public.org_member_activity(uuid),
  public.org_field_monitoring(uuid, uuid),
  public.org_recent_errors(uuid, integer),
  public.org_alerts(uuid)
  to authenticated;
revoke execute on function
  public.assert_platform_admin(public.platform_role),
  public.assert_org_admin(uuid),
  public.org_storage_bytes(uuid),
  public.purge_monitoring(integer, integer)
  from authenticated;
grant execute on function public.purge_monitoring(integer, integer) to service_role;
