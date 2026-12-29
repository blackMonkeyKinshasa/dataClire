-- Suivi de patients (ADR 0035) : une enquête « de suivi » garde une liste de dossiers
-- (patients, ménages, participants) et chaque fiche reçue est une visite d'un dossier.
--
-- * surveys.follow_up / follow_up_days / follow_up_keys : enquête de suivi, rythme des
--   visites (jours) et variables suivies (6 au plus, montrées sur le téléphone et en
--   courbes chez le chercheur).
-- * follow_up_cases : les dossiers d'une enquête (code unique, nom affiché, données de
--   départ importées, infirmière ou enquêteur responsable, actif ou clos).
-- * case_visits : visites passées importées (historique d'avant Moko), jamais modifiées.
-- * La fiche porte son dossier dans les réponses, sous la clé réservée `_case`, comme la
--   zone (ADR 0032) : protégée par l'empreinte. Un nouveau patient inscrit sur le
--   téléphone porte aussi `_case_code` et `_case_label` : la base crée le dossier.
--   Dossier inconnu, d'une autre infirmière ou clos : fiche reçue, à vérifier.
-- Données de santé : lecture réservée à qui lit les données reçues (analyste et plus),
-- écriture par fonctions réservées au chercheur, téléphone limité à ses dossiers.

alter table public.surveys add column follow_up boolean not null default false;
alter table public.surveys add column follow_up_days integer check (follow_up_days between 1 and 366);
alter table public.surveys add column follow_up_keys text[] not null default '{}'
  check (cardinality(follow_up_keys) <= 6);
-- Lecture des enquêtes colonne par colonne (migration 20261214090000) : ajouter les nouvelles.
-- Écriture seulement par set_follow_up (chercheur du projet).
grant select (follow_up, follow_up_days, follow_up_keys) on public.surveys to authenticated;

-- ---------------------------------------------------------------------------
-- Dossiers et visites importées
-- ---------------------------------------------------------------------------
create table public.follow_up_cases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  survey_id uuid not null,
  code text not null check (char_length(code) between 1 and 64 and code !~ '[[:cntrl:]]' and code = btrim(code)),
  label text not null default '' check (char_length(label) <= 200 and label !~ '[[:cntrl:]]'),
  attributes jsonb not null default '{}'::jsonb
    check (jsonb_typeof(attributes) = 'object' and pg_column_size(attributes) < 16384),
  agent_id uuid references public.field_agents (id) on delete set null,
  status text not null default 'active' check (status in ('active', 'closed')),
  enrolled_on date,
  enrolled_by_agent uuid references public.field_agents (id) on delete set null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (survey_id, code),
  foreign key (org_id, survey_id) references public.surveys (org_id, id) on delete cascade
);
create index follow_up_cases_agent_idx on public.follow_up_cases (survey_id, agent_id);

create table public.case_visits (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  survey_id uuid not null references public.surveys (id) on delete cascade,
  case_id uuid not null references public.follow_up_cases (id) on delete cascade,
  visit_date date not null,
  "values" jsonb not null check (jsonb_typeof("values") = 'object' and pg_column_size("values") < 16384),
  imported_at timestamptz not null default now()
);
-- Réimporter le même fichier n'ajoute rien.
create unique index case_visits_unique_idx on public.case_visits (case_id, visit_date, md5("values"::text));
create index case_visits_survey_idx on public.case_visits (survey_id, visit_date);

alter table public.submissions add column case_id uuid references public.follow_up_cases (id) on delete set null;
create index submissions_case_idx on public.submissions (case_id, received_at) where case_id is not null;

alter table public.follow_up_cases enable row level security;
alter table public.case_visits enable row level security;
create policy follow_up_cases_select on public.follow_up_cases for select to authenticated
  using (public.can_read_submissions(org_id, project_id));
create policy case_visits_select on public.case_visits for select to authenticated
  using (exists (select 1 from public.surveys s where s.id = survey_id and public.can_read_submissions(s.org_id, s.project_id)));
revoke all on public.follow_up_cases, public.case_visits from anon, authenticated;
grant select on public.follow_up_cases, public.case_visits to authenticated;
grant select, insert, update, delete on public.follow_up_cases, public.case_visits to service_role;

-- Enquête du chercheur, ou erreur.
create function public.follow_up_survey(p_survey uuid)
returns public.surveys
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
    raise exception 'Suivi : réservé au chercheur du projet' using errcode = '42501';
  end if;
  return s;
end;
$$;

-- Réglages : suivi actif, rythme des visites, variables suivies (noms de questions).
create function public.set_follow_up(p_survey uuid, p_enabled boolean, p_days integer, p_keys text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.surveys := public.follow_up_survey(p_survey);
  keys text[] := coalesce(p_keys, '{}');
begin
  if cardinality(keys) > 6 or exists (select 1 from unnest(keys) k where k !~ '^[A-Za-z][A-Za-z0-9_]{0,63}$') then
    raise exception 'Variables suivies : 6 noms de questions au plus' using errcode = '22023';
  end if;
  update public.surveys
     set follow_up = coalesce(p_enabled, false), follow_up_days = p_days, follow_up_keys = keys
   where id = s.id;
end;
$$;

-- Import (ou mise à jour) des dossiers par lots de 5 000 : code, nom, données de départ,
-- personne responsable (identifiant d'une personne de terrain de l'enquête), date d'entrée.
create function public.import_follow_up_cases(p_survey uuid, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.surveys := public.follow_up_survey(p_survey);
  r jsonb;
  agent uuid;
  created integer := 0;
  updated integer := 0;
  was_new boolean;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'Dossiers : 5 000 lignes au plus par envoi' using errcode = '22023';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    agent := null;
    if nullif(r ->> 'agentId', '') is not null then
      agent := (r ->> 'agentId')::uuid;
      if not exists (select 1 from public.survey_assignments a where a.survey_id = s.id and a.agent_id = agent) then
        raise exception 'Dossier % : cette personne ne travaille pas sur l''enquête', r ->> 'code' using errcode = 'P0002';
      end if;
    end if;
    insert into public.follow_up_cases (org_id, project_id, survey_id, code, label, attributes, agent_id, enrolled_on)
    values (s.org_id, s.project_id, s.id, btrim(r ->> 'code'), coalesce(r ->> 'label', ''),
            coalesce(r -> 'attributes', '{}'::jsonb), agent, nullif(r ->> 'enrolledOn', '')::date)
    on conflict (survey_id, code) do update set
      label = case when excluded.label <> '' then excluded.label else public.follow_up_cases.label end,
      attributes = public.follow_up_cases.attributes || excluded.attributes,
      agent_id = coalesce(excluded.agent_id, public.follow_up_cases.agent_id),
      enrolled_on = coalesce(excluded.enrolled_on, public.follow_up_cases.enrolled_on)
    returning (xmax = 0) into was_new;
    if was_new then created := created + 1; else updated := updated + 1; end if;
  end loop;
  return jsonb_build_object('created', created, 'updated', updated,
    'cases', (select count(*) from public.follow_up_cases c where c.survey_id = s.id));
end;
$$;

-- Visites passées (historique d'avant Moko) : code du dossier, date, valeurs.
-- Codes inconnus renvoyés, jamais créés ici ; une visite déjà importée est ignorée.
create function public.import_case_visits(p_survey uuid, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.surveys := public.follow_up_survey(p_survey);
  r jsonb;
  c uuid;
  added integer := 0;
  n integer;
  unknown text[] := '{}';
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'Visites : 5 000 lignes au plus par envoi' using errcode = '22023';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    select id into c from public.follow_up_cases where survey_id = s.id and code = btrim(r ->> 'code');
    if c is null then
      if cardinality(unknown) < 100 then unknown := unknown || (r ->> 'code'); end if;
      continue;
    end if;
    insert into public.case_visits (org_id, survey_id, case_id, visit_date, "values")
    values (s.org_id, s.id, c, (r ->> 'date')::date, coalesce(r -> 'values', '{}'::jsonb))
    on conflict do nothing;
    get diagnostics n = row_count;
    added := added + n;
  end loop;
  return jsonb_build_object('added', added, 'unknown', to_jsonb(unknown));
end;
$$;

-- Personne responsable d'un dossier (null : toute l'équipe de l'enquête).
create function public.set_case_agent(p_case uuid, p_agent uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.follow_up_cases;
  s public.surveys;
begin
  select * into c from public.follow_up_cases where id = p_case;
  if c.id is null then
    raise exception 'Dossier introuvable' using errcode = 'P0002';
  end if;
  s := public.follow_up_survey(c.survey_id);
  if p_agent is not null and not exists (select 1 from public.survey_assignments a where a.survey_id = s.id and a.agent_id = p_agent) then
    raise exception 'Cette personne ne travaille pas sur cette enquête' using errcode = 'P0002';
  end if;
  update public.follow_up_cases set agent_id = p_agent where id = c.id;
end;
$$;

-- Clore (sortie d'étude, décès, perdu de vue) ou rouvrir un dossier.
create function public.set_case_status(p_case uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.follow_up_cases;
begin
  select * into c from public.follow_up_cases where id = p_case;
  if c.id is null then
    raise exception 'Dossier introuvable' using errcode = 'P0002';
  end if;
  perform public.follow_up_survey(c.survey_id);
  if p_status not in ('active', 'closed') then
    raise exception 'État inconnu' using errcode = '22023';
  end if;
  update public.follow_up_cases
     set status = p_status, closed_at = case when p_status = 'closed' then now() end
   where id = c.id;
end;
$$;

-- Supprimer un dossier importé par erreur : seulement s'il n'a aucune fiche reçue.
create function public.delete_follow_up_case(p_case uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.follow_up_cases;
begin
  select * into c from public.follow_up_cases where id = p_case;
  if c.id is null then
    raise exception 'Dossier introuvable' using errcode = 'P0002';
  end if;
  perform public.follow_up_survey(c.survey_id);
  if exists (select 1 from public.submissions where case_id = c.id) then
    raise exception 'Ce dossier a déjà des visites reçues : clore le dossier plutôt que le supprimer' using errcode = '55000';
  end if;
  delete from public.follow_up_cases where id = c.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Lecture : liste des dossiers, historique d'un dossier, séries de la cohorte
-- ---------------------------------------------------------------------------
-- Toutes les visites d'un dossier (importées et reçues), valeurs complètes.
create function public.case_visit_rows(p_case uuid)
returns table (visit_date date, source text, submission_id uuid, agent_id uuid, status text, "values" jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select v.visit_date, 'import', null::uuid, null::uuid, null::text, v."values"
  from public.case_visits v where v.case_id = p_case
  union all
  select coalesce(sub.completed_at, sub.received_at)::date, 'field', sub.id, sub.agent_id, sub.status::text,
         sub.answers - '_case' - '_case_code' - '_case_label' - '_zone'
  from public.submissions sub where sub.case_id = p_case;
$$;

-- Liste des dossiers d'une enquête : visites, dernière visite, première et dernière
-- valeur de chaque variable suivie (20 000 dossiers au plus).
create function public.follow_up_overview(p_survey uuid)
returns table (
  case_id uuid, code text, label text, attributes jsonb, agent_id uuid, status text, enrolled_on date,
  created_at timestamptz, visits integer, last_visit date, first_values jsonb, last_values jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.surveys;
begin
  select * into s from public.surveys where id = p_survey;
  if s.id is null or not public.can_read_submissions(s.org_id, s.project_id) then
    raise exception 'Suivi : lecture réservée aux analystes du projet' using errcode = '42501';
  end if;
  return query
  select c.id, c.code, c.label, c.attributes, c.agent_id, c.status, c.enrolled_on, c.created_at,
         coalesce(h.visits, 0)::integer, h.last_visit,
         coalesce(k.first_values, '{}'::jsonb), coalesce(k.last_values, '{}'::jsonb)
  from public.follow_up_cases c
  left join lateral (
    select count(*) as visits, max(r.visit_date) as last_visit from public.case_visit_rows(c.id) r
  ) h on true
  left join lateral (
    select jsonb_object_agg(f.key, f.first_value) filter (where f.first_value is not null) as first_values,
           jsonb_object_agg(f.key, f.last_value) filter (where f.last_value is not null) as last_values
    from (
      select key,
             (select r."values" -> key from public.case_visit_rows(c.id) r
               where r."values" ? key and jsonb_typeof(r."values" -> key) <> 'null'
               order by r.visit_date asc, r.source asc limit 1) as first_value,
             (select r."values" -> key from public.case_visit_rows(c.id) r
               where r."values" ? key and jsonb_typeof(r."values" -> key) <> 'null'
               order by r.visit_date desc, r.source desc limit 1) as last_value
      from unnest(s.follow_up_keys) key
    ) f
  ) k on true
  where c.survey_id = s.id
  order by c.code
  limit 20000;
end;
$$;

-- Historique complet d'un dossier, le plus ancien d'abord (1 000 visites au plus).
create function public.case_timeline(p_case uuid)
returns table (visit_date date, source text, submission_id uuid, agent_id uuid, status text, "values" jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c public.follow_up_cases;
begin
  select * into c from public.follow_up_cases where id = p_case;
  if c.id is null or not public.can_read_submissions(c.org_id, c.project_id) then
    raise exception 'Dossier introuvable' using errcode = 'P0002';
  end if;
  return query select * from public.case_visit_rows(c.id) r order by r.visit_date, r.source limit 1000;
end;
$$;

-- Séries de la cohorte : une ligne par visite, valeurs des variables suivies seulement.
create function public.follow_up_series(p_survey uuid)
returns table (case_id uuid, visit_date date, "values" jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.surveys;
begin
  select * into s from public.surveys where id = p_survey;
  if s.id is null or not public.can_read_submissions(s.org_id, s.project_id) then
    raise exception 'Suivi : lecture réservée aux analystes du projet' using errcode = '42501';
  end if;
  return query
  select v.case_id, v.visit_date,
         coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(v."values") e where e.key = any(s.follow_up_keys)), '{}'::jsonb)
  from (
    select cv.case_id, cv.visit_date, cv."values" from public.case_visits cv where cv.survey_id = s.id
    union all
    select sub.case_id, coalesce(sub.completed_at, sub.received_at)::date, sub.answers
    from public.submissions sub where sub.survey_id = s.id and sub.case_id is not null
  ) v
  limit 200000;
end;
$$;

-- ---------------------------------------------------------------------------
-- Téléphone
-- ---------------------------------------------------------------------------
-- Enquêtes de suivi de la personne de terrain : rythme et variables suivies.
create function public.field_follow_up_surveys()
returns table (survey_id uuid, days integer, keys text[])
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.follow_up_days, s.follow_up_keys
  from public.survey_assignments a
  join public.surveys s on s.id = a.survey_id and s.status <> 'draft' and s.follow_up
  where a.agent_id = public.current_field_agent();
$$;

-- Dossiers actifs que la personne peut voir : les siens et ceux sans responsable
-- (5 000 au plus), avec la dernière visite et les dernières valeurs suivies.
create function public.field_my_cases()
returns table (survey_id uuid, case_id uuid, code text, label text, visits integer, last_visit date, last_values jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select c.survey_id, c.id, c.code, c.label, coalesce(h.visits, 0)::integer, h.last_visit, coalesce(k.last_values, '{}'::jsonb)
  from public.survey_assignments a
  join public.surveys s on s.id = a.survey_id and s.status <> 'draft' and s.follow_up
  join public.follow_up_cases c on c.survey_id = s.id and c.status = 'active' and (c.agent_id is null or c.agent_id = a.agent_id)
  left join lateral (
    select count(*) as visits, max(r.visit_date) as last_visit from public.case_visit_rows(c.id) r
  ) h on true
  left join lateral (
    select jsonb_object_agg(key, v) filter (where v is not null) as last_values
    from (
      select key, (select r."values" -> key from public.case_visit_rows(c.id) r
                    where r."values" ? key and jsonb_typeof(r."values" -> key) <> 'null'
                    order by r.visit_date desc, r.source desc limit 1) as v
      from unnest(s.follow_up_keys) key
    ) x
  ) k on true
  where a.agent_id = public.current_field_agent()
  order by c.survey_id, c.code
  limit 5000;
$$;

-- ---------------------------------------------------------------------------
-- Réception : dossier de la fiche
-- ---------------------------------------------------------------------------
-- Dossier d'une fiche reçue. Un nouveau patient inscrit sur le téléphone (`_case_code`)
-- est créé ici, rattaché à la personne qui l'a inscrit. Jamais d'erreur : au pire la
-- fiche est à vérifier.
create function public.submission_case(p_survey public.surveys, p_agent uuid, p_answers jsonb, out case_id uuid, out issues jsonb)
language plpgsql
security definer
set search_path = ''
as $$
declare
  raw text := p_answers ->> '_case';
  new_code text := btrim(coalesce(p_answers ->> '_case_code', ''));
  new_label text := left(btrim(coalesce(p_answers ->> '_case_label', '')), 200);
  c public.follow_up_cases;
begin
  issues := '[]'::jsonb;
  if raw is null or raw = '' then
    if p_survey.follow_up then
      issues := '[{"question": "_case", "issue": "case_missing"}]'::jsonb;
    end if;
    return;
  end if;
  if raw !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    issues := '[{"question": "_case", "issue": "unknown_case"}]'::jsonb;
    return;
  end if;
  select * into c from public.follow_up_cases f where f.id = raw::uuid and f.survey_id = p_survey.id;
  if c.id is null and p_survey.follow_up and new_code <> '' then
    if char_length(new_code) > 64 or new_code ~ '[[:cntrl:]]' or new_label ~ '[[:cntrl:]]' then
      issues := '[{"question": "_case", "issue": "unknown_case"}]'::jsonb;
      return;
    end if;
    select * into c from public.follow_up_cases f where f.survey_id = p_survey.id and f.code = new_code;
    if c.id is not null then
      -- Même code qu'un dossier existant : la visite y est rangée, à vérifier.
      case_id := c.id;
      issues := '[{"question": "_case", "issue": "case_code_exists"}]'::jsonb;
      return;
    end if;
    insert into public.follow_up_cases (id, org_id, project_id, survey_id, code, label, agent_id, enrolled_on, enrolled_by_agent)
    values (raw::uuid, p_survey.org_id, p_survey.project_id, p_survey.id, new_code, new_label, p_agent, current_date, p_agent)
    on conflict do nothing;
    select * into c from public.follow_up_cases f where f.id = raw::uuid and f.survey_id = p_survey.id;
  end if;
  if c.id is null then
    issues := '[{"question": "_case", "issue": "unknown_case"}]'::jsonb;
    return;
  end if;
  case_id := c.id;
  if c.status = 'closed' then
    issues := '[{"question": "_case", "issue": "case_closed"}]'::jsonb;
  elsif p_agent is not null and c.agent_id is not null and c.agent_id <> p_agent then
    issues := '[{"question": "_case", "issue": "case_not_assigned"}]'::jsonb;
  end if;
end;
$$;

-- Réception (ADR 0030 + zones + dossiers) : identique à la version de l'ADR 0032, plus le dossier.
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
  zone record;
  kase record;
begin
  if raw is null or sum is null then
    return jsonb_build_object('id', public.submission_ack_id(p_element), 'status', 'rejected', 'reason', 'malformed');
  end if;
  if octet_length(raw) > 262144 then
    return jsonb_build_object('id', '?', 'status', 'rejected', 'reason', 'too_large');
  end if;
  if encode(sha256(convert_to(raw, 'UTF8')), 'hex') <> sum then
    return jsonb_build_object('id', public.submission_ack_id(p_element), 'status', 'rejected', 'reason', 'checksum');
  end if;
  body := raw::jsonb;
  sub_id := (body ->> 'id')::uuid;
  sub_version := (body ->> 'version')::integer;
  if sub_id is null or sub_version is null or jsonb_typeof(body -> 'answers') is distinct from 'object' then
    return jsonb_build_object('id', coalesce(sub_id::text, '?'), 'status', 'rejected', 'reason', 'malformed');
  end if;

  if (body ->> 'surveyId')::uuid is distinct from p_expected_survey then
    return jsonb_build_object('id', sub_id, 'status', 'rejected', 'reason', 'wrong_survey');
  end if;
  select * into s from public.surveys where id = p_expected_survey;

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
  -- Zone (ADR 0032) : rangée si elle existe, à vérifier sinon.
  select * into zone from public.submission_zone(s, p_agent, body -> 'answers');
  issues := issues || zone.issues;

  select * into existing from public.submissions where id = sub_id for update;
  -- Dossier (ADR 0035) : vérifié seulement pour une fiche que cet envoi peut écrire.
  if existing.id is null
     or (existing.survey_id = s.id
         and (case when p_agent is not null then existing.agent_id is not distinct from p_agent
                   else existing.agent_id is null and existing.submitted_by is not distinct from caller end)) then
    select * into kase from public.submission_case(s, p_agent, body -> 'answers');
    issues := issues || kase.issues;
  end if;

  if existing.id is null then
    if p_agent is not null then
      issues := issues || public.quota_issues(s.id, p_agent);
    end if;
    insert into public.submissions (
      id, org_id, project_id, survey_id, version, source, agent_id, submitted_by, checksum, payload,
      answers, started_at, completed_at, status, server_issues, client_issues, zone_id, zone_path, case_id
    )
    values (
      sub_id, s.org_id, s.project_id, s.id, sub_version, p_source, p_agent, caller, sum, raw,
      body -> 'answers', (body ->> 'startedAt')::timestamptz, (body ->> 'completedAt')::timestamptz,
      case when jsonb_array_length(issues) > 0 then 'review'::public.submission_status else 'received' end,
      issues, client, zone.zone_id, zone.zone_path, kase.case_id
    )
    on conflict (id) do nothing;
    get diagnostics inserted = row_count;
    if inserted = 1 then
      return jsonb_build_object('id', sub_id, 'status', case when jsonb_array_length(issues) > 0 then 'review' else 'stored' end);
    end if;
    select * into existing from public.submissions where id = sub_id for update;
  end if;

  if existing.survey_id <> s.id
     or not (case when p_agent is not null then existing.agent_id is not distinct from p_agent
                  else existing.agent_id is null and existing.submitted_by is not distinct from caller end) then
    return jsonb_build_object('id', sub_id, 'status', 'rejected', 'reason', 'conflict');
  end if;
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

  insert into public.submission_revisions (
    submission_id, revision, org_id, project_id, version, checksum, payload, answers,
    started_at, completed_at, received_at, status, server_issues
  ) values (
    existing.id, existing.revision, existing.org_id, existing.project_id, existing.version, existing.checksum,
    existing.payload, existing.answers, existing.started_at, existing.completed_at,
    coalesce(existing.revised_at, existing.received_at), existing.status, existing.server_issues
  );
  issues := issues
    || coalesce((select jsonb_agg(i) from jsonb_array_elements(existing.server_issues) i where i ->> 'question' = '_quota'), '[]'::jsonb)
    || '[{"question": "_revision", "issue": "resubmitted"}]'::jsonb;
  update public.submissions set
    version = sub_version, checksum = sum, payload = raw, answers = body -> 'answers',
    started_at = (body ->> 'startedAt')::timestamptz, completed_at = (body ->> 'completedAt')::timestamptz,
    status = 'review', server_issues = issues, client_issues = client,
    revision = existing.revision + 1, revised_at = now(),
    zone_id = zone.zone_id, zone_path = zone.zone_path, case_id = kase.case_id
  where id = sub_id;
  return jsonb_build_object('id', sub_id, 'status', 'review', 'revision', existing.revision + 1);
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
       or invalid_parameter_value or numeric_value_out_of_range or invalid_binary_representation then
    return jsonb_build_object('id', coalesce(sub_id::text, '?'), 'status', 'rejected', 'reason', 'malformed');
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------
revoke execute on function
  public.follow_up_survey(uuid),
  public.set_follow_up(uuid, boolean, integer, text[]),
  public.import_follow_up_cases(uuid, jsonb),
  public.import_case_visits(uuid, jsonb),
  public.set_case_agent(uuid, uuid),
  public.set_case_status(uuid, text),
  public.delete_follow_up_case(uuid),
  public.case_visit_rows(uuid),
  public.follow_up_overview(uuid),
  public.case_timeline(uuid),
  public.follow_up_series(uuid),
  public.field_follow_up_surveys(),
  public.field_my_cases(),
  public.submission_case(public.surveys, uuid, jsonb)
  from public, anon;
revoke execute on function
  public.follow_up_survey(uuid),
  public.case_visit_rows(uuid),
  public.submission_case(public.surveys, uuid, jsonb)
  from authenticated;
grant execute on function
  public.set_follow_up(uuid, boolean, integer, text[]),
  public.import_follow_up_cases(uuid, jsonb),
  public.import_case_visits(uuid, jsonb),
  public.set_case_agent(uuid, uuid),
  public.set_case_status(uuid, text),
  public.delete_follow_up_case(uuid),
  public.follow_up_overview(uuid),
  public.case_timeline(uuid),
  public.follow_up_series(uuid),
  public.field_follow_up_surveys(),
  public.field_my_cases()
  to authenticated;
