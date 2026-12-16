-- Demandes de correction sur les fiches reçues (« queries » de data management).
--
-- Un membre qui lit les fiches (analyst et plus) signale des valeurs douteuses d'une
-- fiche ; la demande part chez l'enquêteur qui l'a saisie, ou chez un autre enquêteur
-- du projet (choix réservé à researcher et plus, par exemple si le premier est
-- indisponible). L'enquêteur corrige les valeurs signalées, ou les confirme avec une
-- note, puis envoie. Le chercheur valide, redemande, confie à un autre ou annule.
--
-- La fiche reçue n'est JAMAIS modifiée (ADR 0010 §7) : les corrections validées
-- s'appliquent par-dessus, à l'affichage et à l'import dans un projet.

create type public.query_status as enum ('open', 'answered', 'accepted', 'cancelled');

create table public.submission_queries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  survey_id uuid not null,
  submission_id uuid not null references public.submissions (id) on delete cascade,
  -- Noms des questions signalées (variables du questionnaire).
  fields text[] not null check (cardinality(fields) between 1 and 200),
  message text not null check (char_length(btrim(message)) between 1 and 1000),
  -- Enquêteur chargé de la correction (celui de la fiche par défaut).
  agent_id uuid references public.field_agents (id) on delete set null,
  status public.query_status not null default 'open',
  -- Réponse de l'enquêteur : nouvelles valeurs (nom → valeur) et note.
  corrections jsonb not null default '{}'::jsonb
    check (jsonb_typeof(corrections) = 'object' and pg_column_size(corrections) < 65536),
  response_note text not null default '' check (char_length(response_note) <= 1000),
  answered_by uuid references public.field_agents (id) on delete set null,
  answered_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade,
  foreign key (org_id, survey_id) references public.surveys (org_id, id) on delete cascade
);
-- Une seule demande en cours par fiche (ouverte ou en attente de validation).
create unique index submission_queries_active_idx on public.submission_queries (submission_id)
  where status in ('open', 'answered');
create index submission_queries_submission_idx on public.submission_queries (submission_id);
create index submission_queries_survey_idx on public.submission_queries (survey_id, created_at);
create index submission_queries_project_idx on public.submission_queries (org_id, project_id);
create index submission_queries_agent_idx on public.submission_queries (agent_id) where agent_id is not null;
create index submission_queries_answered_by_idx on public.submission_queries (answered_by) where answered_by is not null;
create index submission_queries_created_by_idx on public.submission_queries (created_by) where created_by is not null;
create index submission_queries_resolved_by_idx on public.submission_queries (resolved_by) where resolved_by is not null;

alter table public.submission_queries enable row level security;

-- Lues par ceux qui lisent les fiches ; écrites par les fonctions ci-dessous seulement.
create policy submission_queries_select on public.submission_queries for select to authenticated
  using (public.can_read_submissions(org_id, project_id));

revoke all on public.submission_queries from anon, authenticated;
grant select on public.submission_queries to authenticated;

-- ---------------------------------------------------------------------------
-- Réponses de la fiche avec les corrections déjà validées, dans l'ordre.
-- ---------------------------------------------------------------------------
create function public.submission_current_answers(p_submission uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
  item record;
begin
  select s.answers into result from public.submissions s where s.id = p_submission;
  for item in
    select q.corrections from public.submission_queries q
    where q.submission_id = p_submission and q.status = 'accepted'
    order by q.resolved_at, q.created_at
  loop
    result := coalesce(result, '{}'::jsonb) || item.corrections;
  end loop;
  return result;
end;
$$;

-- Un enquêteur actif du projet peut recevoir une demande.
create function public.query_agent_ok(p_project uuid, p_agent uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.field_agents a
    where a.id = p_agent and a.project_id = p_project and a.revoked_at is null
  );
$$;

-- ---------------------------------------------------------------------------
-- Signaler des valeurs d'une fiche.
-- ---------------------------------------------------------------------------
create function public.create_submission_query(
  p_submission uuid,
  p_fields text[],
  p_message text,
  p_agent uuid default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  sub public.submissions%rowtype;
  v_agent uuid;
  v_fields text[];
  v_known text[];
  v_id uuid;
begin
  select * into sub from public.submissions where id = p_submission;
  if not found or not public.can_read_submissions(sub.org_id, sub.project_id) then
    raise exception 'submission not found' using errcode = 'P0002';
  end if;
  -- Confier à un autre enquêteur que celui de la fiche : researcher et plus.
  if p_agent is not null and p_agent is distinct from sub.agent_id
     and not public.can_manage_field(sub.org_id, sub.project_id) then
    raise exception 'only field managers can choose the enumerator' using errcode = '42501';
  end if;
  v_agent := coalesce(p_agent, sub.agent_id);
  if v_agent is null then
    raise exception 'no_agent: choose an enumerator for this record' using errcode = '22023';
  end if;
  if not public.query_agent_ok(sub.project_id, v_agent) then
    raise exception 'not_assignable: enumerator inactive or from another project' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct f order by f), '{}') into v_fields
  from unnest(p_fields) f where f is not null and btrim(f) <> '';
  if cardinality(v_fields) = 0 then
    raise exception 'no_field: flag at least one question' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct q ->> 'name'), '{}') into v_known
  from public.survey_versions v, jsonb_array_elements(v.definition -> 'questions') q
  where v.survey_id = sub.survey_id;
  if not v_fields <@ v_known then
    raise exception 'unknown_field: question not in the questionnaire' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_message, ''))) = 0 then
    raise exception 'no_message: explain what to check' using errcode = '22023';
  end if;

  begin
    insert into public.submission_queries (org_id, project_id, survey_id, submission_id, fields, message, agent_id)
    values (sub.org_id, sub.project_id, sub.survey_id, sub.id, v_fields, btrim(p_message), v_agent)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'query_exists: a request is already in progress for this record' using errcode = '22023';
  end;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Suivi par le chercheur : reassign | accept | reopen | cancel.
-- ---------------------------------------------------------------------------
create function public.update_submission_query(
  p_query uuid,
  p_action text,
  p_agent uuid default null,
  p_message text default null
)
returns public.query_status
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  q public.submission_queries%rowtype;
  manager boolean;
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
begin
  select * into q from public.submission_queries where id = p_query for update;
  if not found or not public.can_read_submissions(q.org_id, q.project_id) then
    raise exception 'query not found' using errcode = 'P0002';
  end if;
  manager := public.can_manage_field(q.org_id, q.project_id);
  -- Annuler sa propre demande : permis à son auteur ; le reste : researcher et plus.
  if not manager and not (p_action = 'cancel' and q.created_by = (select auth.uid())) then
    raise exception 'only field managers can follow up requests' using errcode = '42501';
  end if;
  if p_agent is not null and not public.query_agent_ok(q.project_id, p_agent) then
    raise exception 'not_assignable: enumerator inactive or from another project' using errcode = '22023';
  end if;

  if p_action = 'reassign' then
    if q.status <> 'open' or p_agent is null then
      raise exception 'bad_state: only an open request can be reassigned' using errcode = '22023';
    end if;
    update public.submission_queries
      set agent_id = p_agent, message = coalesce(v_message, q.message), updated_at = now()
      where id = q.id;
    return 'open';
  elsif p_action = 'accept' then
    if q.status <> 'answered' then
      raise exception 'bad_state: nothing to validate' using errcode = '22023';
    end if;
    update public.submission_queries
      set status = 'accepted', resolved_by = (select auth.uid()), resolved_at = now(), updated_at = now()
      where id = q.id;
    return 'accepted';
  elsif p_action = 'reopen' then
    if q.status <> 'answered' then
      raise exception 'bad_state: only an answered request can be sent back' using errcode = '22023';
    end if;
    update public.submission_queries
      set status = 'open', message = coalesce(v_message, q.message), agent_id = coalesce(p_agent, q.agent_id),
          corrections = '{}'::jsonb, response_note = '', answered_by = null, answered_at = null, updated_at = now()
      where id = q.id;
    return 'open';
  elsif p_action = 'cancel' then
    if q.status not in ('open', 'answered') then
      raise exception 'bad_state: request already closed' using errcode = '22023';
    end if;
    update public.submission_queries
      set status = 'cancelled', resolved_by = (select auth.uid()), resolved_at = now(), updated_at = now()
      where id = q.id;
    return 'cancelled';
  end if;
  raise exception 'bad_action' using errcode = '22023';
end;
$$;

-- ---------------------------------------------------------------------------
-- Côté téléphone : demandes à traiter par l'enquêteur connecté.
-- ---------------------------------------------------------------------------
create function public.field_open_queries()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id,
      'submissionId', q.submission_id,
      'surveyId', q.survey_id,
      'surveyTitle', s.title,
      'version', sub.version,
      'message', q.message,
      'fields', to_jsonb(q.fields),
      'answers', public.submission_current_answers(sub.id),
      'questions', coalesce(
        (select v.definition -> 'questions' from public.survey_versions v
          where v.survey_id = q.survey_id and v.version = sub.version),
        (select v.definition -> 'questions' from public.survey_versions v
          where v.survey_id = q.survey_id order by v.version desc limit 1),
        '[]'::jsonb),
      'enteredBy', a.display_name,
      'completedAt', sub.completed_at,
      'requestedAt', q.updated_at
    ) order by q.created_at), '[]'::jsonb)
  from public.submission_queries q
  join public.submissions sub on sub.id = q.submission_id
  join public.surveys s on s.id = q.survey_id
  left join public.field_agents a on a.id = sub.agent_id
  where q.status = 'open'
    and q.agent_id is not null
    and q.agent_id = public.current_field_agent();
$$;

-- Réponse de l'enquêteur : corrections (nom → valeur) et/ou note. Renvoie 'answered',
-- ou 'closed' si la demande n'est plus pour lui (annulée, confiée à un autre) : le
-- téléphone l'oublie alors. Un renvoi après coupure réseau est sans effet.
create function public.answer_submission_query(p_query uuid, p_corrections jsonb, p_note text default '')
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_agent uuid := public.current_field_agent();
  q public.submission_queries%rowtype;
  v_corrections jsonb := coalesce(p_corrections, '{}'::jsonb);
  v_note text := btrim(coalesce(p_note, ''));
begin
  if v_agent is null then
    raise exception 'no field access' using errcode = '42501';
  end if;
  select * into q from public.submission_queries where id = p_query for update;
  if not found then
    return 'closed';
  end if;
  if q.status = 'answered' and q.answered_by = v_agent then
    return 'answered';
  end if;
  if q.status <> 'open' or q.agent_id is distinct from v_agent then
    return 'closed';
  end if;
  if jsonb_typeof(v_corrections) <> 'object' then
    raise exception 'bad_answer: corrections must be an object' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(v_corrections) k where not k = any (q.fields)) then
    raise exception 'bad_answer: only flagged questions can be corrected' using errcode = '22023';
  end if;
  if v_corrections = '{}'::jsonb and v_note = '' then
    raise exception 'empty_answer: correct a value or explain why it is right' using errcode = '22023';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'bad_answer: note too long' using errcode = '22023';
  end if;
  update public.submission_queries
    set status = 'answered', corrections = v_corrections, response_note = v_note,
        answered_by = v_agent, answered_at = now(), updated_at = now()
    where id = q.id;
  update public.field_agents set last_seen_at = now() where id = v_agent;
  return 'answered';
end;
$$;

-- Écran du chercheur en direct (voir 20261216110000_collect_live.sql).
create trigger submission_queries_collect_signal after insert or update or delete on public.submission_queries
  for each row execute function public.collect_signal_trigger();

revoke execute on function
  public.submission_current_answers(uuid),
  public.query_agent_ok(uuid, uuid),
  public.create_submission_query(uuid, text[], text, uuid),
  public.update_submission_query(uuid, text, uuid, text),
  public.field_open_queries(),
  public.answer_submission_query(uuid, jsonb, text)
  from public, anon;
revoke execute on function public.submission_current_answers(uuid), public.query_agent_ok(uuid, uuid)
  from authenticated;
grant execute on function
  public.create_submission_query(uuid, text[], text, uuid),
  public.update_submission_query(uuid, text, uuid, text),
  public.field_open_queries(),
  public.answer_submission_query(uuid, jsonb, text)
  to authenticated;
