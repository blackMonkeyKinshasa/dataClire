-- Fonctions de recensement (ADR 0032) : découpage géographique, affectation des
-- enquêteurs par zone, couverture (ménages attendus / recensés), doublons de ménages,
-- lecture par zone et par échantillon.
--
-- * geo_zones : arbre de zones d'un projet (6 niveaux au plus : province → ville ou
--   territoire → commune → quartier → zone de dénombrement…). Chemin de codes
--   (« KN/LIM/03 ») pour lire un sous-arbre d'un coup. Ménages attendus sur les zones.
-- * survey_zone_assignments : zones confiées à un enquêteur pour une enquête (une zone à
--   n'importe quel niveau couvre toutes ses sous-zones).
-- * La fiche porte sa zone dans les réponses, sous la clé réservée `_zone` (aucune
--   question ne peut commencer par « _ ») : elle est protégée par l'empreinte comme le
--   reste. La base la vérifie à la réception et range la fiche dans sa zone
--   (submissions.zone_id, zone_path). Zone inconnue ou hors affectation : fiche reçue,
--   à vérifier — jamais perdue.
-- * zone_stats : fiches reçues par zone (tenue par déclencheur), pour la couverture.

-- ---------------------------------------------------------------------------
-- Zones
-- ---------------------------------------------------------------------------
create table public.project_geo_levels (
  project_id uuid primary key references public.research_projects (id) on delete cascade,
  org_id uuid not null,
  levels text[] not null check (cardinality(levels) between 1 and 6),
  updated_at timestamptz not null default now()
);

create table public.geo_zones (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null references public.research_projects (id) on delete cascade,
  parent_id uuid references public.geo_zones (id) on delete cascade,
  level smallint not null check (level between 1 and 6),
  code text not null check (code ~ '^[A-Za-z0-9.-]{1,40}$'),
  name text not null check (char_length(name) between 1 and 120),
  path text not null,                               -- codes des niveaux, séparés par « / »
  expected integer check (expected between 0 and 100000000),  -- ménages (ou unités) attendus
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  created_at timestamptz not null default now(),
  unique (project_id, path)
);
create index geo_zones_parent_idx on public.geo_zones (project_id, parent_id);
create index geo_zones_path_idx on public.geo_zones (project_id, path text_pattern_ops);

alter table public.project_geo_levels enable row level security;
alter table public.geo_zones enable row level security;
create policy project_geo_levels_select on public.project_geo_levels for select to authenticated
  using (public.can_read_project(org_id, project_id));
create policy geo_zones_select on public.geo_zones for select to authenticated
  using (public.can_read_project(org_id, project_id));
revoke all on public.project_geo_levels, public.geo_zones from anon, authenticated;
grant select on public.project_geo_levels, public.geo_zones to authenticated;
grant select, insert, update, delete on public.project_geo_levels, public.geo_zones to service_role;

-- Libellé complet d'une zone : « Kinshasa › Limete › Quartier 3 ».
create function public.zone_label(p_project uuid, p_path text)
returns text
language sql
stable
set search_path = ''
as $$
  select string_agg(z.name, ' › ' order by z.level)
  from unnest(string_to_array(p_path, '/')) with ordinality as part(code, n)
  join public.geo_zones z on z.project_id = p_project
   and z.path = array_to_string((string_to_array(p_path, '/'))[1:part.n], '/');
$$;

-- Import (ou mise à jour) des zones par lots de 5 000 lignes. Chaque ligne donne les codes
-- et les noms de ses niveaux, du plus large au plus fin, et éventuellement les ménages
-- attendus et la position du centre de la zone la plus fine.
create function public.import_geo_zones(p_project uuid, p_levels text[], p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  row_data jsonb;
  codes text[];
  names text[];
  depth integer;
  n integer;
  parent uuid;
  current_path text;
  zone_id uuid;
  created integer := 0;
  updated integer := 0;
  before_count integer;
begin
  select p.org_id into org from public.research_projects p where p.id = p_project;
  if org is null or not public.can_manage_field(org, p_project) then
    raise exception 'Zones : réservé au chercheur du projet' using errcode = '42501';
  end if;
  if p_levels is null or cardinality(p_levels) not between 1 and 6
     or exists (select 1 from unnest(p_levels) l where l is null or char_length(btrim(l)) not between 1 and 60) then
    raise exception 'Niveaux : de 1 à 6 noms' using errcode = '22023';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'Lot de zones invalide (5 000 lignes au plus)' using errcode = '22023';
  end if;
  insert into public.project_geo_levels (project_id, org_id, levels) values (p_project, org, p_levels)
  on conflict (project_id) do update set levels = excluded.levels, updated_at = now();
  select count(*) into before_count from public.geo_zones where project_id = p_project;

  for row_data in select value from jsonb_array_elements(p_rows) loop
    select array_agg(btrim(c) order by o) into codes from jsonb_array_elements_text(row_data -> 'codes') with ordinality x(c, o);
    select array_agg(btrim(c) order by o) into names from jsonb_array_elements_text(row_data -> 'names') with ordinality x(c, o);
    depth := coalesce(cardinality(codes), 0);
    if depth = 0 or depth > cardinality(p_levels) or cardinality(names) is distinct from depth then
      raise exception 'Ligne de zone invalide : % codes pour % niveaux', depth, cardinality(p_levels) using errcode = '22023';
    end if;
    parent := null;
    current_path := null;
    for n in 1 .. depth loop
      if codes[n] !~ '^[A-Za-z0-9.-]{1,40}$' then
        raise exception 'Code de zone invalide : « % » (lettres, chiffres, point, tiret)', codes[n] using errcode = '22023';
      end if;
      current_path := case when n = 1 then codes[n] else current_path || '/' || codes[n] end;
      insert into public.geo_zones as z (org_id, project_id, parent_id, level, code, name, path, expected, lat, lng)
      values (org, p_project, parent, n, codes[n], names[n], current_path,
              case when n = depth then (row_data ->> 'expected')::integer end,
              case when n = depth then (row_data ->> 'lat')::double precision end,
              case when n = depth then (row_data ->> 'lng')::double precision end)
      on conflict (project_id, path) do update set
        name = excluded.name,
        expected = coalesce(excluded.expected, z.expected),
        lat = coalesce(excluded.lat, z.lat),
        lng = coalesce(excluded.lng, z.lng)
      returning z.id into zone_id;
      parent := zone_id;
    end loop;
  end loop;
  select count(*) - before_count into created from public.geo_zones where project_id = p_project;
  return jsonb_build_object('zones', before_count + created, 'created', created);
end;
$$;

-- Effacer toutes les zones d'un projet (erreur d'import) : seulement avant toute fiche rangée.
create function public.clear_geo_zones(p_project uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
begin
  select p.org_id into org from public.research_projects p where p.id = p_project;
  if org is null or not public.can_manage_field(org, p_project) then
    raise exception 'Zones : réservé au chercheur du projet' using errcode = '42501';
  end if;
  if exists (select 1 from public.submissions s where s.project_id = p_project and s.zone_id is not null) then
    raise exception 'Des fiches sont déjà rangées dans ces zones : impossible de les effacer' using errcode = '55000';
  end if;
  delete from public.geo_zones where project_id = p_project;
  delete from public.project_geo_levels where project_id = p_project;
end;
$$;

-- ---------------------------------------------------------------------------
-- Affectation des zones aux enquêteurs
-- ---------------------------------------------------------------------------
create table public.survey_zone_assignments (
  org_id uuid not null,
  survey_id uuid not null references public.surveys (id) on delete cascade,
  zone_id uuid not null references public.geo_zones (id) on delete cascade,
  agent_id uuid not null references public.field_agents (id) on delete cascade,
  assigned_at timestamptz not null default now(),
  primary key (survey_id, zone_id, agent_id)
);
create index survey_zone_assignments_agent_idx on public.survey_zone_assignments (agent_id, survey_id);
create index survey_zone_assignments_zone_idx on public.survey_zone_assignments (zone_id);

alter table public.survey_zone_assignments enable row level security;
create policy survey_zone_assignments_select on public.survey_zone_assignments for select to authenticated
  using (exists (select 1 from public.surveys s where s.id = survey_id and public.can_read_project(s.org_id, s.project_id)));
revoke all on public.survey_zone_assignments from anon, authenticated;
grant select on public.survey_zone_assignments to authenticated;
grant select, insert, update, delete on public.survey_zone_assignments to service_role;

create function public.set_zone_assignment(p_survey uuid, p_zone uuid, p_agent uuid, p_assigned boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.surveys;
begin
  select * into s from public.surveys where id = p_survey;
  if s.id is null or not public.can_manage_field(s.org_id, s.project_id) then
    raise exception 'Zones : réservé au chercheur du projet' using errcode = '42501';
  end if;
  if not exists (select 1 from public.geo_zones z where z.id = p_zone and z.project_id = s.project_id) then
    raise exception 'Zone introuvable dans ce projet' using errcode = 'P0002';
  end if;
  if p_assigned then
    if not exists (select 1 from public.survey_assignments sa where sa.survey_id = p_survey and sa.agent_id = p_agent) then
      raise exception 'Cette personne ne travaille pas sur cette enquête' using errcode = 'P0002';
    end if;
    insert into public.survey_zone_assignments (org_id, survey_id, zone_id, agent_id)
    values (s.org_id, p_survey, p_zone, p_agent) on conflict do nothing;
  else
    delete from public.survey_zone_assignments where survey_id = p_survey and zone_id = p_zone and agent_id = p_agent;
  end if;
end;
$$;

-- Téléphone : zones où l'enquêteur peut saisir, par enquête (les plus fines sous chaque
-- zone confiée ; 5 000 au plus).
create function public.field_my_zones()
returns table (survey_id uuid, zone_id uuid, path text, label text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (a.survey_id, z.id) a.survey_id, z.id, z.path, public.zone_label(z.project_id, z.path)
  from public.survey_zone_assignments a
  join public.surveys s on s.id = a.survey_id and s.status <> 'draft'
  join public.geo_zones az on az.id = a.zone_id
  join public.geo_zones z on z.project_id = az.project_id
   and (z.id = az.id or z.path like az.path || '/%')
   and not exists (select 1 from public.geo_zones c where c.parent_id = z.id)
  where a.agent_id = public.current_field_agent()
  order by a.survey_id, z.id
  limit 5000;
$$;

-- ---------------------------------------------------------------------------
-- Fiches rangées par zone
-- ---------------------------------------------------------------------------
alter table public.submissions add column zone_id uuid references public.geo_zones (id) on delete set null;
alter table public.submissions add column zone_path text;
-- Échantillon reproductible : 0 à 99, tiré de l'identifiant (1 % = sample_bucket < 1).
alter table public.submissions add column sample_bucket smallint
  generated always as (((hashtext(id::text)::bigint + 2147483648) % 100)::smallint) stored;
create index submissions_survey_zone_idx on public.submissions (survey_id, zone_path text_pattern_ops, seq) where zone_path is not null;
create index submissions_survey_sample_idx on public.submissions (survey_id, sample_bucket, seq);

create table public.zone_stats (
  survey_id uuid not null references public.surveys (id) on delete cascade,
  zone_id uuid not null references public.geo_zones (id) on delete cascade,
  org_id uuid not null,
  project_id uuid not null,
  received integer not null default 0,
  review integer not null default 0,
  last_received_at timestamptz,
  primary key (survey_id, zone_id)
);
alter table public.zone_stats enable row level security;
create policy zone_stats_select on public.zone_stats for select to authenticated
  using (public.can_read_submissions(org_id, project_id));
revoke all on public.zone_stats from anon, authenticated;
grant select on public.zone_stats to authenticated;
grant select, insert, update, delete on public.zone_stats to service_role;

create function public.zone_stats_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.zone_id is not null then
    update public.zone_stats set
      received = greatest(received - 1, 0),
      review = greatest(review - case when old.status = 'review' then 1 else 0 end, 0)
    where survey_id = old.survey_id and zone_id = old.zone_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.zone_id is not null then
    insert into public.zone_stats as zs (survey_id, zone_id, org_id, project_id, received, review, last_received_at)
    values (new.survey_id, new.zone_id, new.org_id, new.project_id, 1, case when new.status = 'review' then 1 else 0 end, new.received_at)
    on conflict (survey_id, zone_id) do update set
      received = zs.received + 1,
      review = zs.review + excluded.review,
      last_received_at = greatest(zs.last_received_at, excluded.last_received_at);
  end if;
  return null;
end;
$$;
create trigger submissions_zone_stats after insert or delete on public.submissions
  for each row execute function public.zone_stats_trigger();
create trigger submissions_zone_stats_update after update of zone_id, status on public.submissions
  for each row when ((old.zone_id, old.status) is distinct from (new.zone_id, new.status))
  execute function public.zone_stats_trigger();

-- Zone d'une fiche reçue : vérifiée, et indices « à vérifier » si besoin.
create function public.submission_zone(p_survey public.surveys, p_agent uuid, p_answers jsonb, out zone_id uuid, out zone_path text, out issues jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  raw text := p_answers ->> '_zone';
  z public.geo_zones;
begin
  issues := '[]'::jsonb;
  if raw is null or raw = '' then
    return;
  end if;
  if raw ~ '^[0-9a-fA-F-]{36}$' then
    select * into z from public.geo_zones g where g.id = raw::uuid and g.project_id = p_survey.project_id;
  end if;
  if z.id is null then
    issues := '[{"question": "_zone", "issue": "unknown_zone"}]'::jsonb;
    return;
  end if;
  zone_id := z.id;
  zone_path := z.path;
  if p_agent is not null
     and exists (select 1 from public.survey_zone_assignments a where a.survey_id = p_survey.id and a.agent_id = p_agent)
     and not exists (select 1 from public.survey_zone_assignments a join public.geo_zones az on az.id = a.zone_id
                     where a.survey_id = p_survey.id and a.agent_id = p_agent
                       and (z.path = az.path or z.path like az.path || '/%')) then
    issues := '[{"question": "_zone", "issue": "zone_not_assigned"}]'::jsonb;
  end if;
end;
$$;

-- Réception (ADR 0030 + zones) : identique à la version précédente, plus la zone.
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
  if existing.id is null then
    if p_agent is not null then
      issues := issues || public.quota_issues(s.id, p_agent);
    end if;
    insert into public.submissions (
      id, org_id, project_id, survey_id, version, source, agent_id, submitted_by, checksum, payload,
      answers, started_at, completed_at, status, server_issues, client_issues, zone_id, zone_path
    )
    values (
      sub_id, s.org_id, s.project_id, s.id, sub_version, p_source, p_agent, caller, sum, raw,
      body -> 'answers', (body ->> 'startedAt')::timestamptz, (body ->> 'completedAt')::timestamptz,
      case when jsonb_array_length(issues) > 0 then 'review'::public.submission_status else 'received' end,
      issues, client, zone.zone_id, zone.zone_path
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
    zone_id = zone.zone_id, zone_path = zone.zone_path
  where id = sub_id;
  return jsonb_build_object('id', sub_id, 'status', 'review', 'revision', existing.revision + 1);
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
       or invalid_parameter_value or numeric_value_out_of_range or invalid_binary_representation then
    return jsonb_build_object('id', coalesce(sub_id::text, '?'), 'status', 'rejected', 'reason', 'malformed');
end;
$$;

-- ---------------------------------------------------------------------------
-- Couverture : ménages attendus et fiches reçues, niveau par niveau
-- ---------------------------------------------------------------------------
-- p_parent null : premier niveau (provinces). Lecture : qui lit les données du projet.
create function public.zone_coverage(p_survey uuid, p_parent uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.surveys;
  parent public.geo_zones;
  depth integer;
  items jsonb;
  total bigint;
  zoned bigint;
begin
  select * into s from public.surveys where id = p_survey;
  if s.id is null or not public.can_read_submissions(s.org_id, s.project_id) then
    raise exception 'Enquête introuvable' using errcode = 'P0002';
  end if;
  if p_parent is not null then
    select * into parent from public.geo_zones where id = p_parent and project_id = s.project_id;
    if parent.id is null then
      raise exception 'Zone introuvable' using errcode = 'P0002';
    end if;
  end if;
  depth := coalesce(parent.level, 0) + 1;

  with under as (
    -- Zones sous le parent (tout le projet au premier niveau), avec la clé de leur ancêtre
    -- au niveau affiché.
    select z.id, z.expected, z.level,
           array_to_string((string_to_array(z.path, '/'))[1:depth], '/') as key,
           not exists (select 1 from public.geo_zones c where c.parent_id = z.id) as leaf
    from public.geo_zones z
    where z.project_id = s.project_id and z.level >= depth
      and (parent.id is null or z.path like parent.path || '/%')
  ), agg as (
    select u.key,
           sum(u.expected) filter (where u.leaf) as expected_leaves,
           coalesce(sum(zs.received), 0) as received,
           coalesce(sum(zs.review), 0) as review,
           max(zs.last_received_at) as last_received_at,
           count(*) filter (where u.level = depth + 1) as children
    from under u
    left join public.zone_stats zs on zs.zone_id = u.id and zs.survey_id = p_survey
    group by u.key
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', k.id, 'code', k.code, 'name', k.name, 'level', k.level, 'path', k.path,
    'children', coalesce(a.children, 0),
    'expected', coalesce(nullif(a.expected_leaves, 0), k.expected),
    'received', coalesce(a.received, 0), 'review', coalesce(a.review, 0),
    'last_received_at', a.last_received_at,
    'lat', k.lat, 'lng', k.lng
  ) order by k.code), '[]'::jsonb)
  into items
  from public.geo_zones k
  left join agg a on a.key = k.path
  where k.project_id = s.project_id and k.parent_id is not distinct from p_parent;

  select coalesce(sum(st.received), 0) into total from public.submission_stats st where st.survey_id = p_survey;
  select coalesce(sum(zs.received), 0) into zoned from public.zone_stats zs where zs.survey_id = p_survey;

  return jsonb_build_object(
    'levels', (select l.levels from public.project_geo_levels l where l.project_id = s.project_id),
    'parent', case when parent.id is null then null else jsonb_build_object(
      'id', parent.id, 'code', parent.code, 'name', parent.name, 'level', parent.level, 'path', parent.path,
      'parent_id', parent.parent_id, 'label', public.zone_label(s.project_id, parent.path)) end,
    'items', items,
    'total', total,
    'unzoned', greatest(total - zoned, 0)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Doublons de ménages : même position (à p_meters près) ou mêmes réponses clés
-- (chef de ménage, adresse…) dans la même zone. Sur une zone, ou sur l'enquête entière
-- si elle compte 200 000 fiches au plus.
-- ---------------------------------------------------------------------------
create function public.household_duplicates(
  p_survey uuid, p_zone uuid, p_gps text, p_keys text[], p_meters integer default 15, p_limit integer default 200
)
returns table (
  a_id uuid, b_id uuid, reason text, distance_m numeric, zone_path text,
  a_agent uuid, b_agent uuid, a_received_at timestamptz, b_received_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  s public.surveys;
  zp text;
  cell double precision := greatest(coalesce(p_meters, 15), 1) / 111320.0;
  keys text[] := coalesce(p_keys, '{}');
begin
  select * into s from public.surveys where id = p_survey;
  if s.id is null or not public.can_read_submissions(s.org_id, s.project_id) then
    raise exception 'Enquête introuvable' using errcode = 'P0002';
  end if;
  if coalesce(p_meters, 15) not between 1 and 500 or cardinality(keys) > 5 or coalesce(p_limit, 200) not between 1 and 1000 then
    raise exception 'Paramètres invalides' using errcode = '22023';
  end if;
  if p_zone is not null then
    select g.path into zp from public.geo_zones g where g.id = p_zone and g.project_id = s.project_id;
    if zp is null then
      raise exception 'Zone introuvable' using errcode = 'P0002';
    end if;
  elsif (select coalesce(sum(st.received), 0) from public.submission_stats st where st.survey_id = p_survey) > 200000 then
    raise exception 'Enquête trop grande : choisissez une zone' using errcode = '54000';
  end if;

  return query
  with base as (
    select sb.id, sb.agent_id, sb.received_at, sb.zone_path,
           case when jsonb_typeof(sb.answers -> p_gps) = 'object' then (sb.answers -> p_gps ->> 'lat')::double precision end as lat,
           case when jsonb_typeof(sb.answers -> p_gps) = 'object' then (sb.answers -> p_gps ->> 'lng')::double precision end as lng,
           case when cardinality(keys) > 0 and (select count(*) from unnest(keys) k where btrim(coalesce(sb.answers ->> k, '')) <> '') = cardinality(keys)
                then (select string_agg(lower(btrim(sb.answers ->> k)), '|' order by o) from unnest(keys) with ordinality x(k, o)) end as hkey
    from public.submissions sb
    where sb.survey_id = p_survey and (zp is null or sb.zone_path = zp or sb.zone_path like zp || '/%')
  ), cells as (
    select b.*, floor(b.lat / cell)::bigint as cx, floor(b.lng / cell)::bigint as cy
    from base b where p_gps is not null and b.lat is not null and b.lng is not null
  ), gps as (
    select a.id as a_id, b.id as b_id, 'gps'::text as reason,
           round((111320 * sqrt(power(a.lat - b.lat, 2) + power((a.lng - b.lng) * cos(radians(a.lat)), 2)))::numeric, 1) as distance_m,
           a.zone_path, a.agent_id as a_agent, b.agent_id as b_agent, a.received_at as a_received_at, b.received_at as b_received_at
    from cells a
    join cells b on b.id > a.id and b.cx between a.cx - 1 and a.cx + 1 and b.cy between a.cy - 1 and a.cy + 1
     and b.zone_path is not distinct from a.zone_path
    where 111320 * sqrt(power(a.lat - b.lat, 2) + power((a.lng - b.lng) * cos(radians(a.lat)), 2)) <= coalesce(p_meters, 15)
  ), same_keys as (
    select a.id, b.id, 'keys'::text, null::numeric, a.zone_path, a.agent_id, b.agent_id, a.received_at, b.received_at
    from base a
    join base b on b.hkey = a.hkey and b.id > a.id and b.zone_path is not distinct from a.zone_path
    where a.hkey is not null
  )
  select * from (select * from gps union all select * from same_keys) d
  order by d.zone_path nulls last, d.a_received_at
  limit coalesce(p_limit, 200);
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------
revoke execute on function
  public.zone_label(uuid, text),
  public.import_geo_zones(uuid, text[], jsonb),
  public.clear_geo_zones(uuid),
  public.set_zone_assignment(uuid, uuid, uuid, boolean),
  public.field_my_zones(),
  public.zone_stats_trigger(),
  public.submission_zone(public.surveys, uuid, jsonb),
  public.zone_coverage(uuid, uuid),
  public.household_duplicates(uuid, uuid, text, text[], integer, integer)
  from public, anon;
revoke execute on function
  public.zone_stats_trigger(),
  public.submission_zone(public.surveys, uuid, jsonb)
  from authenticated;
grant execute on function
  public.zone_label(uuid, text),
  public.import_geo_zones(uuid, text[], jsonb),
  public.clear_geo_zones(uuid),
  public.set_zone_assignment(uuid, uuid, uuid, boolean),
  public.field_my_zones(),
  public.zone_coverage(uuid, uuid),
  public.household_duplicates(uuid, uuid, text, text[], integer, integer)
  to authenticated;
