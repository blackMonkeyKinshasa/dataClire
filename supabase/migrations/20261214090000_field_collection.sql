-- Collecte terrain multi-tenant (ADR 0010).
--
-- Enquêtes rattachées à un projet de recherche, versions publiées immuables, personnes
-- de terrain (enquêteurs, superviseurs) qui ne sont PAS membres de l'organisation,
-- réception idempotente des fiches par RPC, lien public optionnel.
--
-- Les téléphones parlent directement à Supabase :
--   enquêteur attribué : session anonyme (captcha) → claim_field_access(code)
--                        → field_assigned_surveys() / survey_versions → receive_submissions(lot)
--   lien public        : session anonyme (captcha) → public_survey(token) → submit_public(token, lot)
--
-- Une fiche (élément d'un lot) :
--   { "payload": "<JSON canonique haché sur le téléphone>", "checksum": "<sha256 hex>",
--     "issues": [ … facultatif, indicatif, jamais cru … ] }
-- payload = canonicalJson({ id, surveyId, version, answers, startedAt, completedAt })
-- (lib/collect/form.ts). Accusé par fiche : { id, status: stored | review | duplicate |
-- rejected, reason? }, comme le serveur local.
--
-- Toutes les fonctions ont search_path = '' : chaque objet est qualifié par son schéma.

-- ---------------------------------------------------------------------------
-- Comptes anonymes : ni profil ni espace personnel
-- ---------------------------------------------------------------------------

-- Les sessions anonymes (enquêteurs par code, répondants publics) n'ont pas d'e-mail :
-- elles ne reçoivent ni profil ni organisation personnelle.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  personal_org uuid;
begin
  if coalesce(new.is_anonymous, false) or new.email is null then
    return new;
  end if;

  insert into public.profiles (id, email, full_name, institution)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'institution'
  );

  insert into public.organizations (kind, name, slug)
  values ('personal', 'Espace personnel', 'p-' || replace(new.id::text, '-', ''))
  returning id into personal_org;

  insert into public.organization_members (org_id, user_id, role)
  values (personal_org, new.id, 'owner');

  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id)
  values (personal_org, new.id, 'organization.created', 'organization', personal_org);

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

create type public.survey_status as enum ('draft', 'open', 'closed');
create type public.field_role as enum ('enumerator', 'supervisor');
create type public.submission_source as enum ('agent', 'member', 'public');
-- received : aucun problème constaté par la base ; review : problème structurel
-- (version inconnue, enquête fermée, attribution retirée…). Le contrôle des réponses
-- est refait à l'import, dans le navigateur du chercheur.
create type public.submission_status as enum ('received', 'review');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.surveys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 2000),
  status public.survey_status not null default 'draft',
  -- Questionnaire en cours de rédaction (dictionnaire des variables).
  draft jsonb not null default '{"questions": []}'::jsonb
    check (jsonb_typeof(draft) = 'object' and pg_column_size(draft) < 1048576),
  -- Lien public (ADR 0010 §4) : désactivé par défaut, plafond obligatoire.
  public_enabled boolean not null default false,
  public_token text unique check (public_token ~ '^[0-9a-f]{32}$'),
  public_max_submissions integer check (public_max_submissions between 1 and 100000),
  public_closes_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade,
  check (not public_enabled or (public_token is not null and public_max_submissions is not null))
);
create index surveys_project_idx on public.surveys (org_id, project_id, updated_at desc);

-- Versions publiées : jamais modifiées (trigger), donc mises en cache sans fin.
create table public.survey_versions (
  org_id uuid not null,
  survey_id uuid not null,
  version integer not null check (version >= 1),
  definition jsonb not null check (jsonb_typeof(definition) = 'object' and pg_column_size(definition) < 1048576),
  signature text not null,
  published_by uuid references public.profiles (id) on delete set null,
  published_at timestamptz not null default now(),
  primary key (survey_id, version),
  foreign key (org_id, survey_id) references public.surveys (org_id, id) on delete cascade
);

-- Personne de terrain d'un projet. N'est jamais membre de l'organisation : has_org_role()
-- est faux pour elle, elle ne voit aucun projet, dataset ni membre.
create table public.field_agents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  role public.field_role not null default 'enumerator',
  display_name text not null check (char_length(btrim(display_name)) between 1 and 120),
  phone text check (char_length(phone) <= 40),
  -- sha256('code:' || code normalisé) ; le code n'est jamais stocké en clair.
  code_hash text unique check (code_hash ~ '^[0-9a-f]{64}$'),
  code_hint text check (char_length(code_hint) <= 4),
  revoked_at timestamptz,
  last_seen_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  unique (project_id, id),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade
);
create index field_agents_project_idx on public.field_agents (org_id, project_id);

-- Session Supabase (anonyme le plus souvent) liée à une personne de terrain.
create table public.field_agent_sessions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  agent_id uuid not null references public.field_agents (id) on delete cascade,
  claimed_at timestamptz not null default now()
);
create index field_agent_sessions_agent_idx on public.field_agent_sessions (agent_id);

-- Essais de code d'accès (limite d'essais dans la base).
create table public.field_access_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  succeeded boolean not null,
  at timestamptz not null default now()
);
create index field_access_attempts_user_idx on public.field_access_attempts (user_id, at desc);
create index field_access_attempts_at_idx on public.field_access_attempts (at desc) where not succeeded;

create table public.survey_assignments (
  org_id uuid not null,
  survey_id uuid not null,
  agent_id uuid not null references public.field_agents (id) on delete cascade,
  assigned_by uuid default auth.uid() references public.profiles (id) on delete set null,
  assigned_at timestamptz not null default now(),
  primary key (survey_id, agent_id),
  foreign key (org_id, survey_id) references public.surveys (org_id, id) on delete cascade
);
create index survey_assignments_agent_idx on public.survey_assignments (agent_id);

create table public.field_supervisions (
  org_id uuid not null,
  supervisor_id uuid not null references public.field_agents (id) on delete cascade,
  enumerator_id uuid not null references public.field_agents (id) on delete cascade,
  primary key (supervisor_id, enumerator_id),
  check (supervisor_id <> enumerator_id)
);
create index field_supervisions_enumerator_idx on public.field_supervisions (enumerator_id);

-- Boîte de réception des fiches (exception assumée à l'ADR 0007, voir ADR 0010 §7).
-- Jamais modifiée : une correction se fait à l'import, dans une version de dataset.
create table public.submissions (
  id uuid primary key,                                  -- UUID créé sur le téléphone
  seq bigint generated always as identity unique,      -- ordre de réception (import incrémental)
  org_id uuid not null,
  project_id uuid not null,
  survey_id uuid not null,
  version integer not null,
  source public.submission_source not null,
  agent_id uuid references public.field_agents (id) on delete set null,
  submitted_by uuid,                                    -- auth.uid() de l'envoi (pas de FK : survit au compte)
  checksum text not null check (checksum ~ '^[0-9a-f]{64}$'),
  payload text not null check (octet_length(payload) <= 262144),
  answers jsonb not null,
  started_at timestamptz,
  completed_at timestamptz,
  received_at timestamptz not null default now(),
  status public.submission_status not null,
  server_issues jsonb not null default '[]'::jsonb check (jsonb_typeof(server_issues) = 'array'),
  -- Liste envoyée par le téléphone : indicative, ne fixe JAMAIS le statut.
  client_issues jsonb not null default '[]'::jsonb
    check (jsonb_typeof(client_issues) = 'array' and pg_column_size(client_issues) < 32768),
  foreign key (org_id, survey_id) references public.surveys (org_id, id) on delete restrict
);
create index submissions_survey_seq_idx on public.submissions (survey_id, seq);
create index submissions_org_received_idx on public.submissions (org_id, received_at desc);
create index submissions_agent_idx on public.submissions (agent_id, received_at desc) where agent_id is not null;
create index submissions_public_rate_idx on public.submissions (submitted_by, received_at desc) where source = 'public';

create trigger surveys_updated_at before update on public.surveys
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Fonctions d'autorisation
-- ---------------------------------------------------------------------------

-- Gérer les enquêtes et l'équipe de terrain d'un projet : researcher et plus.
create function public.can_manage_field(p_org uuid, p_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_org_role(p_org, 'researcher') and public.can_read_project(p_org, p_project);
$$;

-- Lire les fiches brutes d'un projet : analyst et plus (pas viewer).
create function public.can_read_submissions(p_org uuid, p_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_org_role(p_org, 'analyst') and public.can_read_project(p_org, p_project);
$$;

-- Personne de terrain liée à la session courante (null si aucune ou accès retiré).
create function public.current_field_agent()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.id
  from public.field_agent_sessions s
  join public.field_agents a on a.id = s.agent_id
  where s.user_id = (select auth.uid()) and a.revoked_at is null;
$$;

-- Vrai si la session courante est un enquêteur attribué à l'enquête.
create function public.is_assigned_to(p_survey uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.survey_assignments sa
    where sa.survey_id = p_survey and sa.agent_id = public.current_field_agent()
  );
$$;

-- ---------------------------------------------------------------------------
-- Cohérence
-- ---------------------------------------------------------------------------

-- Une version publiée est figée ; seule la suppression de l'enquête entière l'emporte.
create function public.survey_versions_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.surveys where id = old.survey_id) then
    return old;
  end if;
  raise exception 'Version publiée : modification interdite (publier une nouvelle version)' using errcode = '42501';
end;
$$;

create trigger survey_versions_immutable before update or delete on public.survey_versions
  for each row execute function public.survey_versions_immutable();

-- Statut : ouvrir une enquête exige une version publiée ; pas de retour au brouillon.
create function public.surveys_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'draft' then
      raise exception 'Une enquête publiée ne revient pas au brouillon' using errcode = '22023';
    end if;
    if new.status = 'open' and not exists (select 1 from public.survey_versions where survey_id = new.id) then
      raise exception 'Publier une version avant d''ouvrir l''enquête' using errcode = '22023';
    end if;
  end if;
  if new.org_id is distinct from old.org_id or new.project_id is distinct from old.project_id then
    raise exception 'Une enquête ne change pas de projet' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger surveys_guard before update on public.surveys
  for each row execute function public.surveys_guard();

-- Attribution : un enquêteur actif du projet de l'enquête.
create function public.survey_assignments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.surveys s
    join public.field_agents a on a.project_id = s.project_id and a.org_id = s.org_id
    where s.id = new.survey_id and s.org_id = new.org_id and a.id = new.agent_id
      and a.role = 'enumerator' and a.revoked_at is null
  ) then
    raise exception 'Attribution : enquêteur actif du même projet requis' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger survey_assignments_guard before insert or update on public.survey_assignments
  for each row execute function public.survey_assignments_guard();

-- Supervision : un superviseur et un enquêteur du même projet.
create function public.field_supervisions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.field_agents s
    join public.field_agents e on e.project_id = s.project_id
    where s.id = new.supervisor_id and s.role = 'supervisor' and s.org_id = new.org_id
      and e.id = new.enumerator_id and e.role = 'enumerator'
  ) then
    raise exception 'Supervision : superviseur et enquêteur du même projet requis' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger field_supervisions_guard before insert or update on public.field_supervisions
  for each row execute function public.field_supervisions_guard();

-- ---------------------------------------------------------------------------
-- Codes d'accès
-- ---------------------------------------------------------------------------

-- « K7Q2-M9XA-3FHT » : 12 caractères sans ambiguïté (ni 0/O, ni 1/I/L), ~59 bits.
create function public.new_access_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; -- 31 caractères
  code text := '';
  bytes bytea;
  b integer;
  i integer;
begin
  while char_length(code) < 12 loop
    bytes := extensions.gen_random_bytes(16);
    for i in 0 .. 15 loop
      b := get_byte(bytes, i);
      -- Rejet au-delà de 247 (= 31 × 8 − 1) : tirage sans biais.
      if b < 248 and char_length(code) < 12 then
        code := code || substr(alphabet, (b % 31) + 1, 1);
      end if;
    end loop;
  end loop;
  return substr(code, 1, 4) || '-' || substr(code, 5, 4) || '-' || substr(code, 9, 4);
end;
$$;

create function public.access_code_hash(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to('code:' || upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex');
$$;

-- ---------------------------------------------------------------------------
-- Gestion par le chercheur (researcher et plus)
-- ---------------------------------------------------------------------------

-- Publie le brouillon (ou la définition fournie) comme nouvelle version ; ouvre l'enquête.
create function public.publish_survey_version(p_survey uuid, p_definition jsonb, p_signature text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.surveys;
  next_version integer;
begin
  select * into s from public.surveys where id = p_survey for update;
  if s.id is null or not public.can_manage_field(s.org_id, s.project_id) then
    raise exception 'Enquête introuvable' using errcode = 'P0002';
  end if;
  if s.status = 'closed' then
    raise exception 'Enquête fermée : la rouvrir avant de publier' using errcode = '22023';
  end if;
  if jsonb_typeof(p_definition -> 'questions') is distinct from 'array'
     or jsonb_array_length(p_definition -> 'questions') = 0 then
    raise exception 'Questionnaire vide' using errcode = '22023';
  end if;
  select coalesce(max(version), 0) + 1 into next_version from public.survey_versions where survey_id = s.id;
  insert into public.survey_versions (org_id, survey_id, version, definition, signature, published_by)
  values (s.org_id, s.id, next_version, p_definition, coalesce(p_signature, ''), (select auth.uid()));
  update public.surveys set status = 'open', draft = p_definition where id = s.id and status = 'draft';
  perform public.log_audit(s.org_id, 'survey.published', 'survey', s.id, jsonb_build_object('version', next_version));
  return next_version;
end;
$$;

-- Active, désactive ou renouvelle le lien public. Renvoie le jeton (null si désactivé).
create function public.set_survey_public_access(
  p_survey uuid,
  p_enabled boolean,
  p_max_submissions integer default null,
  p_closes_at timestamptz default null,
  p_renew boolean default false
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.surveys;
  token text;
begin
  select * into s from public.surveys where id = p_survey for update;
  if s.id is null or not public.can_manage_field(s.org_id, s.project_id) then
    raise exception 'Enquête introuvable' using errcode = 'P0002';
  end if;
  if not p_enabled then
    update public.surveys set public_enabled = false, public_token = null where id = s.id;
    perform public.log_audit(s.org_id, 'survey.public_access_changed', 'survey', s.id, '{"enabled": false}'::jsonb);
    return null;
  end if;
  if p_max_submissions is null then
    raise exception 'Plafond de fiches obligatoire pour un lien public' using errcode = '22023';
  end if;
  token := case when s.public_token is null or p_renew
                then encode(extensions.gen_random_bytes(16), 'hex') else s.public_token end;
  update public.surveys
  set public_enabled = true, public_token = token,
      public_max_submissions = p_max_submissions, public_closes_at = p_closes_at
  where id = s.id;
  perform public.log_audit(s.org_id, 'survey.public_access_changed', 'survey', s.id,
    jsonb_build_object('enabled', true, 'max', p_max_submissions, 'closes_at', p_closes_at, 'renewed', p_renew));
  return token;
end;
$$;

-- Crée une personne de terrain ; renvoie son code d'accès, montré une seule fois.
create function public.create_field_agent(
  p_project uuid,
  p_display_name text,
  p_role public.field_role default 'enumerator',
  p_phone text default null
)
returns table (agent_id uuid, access_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  code text := public.new_access_code();
  new_id uuid;
begin
  select p.org_id into org from public.research_projects p where p.id = p_project;
  if org is null or not public.can_manage_field(org, p_project) then
    raise exception 'Projet introuvable' using errcode = 'P0002';
  end if;
  insert into public.field_agents (org_id, project_id, role, display_name, phone, code_hash, code_hint)
  values (org, p_project, p_role, btrim(p_display_name), nullif(btrim(p_phone), ''),
          public.access_code_hash(code), right(code, 2))
  returning id into new_id;
  perform public.log_audit(org, 'field_agent.created', 'field_agent', new_id, jsonb_build_object('role', p_role));
  return query select new_id, code;
end;
$$;

-- Nouveau code : l'ancien ne marche plus, les téléphones liés perdent l'accès.
create function public.renew_field_agent_code(p_agent uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.field_agents;
  code text := public.new_access_code();
begin
  select * into a from public.field_agents where id = p_agent for update;
  if a.id is null or not public.can_manage_field(a.org_id, a.project_id) then
    raise exception 'Personne introuvable' using errcode = 'P0002';
  end if;
  update public.field_agents
  set code_hash = public.access_code_hash(code), code_hint = right(code, 2), revoked_at = null
  where id = a.id;
  delete from public.field_agent_sessions where agent_id = a.id;
  perform public.log_audit(a.org_id, 'field_agent.code_renewed', 'field_agent', a.id);
  return code;
end;
$$;

-- Retirer l'accès : le code ne marche plus, les sessions liées tombent tout de suite.
-- Les fiches déjà reçues restent (agent_id conservé).
create function public.revoke_field_agent(p_agent uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.field_agents;
begin
  select * into a from public.field_agents where id = p_agent for update;
  if a.id is null or not public.can_manage_field(a.org_id, a.project_id) then
    raise exception 'Personne introuvable' using errcode = 'P0002';
  end if;
  update public.field_agents set revoked_at = now(), code_hash = null where id = a.id;
  delete from public.field_agent_sessions where agent_id = a.id;
  perform public.log_audit(a.org_id, 'field_agent.revoked', 'field_agent', a.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Côté téléphone : enquêteur attribué
-- ---------------------------------------------------------------------------

-- Échange un code d'accès contre le lien session ↔ personne de terrain.
-- Limites : 8 échecs par session et par quart d'heure ; 500 échecs par quart d'heure
-- pour toute la base (au-delà, essais suspendus : attaque par sessions multiples).
create function public.claim_field_access(p_code text)
returns table (agent_id uuid, display_name text, role public.field_role, project_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  a public.field_agents;
begin
  if caller is null then
    raise exception 'Connexion requise' using errcode = '42501';
  end if;
  if (select count(*) from public.field_access_attempts
      where user_id = caller and not succeeded and at > now() - interval '15 minutes') >= 8
     or (select count(*) from public.field_access_attempts
         where not succeeded and at > now() - interval '15 minutes') >= 500 then
    raise exception 'Trop d''essais : réessayer dans un quart d''heure' using errcode = '54000';
  end if;

  select * into a from public.field_agents
  where code_hash = public.access_code_hash(p_code) and revoked_at is null;
  insert into public.field_access_attempts (user_id, succeeded) values (caller, a.id is not null);
  if a.id is null then
    -- Pas d'exception : elle annulerait l'enregistrement de l'essai.
    return;
  end if;

  insert into public.field_agent_sessions (user_id, agent_id) values (caller, a.id)
  on conflict (user_id) do update set agent_id = excluded.agent_id, claimed_at = now();
  update public.field_agents set last_seen_at = now() where id = a.id;
  return query
    select a.id, a.display_name, a.role, p.name from public.research_projects p where p.id = a.project_id;
end;
$$;

-- Enquêtes attribuées (hors brouillon) et numéro de leur dernière version.
-- Les définitions se lisent dans survey_versions (RLS), une seule fois par version.
create function public.field_assigned_surveys()
returns table (survey_id uuid, title text, description text, status public.survey_status, latest_version integer)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.title, s.description, s.status,
         (select max(v.version) from public.survey_versions v where v.survey_id = s.id)
  from public.survey_assignments sa
  join public.surveys s on s.id = sa.survey_id
  where sa.agent_id = public.current_field_agent() and s.status <> 'draft'
  order by s.title;
$$;

-- Superviseur de terrain : avancement de ses enquêteurs (comptes seulement, aucune fiche).
create function public.field_progress()
returns table (enumerator_id uuid, display_name text, survey_id uuid, submissions bigint, last_received_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.display_name, sub.survey_id, count(sub.id), max(sub.received_at)
  from public.field_supervisions fs
  join public.field_agents sup on sup.id = fs.supervisor_id
  join public.field_agents e on e.id = fs.enumerator_id
  left join public.submissions sub on sub.agent_id = e.id
  where sup.id = public.current_field_agent() and sup.role = 'supervisor'
  group by e.id, e.display_name, sub.survey_id
  order by e.display_name;
$$;

-- ---------------------------------------------------------------------------
-- Réception
-- ---------------------------------------------------------------------------

-- Identifiant d'une fiche, lu au mieux (pour l'accusé d'une fiche refusée) ; '?' sinon.
create function public.submission_ack_id(p_element jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  return coalesce((((p_element ->> 'payload')::jsonb) ->> 'id')::uuid::text, '?');
exception when others then
  return '?';
end;
$$;

-- Enregistre UNE fiche, déjà autorisée par l'appelant. Usage interne.
-- p_extra_issues : problèmes structurels constatés par l'appelant (ex. not_assigned).
create function public.ingest_submission(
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
  existing record;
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

  -- 4. Écriture idempotente.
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
  -- Même id : même contenu et même auteur = déjà reçue ; sinon conflit.
  select checksum, agent_id, submitted_by into existing from public.submissions where id = sub_id;
  if existing.checksum = sum
     and (case when p_agent is not null then existing.agent_id = p_agent else existing.submitted_by = caller end) then
    return jsonb_build_object('id', sub_id, 'status', 'duplicate');
  end if;
  return jsonb_build_object('id', sub_id, 'status', 'rejected', 'reason', 'conflict');
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
       or invalid_parameter_value or numeric_value_out_of_range or invalid_binary_representation then
    return jsonb_build_object('id', coalesce(sub_id::text, '?'), 'status', 'rejected', 'reason', 'malformed');
end;
$$;

-- Réception d'un lot par un enquêteur (session liée par code) ou un membre researcher+.
create function public.receive_submissions(p_batch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  agent public.field_agents;
  element jsonb;
  survey_id uuid;
  s public.surveys;
  acks jsonb := '[]'::jsonb;
begin
  if caller is null then
    raise exception 'Connexion requise' using errcode = '42501';
  end if;
  if jsonb_typeof(p_batch) is distinct from 'array' or jsonb_array_length(p_batch) > 50 then
    raise exception 'Lot invalide (tableau de 50 fiches au plus)' using errcode = '22023';
  end if;
  select * into agent from public.field_agents where id = public.current_field_agent();
  if agent.id is not null then
    update public.field_agents set last_seen_at = now() where id = agent.id;
  end if;

  for element in select value from jsonb_array_elements(p_batch) loop
    begin
      survey_id := ((element ->> 'payload')::jsonb ->> 'surveyId')::uuid;
    exception when others then
      survey_id := null;
    end;
    select * into s from public.surveys where id = survey_id;
    if s.id is null then
      acks := acks || jsonb_build_array(jsonb_build_object(
        'id', public.submission_ack_id(element), 'status', 'rejected', 'reason', 'unknown_survey'));
    elsif agent.id is not null and agent.project_id = s.project_id and agent.org_id = s.org_id then
      -- Enquêteur du projet : attribution retirée entre-temps → gardée, à vérifier.
      acks := acks || jsonb_build_array(public.ingest_submission(
        element, 'agent', agent.id, s.id,
        case when public.is_assigned_to(s.id) then '[]'::jsonb
             else '[{"question": "_enumerator", "issue": "not_assigned"}]'::jsonb end));
    elsif public.can_manage_field(s.org_id, s.project_id) then
      acks := acks || jsonb_build_array(public.ingest_submission(element, 'member', null, s.id));
    else
      acks := acks || jsonb_build_array(jsonb_build_object(
        'id', public.submission_ack_id(element), 'status', 'rejected', 'reason', 'not_assigned'));
    end if;
  end loop;
  return acks;
end;
$$;

-- Lien public : questionnaire de la dernière version (rien d'autre n'est lisible).
create function public.public_survey(p_token text)
returns table (survey_id uuid, title text, description text, version integer, definition jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.title, s.description, v.version, v.definition
  from public.surveys s
  join lateral (
    select sv.version, sv.definition from public.survey_versions sv
    where sv.survey_id = s.id order by sv.version desc limit 1
  ) v on true
  where (select auth.uid()) is not null
    and s.public_token = p_token and s.public_enabled and s.status = 'open'
    and (s.public_closes_at is null or s.public_closes_at > now());
$$;

-- Réception par lien public : plafond de l'enquête et 20 fiches par heure et par session.
-- Au-delà, la fiche est refusée (elle reste sur le téléphone du répondant).
create function public.submit_public(p_token text, p_batch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  s public.surveys;
  element jsonb;
  ack jsonb;
  acks jsonb := '[]'::jsonb;
  received integer;
  recent integer;
begin
  if caller is null then
    raise exception 'Connexion requise' using errcode = '42501';
  end if;
  if jsonb_typeof(p_batch) is distinct from 'array' or jsonb_array_length(p_batch) > 20 then
    raise exception 'Lot invalide (tableau de 20 fiches au plus)' using errcode = '22023';
  end if;
  -- Verrou : le plafond est compté sans course entre deux envois simultanés.
  select * into s from public.surveys
  where public_token = p_token and public_enabled and status = 'open'
    and (public_closes_at is null or public_closes_at > now())
  for update;
  if s.id is null then
    raise exception 'Lien inconnu ou fermé' using errcode = 'P0002';
  end if;

  for element in select value from jsonb_array_elements(p_batch) loop
    select count(*) into received from public.submissions where survey_id = s.id and source = 'public';
    select count(*) into recent from public.submissions
      where submitted_by = caller and source = 'public' and received_at > now() - interval '1 hour';
    if received >= s.public_max_submissions then
      ack := jsonb_build_object('id', public.submission_ack_id(element), 'status', 'rejected', 'reason', 'quota_reached');
    elsif recent >= 20 then
      ack := jsonb_build_object('id', public.submission_ack_id(element), 'status', 'rejected', 'reason', 'rate_limited');
    else
      ack := public.ingest_submission(element, 'public', null, s.id);
    end if;
    acks := acks || jsonb_build_array(ack);
  end loop;
  return acks;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.surveys enable row level security;
alter table public.survey_versions enable row level security;
alter table public.field_agents enable row level security;
alter table public.field_agent_sessions enable row level security;
alter table public.field_access_attempts enable row level security;
alter table public.survey_assignments enable row level security;
alter table public.field_supervisions enable row level security;
alter table public.submissions enable row level security;

-- Enquêtes : lues par les membres qui voient le projet, et par les enquêteurs attribués
-- (hors brouillon) ; gérées par researcher et plus.
create policy surveys_select on public.surveys for select to authenticated
  using (public.can_read_project(org_id, project_id) or (status <> 'draft' and public.is_assigned_to(id)));
create policy surveys_insert on public.surveys for insert to authenticated
  with check (public.can_manage_field(org_id, project_id) and created_by = (select auth.uid()) and status = 'draft');
create policy surveys_update on public.surveys for update to authenticated
  using (public.can_manage_field(org_id, project_id)) with check (public.can_manage_field(org_id, project_id));
create policy surveys_delete on public.surveys for delete to authenticated
  using (public.has_org_role(org_id, 'admin') and public.can_read_project(org_id, project_id));

-- Versions : mêmes lecteurs ; écriture par publish_survey_version() seulement.
create policy survey_versions_select on public.survey_versions for select to authenticated
  using (
    exists (select 1 from public.surveys s where s.id = survey_id and public.can_read_project(s.org_id, s.project_id))
    or public.is_assigned_to(survey_id)
  );

-- Équipe de terrain : visible et gérée par researcher et plus.
create policy field_agents_select on public.field_agents for select to authenticated
  using (public.can_manage_field(org_id, project_id));
create policy field_agents_update on public.field_agents for update to authenticated
  using (public.can_manage_field(org_id, project_id)) with check (public.can_manage_field(org_id, project_id));
create policy field_agents_delete on public.field_agents for delete to authenticated
  using (public.can_manage_field(org_id, project_id));

create policy survey_assignments_select on public.survey_assignments for select to authenticated
  using (exists (select 1 from public.surveys s where s.id = survey_id and public.can_manage_field(s.org_id, s.project_id)));
create policy survey_assignments_insert on public.survey_assignments for insert to authenticated
  with check (exists (select 1 from public.surveys s
                      where s.id = survey_assignments.survey_id and s.org_id = survey_assignments.org_id
                        and public.can_manage_field(s.org_id, s.project_id)));
create policy survey_assignments_delete on public.survey_assignments for delete to authenticated
  using (exists (select 1 from public.surveys s where s.id = survey_id and public.can_manage_field(s.org_id, s.project_id)));

create policy field_supervisions_select on public.field_supervisions for select to authenticated
  using (exists (select 1 from public.field_agents a where a.id = supervisor_id and public.can_manage_field(a.org_id, a.project_id)));
create policy field_supervisions_insert on public.field_supervisions for insert to authenticated
  with check (exists (select 1 from public.field_agents a
                      where a.id = field_supervisions.supervisor_id and a.org_id = field_supervisions.org_id
                        and public.can_manage_field(a.org_id, a.project_id)));
create policy field_supervisions_delete on public.field_supervisions for delete to authenticated
  using (exists (select 1 from public.field_agents a where a.id = supervisor_id and public.can_manage_field(a.org_id, a.project_id)));

-- Fiches : lues par analyst et plus ; jamais modifiées ; supprimées par admin.
-- Aucune politique pour les personnes de terrain : un enquêteur ne relit rien.
create policy submissions_select on public.submissions for select to authenticated
  using (public.can_read_submissions(org_id, project_id));
create policy submissions_delete on public.submissions for delete to authenticated
  using (public.has_org_role(org_id, 'admin') and public.can_read_project(org_id, project_id));

-- field_agent_sessions, field_access_attempts : aucune politique (fonctions seulement).

-- ---------------------------------------------------------------------------
-- Privilèges
-- ---------------------------------------------------------------------------

revoke all on
  public.surveys, public.survey_versions, public.field_agents, public.field_agent_sessions,
  public.field_access_attempts, public.survey_assignments, public.field_supervisions, public.submissions
  from anon, authenticated;

grant select on public.surveys, public.survey_versions, public.survey_assignments,
  public.field_supervisions, public.submissions to authenticated;
-- Ni code_hash ni jeton public en lecture libre : colonnes listées.
revoke select on public.surveys from authenticated;
grant select (id, org_id, project_id, title, description, status, draft, public_enabled,
  public_max_submissions, public_closes_at, created_by, created_at, updated_at) on public.surveys to authenticated;
grant select (id, org_id, project_id, role, display_name, phone, code_hint, revoked_at, last_seen_at,
  created_by, created_at) on public.field_agents to authenticated;
grant insert (id, org_id, project_id, title, description, draft, created_by) on public.surveys to authenticated;
grant update (title, description, status, draft) on public.surveys to authenticated;
grant delete on public.surveys to authenticated;
grant update (display_name, phone) on public.field_agents to authenticated;
grant delete on public.field_agents to authenticated;
grant insert (org_id, survey_id, agent_id, assigned_by) on public.survey_assignments to authenticated;
grant delete on public.survey_assignments to authenticated;
grant insert (org_id, supervisor_id, enumerator_id) on public.field_supervisions to authenticated;
grant delete on public.field_supervisions to authenticated;
grant delete on public.submissions to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.can_manage_field(uuid, uuid),
  public.can_read_submissions(uuid, uuid),
  public.current_field_agent(),
  public.is_assigned_to(uuid),
  public.publish_survey_version(uuid, jsonb, text),
  public.set_survey_public_access(uuid, boolean, integer, timestamptz, boolean),
  public.create_field_agent(uuid, text, public.field_role, text),
  public.renew_field_agent_code(uuid),
  public.revoke_field_agent(uuid),
  public.claim_field_access(text),
  public.field_assigned_surveys(),
  public.field_progress(),
  public.receive_submissions(jsonb),
  public.public_survey(text),
  public.submit_public(text, jsonb)
  to authenticated;
revoke execute on function
  public.ingest_submission(jsonb, public.submission_source, uuid, uuid, jsonb),
  public.submission_ack_id(jsonb),
  public.new_access_code(),
  public.access_code_hash(text),
  public.survey_versions_immutable(),
  public.surveys_guard(),
  public.survey_assignments_guard(),
  public.field_supervisions_guard()
  from authenticated;
