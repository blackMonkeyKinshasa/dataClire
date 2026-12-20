-- Tableaux de bord (ADR 0015) : ce que chaque rôle mesure, et pourquoi.
--
--   * Membres d'une organisation (owner, admin, researcher, analyst, viewer) :
--     org_dashboard() renvoie des sections selon le rôle de l'appelant.
--       - tous : avancement de la collecte et qualité des projets qu'ils peuvent lire ;
--       - researcher et plus : productivité et qualité par agent de terrain ;
--       - admin et owner : équipe (sièges, comptes dormants, invitations), consommation
--         face aux quotas avec projection de fin de mois, erreurs et tâches.
--   * Équipe DataClira : platform_dashboard() suit les quatre signaux d'or (trafic,
--     erreurs, latence, saturation), la disponibilité face à l'objectif (SLO), la
--     croissance (inscriptions, actifs, activation, rétention par cohorte) et les
--     organisations proches de leurs limites. Agrégats seulement, aucune donnée de recherche.
--
-- Activité : un jour actif par personne (user_activity_days), jamais le détail des pages
-- vues ni l'heure. Conservé 400 jours.

-- ---------------------------------------------------------------------------
-- Jours actifs
-- ---------------------------------------------------------------------------

create table public.user_activity_days (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null default current_date,
  primary key (user_id, day)
);
create index user_activity_days_day_idx on public.user_activity_days (day);
alter table public.user_activity_days enable row level security;
-- Aucune policy : lue seulement par les fonctions ci-dessous.

-- Appelée par l'application au plus une fois par jour et par personne connectée (pas les
-- sessions anonymes des agents de terrain, suivies par field_agents.last_seen_at).
create function public.record_activity()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null or coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    return;
  end if;
  insert into public.user_activity_days (user_id, day)
  select caller, current_date
  where exists (select 1 from public.profiles p where p.id = caller and p.deleted_at is null)
  on conflict do nothing;
end;
$$;

-- Purge : on garde l'existant et on ajoute les jours actifs de plus de 400 jours.
create or replace function public.purge_monitoring(p_events_days integer default 90, p_health_days integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  events bigint;
  checks bigint;
  attempts bigint;
  activity bigint;
begin
  delete from public.app_events where at < now() - make_interval(days => greatest(p_events_days, 7));
  get diagnostics events = row_count;
  delete from public.health_checks where at < now() - make_interval(days => greatest(p_health_days, 7));
  get diagnostics checks = row_count;
  delete from public.field_access_attempts where at < now() - interval '30 days';
  get diagnostics attempts = row_count;
  delete from public.user_activity_days where day < current_date - 400;
  get diagnostics activity = row_count;
  return jsonb_build_object('app_events', events, 'health_checks', checks, 'field_access_attempts', attempts,
                            'user_activity_days', activity);
end;
$$;

-- Index utiles aux séries (fiches par organisation et date ; demandes par organisation).
create index if not exists submissions_org_received_idx on public.submissions (org_id, received_at desc);
create index if not exists submission_queries_org_created_idx on public.submission_queries (org_id, created_at desc);
create index if not exists profiles_created_idx on public.profiles (created_at desc);

-- ---------------------------------------------------------------------------
-- Tableau de bord d'une organisation (tout membre ; sections selon le rôle)
-- ---------------------------------------------------------------------------

create function public.org_dashboard(p_org uuid, p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  days integer := least(greatest(coalesce(p_days, 30), 7), 366);
  since date := current_date - (days - 1);
  -- La série couvre aussi la période précédente (comparaison « vs période d'avant »).
  series_since date := current_date - (2 * days - 1);
  my_role public.org_role;
  is_admin boolean;
  can_field boolean;
  projects uuid[];
  lim record;
  month_fraction numeric;
  result jsonb;
begin
  select m.role into my_role from public.organization_members m
  where m.org_id = p_org and m.user_id = (select auth.uid());
  if my_role is null then
    raise exception 'Réservé aux membres de l''organisation' using errcode = '42501';
  end if;
  is_admin := my_role <= 'admin';
  can_field := my_role <= 'researcher';

  select coalesce(array_agg(p.id), '{}') into projects
  from public.research_projects p
  where p.org_id = p_org and p.archived_at is null and public.can_read_project(p_org, p.id);

  result := jsonb_build_object(
    'generated_at', now(),
    'role', my_role,
    'days', days,
    'organization', (select jsonb_build_object('name', o.name, 'kind', o.kind, 'plan', o.plan, 'created_at', o.created_at)
                     from public.organizations o where o.id = p_org),
    'projects', cardinality(projects)
  );

  -- Série quotidienne : fiches, fiches à vérifier, agents actifs, demandes de correction.
  result := result || jsonb_build_object('series', (
    with d as (
      select g::date as day from generate_series(series_since::timestamp, current_date::timestamp, interval '1 day') g
    ), sub as (
      select s.received_at::date as day, count(*) as n, count(*) filter (where s.status = 'review') as review,
             count(distinct s.agent_id) as agents
      from public.submissions s
      where s.org_id = p_org and s.project_id = any (projects) and s.received_at >= series_since
      group by 1
    ), qo as (
      select q.created_at::date as day, count(*) as n from public.submission_queries q
      where q.org_id = p_org and q.project_id = any (projects) and q.created_at >= series_since group by 1
    ), qr as (
      select q.resolved_at::date as day, count(*) as n from public.submission_queries q
      where q.org_id = p_org and q.project_id = any (projects) and q.status = 'accepted' and q.resolved_at >= series_since group by 1
    ), act as (
      select a.day, count(*) as n from public.user_activity_days a
      join public.organization_members m on m.user_id = a.user_id and m.org_id = p_org
      where a.day >= series_since group by 1
    ), err as (
      select e.at::date as day, count(*) as n from public.app_events e
      where e.org_id = p_org and e.level >= 'error' and e.at >= series_since group by 1
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'day', d.day,
      'submissions', coalesce(sub.n, 0),
      'review', coalesce(sub.review, 0),
      'agents', coalesce(sub.agents, 0),
      'queries_opened', coalesce(qo.n, 0),
      'queries_resolved', coalesce(qr.n, 0),
      'active_members', case when is_admin then coalesce(act.n, 0) end,
      'errors', case when is_admin then coalesce(err.n, 0) end
    ) order by d.day), '[]'::jsonb)
    from d
    left join sub on sub.day = d.day
    left join qo on qo.day = d.day
    left join qr on qr.day = d.day
    left join act on act.day = d.day
    left join err on err.day = d.day
  ));

  -- Qualité de la collecte sur la période.
  result := result || jsonb_build_object('quality', (
    select jsonb_build_object(
      'submissions', count(*),
      'review', count(*) filter (where s.status = 'review'),
      'timed', count(*) filter (where s.completed_at > s.started_at),
      'median_minutes', round((percentile_cont(0.5) within group (order by extract(epoch from s.completed_at - s.started_at) / 60)
                        filter (where s.completed_at > s.started_at and s.completed_at - s.started_at < interval '1 day'))::numeric, 1),
      'open_queries', (select count(*) from public.submission_queries q
                       where q.org_id = p_org and q.project_id = any (projects) and q.status = 'open'),
      'answered_queries', (select count(*) from public.submission_queries q
                           where q.org_id = p_org and q.project_id = any (projects) and q.status = 'answered'),
      'resolution_hours', (select round((percentile_cont(0.5) within group (order by extract(epoch from q.resolved_at - q.created_at) / 3600))::numeric, 1)
                           from public.submission_queries q
                           where q.org_id = p_org and q.project_id = any (projects) and q.status = 'accepted' and q.resolved_at >= since),
      'not_imported', (select count(*) from public.submissions x
                       where x.org_id = p_org and x.project_id = any (projects)
                         and x.seq > coalesce((select max(i.last_seq) from public.survey_imports i where i.survey_id = x.survey_id), 0)),
      'by_source', (select coalesce(jsonb_object_agg(src, n), '{}'::jsonb)
                    from (select x.source as src, count(*) as n from public.submissions x
                          where x.org_id = p_org and x.project_id = any (projects) and x.received_at >= since group by 1) y))
    from public.submissions s
    where s.org_id = p_org and s.project_id = any (projects) and s.received_at >= since
  ));

  -- Avancement par enquête publiée.
  result := result || jsonb_build_object('surveys', (
    select coalesce(jsonb_agg(x order by x ->> 'last_at' desc nulls last), '[]'::jsonb) from (
      select jsonb_build_object(
        'id', s.id, 'title', s.title, 'project', rp.name, 'status', s.status, 'public', s.public_enabled,
        'public_max', s.public_max_submissions,
        'submissions', count(sb.id),
        'submissions_period', count(sb.id) filter (where sb.received_at >= since),
        'review', count(sb.id) filter (where sb.status = 'review'),
        'agents', count(distinct sb.agent_id),
        'median_minutes', round((percentile_cont(0.5) within group (order by extract(epoch from sb.completed_at - sb.started_at) / 60)
                          filter (where sb.completed_at > sb.started_at and sb.completed_at - sb.started_at < interval '1 day'))::numeric, 1),
        'first_at', min(sb.received_at),
        'last_at', max(sb.received_at),
        'open_queries', (select count(*) from public.submission_queries q where q.survey_id = s.id and q.status in ('open', 'answered'))
      ) as x
      from public.surveys s
      join public.research_projects rp on rp.id = s.project_id
      left join public.submissions sb on sb.survey_id = s.id
      where s.org_id = p_org and s.project_id = any (projects) and s.status <> 'draft'
      group by s.id, rp.name
      limit 100
    ) t
  ));

  -- Équipe de terrain : productivité et signaux de qualité (researcher et plus).
  if can_field then
    result := result || jsonb_build_object('agents', (
      with medians as (
        select s.survey_id,
               percentile_cont(0.5) within group (order by extract(epoch from s.completed_at - s.started_at)) as med,
               count(*) as n
        from public.submissions s
        where s.org_id = p_org and s.project_id = any (projects)
          and s.completed_at > s.started_at and s.completed_at - s.started_at < interval '1 day'
        group by s.survey_id
      ), per as (
        select a.id, a.display_name, a.role, rp.name as project, a.revoked_at is not null as revoked, a.last_seen_at,
          count(s.id) filter (where s.received_at >= since) as submissions,
          count(distinct s.received_at::date) filter (where s.received_at >= since) as active_days,
          count(s.id) filter (where s.received_at >= since and s.status = 'review') as review,
          round((percentile_cont(0.5) within group (order by extract(epoch from s.completed_at - s.started_at) / 60)
            filter (where s.received_at >= since and s.completed_at > s.started_at
                    and s.completed_at - s.started_at < interval '1 day'))::numeric, 1) as median_minutes,
          count(s.id) filter (where s.received_at >= since and m.n >= 10 and s.completed_at > s.started_at
                              and extract(epoch from s.completed_at - s.started_at) < m.med / 3) as too_short,
          max(s.received_at) as last_submission_at
        from public.field_agents a
        join public.research_projects rp on rp.id = a.project_id
        left join public.submissions s on s.agent_id = a.id
        left join medians m on m.survey_id = s.survey_id
        where a.org_id = p_org and a.project_id = any (projects)
        group by a.id, rp.name
      )
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', per.id, 'name', per.display_name, 'role', per.role, 'project', per.project, 'revoked', per.revoked,
        'last_seen_at', per.last_seen_at, 'last_submission_at', per.last_submission_at,
        'submissions', per.submissions, 'active_days', per.active_days,
        'per_day', case when per.active_days > 0 then round(per.submissions::numeric / per.active_days, 1) end,
        'review', per.review, 'median_minutes', per.median_minutes, 'too_short', per.too_short,
        'open_queries', (select count(*) from public.submission_queries q where q.agent_id = per.id and q.status = 'open'),
        'answer_hours', (select round((percentile_cont(0.5) within group (order by extract(epoch from q.answered_at - q.created_at) / 3600))::numeric, 1)
                         from public.submission_queries q where q.agent_id = per.id and q.answered_at is not null)
      ) order by per.submissions desc, per.display_name), '[]'::jsonb)
      from per
    ));
  end if;

  -- Équipe et consommation (admin et owner).
  if is_admin then
    select * into lim from public.org_limits(p_org);
    month_fraction := greatest(extract(epoch from now() - date_trunc('month', now()))
                      / extract(epoch from (date_trunc('month', now()) + interval '1 month') - date_trunc('month', now())), 0.02);

    result := result || jsonb_build_object('team', jsonb_build_object(
      'members', (select count(*) from public.organization_members where org_id = p_org),
      'max_members', lim.max_members,
      'by_role', (select coalesce(jsonb_object_agg(role, n), '{}'::jsonb)
                  from (select role, count(*) n from public.organization_members where org_id = p_org group by role) x),
      'active_7d', (select count(distinct a.user_id) from public.user_activity_days a
                    join public.organization_members m on m.user_id = a.user_id and m.org_id = p_org
                    where a.day > current_date - 7),
      'active_30d', (select count(distinct a.user_id) from public.user_activity_days a
                     join public.organization_members m on m.user_id = a.user_id and m.org_id = p_org
                     where a.day > current_date - 30),
      'list', (select coalesce(jsonb_agg(jsonb_build_object(
                 'user_id', m.user_id, 'name', p.full_name, 'email', p.email, 'role', m.role, 'joined_at', m.created_at,
                 'last_active', (select max(a.day) from public.user_activity_days a where a.user_id = m.user_id),
                 'active_days_30d', (select count(*) from public.user_activity_days a where a.user_id = m.user_id and a.day > current_date - 30),
                 'last_sign_in_at', u.last_sign_in_at,
                 'actions_30d', (select count(*) from public.audit_logs l where l.org_id = p_org and l.actor_id = m.user_id
                                 and l.at > now() - interval '30 days'),
                 'is_me', m.user_id = (select auth.uid())
               ) order by m.role, p.full_name), '[]'::jsonb)
               from public.organization_members m
               join public.profiles p on p.id = m.user_id
               left join auth.users u on u.id = m.user_id
               where m.org_id = p_org),
      'invitations', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role,
                                                                   'created_at', i.created_at, 'expires_at', i.expires_at)
                                                order by i.created_at desc), '[]'::jsonb)
                      from public.organization_invitations i
                      where i.org_id = p_org and i.accepted_at is null and i.revoked_at is null and i.expires_at > now())
    ));

    result := result || jsonb_build_object('usage', jsonb_build_object(
      'month_fraction', round(month_fraction, 3),
      'storage_bytes', jsonb_build_object('used', public.org_storage_bytes(p_org), 'limit', lim.storage_bytes),
      'rows', jsonb_build_object('used', (select coalesce(sum(v.row_count), 0) from public.datasets d
                                          join public.dataset_versions v on v.id = d.current_version_id
                                          where d.org_id = p_org and d.archived_at is null), 'limit', lim.rows),
      'projects', jsonb_build_object('used', (select count(*) from public.research_projects
                                              where org_id = p_org and archived_at is null), 'limit', lim.max_projects),
      'submissions_month', jsonb_build_object(
        'used', (select count(*) from public.submissions where org_id = p_org and received_at >= date_trunc('month', now())),
        'limit', lim.submissions_month),
      'compute_seconds_month', jsonb_build_object(
        'used', (select coalesce(sum(quantity), 0) from public.usage_events
                 where org_id = p_org and kind = 'compute_seconds' and at >= date_trunc('month', now())),
        'limit', lim.compute_seconds_month),
      'ai_tokens_month', jsonb_build_object(
        'used', (select coalesce(sum(quantity), 0) from public.usage_events
                 where org_id = p_org and kind = 'ai_tokens' and at >= date_trunc('month', now())),
        'limit', lim.ai_tokens_month)
    ));

    result := result || jsonb_build_object('jobs', (
      select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
      from (select j.status, count(*) n from public.processing_jobs j
            where j.org_id = p_org and j.queued_at >= since group by 1) x
    ));
  end if;

  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tableau de bord de la plateforme (équipe DataClira)
-- ---------------------------------------------------------------------------

create function public.platform_dashboard(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  days integer := least(greatest(coalesce(p_days, 30), 7), 180);
  since date := current_date - (days - 1);
  series_since date := current_date - (2 * days - 1);
  my_role public.platform_role;
  result jsonb;
begin
  perform public.assert_platform_admin('observer');
  select a.role into my_role from public.platform_admins a where a.user_id = (select auth.uid()) and a.revoked_at is null;

  result := jsonb_build_object('generated_at', now(), 'role', my_role, 'days', days, 'slo_target', 99.5);

  -- Série quotidienne : trafic (fiches, tâches), erreurs, latence des tâches, croissance.
  result := result || jsonb_build_object('series', (
    with d as (
      select g::date as day from generate_series(series_since::timestamp, current_date::timestamp, interval '1 day') g
    ), sub as (
      select s.received_at::date as day, count(*) as n from public.submissions s where s.received_at >= series_since group by 1
    ), jobs as (
      select j.queued_at::date as day, count(*) as n, count(*) filter (where j.status = 'failed') as failed,
             round((percentile_cont(0.95) within group (order by extract(epoch from j.finished_at - j.started_at))
                    filter (where j.finished_at is not null and j.started_at is not null))::numeric, 1) as p95
      from public.processing_jobs j where j.queued_at >= series_since group by 1
    ), err as (
      select e.at::date as day, count(*) filter (where e.level = 'warn') as warn,
             count(*) filter (where e.level >= 'error') as errors
      from public.app_events e where e.at >= series_since and e.level >= 'warn' group by 1
    ), signup as (
      select p.created_at::date as day, count(*) as n from public.profiles p where p.created_at >= series_since group by 1
    ), act as (
      select a.day, count(*) as n from public.user_activity_days a where a.day >= series_since group by 1
    ), orgs as (
      select o.created_at::date as day, count(*) as n from public.organizations o
      where o.kind = 'team' and o.created_at >= series_since group by 1
    ), fail as (
      select f.at::date as day, count(*) as n from public.field_access_attempts f
      where not f.succeeded and f.at >= series_since group by 1
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'day', d.day,
      'submissions', coalesce(sub.n, 0),
      'jobs', coalesce(jobs.n, 0), 'jobs_failed', coalesce(jobs.failed, 0), 'job_p95_seconds', jobs.p95,
      'warnings', coalesce(err.warn, 0), 'errors', coalesce(err.errors, 0),
      'signups', coalesce(signup.n, 0), 'active_users', coalesce(act.n, 0), 'new_teams', coalesce(orgs.n, 0),
      'access_failures', coalesce(fail.n, 0)
    ) order by d.day), '[]'::jsonb)
    from d
    left join sub on sub.day = d.day
    left join jobs on jobs.day = d.day
    left join err on err.day = d.day
    left join signup on signup.day = d.day
    left join act on act.day = d.day
    left join orgs on orgs.day = d.day
    left join fail on fail.day = d.day
  ));

  -- Disponibilité par composant sur la période, face à l'objectif.
  result := result || jsonb_build_object('availability', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'component', h.component, 'checks', h.checks,
      'availability', round(100.0 * h.ok / nullif(h.checks, 0), 2),
      'p95_latency_ms', h.p95, 'last_status', h.last_status, 'last_at', h.last_at
    ) order by h.component), '[]'::jsonb)
    from (
      select c.component, count(*) as checks, count(*) filter (where c.status = 'ok') as ok,
             round((percentile_cont(0.95) within group (order by c.latency_ms))::numeric) as p95,
             (array_agg(c.status order by c.at desc))[1] as last_status, max(c.at) as last_at
      from public.health_checks c where c.at >= since group by c.component
    ) h
  ));

  -- Saturation : file des tâches, connexions refusées, organisations près de leurs limites.
  result := result || jsonb_build_object('saturation', jsonb_build_object(
    'queued', (select count(*) from public.processing_jobs where status = 'queued'),
    'running', (select count(*) from public.processing_jobs where status = 'running'),
    'stalled', (select count(*) from public.processing_jobs
                where status = 'running' and coalesce(heartbeat_at, started_at) < now() - interval '10 minutes'),
    'oldest_queued_seconds', (select extract(epoch from now() - min(queued_at))::bigint
                              from public.processing_jobs where status = 'queued'),
    'near_quota', (
      select coalesce(jsonb_agg(x order by (x ->> 'percent')::numeric desc), '[]'::jsonb) from (
        select jsonb_build_object('org_id', q.id, 'name', q.name, 'plan', q.plan, 'metric', q.metric,
                                  'used', q.used, 'limit', q.lim, 'percent', round(100.0 * q.used / q.lim)) as x
        from (
          select o.id, o.name, o.plan, 'storage_bytes' as metric, public.org_storage_bytes(o.id) as used,
                 coalesce(o.quota_storage_bytes, l.storage_bytes) as lim
          from public.organizations o join public.plan_limits l on l.plan = o.plan
          union all
          select o.id, o.name, o.plan, 'submissions_month',
                 (select count(*) from public.submissions s where s.org_id = o.id and s.received_at >= date_trunc('month', now())),
                 l.submissions_month
          from public.organizations o join public.plan_limits l on l.plan = o.plan
        ) q
        where q.lim is not null and q.lim > 0 and q.used >= q.lim * 0.8
        limit 50
      ) t)
  ));

  -- Croissance : actifs, adoption (activation), rétention par cohorte hebdomadaire.
  result := result || jsonb_build_object('growth', jsonb_build_object(
    'users', (select count(*) from public.profiles where deleted_at is null),
    'dau', (select count(*) from public.user_activity_days where day = current_date),
    'wau', (select count(distinct user_id) from public.user_activity_days where day > current_date - 7),
    'mau', (select count(distinct user_id) from public.user_activity_days where day > current_date - 30),
    'avg_dau_30d', (select round(count(*)::numeric / 30, 1) from public.user_activity_days where day > current_date - 30),
    'teams', (select count(*) from public.organizations where kind = 'team'),
    'by_plan', (select coalesce(jsonb_object_agg(plan, n), '{}'::jsonb)
                from (select plan, count(*) n from public.organizations where kind = 'team' group by plan) x),
    -- Activation : nouveau compte qui, dans ses 7 premiers jours, crée un projet cloud,
    -- rejoint une équipe ou reçoit une fiche de terrain.
    'signups_period', (select count(*) from public.profiles p where p.created_at >= since and p.deleted_at is null),
    'activated_period', (
      select count(*) from public.profiles p
      where p.created_at >= since and p.deleted_at is null and (
        exists (select 1 from public.research_projects r where r.created_by = p.id and r.created_at < p.created_at + interval '7 days')
        or exists (select 1 from public.organization_members m join public.organizations o on o.id = m.org_id
                   where m.user_id = p.id and o.kind = 'team' and m.created_at < p.created_at + interval '7 days')
      )),
    'cohorts', (
      with c as (
        select p.id, date_trunc('week', p.created_at)::date as week
        from public.profiles p
        where p.created_at >= date_trunc('week', now()) - interval '7 weeks' and p.deleted_at is null
      )
      select coalesce(jsonb_agg(jsonb_build_object(
        'week', w.week, 'size', w.size,
        'retention', (
          select coalesce(jsonb_agg(
            case when w.week + (k * 7) > current_date then null
                 else round(100.0 * (select count(distinct c2.id) from c c2
                                     join public.user_activity_days a on a.user_id = c2.id
                                     where c2.week = w.week and a.day >= w.week + (k * 7) and a.day < w.week + ((k + 1) * 7))
                            / nullif(w.size, 0)) end
            order by k), '[]'::jsonb)
          from generate_series(1, 4) k)
      ) order by w.week), '[]'::jsonb)
      from (select week, count(*) as size from c group by week) w
    )
  ));

  result := result || jsonb_build_object('verifications_pending',
    (select count(*) from public.organization_verifications where status = 'pending'));

  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Équipe DataClira : liste et changement de rôle par e-mail
-- ---------------------------------------------------------------------------

create function public.platform_staff()
returns table (user_id uuid, email text, full_name text, role public.platform_role, granted_at timestamptz,
               last_active date, is_me boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_platform_admin('observer');
  return query
  select a.user_id, p.email, p.full_name, a.role, a.granted_at,
         (select max(d.day) from public.user_activity_days d where d.user_id = a.user_id),
         a.user_id = (select auth.uid())
  from public.platform_admins a join public.profiles p on p.id = a.user_id
  where a.revoked_at is null
  order by a.role, p.email;
end;
$$;

-- p_role null : retire l'accès. Le compte doit déjà exister (connexion au moins une fois).
create function public.platform_set_admin_by_email(p_email text, p_role public.platform_role)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid;
begin
  perform public.assert_platform_admin('superadmin');
  select id into target from public.profiles where email = lower(btrim(p_email)) and deleted_at is null;
  if target is null then
    raise exception 'Aucun compte avec cette adresse' using errcode = 'P0002';
  end if;
  perform public.platform_set_admin(target, p_role);
  return target;
end;
$$;

-- ---------------------------------------------------------------------------
-- Invitations reçues par la personne connectée (pour les accepter dans l'application)
-- ---------------------------------------------------------------------------

-- L'invité n'est pas encore membre : il ne lit pas l'organisation par la RLS. Cette
-- fonction lui donne le nom de l'espace, le rôle proposé et qui l'invite.
create function public.my_invitations()
returns table (id uuid, org_id uuid, org_name text, verified boolean, role public.org_role,
               invited_by text, created_at timestamptz, expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.org_id, o.name, o.verified_at is not null, i.role,
         coalesce(nullif(p.full_name, ''), p.email), i.created_at, i.expires_at
  from public.organization_invitations i
  join public.organizations o on o.id = i.org_id
  left join public.profiles p on p.id = i.invited_by
  where i.email = public.current_email()
    and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
  order by i.created_at desc;
$$;

-- ---------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------

revoke all on public.user_activity_days from anon, authenticated;
grant select, insert, delete on public.user_activity_days to service_role;

revoke execute on function
  public.record_activity(),
  public.org_dashboard(uuid, integer),
  public.platform_dashboard(integer),
  public.platform_staff(),
  public.platform_set_admin_by_email(text, public.platform_role),
  public.my_invitations(),
  public.purge_monitoring(integer, integer)
  from public, anon;
grant execute on function
  public.record_activity(),
  public.org_dashboard(uuid, integer),
  public.platform_dashboard(integer),
  public.platform_staff(),
  public.platform_set_admin_by_email(text, public.platform_role),
  public.my_invitations()
  to authenticated;
revoke execute on function public.purge_monitoring(integer, integer) from authenticated;
grant execute on function public.purge_monitoring(integer, integer) to service_role;
