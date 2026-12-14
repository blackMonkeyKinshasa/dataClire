-- Socle multi-tenant DataClira (ADR 0002, 0007) :
-- profils, organisations, membres, projets de recherche, invitations, journal d'audit.
--
-- Autorisation : uniquement par RLS, via has_org_role() et can_read_project().
-- Les écritures sensibles (créer une organisation, inviter, changer un rôle…) passent par
-- des fonctions SECURITY DEFINER qui vérifient elles-mêmes les droits de l'appelant.
-- Toutes ces fonctions ont search_path = '' : chaque objet est qualifié par son schéma.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

create type public.plan_id as enum ('free', 'pro', 'team');
create type public.org_kind as enum ('personal', 'team');
-- L'ordre de déclaration est l'ordre des privilèges : owner < admin < … < viewer.
-- has_org_role(org, 'researcher') est donc vrai pour owner, admin et researcher.
create type public.org_role as enum ('owner', 'admin', 'researcher', 'analyst', 'viewer');
create type public.ai_policy as enum ('off', 'masked', 'full');

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  full_name text check (char_length(full_name) <= 200),
  institution text check (char_length(institution) <= 200),
  country text check (char_length(country) <= 100),
  discipline text check (char_length(discipline) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- RGPD : effacement différé (purge par tâche dédiée).
  deleted_at timestamptz
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  kind public.org_kind not null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  plan public.plan_id not null default 'free',
  -- Quotas : null = valeur par défaut du plan (contrôle à la mise en file, P7).
  quota_rows bigint check (quota_rows >= 0),
  quota_storage_bytes bigint check (quota_storage_bytes >= 0),
  quota_compute_seconds_month bigint check (quota_compute_seconds_month >= 0),
  quota_ai_tokens_month bigint check (quota_ai_tokens_month >= 0),
  ai_policy public.ai_policy not null default 'off',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.organization_members (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.org_role not null,
  invited_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index organization_members_user_idx on public.organization_members (user_id);

create table public.research_projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  discipline text check (char_length(discipline) <= 100),
  description text check (char_length(description) <= 5000),
  -- true : visible seulement des admins/owners et des membres listés dans project_members.
  restricted boolean not null default false,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (org_id, id)
);
create index research_projects_org_idx on public.research_projects (org_id, updated_at desc);

-- Accès nominatif à un projet restreint. Les droits restent ceux du rôle dans l'organisation.
create table public.project_members (
  org_id uuid not null,
  project_id uuid not null,
  user_id uuid not null,
  added_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (project_id, user_id),
  -- Même organisation pour le projet et le membre, garanti par la base.
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade,
  foreign key (org_id, user_id) references public.organization_members (org_id, user_id) on delete cascade
);
create index project_members_user_idx on public.project_members (user_id);

-- Invitation par e-mail. Pas de jeton : l'invité prouve son adresse par la connexion OTP,
-- et n'accepte que les invitations adressées à l'e-mail de sa session.
create table public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role public.org_role not null check (role <> 'owner'),
  invited_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  revoked_at timestamptz
);
create unique index organization_invitations_pending_uidx
  on public.organization_invitations (org_id, email)
  where accepted_at is null and revoked_at is null;
create index organization_invitations_email_idx on public.organization_invitations (email);

-- Journal d'audit append-only. Pas de clé étrangère : l'historique survit à la suppression
-- de l'organisation ou du compte (rétention, docs/SECURITY.md §6).
create table public.audit_logs (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  actor_id uuid,
  action text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  entity text not null,
  entity_id uuid,
  payload jsonb not null default '{}'::jsonb check (pg_column_size(payload) < 65536),
  at timestamptz not null default now()
);
create index audit_logs_org_idx on public.audit_logs (org_id, at desc);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger organizations_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();
create trigger research_projects_updated_at before update on public.research_projects
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Fonctions d'autorisation (utilisées par les politiques RLS)
-- ---------------------------------------------------------------------------

-- Vrai si l'utilisateur courant est membre de p_org avec un rôle au moins égal à p_min.
create function public.has_org_role(p_org uuid, p_min public.org_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.org_id = p_org
      and m.user_id = (select auth.uid())
      and m.role <= p_min
  );
$$;

-- Vrai si l'utilisateur courant peut voir le projet p_project de l'organisation p_org.
create function public.can_read_project(p_org uuid, p_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.research_projects p
    where p.id = p_project
      and p.org_id = p_org
      and public.has_org_role(p.org_id, 'viewer')
      and (
        not p.restricted
        or public.has_org_role(p.org_id, 'admin')
        or exists (
          select 1 from public.project_members pm
          where pm.project_id = p.id and pm.user_id = (select auth.uid())
        )
      )
  );
$$;

-- Vrai si l'utilisateur courant partage au moins une organisation avec p_user.
create function public.shares_org_with(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members mine
    join public.organization_members theirs on theirs.org_id = mine.org_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = p_user
  );
$$;

-- E-mail de la session courante (normalisé).
create function public.current_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(u.email) from auth.users u where u.id = (select auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Journal d'audit
-- ---------------------------------------------------------------------------

create function public.audit_logs_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Seule une purge explicite (rétention) peut supprimer ; aucune modification possible.
  if tg_op = 'DELETE' and current_setting('dataclira.audit_purge', true) = 'on' then
    return old;
  end if;
  raise exception 'audit_logs est en ajout seul (%)', tg_op using errcode = '42501';
end;
$$;

create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function public.audit_logs_append_only();
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function public.audit_logs_append_only();

-- Écrit une entrée d'audit pour l'utilisateur courant (membre de l'organisation requis).
create function public.log_audit(
  p_org uuid,
  p_action text,
  p_entity text,
  p_entity_id uuid default null,
  p_payload jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_org_role(p_org, 'viewer') then
    raise exception 'Droits insuffisants' using errcode = '42501';
  end if;
  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, payload)
  values (p_org, (select auth.uid()), p_action, p_entity, p_entity_id, coalesce(p_payload, '{}'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- Inscription : profil + organisation personnelle (rôle owner)
-- ---------------------------------------------------------------------------

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  personal_org uuid;
begin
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

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Organisations d'équipe et membres
-- ---------------------------------------------------------------------------

create function public.create_team_organization(p_name text, p_slug text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  org uuid;
begin
  if caller is null then
    raise exception 'Connexion requise' using errcode = '42501';
  end if;
  insert into public.organizations (kind, name, slug)
  values ('team', btrim(p_name), lower(btrim(p_slug)))
  returning id into org;
  insert into public.organization_members (org_id, user_id, role) values (org, caller, 'owner');
  perform public.log_audit(org, 'organization.created', 'organization', org,
    jsonb_build_object('name', btrim(p_name)));
  return org;
end;
$$;

create function public.set_ai_policy(p_org uuid, p_policy public.ai_policy)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_org_role(p_org, 'owner') then
    raise exception 'Seul le propriétaire peut changer la politique IA' using errcode = '42501';
  end if;
  update public.organizations set ai_policy = p_policy where id = p_org;
  perform public.log_audit(p_org, 'organization.ai_policy_changed', 'organization', p_org,
    jsonb_build_object('ai_policy', p_policy));
end;
$$;

create function public.invite_member(p_org uuid, p_email text, p_role public.org_role)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized text := lower(btrim(p_email));
  invitation uuid;
begin
  if not public.has_org_role(p_org, 'admin') then
    raise exception 'Droits insuffisants' using errcode = '42501';
  end if;
  if (select kind from public.organizations where id = p_org) <> 'team' then
    raise exception 'Un espace personnel ne peut pas avoir d''autres membres' using errcode = '22023';
  end if;
  if p_role = 'owner' then
    raise exception 'Invitation impossible avec le rôle owner : inviter puis promouvoir' using errcode = '22023';
  end if;
  if p_role = 'admin' and not public.has_org_role(p_org, 'owner') then
    raise exception 'Seul un propriétaire peut inviter un administrateur' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.organization_members m
    join public.profiles pr on pr.id = m.user_id
    where m.org_id = p_org and pr.email = normalized
  ) then
    raise exception 'Cette personne est déjà membre' using errcode = '23505';
  end if;

  insert into public.organization_invitations (org_id, email, role, invited_by)
  values (p_org, normalized, p_role, (select auth.uid()))
  returning id into invitation;
  perform public.log_audit(p_org, 'member.invited', 'invitation', invitation,
    jsonb_build_object('email', normalized, 'role', p_role));
  return invitation;
end;
$$;

create function public.revoke_invitation(p_invitation uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
begin
  select org_id into org from public.organization_invitations
  where id = p_invitation and accepted_at is null and revoked_at is null;
  if org is null or not public.has_org_role(org, 'admin') then
    raise exception 'Invitation introuvable' using errcode = 'P0002';
  end if;
  update public.organization_invitations set revoked_at = now() where id = p_invitation;
  perform public.log_audit(org, 'member.invitation_revoked', 'invitation', p_invitation);
end;
$$;

create function public.accept_invitation(p_invitation uuid)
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
  perform public.log_audit(inv.org_id, 'member.joined', 'organization', inv.org_id,
    jsonb_build_object('role', inv.role));
  return inv.org_id;
end;
$$;

-- Garde-fou commun : une organisation garde toujours au moins un propriétaire.
create function public.assert_other_owner(p_org uuid, p_user uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.organization_members
    where org_id = p_org and role = 'owner' and user_id <> p_user
  ) then
    raise exception 'L''organisation doit garder au moins un propriétaire' using errcode = '22023';
  end if;
end;
$$;

create function public.change_member_role(p_org uuid, p_user uuid, p_role public.org_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_role_value public.org_role;
begin
  if not public.has_org_role(p_org, 'admin') then
    raise exception 'Droits insuffisants' using errcode = '42501';
  end if;
  select role into current_role_value from public.organization_members
  where org_id = p_org and user_id = p_user;
  if current_role_value is null then
    raise exception 'Membre introuvable' using errcode = 'P0002';
  end if;
  -- Donner ou retirer le rôle owner, ou toucher un admin : réservé aux propriétaires.
  if (p_role <= 'admin' or current_role_value <= 'admin') and not public.has_org_role(p_org, 'owner') then
    raise exception 'Seul un propriétaire peut gérer les administrateurs et propriétaires' using errcode = '42501';
  end if;
  if current_role_value = 'owner' and p_role <> 'owner' then
    perform public.assert_other_owner(p_org, p_user);
  end if;

  update public.organization_members set role = p_role where org_id = p_org and user_id = p_user;
  perform public.log_audit(p_org, 'member.role_changed', 'profile', p_user,
    jsonb_build_object('from', current_role_value, 'to', p_role));
end;
$$;

create function public.remove_member(p_org uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  target_role public.org_role;
begin
  select role into target_role from public.organization_members
  where org_id = p_org and user_id = p_user;
  if target_role is null then
    raise exception 'Membre introuvable' using errcode = 'P0002';
  end if;
  if (select kind from public.organizations where id = p_org) = 'personal' then
    raise exception 'Impossible de quitter un espace personnel' using errcode = '22023';
  end if;
  -- Quitter soi-même est toujours permis ; retirer quelqu'un exige admin (owner pour un admin/owner).
  if p_user <> caller then
    if not public.has_org_role(p_org, 'admin') then
      raise exception 'Droits insuffisants' using errcode = '42501';
    end if;
    if target_role <= 'admin' and not public.has_org_role(p_org, 'owner') then
      raise exception 'Seul un propriétaire peut retirer un administrateur' using errcode = '42501';
    end if;
  end if;
  if target_role = 'owner' then
    perform public.assert_other_owner(p_org, p_user);
  end if;

  -- Journaliser AVANT de retirer : log_audit exige que l'appelant soit encore membre
  -- (sinon quitter soi-même l'organisation échouerait).
  perform public.log_audit(p_org, 'member.removed', 'profile', p_user,
    jsonb_build_object('role', target_role, 'self', p_user = caller));
  delete from public.organization_members where org_id = p_org and user_id = p_user;
end;
$$;

-- ---------------------------------------------------------------------------
-- Projets : seul un admin peut changer le caractère restreint
-- ---------------------------------------------------------------------------

create function public.research_projects_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.restricted is distinct from old.restricted
     and not public.has_org_role(old.org_id, 'admin') then
    raise exception 'Seul un administrateur peut restreindre ou ouvrir un projet' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger research_projects_guard before update on public.research_projects
  for each row execute function public.research_projects_guard();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.research_projects enable row level security;
alter table public.project_members enable row level security;
alter table public.organization_invitations enable row level security;
alter table public.audit_logs enable row level security;

create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.shares_org_with(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy organizations_select on public.organizations for select to authenticated
  using (public.has_org_role(id, 'viewer'));
create policy organizations_update on public.organizations for update to authenticated
  using (public.has_org_role(id, 'admin')) with check (public.has_org_role(id, 'admin'));
create policy organizations_delete on public.organizations for delete to authenticated
  using (kind = 'team' and public.has_org_role(id, 'owner'));

create policy organization_members_select on public.organization_members for select to authenticated
  using (public.has_org_role(org_id, 'viewer'));

-- Colonnes de la ligne elle-même (pas can_read_project, qui relit la table) : sinon un
-- INSERT … RETURNING ne voit pas encore la ligne créée et l'API refuse la création.
create policy research_projects_select on public.research_projects for select to authenticated
  using (
    public.has_org_role(org_id, 'viewer')
    and (
      not restricted
      or public.has_org_role(org_id, 'admin')
      or exists (select 1 from public.project_members pm
                 where pm.project_id = research_projects.id and pm.user_id = (select auth.uid()))
    )
  );
create policy research_projects_insert on public.research_projects for insert to authenticated
  with check (public.has_org_role(org_id, 'researcher') and created_by = (select auth.uid()));
create policy research_projects_update on public.research_projects for update to authenticated
  using (public.can_read_project(org_id, id) and public.has_org_role(org_id, 'researcher'))
  with check (public.has_org_role(org_id, 'researcher'));
create policy research_projects_delete on public.research_projects for delete to authenticated
  using (public.has_org_role(org_id, 'admin'));

create policy project_members_select on public.project_members for select to authenticated
  using (public.can_read_project(org_id, project_id));
create policy project_members_insert on public.project_members for insert to authenticated
  with check (public.has_org_role(org_id, 'admin') and added_by = (select auth.uid()));
create policy project_members_delete on public.project_members for delete to authenticated
  using (public.has_org_role(org_id, 'admin'));

create policy organization_invitations_select on public.organization_invitations for select to authenticated
  using (public.has_org_role(org_id, 'admin') or email = public.current_email());

create policy audit_logs_select on public.audit_logs for select to authenticated
  using (public.has_org_role(org_id, 'admin'));

-- ---------------------------------------------------------------------------
-- Privilèges : rien pour anon ; écritures limitées aux colonnes prévues
-- ---------------------------------------------------------------------------

revoke all on
  public.profiles, public.organizations, public.organization_members, public.research_projects,
  public.project_members, public.organization_invitations, public.audit_logs
  from anon, authenticated;

grant select on
  public.profiles, public.organizations, public.organization_members, public.research_projects,
  public.project_members, public.organization_invitations, public.audit_logs
  to authenticated;

grant update (full_name, institution, country, discipline) on public.profiles to authenticated;
grant update (name) on public.organizations to authenticated;
grant delete on public.organizations to authenticated;
grant insert (org_id, name, discipline, description, restricted, created_by) on public.research_projects to authenticated;
grant update (name, discipline, description, restricted, archived_at) on public.research_projects to authenticated;
grant delete on public.research_projects to authenticated;
grant insert (org_id, project_id, user_id, added_by) on public.project_members to authenticated;
grant delete on public.project_members to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.has_org_role(uuid, public.org_role),
  public.can_read_project(uuid, uuid),
  public.shares_org_with(uuid),
  public.current_email(),
  public.log_audit(uuid, text, text, uuid, jsonb),
  public.create_team_organization(text, text),
  public.set_ai_policy(uuid, public.ai_policy),
  public.invite_member(uuid, text, public.org_role),
  public.revoke_invitation(uuid),
  public.accept_invitation(uuid),
  public.change_member_role(uuid, uuid, public.org_role),
  public.remove_member(uuid, uuid)
  to authenticated;
-- Fonctions internes : jamais appelables depuis l'API.
revoke execute on function
  public.handle_new_user(),
  public.assert_other_owner(uuid, uuid),
  public.audit_logs_append_only(),
  public.research_projects_guard(),
  public.set_updated_at()
  from authenticated;
