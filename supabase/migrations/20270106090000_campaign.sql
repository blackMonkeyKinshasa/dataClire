-- Conduite d'une campagne à grande échelle (ADR 0033).
--
-- 1. Limite d'envoi comptée par enquêteur, et non par adresse IP : derrière le réseau d'un
--    opérateur mobile, des milliers de téléphones partagent la même adresse. Chaque
--    personne de terrain a une fenêtre d'une minute (200 fiches au plus) ; au-delà, l'envoi
--    est refusé en bloc avec le code HTTP 429 (« occupé ») : rien n'est perdu, le
--    téléphone garde ses fiches et réessaie plus tard, à un moment tiré au hasard.
-- 2. Dernière activité (`last_seen_at`) écrite en même temps que la fenêtre, une fois par
--    lot : une seule écriture par envoi.
-- 3. Lectures de la synthèse (mesuré à 20 millions de fiches) : la règle d'accès de
--    `submission_stats` appelait can_read_submissions sur chaque ligne (58 000 lignes pour
--    une enquête de 2 000 enquêteurs sur 30 jours : 33 s). Les deux fonctions appelées par
--    les écrans vérifient désormais le droit une seule fois, puis lisent sans la règle.
-- 4. Connexion par code : le plafond d'essais ratés par adresse IP passe de 30 à 300 par
--    quart d'heure (adresses partagées des opérateurs). Le plafond par session (8) reste,
--    et la session anonyme est déjà protégée par le CAPTCHA.

alter table public.field_agents add column send_window_start timestamptz;
alter table public.field_agents add column send_window_count integer not null default 0;

-- Fiches par minute et par personne de terrain. Une file de 50 fiches gardées hors ligne
-- part en moins d'une minute ; un téléphone détourné ne peut pas inonder la base.
create function public.field_send_limit()
returns integer
language sql
immutable
set search_path = ''
as $$ select 200 $$;

-- Compte un lot dans la fenêtre de l'enquêteur ; refuse le lot entier au-delà.
create function public.field_send_admit(p_agent uuid, p_count integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  used integer;
begin
  update public.field_agents set
    send_window_count = case when send_window_start > now() - interval '1 minute' then send_window_count + p_count else p_count end,
    send_window_start = case when send_window_start > now() - interval '1 minute' then send_window_start else now() end,
    last_seen_at = now()
  where id = p_agent
  returning send_window_count into used;
  if used > public.field_send_limit() then
    -- PT429 : PostgREST répond 429 ; l'exception annule aussi le comptage du lot.
    raise exception 'busy: trop d''envois en une minute, nouvel essai automatique' using errcode = 'PT429';
  end if;
end;
$$;

create or replace function public.receive_submissions(p_batch jsonb)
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
    perform public.field_send_admit(agent.id, jsonb_array_length(p_batch));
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

create or replace function public.claim_field_access(p_code text)
returns table (agent_id uuid, display_name text, role public.field_role, project_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  client inet := public.request_client_ip();
  a public.field_agents;
begin
  if caller is null then
    raise exception 'Connexion requise' using errcode = '42501';
  end if;
  -- Par session : 8 essais ratés. Par adresse IP : 300 (adresses partagées des opérateurs).
  if (select count(*) from public.field_access_attempts
      where user_id = caller and not succeeded and at > now() - interval '15 minutes') >= 8
     or (client is not null and (select count(*) from public.field_access_attempts
         where ip = client and not succeeded and at > now() - interval '15 minutes') >= 300) then
    raise exception 'Trop d''essais : réessayer dans un quart d''heure' using errcode = '54000';
  end if;

  select * into a from public.field_agents
  where code_hash = public.access_code_hash(p_code) and revoked_at is null;
  insert into public.field_access_attempts (user_id, succeeded, ip) values (caller, a.id is not null, client);
  if a.id is null then
    -- Pas d'exception : elle annulerait l'enregistrement de l'essai.
    return;
  end if;

  insert into public.field_agent_sessions (user_id, agent_id) values (caller, a.id)
  on conflict (user_id) do update set agent_id = excluded.agent_id, claimed_at = now();
  update public.field_agents set last_seen_at = now() where id = a.id;
  return query
    select a.id, a.display_name, a.role,
           case when o.kind = 'personal'
                then coalesce((select nullif(pr.full_name, '') from public.organization_members m
                               join public.profiles pr on pr.id = m.user_id
                               where m.org_id = o.id and m.role = 'owner' limit 1), o.name)
                else o.name end
    from public.organizations o where o.id = a.org_id;
end;
$$;

revoke execute on function public.field_send_limit(), public.field_send_admit(uuid, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Synthèse : droit vérifié une fois (voir 3. en tête)
-- ---------------------------------------------------------------------------
create or replace function public.survey_submission_summary(p_survey uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Sans droit : synthèse vide, comme lorsque la règle d'accès masquait toutes les lignes.
  if not exists (select 1 from public.surveys s where s.id = p_survey and public.can_read_submissions(s.org_id, s.project_id)) then
    return jsonb_build_object('total', 0, 'review', 0, 'revised', 0, 'last_received_at', null,
                              'by_agent', '[]'::jsonb, 'agents', 0, 'by_day', '[]'::jsonb);
  end if;
  return (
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
  where st.survey_id = p_survey
  );
end;
$$;

create or replace function public.project_submission_counts(p_project uuid)
returns table (survey_id uuid, received bigint, review bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.research_projects p where p.id = p_project and public.can_read_submissions(p.org_id, p.id)) then
    return;
  end if;
  return query
    select st.survey_id, sum(st.received)::bigint, sum(st.review)::bigint
    from public.submission_stats st
    where st.project_id = p_project
    group by st.survey_id;
end;
$$;

revoke execute on function public.survey_submission_summary(uuid), public.project_submission_counts(uuid) from public, anon;
grant execute on function public.survey_submission_summary(uuid), public.project_submission_counts(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Index de la clé vers les zones (relevé par le test de charge) : sans lui, supprimer
-- une zone (clear_geo_zones, suppression d'un projet) parcourait toute la table des
-- fiches, une fois par zone.
-- ---------------------------------------------------------------------------
create index if not exists submissions_zone_id_idx on public.submissions (zone_id) where zone_id is not null;
