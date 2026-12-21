-- Mode grand volume côté serveur (ADR 0031).
--
-- Objectif : qu'une enquête de plusieurs millions de fiches (recensement, enquête
-- nationale) reste utilisable, sans changer le comportement des petites enquêtes.
--
-- 1. submission_stats : une ligne par enquête, personne de terrain (ou source), et jour
--    (UTC). Tenue à jour par déclencheur à chaque fiche reçue, corrigée ou supprimée.
--    Les tableaux de bord, les quotas et l'écran du chercheur la lisent au lieu de
--    recompter les fiches une à une. Chaque enquêteur écrit sur SA ligne du jour : pas
--    de ligne disputée entre téléphones.
-- 2. Index pour lire les fiches par page (plus récentes d'abord), filtrées par enquêteur,
--    par statut « à vérifier » ou par fiches corrigées.
-- 3. Signal temps réel regroupé : au plus un signal « fiches » toutes les 3 secondes par
--    projet (au lieu d'un par fiche). L'écran relit encore une fois juste après la rafale.
-- 4. Fiches compressées en lz4 (texte d'origine et réponses) : moins de place, même contenu.
-- 5. Tableaux de bord (organisation, plateforme, alertes) et quotas réécrits sur la synthèse ;
--    les durées médianes sont calculées sur les fiches récentes (échantillon borné).

-- ---------------------------------------------------------------------------
-- 1. Synthèse des fiches
-- ---------------------------------------------------------------------------
create table public.submission_stats (
  survey_id uuid not null references public.surveys (id) on delete cascade,
  org_id uuid not null,
  project_id uuid not null,
  agent_id uuid,                                   -- null : import d'un membre ou lien public
  source public.submission_source not null,
  day date not null,                               -- jour de réception (UTC)
  received integer not null default 0,             -- fiches reçues
  review integer not null default 0,               -- dont « à vérifier »
  revised integer not null default 0,              -- dont corrigées et renvoyées
  timed integer not null default 0,                -- dont avec une durée de saisie
  first_received_at timestamptz,
  last_received_at timestamptz,
  constraint submission_stats_key unique nulls not distinct (survey_id, agent_id, source, day)
);
create index submission_stats_org_day_idx on public.submission_stats (org_id, day);
create index submission_stats_agent_idx on public.submission_stats (agent_id, day) where agent_id is not null;
create index submission_stats_day_idx on public.submission_stats (day);

alter table public.submission_stats enable row level security;
create policy submission_stats_select on public.submission_stats for select to authenticated
  using (public.can_read_submissions(org_id, project_id));
revoke all on public.submission_stats from anon, authenticated;
grant select on public.submission_stats to authenticated;
grant select, insert, update, delete on public.submission_stats to service_role;

-- Ajoute (p_sign = 1) ou retire (p_sign = -1) une fiche de la synthèse.
create function public.submission_stats_apply(
  p_survey uuid, p_org uuid, p_project uuid, p_agent uuid, p_source public.submission_source,
  p_received_at timestamptz, p_status public.submission_status, p_revision integer,
  p_started_at timestamptz, p_completed_at timestamptz, p_sign integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d date := (p_received_at at time zone 'UTC')::date;
  is_review integer := case when p_status = 'review' then 1 else 0 end;
  is_revised integer := case when coalesce(p_revision, 1) > 1 then 1 else 0 end;
  is_timed integer := case when p_completed_at > p_started_at then 1 else 0 end;
begin
  if p_sign > 0 then
    insert into public.submission_stats as st (
      survey_id, org_id, project_id, agent_id, source, day, received, review, revised, timed, first_received_at, last_received_at
    ) values (
      p_survey, p_org, p_project, p_agent, p_source, d, 1, is_review, is_revised, is_timed, p_received_at, p_received_at
    )
    on conflict on constraint submission_stats_key do update set
      received = st.received + 1,
      review = st.review + excluded.review,
      revised = st.revised + excluded.revised,
      timed = st.timed + excluded.timed,
      first_received_at = least(st.first_received_at, excluded.first_received_at),
      last_received_at = greatest(st.last_received_at, excluded.last_received_at);
  else
    update public.submission_stats st set
      received = greatest(st.received - 1, 0),
      review = greatest(st.review - is_review, 0),
      revised = greatest(st.revised - is_revised, 0),
      timed = greatest(st.timed - is_timed, 0)
    where st.survey_id = p_survey and st.agent_id is not distinct from p_agent and st.source = p_source and st.day = d;
  end if;
end;
$$;

create function public.submission_stats_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.submission_stats_apply(old.survey_id, old.org_id, old.project_id, old.agent_id, old.source,
      old.received_at, old.status, old.revision, old.started_at, old.completed_at, -1);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.submission_stats_apply(new.survey_id, new.org_id, new.project_id, new.agent_id, new.source,
      new.received_at, new.status, new.revision, new.started_at, new.completed_at, 1);
  end if;
  return null;
end;
$$;
create trigger submissions_stats after insert or delete on public.submissions
  for each row execute function public.submission_stats_trigger();
create trigger submissions_stats_update
  after update of survey_id, agent_id, source, received_at, status, revision, started_at, completed_at on public.submissions
  for each row
  when ((old.survey_id, old.agent_id, old.source, old.received_at, old.status, old.revision, old.started_at, old.completed_at)
        is distinct from (new.survey_id, new.agent_id, new.source, new.received_at, new.status, new.revision, new.started_at, new.completed_at))
  execute function public.submission_stats_trigger();

-- Reprise des fiches déjà reçues.
insert into public.submission_stats (
  survey_id, org_id, project_id, agent_id, source, day, received, review, revised, timed, first_received_at, last_received_at
)
select s.survey_id, s.org_id, s.project_id, s.agent_id, s.source, (s.received_at at time zone 'UTC')::date,
       count(*), count(*) filter (where s.status = 'review'), count(*) filter (where s.revision > 1),
       count(*) filter (where s.completed_at > s.started_at), min(s.received_at), max(s.received_at)
from public.submissions s
group by 1, 2, 3, 4, 5, 6;

-- Synthèse d'une enquête pour l'écran du chercheur (droits de l'appelant : RLS) :
-- totaux, 500 personnes de terrain les plus actives, 90 derniers jours.
create function public.survey_submission_summary(p_survey uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'total', coalesce(sum(st.received), 0),
    'review', coalesce(sum(st.review), 0),
    'revised', coalesce(sum(st.revised), 0),
    'last_received_at', max(st.last_received_at),
    'by_agent', coalesce((
      select jsonb_agg(jsonb_build_object(
        'agent_id', a.agent_id, 'source', a.source, 'received', a.received, 'review', a.review,
        'revised', a.revised, 'last_received_at', a.last_received_at
      ) order by a.received desc)
      from (
        select x.agent_id, x.source, sum(x.received) received, sum(x.review) review, sum(x.revised) revised,
               max(x.last_received_at) last_received_at
        from public.submission_stats x
        where x.survey_id = p_survey
        group by x.agent_id, x.source
        having sum(x.received) > 0
        order by sum(x.received) desc
        limit 500
      ) a), '[]'::jsonb),
    -- Personnes de terrain ayant envoyé au moins une fiche (la liste ci-dessus : 500 au plus).
    'agents', (select count(distinct x.agent_id) from public.submission_stats x
               where x.survey_id = p_survey and x.agent_id is not null and x.received > 0),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'received', d.received, 'review', d.review) order by d.day)
      from (
        select x.day, sum(x.received) received, sum(x.review) review
        from public.submission_stats x
        where x.survey_id = p_survey and x.day > current_date - 90
        group by x.day
      ) d), '[]'::jsonb)
  )
  from public.submission_stats st
  where st.survey_id = p_survey;
$$;

-- Nombre de fiches par enquête d'un projet (liste des enquêtes).
create function public.project_submission_counts(p_project uuid)
returns table (survey_id uuid, received bigint, review bigint)
language sql
stable
set search_path = ''
as $$
  select st.survey_id, sum(st.received), sum(st.review)
  from public.submission_stats st
  where st.project_id = p_project
  group by st.survey_id;
$$;

-- Fiches d'une organisation depuis une date (quotas mensuels, tableaux de bord).
create function public.org_submissions_since(p_org uuid, p_since date)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(st.received), 0)::bigint from public.submission_stats st
  where st.org_id = p_org and st.day >= p_since;
$$;

-- ---------------------------------------------------------------------------
-- 2. Lecture des fiches par page
-- ---------------------------------------------------------------------------
create index submissions_survey_agent_seq_idx on public.submissions (survey_id, agent_id, seq);
create index submissions_survey_review_seq_idx on public.submissions (survey_id, seq) where status = 'review';
create index submissions_survey_revised_seq_idx on public.submissions (survey_id, seq) where revision > 1;

-- ---------------------------------------------------------------------------
-- 3. Signal temps réel regroupé
-- ---------------------------------------------------------------------------
create table public.collect_signal_gate (
  project_id uuid primary key,
  last_at timestamptz not null
);
alter table public.collect_signal_gate enable row level security;
revoke all on public.collect_signal_gate from anon, authenticated;
grant select, insert, update, delete on public.collect_signal_gate to service_role;

-- Au plus un signal toutes les 3 secondes par projet. Sans attente : si un autre envoi
-- tient déjà la ligne du projet, il enverra lui-même le signal.
create function public.collect_signal_due(p_project uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  last timestamptz;
  inserted integer;
begin
  select g.last_at into last from public.collect_signal_gate g where g.project_id = p_project for update skip locked;
  if not found then
    insert into public.collect_signal_gate (project_id, last_at) values (p_project, now()) on conflict (project_id) do nothing;
    get diagnostics inserted = row_count;
    return inserted = 1;
  end if;
  if last > now() - interval '3 seconds' then
    return false;
  end if;
  update public.collect_signal_gate set last_at = now() where project_id = p_project;
  return true;
end;
$$;

create or replace function public.collect_signal_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data record := case when tg_op = 'DELETE' then old else new end;
  project uuid;
begin
  if tg_table_name in ('survey_assignments', 'survey_supervisors') then
    select s.project_id into project from public.surveys s where s.id = row_data.survey_id;
  else
    project := row_data.project_id;
  end if;
  -- Fiches : une rafale de réceptions donne un seul signal.
  if tg_table_name = 'submissions' and project is not null and not public.collect_signal_due(project) then
    return null;
  end if;
  perform public.collect_signal(project, tg_table_name);
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Compression
-- ---------------------------------------------------------------------------
do $$
begin
  alter table public.submissions alter column payload set compression lz4;
  alter table public.submissions alter column answers set compression lz4;
  alter table public.submission_revisions alter column payload set compression lz4;
  alter table public.submission_revisions alter column answers set compression lz4;
exception when others then
  -- Postgres compilé sans lz4 : compression par défaut, rien d'autre ne change.
  raise notice 'lz4 indisponible : %', sqlerrm;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Lectures réécrites sur la synthèse
-- ---------------------------------------------------------------------------

-- Quotas (ADR 0030) : compte sur la synthèse, plus sur les fiches.
create or replace function public.quota_issues(p_survey uuid, p_agent uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  sa public.survey_assignments;
  team_quota integer;
  issues jsonb := '[]'::jsonb;
begin
  select * into sa from public.survey_assignments where survey_id = p_survey and agent_id = p_agent;
  if sa.agent_id is null then
    return issues;
  end if;
  if sa.quota is not null and (select coalesce(sum(st.received), 0) from public.submission_stats st
                               where st.survey_id = p_survey and st.agent_id = p_agent) >= sa.quota then
    issues := issues || '[{"question": "_quota", "issue": "over_quota"}]'::jsonb;
  end if;
  if sa.supervisor_id is not null then
    select ss.quota into team_quota from public.survey_supervisors ss
    where ss.survey_id = p_survey and ss.agent_id = sa.supervisor_id;
    if team_quota is not null and (
      select coalesce(sum(st.received), 0) from public.submission_stats st
      join public.survey_assignments mate on mate.survey_id = p_survey and mate.agent_id = st.agent_id
      where st.survey_id = p_survey and mate.supervisor_id = sa.supervisor_id) >= team_quota then
      issues := issues || '[{"question": "_quota", "issue": "team_over_quota"}]'::jsonb;
    end if;
  end if;
  return issues;
end;
$$;

create or replace function public.survey_team_progress(p_survey uuid)
returns table (agent_id uuid, submissions bigint, review bigint, last_received_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.surveys;
begin
  select * into s from public.surveys where id = p_survey;
  if s.id is null or not public.can_manage_field(s.org_id, s.project_id) then
    raise exception 'Enquête introuvable' using errcode = 'P0002';
  end if;
  return query
  select st.agent_id, sum(st.received)::bigint, sum(st.review)::bigint, max(st.last_received_at)
  from public.submission_stats st
  where st.survey_id = p_survey and st.agent_id is not null
  group by st.agent_id
  having sum(st.received) > 0;
end;
$$;

create or replace function public.field_assigned_surveys()
returns table (
  survey_id uuid, title text, description text, status public.survey_status, latest_version integer,
  quota integer, received bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.title, s.description, s.status,
         (select max(v.version) from public.survey_versions v where v.survey_id = s.id),
         sa.quota,
         (select coalesce(sum(st.received), 0)::bigint from public.submission_stats st
          where st.survey_id = s.id and st.agent_id = sa.agent_id)
  from public.survey_assignments sa
  join public.surveys s on s.id = sa.survey_id
  where sa.agent_id = public.current_field_agent() and s.status <> 'draft'
  order by s.title;
$$;

create or replace function public.field_my_teams()
returns table (
  survey_id uuid, survey_title text, survey_status public.survey_status, team_quota integer,
  enumerator_id uuid, enumerator_name text, enumerator_pseudonym text, enumerator_active boolean,
  last_seen_at timestamptz, submissions bigint, last_received_at timestamptz, enumerator_quota integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.title, s.status, ss.quota, e.id, e.display_name, e.pseudonym, e.revoked_at is null, e.last_seen_at,
         (select coalesce(sum(st.received), 0)::bigint from public.submission_stats st where st.survey_id = s.id and st.agent_id = e.id),
         (select max(st.last_received_at) from public.submission_stats st where st.survey_id = s.id and st.agent_id = e.id),
         sa.quota
  from public.survey_supervisors ss
  join public.field_agents me on me.id = ss.agent_id
  join public.surveys s on s.id = ss.survey_id
  left join public.survey_assignments sa on sa.survey_id = ss.survey_id and sa.supervisor_id = ss.agent_id
  left join public.field_agents e on e.id = sa.agent_id
  where me.id = public.current_field_agent() and me.role = 'supervisor' and s.status <> 'draft'
  order by s.title, s.id, e.display_name;
$$;

-- Fiches reçues pas encore importées dans un projet (avant p_before si donné).
-- Jamais importée : la synthèse suffit. Sinon : les fiches après le dernier import (index).
create function public.survey_not_imported(p_survey uuid, p_before date)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  last bigint;
begin
  select max(i.last_seq) into last from public.survey_imports i where i.survey_id = p_survey;
  if last is null then
    return (select coalesce(sum(st.received), 0) from public.submission_stats st
            where st.survey_id = p_survey and (p_before is null or st.day < p_before));
  end if;
  return (select count(*) from public.submissions s
          where s.survey_id = p_survey and s.seq > last
            and (p_before is null or s.received_at < p_before::timestamptz));
end;
$$;

-- Tableau de bord d'une organisation (repris de 20261220090000_dashboards.sql, lu sur la synthèse).
create or replace function public.org_dashboard(p_org uuid, p_days integer default 30)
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
      select st.day, sum(st.received) as n, sum(st.review) as review,
             count(distinct st.agent_id) filter (where st.received > 0) as agents
      from public.submission_stats st
      where st.org_id = p_org and st.project_id = any (projects) and st.day >= series_since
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
      'submissions', coalesce(sum(st.received), 0),
      'review', coalesce(sum(st.review), 0),
      'timed', coalesce(sum(st.timed), 0),
      -- Médiane sur les 5 000 fiches les plus récentes de la période (échantillon borné).
      'median_minutes', (select round((percentile_cont(0.5) within group (order by extract(epoch from r.completed_at - r.started_at) / 60))::numeric, 1)
                         from (select s.completed_at, s.started_at from public.submissions s
                               where s.org_id = p_org and s.project_id = any (projects) and s.received_at >= since
                                 and s.completed_at > s.started_at and s.completed_at - s.started_at < interval '1 day'
                               order by s.received_at desc limit 5000) r),
      'open_queries', (select count(*) from public.submission_queries q
                       where q.org_id = p_org and q.project_id = any (projects) and q.status = 'open'),
      'answered_queries', (select count(*) from public.submission_queries q
                           where q.org_id = p_org and q.project_id = any (projects) and q.status = 'answered'),
      'resolution_hours', (select round((percentile_cont(0.5) within group (order by extract(epoch from q.resolved_at - q.created_at) / 3600))::numeric, 1)
                           from public.submission_queries q
                           where q.org_id = p_org and q.project_id = any (projects) and q.status = 'accepted' and q.resolved_at >= since),
      'not_imported', (select coalesce(sum(public.survey_not_imported(sv.id, null)), 0) from public.surveys sv
                       where sv.org_id = p_org and sv.project_id = any (projects)),
      'by_source', (select coalesce(jsonb_object_agg(src, n), '{}'::jsonb)
                    from (select x.source as src, sum(x.received) as n from public.submission_stats x
                          where x.org_id = p_org and x.project_id = any (projects) and x.day >= since group by 1) y))
    from public.submission_stats st
    where st.org_id = p_org and st.project_id = any (projects) and st.day >= since
  ));

  -- Avancement par enquête publiée.
  result := result || jsonb_build_object('surveys', (
    select coalesce(jsonb_agg(x order by x ->> 'last_at' desc nulls last), '[]'::jsonb) from (
      select jsonb_build_object(
        'id', s.id, 'title', s.title, 'project', rp.name, 'status', s.status, 'public', s.public_enabled,
        'public_max', s.public_max_submissions,
        'submissions', coalesce(sum(sb.received), 0),
        'submissions_period', coalesce(sum(sb.received) filter (where sb.day >= since), 0),
        'review', coalesce(sum(sb.review), 0),
        'agents', count(distinct sb.agent_id) filter (where sb.received > 0),
        -- Médiane sur les 2 000 fiches les plus récentes de l'enquête.
        'median_minutes', (select round((percentile_cont(0.5) within group (order by extract(epoch from r.completed_at - r.started_at) / 60))::numeric, 1)
                           from (select x.completed_at, x.started_at from public.submissions x
                                 where x.survey_id = s.id and x.completed_at > x.started_at and x.completed_at - x.started_at < interval '1 day'
                                 order by x.seq desc limit 2000) r),
        'first_at', min(sb.first_received_at),
        'last_at', max(sb.last_received_at),
        'open_queries', (select count(*) from public.submission_queries q where q.survey_id = s.id and q.status in ('open', 'answered'))
      ) as x
      from public.surveys s
      join public.research_projects rp on rp.id = s.project_id
      left join public.submission_stats sb on sb.survey_id = s.id
      where s.org_id = p_org and s.project_id = any (projects) and s.status <> 'draft'
      group by s.id, rp.name
      limit 100
    ) t
  ));

  -- Équipe de terrain : productivité et signaux de qualité (researcher et plus).
  if can_field then
    result := result || jsonb_build_object('agents_total', (
      select jsonb_build_object(
        'agents', count(*),
        'active', count(*) filter (where exists (
          select 1 from public.submission_stats st where st.agent_id = a.id and st.day >= since and st.received > 0)))
      from public.field_agents a
      where a.org_id = p_org and a.project_id = any (projects) and a.revoked_at is null
    ));
    -- Les 500 agents les plus productifs de la période (une équipe nationale en compte des
    -- dizaines de milliers : la liste complète est dans l'écran de collecte).
    result := result || jsonb_build_object('agents', (
      with medians as (
        select sv.id as survey_id, m.med, m.n
        from public.surveys sv
        cross join lateral (
          select percentile_cont(0.5) within group (order by extract(epoch from r.completed_at - r.started_at)) as med, count(*) as n
          from (select x.completed_at, x.started_at from public.submissions x
                where x.survey_id = sv.id and x.completed_at > x.started_at and x.completed_at - x.started_at < interval '1 day'
                order by x.seq desc limit 2000) r
        ) m
        where sv.org_id = p_org and sv.project_id = any (projects) and sv.status <> 'draft'
      ), counts as (
        select st.agent_id,
               sum(st.received) filter (where st.day >= since) as submissions,
               count(distinct st.day) filter (where st.day >= since and st.received > 0) as active_days,
               sum(st.review) filter (where st.day >= since) as review,
               max(st.last_received_at) as last_submission_at
        from public.submission_stats st
        where st.org_id = p_org and st.project_id = any (projects) and st.agent_id is not null
        group by st.agent_id
      ), top as (
        select a.id, a.display_name, a.role, rp.name as project, a.revoked_at is not null as revoked, a.last_seen_at,
               coalesce(c.submissions, 0) as submissions, coalesce(c.active_days, 0) as active_days,
               coalesce(c.review, 0) as review, c.last_submission_at
        from public.field_agents a
        join public.research_projects rp on rp.id = a.project_id
        left join counts c on c.agent_id = a.id
        where a.org_id = p_org and a.project_id = any (projects)
        order by coalesce(c.submissions, 0) desc, a.display_name
        limit 500
      ), per as (
        select t.*, smp.median_minutes, smp.too_short
        from top t
        cross join lateral (
          select round((percentile_cont(0.5) within group (order by extract(epoch from r.completed_at - r.started_at) / 60)
                   filter (where r.completed_at > r.started_at and r.completed_at - r.started_at < interval '1 day'))::numeric, 1) as median_minutes,
                 count(*) filter (where m.n >= 10 and r.completed_at > r.started_at
                                  and extract(epoch from r.completed_at - r.started_at) < m.med / 3) as too_short
          from (select s.survey_id, s.completed_at, s.started_at from public.submissions s
                where s.agent_id = t.id and s.received_at >= since
                order by s.received_at desc limit 500) r
          left join medians m on m.survey_id = r.survey_id
        ) smp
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
        'used', public.org_submissions_since(p_org, date_trunc('month', now())::date),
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

-- Tableau de bord de la plateforme (idem).
create or replace function public.platform_dashboard(p_days integer default 30)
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
      select st.day, sum(st.received) as n from public.submission_stats st where st.day >= series_since group by 1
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
                 public.org_submissions_since(o.id, date_trunc('month', now())::date),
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

-- Alertes d'une organisation (repris de 20261215090000_monitoring.sql).
create or replace function public.org_alerts(p_org uuid)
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
  used := public.org_submissions_since(p_org, date_trunc('month', now())::date);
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
  cross join lateral (select coalesce(sum(st.received), 0) cnt from public.submission_stats st where st.survey_id = s.id and st.source = 'public') n
  where s.org_id = p_org and s.public_enabled and n.cnt >= s.public_max_submissions * 0.9;

  return query
  select 'info', 'collect.agent_silent', format('%s n''a rien envoyé depuis 3 jours', a.display_name), a.id
  from public.field_agents a
  where a.org_id = p_org and a.revoked_at is null and a.role = 'enumerator'
    and exists (select 1 from public.survey_assignments sa join public.surveys s on s.id = sa.survey_id
                where sa.agent_id = a.id and s.status = 'open')
    and coalesce((select max(st.last_received_at) from public.submission_stats st where st.agent_id = a.id), a.created_at)
        < now() - interval '3 days';

  return query
  select 'info', 'collect.not_imported', format('« %s » : %s fiches reçues pas encore importées', s.title, n.cnt), s.id
  from public.surveys s
  cross join lateral (select public.survey_not_imported(s.id, current_date - 7) cnt) n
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
-- Droits
-- ---------------------------------------------------------------------------
revoke execute on function
  public.submission_stats_apply(uuid, uuid, uuid, uuid, public.submission_source, timestamptz, public.submission_status, integer, timestamptz, timestamptz, integer),
  public.submission_stats_trigger(),
  public.collect_signal_due(uuid),
  public.survey_not_imported(uuid, date),
  public.org_submissions_since(uuid, date),
  public.survey_submission_summary(uuid),
  public.project_submission_counts(uuid)
  from public, anon;
revoke execute on function
  public.submission_stats_apply(uuid, uuid, uuid, uuid, public.submission_source, timestamptz, public.submission_status, integer, timestamptz, timestamptz, integer),
  public.submission_stats_trigger(),
  public.collect_signal_due(uuid),
  public.survey_not_imported(uuid, date),
  public.org_submissions_since(uuid, date)
  from authenticated;
grant execute on function public.survey_submission_summary(uuid), public.project_submission_counts(uuid) to authenticated;
