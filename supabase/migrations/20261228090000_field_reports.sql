-- Signalements de terrain et information du superviseur (ADR 0022).
--
-- * field_reports : une remarque envoyée depuis le téléphone pendant l'enquête (refus,
--   ménage absent, accès, sécurité, problème de questionnaire ou de matériel). Elle part
--   chez le superviseur de l'équipe de l'enquêteur dans cette enquête (copié au moment de
--   l'envoi) et chez les chercheurs (notification « collect.field_report »).
-- * field_team_activity : sur le téléphone du superviseur, les signalements de son équipe
--   ET les demandes de correction faites sur les fiches de son équipe (message, questions
--   concernées, état, note de l'enquêteur). Jamais les réponses elles-mêmes (ADR 0019).
-- * Le superviseur marque un signalement « vu » ou « réglé » ; le chercheur aussi.

create table public.field_reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  survey_id uuid not null,
  agent_id uuid not null references public.field_agents (id) on delete cascade,
  -- Superviseur de l'équipe au moment de l'envoi (l'équipe peut changer ensuite).
  supervisor_id uuid references public.field_agents (id) on delete set null,
  -- Identifiant créé par le téléphone : un renvoi après coupure réseau ne double rien.
  client_id uuid not null,
  kind text not null check (kind in ('refusal', 'absent', 'access', 'safety', 'questionnaire', 'equipment', 'other')),
  message text not null check (char_length(btrim(message)) between 1 and 1000),
  status text not null default 'open' check (status in ('open', 'seen', 'resolved')),
  handled_note text not null default '' check (char_length(handled_note) <= 1000),
  handled_by_agent uuid references public.field_agents (id) on delete set null,
  handled_by uuid references public.profiles (id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (agent_id, client_id),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade,
  foreign key (org_id, survey_id) references public.surveys (org_id, id) on delete cascade
);
create index field_reports_survey_idx on public.field_reports (survey_id, created_at desc);
create index field_reports_project_idx on public.field_reports (org_id, project_id);
create index field_reports_supervisor_idx on public.field_reports (supervisor_id) where supervisor_id is not null;
create index field_reports_handled_by_agent_idx on public.field_reports (handled_by_agent) where handled_by_agent is not null;
create index field_reports_handled_by_idx on public.field_reports (handled_by) where handled_by is not null;

alter table public.field_reports enable row level security;

-- Lus par ceux qui lisent les fiches ; écrits par les fonctions ci-dessous seulement.
create policy field_reports_select on public.field_reports for select to authenticated
  using ((select public.can_read_submissions(org_id, project_id)));

revoke all on public.field_reports from anon, authenticated;
grant select on public.field_reports to authenticated;

-- ---------------------------------------------------------------------------
-- Téléphone : envoyer un signalement (enquêteur attribué ou superviseur de l'enquête)
-- ---------------------------------------------------------------------------
create function public.field_report(p_client uuid, p_survey uuid, p_kind text, p_message text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_agent uuid := public.current_field_agent();
  v_survey public.surveys%rowtype;
  v_supervisor uuid;
  v_message text := btrim(coalesce(p_message, ''));
  v_id uuid;
begin
  if v_agent is null then
    raise exception 'no field access' using errcode = '42501';
  end if;
  if p_client is null then
    raise exception 'bad_report: client id required' using errcode = '22023';
  end if;
  select id into v_id from public.field_reports where agent_id = v_agent and client_id = p_client;
  if found then
    return v_id;
  end if;
  select * into v_survey from public.surveys where id = p_survey;
  if not found then
    raise exception 'survey not found' using errcode = 'P0002';
  end if;
  -- Enquêteur attribué : le superviseur de son équipe ; superviseur de l'enquête : lui-même
  -- (le signalement va alors aux chercheurs seulement).
  select sa.supervisor_id into v_supervisor from public.survey_assignments sa
    where sa.survey_id = p_survey and sa.agent_id = v_agent;
  if not found then
    if not exists (select 1 from public.survey_supervisors ss where ss.survey_id = p_survey and ss.agent_id = v_agent) then
      raise exception 'survey not found' using errcode = 'P0002';
    end if;
    v_supervisor := null;
  end if;
  if p_kind is null or p_kind not in ('refusal', 'absent', 'access', 'safety', 'questionnaire', 'equipment', 'other') then
    raise exception 'bad_report: unknown kind' using errcode = '22023';
  end if;
  if char_length(v_message) not between 1 and 1000 then
    raise exception 'bad_report: message between 1 and 1000 characters' using errcode = '22023';
  end if;
  -- 50 signalements par jour et par personne : protège la boîte du superviseur.
  if (select count(*) from public.field_reports where agent_id = v_agent and created_at > now() - interval '1 day') >= 50 then
    raise exception 'too_many_reports' using errcode = '54000';
  end if;
  insert into public.field_reports (org_id, project_id, survey_id, agent_id, supervisor_id, client_id, kind, message)
  values (v_survey.org_id, v_survey.project_id, v_survey.id, v_agent, v_supervisor, p_client, p_kind, v_message)
  returning id into v_id;
  update public.field_agents set last_seen_at = now() where id = v_agent;
  return v_id;
end;
$$;

-- Signalements envoyés par la personne connectée (30 derniers jours) : leur suite.
create function public.field_my_reports()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'clientId', r.client_id, 'surveyId', r.survey_id, 'surveyTitle', s.title,
      'kind', r.kind, 'message', r.message, 'status', r.status, 'note', r.handled_note,
      'createdAt', r.created_at, 'handledAt', r.handled_at
    ) order by r.created_at desc), '[]'::jsonb)
  from public.field_reports r
  join public.surveys s on s.id = r.survey_id
  where r.agent_id = public.current_field_agent()
    and r.created_at > now() - interval '30 days';
$$;

-- ---------------------------------------------------------------------------
-- Téléphone du superviseur : ce qui se passe dans ses équipes
-- ---------------------------------------------------------------------------
create function public.field_team_activity()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select a.id from public.field_agents a
    where a.id = public.current_field_agent() and a.role = 'supervisor'
  ),
  team as (
    -- (enquête, enquêteur) encadrés aujourd'hui par le superviseur.
    select sa.survey_id, sa.agent_id from public.survey_assignments sa join me on sa.supervisor_id = me.id
  ),
  reports as (
    select r.* from public.field_reports r, me
    where (r.supervisor_id = me.id or exists (select 1 from team t where t.survey_id = r.survey_id and t.agent_id = r.agent_id))
      and (r.status <> 'resolved' or r.created_at > now() - interval '14 days')
  ),
  queries as (
    select q.*, sub.agent_id as author_id, sub.version
    from public.submission_queries q
    join public.submissions sub on sub.id = q.submission_id
    where exists (select 1 from team t where t.survey_id = q.survey_id and (t.agent_id = sub.agent_id or t.agent_id = q.agent_id))
      and (q.status in ('open', 'answered') or q.updated_at > now() - interval '14 days')
  )
  select jsonb_build_object(
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', r.id, 'surveyId', r.survey_id, 'surveyTitle', s.title,
          'agentName', a.display_name, 'agentPseudonym', a.pseudonym,
          'kind', r.kind, 'message', r.message, 'status', r.status, 'note', r.handled_note,
          'createdAt', r.created_at, 'handledAt', r.handled_at
        ) order by (r.status = 'open') desc, r.created_at desc)
      from reports r
      join public.surveys s on s.id = r.survey_id
      join public.field_agents a on a.id = r.agent_id), '[]'::jsonb),
    'queries', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', q.id, 'surveyId', q.survey_id, 'surveyTitle', s.title,
          'agentName', coalesce(target.display_name, author.display_name), 'agentPseudonym', coalesce(target.pseudonym, author.pseudonym),
          'message', q.message, 'status', q.status, 'note', q.response_note,
          -- Libellés des questions concernées, jamais les valeurs.
          'questions', coalesce((
            select jsonb_agg(coalesce(item ->> 'label', item ->> 'name'))
            from public.survey_versions v, jsonb_array_elements(v.definition -> 'questions') item
            where v.survey_id = q.survey_id and v.version = q.version and item ->> 'name' = any (q.fields)), to_jsonb(q.fields)),
          'createdAt', q.created_at, 'answeredAt', q.answered_at, 'resolvedAt', q.resolved_at
        ) order by (q.status = 'open') desc, q.created_at desc)
      from queries q
      join public.surveys s on s.id = q.survey_id
      left join public.field_agents author on author.id = q.author_id
      left join public.field_agents target on target.id = q.agent_id), '[]'::jsonb)
  )
  from me;
$$;

-- Le superviseur marque un signalement de son équipe « vu » ou « réglé » (avec une note).
create function public.field_handle_report(p_report uuid, p_status text, p_note text default '')
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_agent uuid := public.current_field_agent();
  r public.field_reports%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
begin
  if v_agent is null or not exists (select 1 from public.field_agents where id = v_agent and role = 'supervisor') then
    raise exception 'no field access' using errcode = '42501';
  end if;
  select * into r from public.field_reports where id = p_report for update;
  if not found or not (
    r.supervisor_id = v_agent
    or exists (select 1 from public.survey_assignments sa where sa.survey_id = r.survey_id and sa.agent_id = r.agent_id and sa.supervisor_id = v_agent)
  ) then
    raise exception 'report not found' using errcode = 'P0002';
  end if;
  if p_status not in ('seen', 'resolved') then
    raise exception 'bad_status' using errcode = '22023';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'bad_note: note too long' using errcode = '22023';
  end if;
  update public.field_reports
    set status = p_status, handled_note = case when v_note = '' then handled_note else v_note end,
        handled_by_agent = v_agent, handled_by = null, handled_at = now()
    where id = r.id;
  return p_status;
end;
$$;

-- Le chercheur (researcher et plus) traite un signalement depuis l'écran de l'enquête.
create function public.handle_field_report(p_report uuid, p_status text, p_note text default '')
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r public.field_reports%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
begin
  select * into r from public.field_reports where id = p_report for update;
  if not found or not public.can_manage_field(r.org_id, r.project_id) then
    raise exception 'report not found' using errcode = 'P0002';
  end if;
  if p_status not in ('open', 'seen', 'resolved') then
    raise exception 'bad_status' using errcode = '22023';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'bad_note: note too long' using errcode = '22023';
  end if;
  update public.field_reports
    set status = p_status, handled_note = case when v_note = '' then handled_note else v_note end,
        handled_by = (select auth.uid()), handled_by_agent = null,
        handled_at = case when p_status = 'open' then null else now() end
    where id = r.id;
  return p_status;
end;
$$;

-- ---------------------------------------------------------------------------
-- Notification des chercheurs et écran en direct
-- ---------------------------------------------------------------------------
create function public.notify_field_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_survey text;
begin
  select title into v_survey from public.surveys where id = new.survey_id;
  perform public.notify_org(new.org_id, 'researcher', 'collect.field_report', new.survey_id,
    jsonb_build_object('survey', v_survey, 'kind', new.kind), '/app/collect', null);
  return null;
end;
$$;
create trigger notify_field_report after insert on public.field_reports
  for each row execute function public.notify_field_report();

create trigger field_reports_collect_signal after insert or update or delete on public.field_reports
  for each row execute function public.collect_signal_trigger();

revoke execute on function
  public.field_report(uuid, uuid, text, text),
  public.field_my_reports(),
  public.field_team_activity(),
  public.field_handle_report(uuid, text, text),
  public.handle_field_report(uuid, text, text),
  public.notify_field_report()
  from public, anon;
revoke execute on function public.notify_field_report() from authenticated;
grant execute on function
  public.field_report(uuid, uuid, text, text),
  public.field_my_reports(),
  public.field_team_activity(),
  public.field_handle_report(uuid, text, text),
  public.handle_field_report(uuid, text, text)
  to authenticated;
