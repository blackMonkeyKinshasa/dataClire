-- Quotas de fiches et renvoi d'une fiche déjà envoyée (ADR 0030).
--
-- Quotas (facultatifs, par enquête) :
--   * survey_supervisors.quota : fiches attendues de toute l'équipe du superviseur ;
--   * survey_assignments.quota : fiches attendues d'un enquêteur.
--   Null = pas de quota. Le chercheur (researcher et plus) règle tous les quotas ; le
--   superviseur de terrain règle ceux des enquêteurs de SON équipe, depuis son téléphone.
--   Règle : la somme des quotas des enquêteurs d'une équipe ne dépasse jamais le quota de
--   leur superviseur (contrôlée par des déclencheurs, quel que soit le chemin d'écriture).
--   Au-delà d'un quota, la fiche est reçue quand même (rien n'est perdu) mais marquée
--   « à vérifier » (over_quota / team_over_quota).
--
-- Renvoi (sans doublon) : une fiche est identifiée par l'UUID créé sur le téléphone.
--   * même contenu (même empreinte, actuelle ou ancienne) → « déjà reçue », rien n'est écrit ;
--   * contenu corrigé par le même auteur → nouvelle révision de LA MÊME fiche : l'ancienne
--     version part dans submission_revisions (jamais modifiée), la fiche passe « à vérifier »
--     (resubmitted). 20 révisions au plus par fiche. Jamais pour un lien public.

-- ---------------------------------------------------------------------------
-- Quotas
-- ---------------------------------------------------------------------------
alter table public.survey_supervisors add column quota integer check (quota between 1 and 10000000);
alter table public.survey_assignments add column quota integer check (quota between 1 and 10000000);

-- Somme des quotas de l'équipe (hors un enquêteur) ; 0 si aucune.
create function public.team_quota_sum(p_survey uuid, p_supervisor uuid, p_except uuid default null)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(sa.quota), 0) from public.survey_assignments sa
  where sa.survey_id = p_survey and sa.supervisor_id = p_supervisor
    and (p_except is null or sa.agent_id <> p_except);
$$;

-- Quota d'enquêteur : ne dépasse pas ce qui reste dans le quota de son équipe.
-- (security definer : le verrou sur le superviseur ne dépend pas des droits de l'appelant.)
create function public.survey_assignments_quota_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  team_quota integer;
  used bigint;
begin
  if new.quota is null or new.supervisor_id is null then
    return new;
  end if;
  -- Verrou sur le superviseur : deux réglages simultanés ne passent pas tous les deux.
  select ss.quota into team_quota from public.survey_supervisors ss
  where ss.survey_id = new.survey_id and ss.agent_id = new.supervisor_id
  for update;
  if team_quota is null then
    return new;
  end if;
  used := public.team_quota_sum(new.survey_id, new.supervisor_id, new.agent_id);
  if used + new.quota > team_quota then
    raise exception 'Quota de l''équipe dépassé : % fiche(s) restante(s) sur %', greatest(team_quota - used, 0), team_quota
      using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger survey_assignments_quota_guard before insert or update of quota, supervisor_id on public.survey_assignments
  for each row execute function public.survey_assignments_quota_guard();

-- Quota de superviseur : au moins la somme des quotas déjà donnés à son équipe.
create function public.survey_supervisors_quota_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  used bigint;
begin
  if new.quota is null then
    return new;
  end if;
  used := public.team_quota_sum(new.survey_id, new.agent_id);
  if used > new.quota then
    raise exception 'Quota du superviseur trop bas : son équipe a déjà % fiche(s) en quotas', used
      using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger survey_supervisors_quota_guard before insert or update of quota on public.survey_supervisors
  for each row execute function public.survey_supervisors_quota_guard();

-- Régler un quota (null = le retirer). Chercheur : tout le monde de l'enquête.
-- Superviseur de terrain : les enquêteurs de son équipe dans cette enquête.
create function public.set_field_quota(p_survey uuid, p_agent uuid, p_quota integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.surveys;
  target public.field_agents;
  me uuid;
begin
  if p_quota is not null and (p_quota < 1 or p_quota > 10000000) then
    raise exception 'Quota : entre 1 et 10 000 000 fiches' using errcode = '22023';
  end if;
  select * into s from public.surveys where id = p_survey;
  select * into target from public.field_agents
  where id = p_agent and s.id is not null and org_id = s.org_id and project_id = s.project_id;
  if s.id is null or target.id is null then
    raise exception 'Enquête ou personne introuvable' using errcode = 'P0002';
  end if;

  if not public.can_manage_field(s.org_id, s.project_id) then
    me := public.current_field_agent();
    if me is null or target.role <> 'enumerator'
       or not exists (select 1 from public.field_agents a where a.id = me and a.role = 'supervisor')
       or not exists (select 1 from public.survey_assignments sa
                      where sa.survey_id = p_survey and sa.agent_id = p_agent and sa.supervisor_id = me) then
      raise exception 'Quota : réservé au chercheur ou au superviseur de cet enquêteur' using errcode = '42501';
    end if;
  end if;

  if target.role = 'supervisor' then
    update public.survey_supervisors set quota = p_quota where survey_id = p_survey and agent_id = p_agent;
  else
    update public.survey_assignments set quota = p_quota where survey_id = p_survey and agent_id = p_agent;
  end if;
  if not found then
    raise exception 'Cette personne ne travaille pas sur cette enquête' using errcode = 'P0002';
  end if;
end;
$$;

-- Écran du chercheur en direct : un quota changé se voit.
drop trigger survey_assignments_collect_signal on public.survey_assignments;
create trigger survey_assignments_collect_signal after insert or delete or update of supervisor_id, quota on public.survey_assignments
  for each row execute function public.collect_signal_trigger();
create trigger survey_supervisors_quota_signal after update of quota on public.survey_supervisors
  for each row execute function public.collect_signal_trigger();

-- Fiches de l'enquête au-delà d'un quota (indices de vérification, jamais un refus).
create function public.quota_issues(p_survey uuid, p_agent uuid)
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
  if sa.quota is not null and (select count(*) from public.submissions sub
                               where sub.survey_id = p_survey and sub.agent_id = p_agent) >= sa.quota then
    issues := issues || '[{"question": "_quota", "issue": "over_quota"}]'::jsonb;
  end if;
  if sa.supervisor_id is not null then
    select ss.quota into team_quota from public.survey_supervisors ss
    where ss.survey_id = p_survey and ss.agent_id = sa.supervisor_id;
    if team_quota is not null and (
      select count(*) from public.submissions sub
      join public.survey_assignments mate on mate.survey_id = p_survey and mate.agent_id = sub.agent_id
      where sub.survey_id = p_survey and mate.supervisor_id = sa.supervisor_id) >= team_quota then
      issues := issues || '[{"question": "_quota", "issue": "team_over_quota"}]'::jsonb;
    end if;
  end if;
  return issues;
end;
$$;

-- ---------------------------------------------------------------------------
-- Renvoi d'une fiche : révisions
-- ---------------------------------------------------------------------------
alter table public.submissions add column revision integer not null default 1 check (revision between 1 and 21);
alter table public.submissions add column revised_at timestamptz;

-- Versions remplacées d'une fiche (jamais modifiées ; supprimées avec la fiche).
create table public.submission_revisions (
  submission_id uuid not null references public.submissions (id) on delete cascade,
  revision integer not null check (revision between 1 and 20),
  org_id uuid not null,
  project_id uuid not null,
  version integer not null,
  checksum text not null check (checksum ~ '^[0-9a-f]{64}$'),
  payload text not null check (octet_length(payload) <= 262144),
  answers jsonb not null,
  started_at timestamptz,
  completed_at timestamptz,
  received_at timestamptz not null,
  status public.submission_status not null,
  server_issues jsonb not null default '[]'::jsonb,
  replaced_at timestamptz not null default now(),
  primary key (submission_id, revision)
);
create index submission_revisions_checksum_idx on public.submission_revisions (submission_id, checksum);
create index submission_revisions_project_idx on public.submission_revisions (org_id, project_id);

alter table public.submission_revisions enable row level security;
create policy submission_revisions_select on public.submission_revisions for select to authenticated
  using (public.can_read_submissions(org_id, project_id));
revoke all on public.submission_revisions from anon, authenticated;
grant select on public.submission_revisions to authenticated;
grant select, insert, update, delete on public.submission_revisions to service_role;

create or replace function public.ingest_submission(
  p_element jsonb,
  p_source public.submission_source,
  p_agent uuid,
  p_expected_survey uuid,
  p_extra_issues jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  raw text := p_element ->> 'payload';
  sum text := lower(p_element ->> 'checksum');
  body jsonb;
  sub_id uuid;
  s public.surveys;
  sub_version integer;
  issues jsonb := coalesce(p_extra_issues, '[]'::jsonb);
  client jsonb := p_element -> 'issues';
  inserted integer;
  existing public.submissions;
begin
  if raw is null or sum is null then
    return jsonb_build_object('id', public.submission_ack_id(p_element), 'status', 'rejected', 'reason', 'malformed');
  end if;
  if octet_length(raw) > 262144 then
    return jsonb_build_object('id', '?', 'status', 'rejected', 'reason', 'too_large');
  end if;
  -- 1. Empreinte recalculée : le texte reçu est bien celui haché sur le téléphone.
  if encode(sha256(convert_to(raw, 'UTF8')), 'hex') <> sum then
    return jsonb_build_object('id', public.submission_ack_id(p_element), 'status', 'rejected', 'reason', 'checksum');
  end if;
  body := raw::jsonb;
  sub_id := (body ->> 'id')::uuid;
  sub_version := (body ->> 'version')::integer;
  if sub_id is null or sub_version is null or jsonb_typeof(body -> 'answers') is distinct from 'object' then
    return jsonb_build_object('id', coalesce(sub_id::text, '?'), 'status', 'rejected', 'reason', 'malformed');
  end if;

  -- 2. Enquête : celle attendue par l'appelant.
  if (body ->> 'surveyId')::uuid is distinct from p_expected_survey then
    return jsonb_build_object('id', sub_id, 'status', 'rejected', 'reason', 'wrong_survey');
  end if;
  select * into s from public.surveys where id = p_expected_survey;

  -- 3. Rien n'est perdu : version inconnue ou enquête fermée → « à vérifier ».
  if not exists (select 1 from public.survey_versions where survey_id = s.id and version = sub_version) then
    if not exists (select 1 from public.survey_versions where survey_id = s.id) then
      return jsonb_build_object('id', sub_id, 'status', 'rejected', 'reason', 'not_published');
    end if;
    issues := issues || '[{"question": "_form_version", "issue": "unknown_version"}]'::jsonb;
  end if;
  if s.status = 'closed' then
    issues := issues || '[{"question": "_survey", "issue": "survey_closed"}]'::jsonb;
  end if;
  if jsonb_typeof(client) is distinct from 'array' or pg_column_size(client) >= 32768 then
    client := '[]'::jsonb;
  end if;

  -- 4. Déjà reçue ? Verrou : deux renvois simultanés passent l'un après l'autre.
  select * into existing from public.submissions where id = sub_id for update;
  if existing.id is null then
    -- Quotas (ADR 0030) : au-delà, reçue mais à vérifier.
    if p_agent is not null then
      issues := issues || public.quota_issues(s.id, p_agent);
    end if;
    insert into public.submissions (
      id, org_id, project_id, survey_id, version, source, agent_id, submitted_by, checksum, payload,
      answers, started_at, completed_at, status, server_issues, client_issues
    )
    values (
      sub_id, s.org_id, s.project_id, s.id, sub_version, p_source, p_agent, caller, sum, raw,
      body -> 'answers', (body ->> 'startedAt')::timestamptz, (body ->> 'completedAt')::timestamptz,
      case when jsonb_array_length(issues) > 0 then 'review'::public.submission_status else 'received' end,
      issues, client
    )
    on conflict (id) do nothing;
    get diagnostics inserted = row_count;
    if inserted = 1 then
      return jsonb_build_object('id', sub_id, 'status', case when jsonb_array_length(issues) > 0 then 'review' else 'stored' end);
    end if;
    -- Insérée entre-temps par un envoi parallèle : on la relit.
    select * into existing from public.submissions where id = sub_id for update;
  end if;

  -- 5. Même id : seul son auteur peut la renvoyer, dans la même enquête.
  if existing.survey_id <> s.id
     or not (case when p_agent is not null then existing.agent_id is not distinct from p_agent
                  else existing.agent_id is null and existing.submitted_by is not distinct from caller end) then
    return jsonb_build_object('id', sub_id, 'status', 'rejected', 'reason', 'conflict');
  end if;
  -- Même contenu (version actuelle ou ancienne) : déjà reçue, rien n'est écrit.
  if existing.checksum = sum
     or exists (select 1 from public.submission_revisions r where r.submission_id = sub_id and r.checksum = sum) then
    return jsonb_build_object('id', sub_id, 'status', 'duplicate', 'revision', existing.revision);
  end if;
  if p_source = 'public' or existing.source = 'public' then
    return jsonb_build_object('id', sub_id, 'status', 'rejected', 'reason', 'conflict');
  end if;
  if existing.revision >= 21 then
    return jsonb_build_object('id', sub_id, 'status', 'rejected', 'reason', 'too_many_revisions');
  end if;

  -- 6. Fiche corrigée : l'ancienne version est gardée, la fiche passe à vérifier.
  insert into public.submission_revisions (
    submission_id, revision, org_id, project_id, version, checksum, payload, answers,
    started_at, completed_at, received_at, status, server_issues
  ) values (
    existing.id, existing.revision, existing.org_id, existing.project_id, existing.version, existing.checksum,
    existing.payload, existing.answers, existing.started_at, existing.completed_at,
    coalesce(existing.revised_at, existing.received_at), existing.status, existing.server_issues
  );
  -- Les indices de quota de la première réception restent valables.
  issues := issues
    || coalesce((select jsonb_agg(i) from jsonb_array_elements(existing.server_issues) i where i ->> 'question' = '_quota'), '[]'::jsonb)
    || '[{"question": "_revision", "issue": "resubmitted"}]'::jsonb;
  update public.submissions set
    version = sub_version, checksum = sum, payload = raw, answers = body -> 'answers',
    started_at = (body ->> 'startedAt')::timestamptz, completed_at = (body ->> 'completedAt')::timestamptz,
    status = 'review', server_issues = issues, client_issues = client,
    revision = existing.revision + 1, revised_at = now()
  where id = sub_id;
  return jsonb_build_object('id', sub_id, 'status', 'review', 'revision', existing.revision + 1);
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
       or invalid_parameter_value or numeric_value_out_of_range or invalid_binary_representation then
    return jsonb_build_object('id', coalesce(sub_id::text, '?'), 'status', 'rejected', 'reason', 'malformed');
end;
$$;

-- Écran du chercheur en direct : une fiche corrigée se voit.
create trigger submissions_revision_signal after update of revision on public.submissions
  for each row execute function public.collect_signal_trigger();

-- ---------------------------------------------------------------------------
-- Lecture côté téléphone : quotas et avancement
-- ---------------------------------------------------------------------------
drop function public.field_assigned_surveys();
create function public.field_assigned_surveys()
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
         (select count(*) from public.submissions sub where sub.survey_id = s.id and sub.agent_id = sa.agent_id)
  from public.survey_assignments sa
  join public.surveys s on s.id = sa.survey_id
  where sa.agent_id = public.current_field_agent() and s.status <> 'draft'
  order by s.title;
$$;

drop function public.field_my_teams();
create function public.field_my_teams()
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
         (select count(*) from public.submissions sub where sub.survey_id = s.id and sub.agent_id = e.id),
         (select max(sub.received_at) from public.submissions sub where sub.survey_id = s.id and sub.agent_id = e.id),
         sa.quota
  from public.survey_supervisors ss
  join public.field_agents me on me.id = ss.agent_id
  join public.surveys s on s.id = ss.survey_id
  left join public.survey_assignments sa on sa.survey_id = ss.survey_id and sa.supervisor_id = ss.agent_id
  left join public.field_agents e on e.id = sa.agent_id
  where me.id = public.current_field_agent() and me.role = 'supervisor' and s.status <> 'draft'
  order by s.title, s.id, e.display_name;
$$;

-- ---------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------
revoke execute on function
  public.team_quota_sum(uuid, uuid, uuid),
  public.survey_assignments_quota_guard(),
  public.survey_supervisors_quota_guard(),
  public.quota_issues(uuid, uuid),
  public.set_field_quota(uuid, uuid, integer),
  public.field_assigned_surveys(),
  public.field_my_teams()
  from public, anon;
revoke execute on function
  public.team_quota_sum(uuid, uuid, uuid),
  public.survey_assignments_quota_guard(),
  public.survey_supervisors_quota_guard(),
  public.quota_issues(uuid, uuid)
  from authenticated;
grant execute on function
  public.set_field_quota(uuid, uuid, integer),
  public.field_assigned_surveys(),
  public.field_my_teams()
  to authenticated;
