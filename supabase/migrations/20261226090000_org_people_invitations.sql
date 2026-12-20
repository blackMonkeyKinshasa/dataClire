-- Organisation facultative, invitations par e-mail, personnes de terrain de l'organisation (ADR 0020).
--
-- 1. Invitations :
--    * la personne qui a déjà un compte reçoit une notification « org.invitation »
--      (accepter ou refuser) ; sans compte, la route /api/organisations/invitations lui
--      envoie un lien par e-mail (Auth) et la notification l'attend à l'inscription ;
--    * refus (`decline_invitation`), l'auteur de l'invitation est prévenu ;
--    * inviter de nouveau la même adresse : l'invitation en cours est reprise (renvoi),
--      une invitation expirée est remplacée ; 100 invitations par jour et par organisation.
-- 2. Enquêteurs et superviseurs appartiennent à l'ORGANISATION (plus au projet) :
--    * `project_id` devient le projet d'origine (facultatif, gardé à la suppression du
--      projet) ; droits : rôle researcher dans l'organisation ;
--    * pseudonyme unique dans l'organisation ;
--    * `field_agents.supervisor_id` : l'organisation choisit le superviseur de chaque
--      enquêteur. Ce choix s'applique aux enquêtes non clôturées où ce superviseur
--      encadre (l'enquêteur rejoint son équipe), et un superviseur ajouté à une enquête
--      y amène son équipe. L'onglet « Équipes » de l'enquête peut encore ajuster.
--    * salaires du budget : personne de terrain de la même organisation.

-- ---------------------------------------------------------------------------
-- 1. Invitations
-- ---------------------------------------------------------------------------

alter table public.organization_invitations add column declined_at timestamptz;
create index organization_invitations_invited_by_idx on public.organization_invitations (invited_by);

create or replace function public.invite_member(p_org uuid, p_email text, p_role public.org_role)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized text := lower(btrim(p_email));
  caller uuid := (select auth.uid());
  invitation uuid;
  v_org public.organizations;
  v_target uuid;
  v_by text;
begin
  if not public.has_org_role(p_org, 'admin') then
    raise exception 'Droits insuffisants' using errcode = '42501';
  end if;
  select * into v_org from public.organizations where id = p_org;
  if v_org.kind <> 'team' then
    raise exception 'Un espace personnel ne peut pas avoir d''autres membres' using errcode = '22023';
  end if;
  if p_role = 'owner' then
    raise exception 'Invitation impossible avec le rôle owner : inviter puis promouvoir' using errcode = '22023';
  end if;
  if p_role = 'admin' and not public.has_org_role(p_org, 'owner') then
    raise exception 'Seul un propriétaire peut inviter un administrateur' using errcode = '42501';
  end if;
  if normalized !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Adresse e-mail invalide' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.organization_members m
    join public.profiles pr on pr.id = m.user_id
    where m.org_id = p_org and pr.email = normalized
  ) then
    raise exception 'Cette personne est déjà membre' using errcode = '23505';
  end if;
  if (select count(*) from public.organization_invitations
      where org_id = p_org and created_at > now() - interval '1 day') >= 100 then
    raise exception 'Trop d''invitations aujourd''hui : réessayer demain' using errcode = '54000';
  end if;

  -- Une invitation expirée bloquerait l'index « une seule en cours » : on la clôt.
  update public.organization_invitations set revoked_at = now()
  where org_id = p_org and email = normalized and accepted_at is null and revoked_at is null and expires_at <= now();

  -- Déjà invitée : on reprend l'invitation (nouveau rôle, nouveau délai) au lieu d'échouer.
  update public.organization_invitations
     set role = p_role, invited_by = caller, expires_at = now() + interval '7 days'
   where org_id = p_org and email = normalized and accepted_at is null and revoked_at is null
  returning id into invitation;
  if invitation is null then
    insert into public.organization_invitations (org_id, email, role, invited_by)
    values (p_org, normalized, p_role, caller)
    returning id into invitation;
  end if;

  perform public.log_audit(p_org, 'member.invited', 'invitation', invitation,
    jsonb_build_object('email', normalized, 'role', p_role));

  -- Compte existant : notification à accepter ou refuser.
  select id into v_target from public.profiles where email = normalized and deleted_at is null;
  if v_target is not null then
    select coalesce(nullif(full_name, ''), email) into v_by from public.profiles where id = caller;
    perform public.notify(v_target, p_org, 'org.invitation', invitation,
      jsonb_build_object('org', v_org.name, 'role', p_role, 'by', v_by, 'invitation', invitation),
      '/app/organisation', caller);
  end if;
  return invitation;
end;
$$;

-- La personne invitée s'est-elle déjà connectée ? Sinon, un lien lui est envoyé par e-mail.
create function public.invitation_has_account(p_invitation uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  inv public.organization_invitations;
begin
  select * into inv from public.organization_invitations where id = p_invitation;
  if inv.id is null or not public.has_org_role(inv.org_id, 'admin') then
    raise exception 'Invitation introuvable' using errcode = 'P0002';
  end if;
  return exists (
    select 1 from auth.users u
    where lower(u.email) = inv.email and u.last_sign_in_at is not null and not coalesce(u.is_anonymous, false)
  );
end;
$$;

create or replace function public.accept_invitation(p_invitation uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  inv public.organization_invitations;
begin
  select * into inv from public.organization_invitations
  where id = p_invitation
    and email = public.current_email()
    and accepted_at is null
    and revoked_at is null
    and expires_at > now()
  for update;
  if inv.id is null then
    raise exception 'Invitation introuvable ou expirée' using errcode = 'P0002';
  end if;

  insert into public.organization_members (org_id, user_id, role, invited_by)
  values (inv.org_id, caller, inv.role, inv.invited_by)
  on conflict (org_id, user_id) do nothing;
  update public.organization_invitations set accepted_at = now() where id = inv.id;
  delete from public.notifications where user_id = caller and kind = 'org.invitation' and subject_id = inv.id;
  perform public.log_audit(inv.org_id, 'member.joined', 'organization', inv.org_id,
    jsonb_build_object('role', inv.role));
  return inv.org_id;
end;
$$;

create function public.decline_invitation(p_invitation uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  inv public.organization_invitations;
  v_name text;
begin
  select * into inv from public.organization_invitations
  where id = p_invitation and email = public.current_email()
    and accepted_at is null and revoked_at is null
  for update;
  if inv.id is null then
    raise exception 'Invitation introuvable' using errcode = 'P0002';
  end if;
  update public.organization_invitations set declined_at = now(), revoked_at = now() where id = inv.id;
  delete from public.notifications where user_id = caller and kind = 'org.invitation' and subject_id = inv.id;
  -- La personne n'est pas membre : log_audit la refuserait.
  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, payload)
  values (inv.org_id, caller, 'member.invitation_declined', 'invitation', inv.id, jsonb_build_object('email', inv.email));
  if public.has_org_role_of(inv.invited_by, inv.org_id, 'admin') then
    select name into v_name from public.organizations where id = inv.org_id;
    perform public.notify(inv.invited_by, inv.org_id, 'org.invitation_declined', inv.id,
      jsonb_build_object('org', v_name, 'email', inv.email), '/app/organisation?tab=team', caller);
  end if;
end;
$$;

-- Rôle d'une autre personne (pas l'appelant) : réservé aux fonctions internes.
create function public.has_org_role_of(p_user uuid, p_org uuid, p_min public.org_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_members
    where org_id = p_org and user_id = p_user and role <= p_min
  );
$$;

-- Inscription : les invitations en attente pour cette adresse deviennent des notifications.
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
  inv record;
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

  for inv in
    select i.id, i.org_id, i.role, i.invited_by, o.name as org_name,
           coalesce(nullif(p.full_name, ''), p.email) as by_name
    from public.organization_invitations i
    join public.organizations o on o.id = i.org_id
    left join public.profiles p on p.id = i.invited_by
    where i.email = lower(new.email) and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
  loop
    perform public.notify(new.id, inv.org_id, 'org.invitation', inv.id,
      jsonb_build_object('org', inv.org_name, 'role', inv.role, 'by', inv.by_name, 'invitation', inv.id),
      '/app/organisation', inv.invited_by);
  end loop;

  return new;
end;
$$;

-- Réglages : le refus d'une invitation peut être coupé ; l'invitation elle-même non.
create or replace function public.set_notification_muted(p_kinds text[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allowed constant text[] := array[
    'publication.comment', 'publication.reply', 'publication.like', 'publication.new', 'publication.withdrawn',
    'org.member_joined', 'org.role_changed', 'org.removed', 'org.verification', 'org.invitation_declined',
    'support.reply', 'support.status', 'collect.query_answered'];
  v_kinds text[];
begin
  perform public.assert_support_user();
  select coalesce(array_agg(distinct k order by k), '{}') into v_kinds from unnest(coalesce(p_kinds, '{}')) k;
  if not v_kinds <@ v_allowed then
    raise exception 'Type de notification inconnu' using errcode = '22023';
  end if;
  insert into public.notification_preferences (user_id, muted, updated_at)
  values ((select auth.uid()), v_kinds, now())
  on conflict (user_id) do update set muted = excluded.muted, updated_at = now();
  return v_kinds;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Personnes de terrain de l'organisation
-- ---------------------------------------------------------------------------

-- Projet d'origine : facultatif, et la personne reste si le projet est supprimé.
alter table public.field_agents drop constraint field_agents_org_id_project_id_fkey;
alter table public.field_agents alter column project_id drop not null;
alter table public.field_agents add constraint field_agents_org_id_project_id_fkey
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete set null (project_id);

-- Salaires : personne de terrain de la même organisation (plus seulement du projet).
alter table public.project_expenses drop constraint project_expenses_project_id_field_agent_id_fkey;
alter table public.project_expenses add constraint project_expenses_field_agent_fk
  foreign key (org_id, field_agent_id) references public.field_agents (org_id, id) on delete set null (field_agent_id);
create index project_expenses_org_agent_idx on public.project_expenses (org_id, field_agent_id);

-- Pseudonyme unique dans l'organisation. Deux projets ont pu tirer le même : le plus
-- récent en reçoit un nouveau (cas très rare, signalé dans le journal d'audit).
create function public.new_org_agent_pseudonym(p_org uuid, p_role public.field_role)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  bytes bytea;
  candidate text;
  i integer;
begin
  for attempt in 1..50 loop
    bytes := uuid_send(gen_random_uuid());
    candidate := case when p_role = 'supervisor' then 'SUP-' else 'ENQ-' end;
    for i in 0..3 loop
      candidate := candidate || substr(alphabet, (get_byte(bytes, i) % 31) + 1, 1);
    end loop;
    if not exists (select 1 from public.field_agents where org_id = p_org and pseudonym = candidate) then
      return candidate;
    end if;
  end loop;
  raise exception 'Pseudonyme indisponible, réessayez' using errcode = '23505';
end;
$$;

create or replace function public.field_agents_pseudonym_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- Toujours tiré par la base : un pseudonyme choisi pourrait trahir l'identité.
    new.pseudonym := public.new_org_agent_pseudonym(new.org_id, new.role);
  else
    new.pseudonym := old.pseudonym;
  end if;
  return new;
end;
$$;

alter table public.field_agents disable trigger field_agents_pseudonym;
do $$
declare
  dup record;
  fresh text;
begin
  for dup in
    select id, org_id, role, pseudonym from (
      select a.*, row_number() over (partition by org_id, pseudonym order by created_at, id) as rank
      from public.field_agents a
    ) ranked where rank > 1
  loop
    fresh := public.new_org_agent_pseudonym(dup.org_id, dup.role);
    update public.field_agents set pseudonym = fresh where id = dup.id;
    insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, payload)
    values (dup.org_id, null, 'field_agent.pseudonym_changed', 'field_agent', dup.id,
            jsonb_build_object('from', dup.pseudonym, 'to', fresh));
  end loop;
end;
$$;
alter table public.field_agents enable trigger field_agents_pseudonym;

alter table public.field_agents drop constraint field_agents_pseudonym_unique;
alter table public.field_agents add constraint field_agents_pseudonym_unique unique (org_id, pseudonym);
drop function public.new_agent_pseudonym(uuid, public.field_role);

-- Équipe d'organisation : le superviseur de chaque enquêteur.
alter table public.field_agents add column supervisor_id uuid;
alter table public.field_agents add constraint field_agents_supervisor_fk
  foreign key (org_id, supervisor_id) references public.field_agents (org_id, id) on delete set null (supervisor_id);
create index field_agents_supervisor_idx on public.field_agents (org_id, supervisor_id) where supervisor_id is not null;

create function public.field_agents_team_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.revoked_at is not null or new.role <> 'enumerator' then
    new.supervisor_id := null;
  end if;
  if new.supervisor_id is not null and new.supervisor_id is distinct from old.supervisor_id and not exists (
    select 1 from public.field_agents s
    where s.id = new.supervisor_id and s.org_id = new.org_id and s.role = 'supervisor' and s.revoked_at is null
  ) then
    raise exception 'Équipe : superviseur actif de la même organisation requis' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger field_agents_team_guard before insert or update of supervisor_id, role, revoked_at on public.field_agents
  for each row execute function public.field_agents_team_guard();

-- Un nouveau superviseur dans l'organisation : l'enquêteur rejoint son équipe dans les
-- enquêtes non clôturées où ce superviseur encadre ; il quitte celle de l'ancien.
create function public.field_agents_team_propagate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.supervisor_id is not null then
    update public.survey_assignments sa set supervisor_id = null
    from public.surveys s
    where s.id = sa.survey_id and s.status <> 'closed' and sa.agent_id = new.id and sa.supervisor_id = old.supervisor_id;
  end if;
  if new.supervisor_id is not null then
    insert into public.survey_assignments (org_id, survey_id, agent_id, supervisor_id, assigned_by)
    select ss.org_id, ss.survey_id, new.id, new.supervisor_id, (select auth.uid())
    from public.survey_supervisors ss
    join public.surveys s on s.id = ss.survey_id
    where ss.agent_id = new.supervisor_id and s.status <> 'closed'
    on conflict (survey_id, agent_id) do update set supervisor_id = excluded.supervisor_id;
  end if;
  return null;
end;
$$;
create trigger field_agents_team_propagate after update of supervisor_id on public.field_agents
  for each row when (old.supervisor_id is distinct from new.supervisor_id)
  execute function public.field_agents_team_propagate();

-- Un superviseur ajouté à une enquête y amène son équipe d'organisation (sans déplacer
-- un enquêteur déjà placé dans une autre équipe de cette enquête).
create function public.survey_supervisors_bring_team()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.survey_assignments (org_id, survey_id, agent_id, supervisor_id, assigned_by)
  select new.org_id, new.survey_id, a.id, new.agent_id, (select auth.uid())
  from public.field_agents a
  where a.org_id = new.org_id and a.supervisor_id = new.agent_id and a.role = 'enumerator' and a.revoked_at is null
  on conflict (survey_id, agent_id) do update set supervisor_id = excluded.supervisor_id
    where public.survey_assignments.supervisor_id is null;
  return null;
end;
$$;
create trigger survey_supervisors_bring_team after insert on public.survey_supervisors
  for each row execute function public.survey_supervisors_bring_team();

-- Gardes : même organisation (plus même projet).
create or replace function public.survey_assignments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.survey_id = old.survey_id and new.agent_id = old.agent_id and new.org_id = old.org_id then
    return new;
  end if;
  if not exists (
    select 1 from public.surveys s
    join public.field_agents a on a.org_id = s.org_id
    where s.id = new.survey_id and s.org_id = new.org_id and a.id = new.agent_id
      and a.role = 'enumerator' and a.revoked_at is null
  ) then
    raise exception 'Attribution : enquêteur actif de la même organisation requis' using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function public.survey_supervisors_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.surveys s
    join public.field_agents a on a.org_id = s.org_id
    where s.id = new.survey_id and s.org_id = new.org_id and a.id = new.agent_id
      and a.role = 'supervisor' and a.revoked_at is null
  ) then
    raise exception 'Équipe : superviseur actif de la même organisation requis' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- Droits sur les personnes : rôle researcher dans l'organisation.
drop policy field_agents_select on public.field_agents;
drop policy field_agents_update on public.field_agents;
drop policy field_agents_delete on public.field_agents;
create policy field_agents_select on public.field_agents for select to authenticated
  using ((select public.has_org_role(org_id, 'researcher')));
create policy field_agents_update on public.field_agents for update to authenticated
  using ((select public.has_org_role(org_id, 'researcher')))
  with check ((select public.has_org_role(org_id, 'researcher')));
create policy field_agents_delete on public.field_agents for delete to authenticated
  using ((select public.has_org_role(org_id, 'researcher')));
grant select (supervisor_id), update (supervisor_id) on public.field_agents to authenticated;

-- Création depuis un projet (projet d'origine) ou directement dans l'organisation.
create function public.create_org_field_agent(p_org uuid, p_display_name text, p_role public.field_role default 'enumerator', p_phone text default null)
returns table (agent_id uuid, access_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  code text := public.new_access_code();
  new_id uuid;
begin
  if not public.has_org_role(p_org, 'researcher') then
    raise exception 'Organisation introuvable' using errcode = 'P0002';
  end if;
  insert into public.field_agents (org_id, project_id, role, display_name, phone, code_hash, code_hint)
  values (p_org, null, p_role, btrim(p_display_name), nullif(btrim(p_phone), ''),
          public.access_code_hash(code), right(code, 2))
  returning id into new_id;
  perform public.log_audit(p_org, 'field_agent.created', 'field_agent', new_id, jsonb_build_object('role', p_role));
  return query select new_id, code;
end;
$$;

create or replace function public.renew_field_agent_code(p_agent uuid)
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
  if a.id is null or not public.has_org_role(a.org_id, 'researcher') then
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

create or replace function public.revoke_field_agent(p_agent uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.field_agents;
begin
  select * into a from public.field_agents where id = p_agent for update;
  if a.id is null or not public.has_org_role(a.org_id, 'researcher') then
    raise exception 'Personne introuvable' using errcode = 'P0002';
  end if;
  update public.field_agents set revoked_at = now(), code_hash = null where id = a.id;
  -- Un superviseur retiré libère son équipe d'organisation.
  update public.field_agents set supervisor_id = null where org_id = a.org_id and supervisor_id = a.id;
  delete from public.field_agent_sessions where agent_id = a.id;
  perform public.log_audit(a.org_id, 'field_agent.revoked', 'field_agent', a.id);
end;
$$;

create or replace function public.project_agent_pseudonyms(p_project uuid)
returns table (agent_id uuid, pseudonym text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.pseudonym
  from public.research_projects p
  join public.field_agents a on a.org_id = p.org_id
  where p.id = p_project and public.can_read_submissions(p.org_id, p.id);
$$;

-- Téléphone : le nom affiché est celui de l'organisation (ou de la personne pour un
-- espace personnel), plus celui d'un projet. La colonne garde son nom pour les anciens téléphones.
create or replace function public.claim_field_access(p_code text)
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
    select a.id, a.display_name, a.role,
           case when o.kind = 'personal'
                then coalesce((select nullif(pr.full_name, '') from public.organization_members m
                               join public.profiles pr on pr.id = m.user_id
                               where m.org_id = o.id and m.role = 'owner' limit 1), o.name)
                else o.name end
    from public.organizations o where o.id = a.org_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke execute on function public.invitation_has_account(uuid), public.decline_invitation(uuid),
  public.create_org_field_agent(uuid, text, public.field_role, text) from public, anon;
grant execute on function public.invitation_has_account(uuid), public.decline_invitation(uuid),
  public.create_org_field_agent(uuid, text, public.field_role, text) to authenticated;
revoke execute on function public.has_org_role_of(uuid, uuid, public.org_role), public.new_org_agent_pseudonym(uuid, public.field_role),
  public.field_agents_team_guard(), public.field_agents_team_propagate(), public.survey_supervisors_bring_team()
  from public, anon, authenticated;
