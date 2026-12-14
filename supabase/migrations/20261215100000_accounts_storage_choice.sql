-- Comptes : téléphone facultatif, choix « cloud ou local », santé et purge planifiées.
--
-- - Connexion sans mot de passe (code par e-mail) ou Google pour tout le monde ; les
--   personnes de terrain gardent leur code d'accès (ADR 0010).
-- - Téléphone : facultatif, format international (+243…), jamais exigé.
-- - Cloud ou local : chacun choisit, projet par projet. Un projet « local » ne quitte
--   jamais le navigateur et n'existe donc pas en base ; seul le choix par défaut est
--   gardé ici : local pour un espace personnel, cloud pour une organisation d'équipe.

create type public.storage_mode as enum ('local', 'cloud');

alter table public.profiles
  add column phone text check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  -- null : demander à chaque nouveau projet.
  add column storage_preference public.storage_mode;

alter table public.organizations
  add column default_storage public.storage_mode not null default 'cloud';

-- Espaces personnels existants : local par défaut.
update public.organizations set default_storage = 'local' where kind = 'personal';

-- Inscription : profil (téléphone facultatif, s'il est valide) et espace personnel en
-- mode local par défaut. Sessions anonymes (téléphones de collecte) : rien.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  personal_org uuid;
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  phone_value text := regexp_replace(coalesce(meta ->> 'phone', ''), '[\s().-]', '', 'g');
begin
  if coalesce(new.is_anonymous, false) or new.email is null then
    return new;
  end if;

  insert into public.profiles (id, email, full_name, institution, phone)
  values (
    new.id,
    lower(new.email),
    left(coalesce(nullif(meta ->> 'full_name', ''), nullif(meta ->> 'name', ''), split_part(new.email, '@', 1)), 200),
    left(meta ->> 'institution', 200),
    case when phone_value ~ '^\+[1-9][0-9]{6,14}$' then phone_value end
  );

  insert into public.organizations (kind, name, slug, default_storage)
  values ('personal', 'Espace personnel', 'p-' || replace(new.id::text, '-', ''), 'local')
  returning id into personal_org;

  insert into public.organization_members (org_id, user_id, role)
  values (personal_org, new.id, 'owner');

  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id)
  values (personal_org, new.id, 'organization.created', 'organization', personal_org);

  return new;
end;
$$;

grant update (phone, storage_preference) on public.profiles to authenticated;
grant update (default_storage) on public.organizations to authenticated;

-- ---------------------------------------------------------------------------
-- Santé vue depuis la base (complète /api/health, qui teste les services)
-- ---------------------------------------------------------------------------

create function public.record_db_health()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  started timestamptz := clock_timestamp();
  stalled bigint;
  oldest_seconds bigint;
  failures bigint;
  critical bigint;
  jobs_status public.health_status;
  collect_status public.health_status;
begin
  select count(*) into stalled from public.processing_jobs
  where status = 'running' and coalesce(heartbeat_at, started_at) < now() - interval '10 minutes';
  select coalesce(extract(epoch from now() - min(queued_at)), 0)::bigint into oldest_seconds
  from public.processing_jobs where status = 'queued';
  select count(*) into failures from public.field_access_attempts
  where not succeeded and at > now() - interval '1 hour';
  select count(*) into critical from public.app_events
  where level = 'critical' and at > now() - interval '10 minutes';

  jobs_status := case when oldest_seconds > 3600 then 'down'
                      when stalled > 0 or oldest_seconds > 900 then 'degraded' else 'ok' end;
  collect_status := case when failures > 200 then 'degraded' else 'ok' end;

  insert into public.health_checks (component, status, latency_ms, details) values
    ('database', case when critical > 0 then 'degraded'::public.health_status else 'ok' end,
     (extract(epoch from clock_timestamp() - started) * 1000)::integer,
     jsonb_build_object('critical_events_10m', critical)),
    ('jobs', jobs_status, null, jsonb_build_object('stalled', stalled, 'oldest_queued_seconds', oldest_seconds)),
    ('collect', collect_status, null, jsonb_build_object('access_failures_1h', failures));

  return jsonb_build_object('jobs', jobs_status, 'collect', collect_status, 'critical_events_10m', critical);
end;
$$;

revoke execute on function public.record_db_health() from public, anon, authenticated;
grant execute on function public.record_db_health() to service_role;

-- Planification avec pg_cron quand l'extension existe (Supabase : oui ; Postgres de test : non).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('dataclira-db-health', '*/5 * * * *', 'select public.record_db_health()');
    perform cron.schedule('dataclira-purge-monitoring', '17 3 * * *', 'select public.purge_monitoring()');
  else
    raise notice 'pg_cron absent : santé et purge non planifiées (appeler record_db_health / purge_monitoring)';
  end if;
end
$$;
