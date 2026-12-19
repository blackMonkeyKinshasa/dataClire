-- Vérification des organisations (ADR 0014).
--
-- Une organisation d'équipe demande sa vérification (nom légal, type, pays,
-- enregistrement, site officiel, e-mail de contact, lien de preuve). L'équipe
-- DataClira (platform_admins « support », double authentification) l'examine.
-- Organisation vérifiée = `organizations.verified_at` non nul :
--   - badge « Organisation vérifiée » dans l'application ;
--   - mention sur ses publications (`publications.publisher_verified`, lisible sans compte).
-- Renommer une organisation vérifiée retire la vérification (le nom vérifié ne
-- doit pas pouvoir être remplacé par un autre) : elle redemande.
-- Aucune écriture directe : tout passe par les fonctions ci-dessous.

create type public.org_category as enum
  ('ngo', 'university', 'research_institute', 'public_body', 'health_facility', 'company', 'other');
create type public.org_verification_status as enum ('pending', 'approved', 'rejected', 'withdrawn', 'revoked');

alter table public.organizations add column verified_at timestamptz;

create table public.organization_verifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  requested_by uuid references public.profiles (id) on delete set null,
  legal_name text not null check (char_length(btrim(legal_name)) between 2 and 200),
  category public.org_category not null,
  country text not null check (country ~ '^[A-Z]{2}$'),
  registration_number text check (char_length(registration_number) <= 100),
  website text check (char_length(website) <= 300 and website ~* '^https?://[^[:space:]]{3,}$'),
  contact_email text not null check (char_length(contact_email) <= 320 and contact_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  contact_role text check (char_length(contact_role) <= 100),
  proof_url text check (char_length(proof_url) <= 500 and proof_url ~* '^https?://[^[:space:]]{3,}$'),
  description text check (char_length(description) <= 2000),
  status public.org_verification_status not null default 'pending',
  review_note text check (char_length(review_note) <= 2000),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'pending') = (reviewed_at is null) or status = 'withdrawn'),
  -- Un refus ou un retrait de badge s'explique toujours.
  check (status not in ('rejected', 'revoked') or char_length(btrim(review_note)) >= 5)
);
-- Une seule demande en cours par organisation.
create unique index organization_verifications_one_pending on public.organization_verifications (org_id)
  where status = 'pending';
create index organization_verifications_org_idx on public.organization_verifications (org_id, created_at desc);
create index organization_verifications_queue_idx on public.organization_verifications (status, created_at);
create index organization_verifications_requested_by_idx on public.organization_verifications (requested_by);
create index organization_verifications_reviewed_by_idx on public.organization_verifications (reviewed_by);

-- ---------------------------------------------------------------------------
-- Publications : mention « organisation vérifiée », lisible sans compte
-- ---------------------------------------------------------------------------

alter table public.publications add column publisher_verified boolean not null default false;

create or replace function public.publications_publisher()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select case when o.kind = 'personal'
              then coalesce(nullif(btrim(p.full_name), ''), 'DataClira')
              else o.name end,
         o.kind = 'team' and o.verified_at is not null
    into new.publisher, new.publisher_verified
  from public.organizations o
  left join public.profiles p on p.id = new.created_by
  where o.id = new.org_id;
  return new;
end;
$$;

-- Renommer une organisation vérifiée retire la vérification.
create function public.organizations_rename_unverifies()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.verified_at is not null and new.name is distinct from old.name then
    new.verified_at := null;
    update public.organization_verifications
    set status = 'revoked', review_note = 'Organisation renommée : vérification à redemander.', reviewed_at = now()
    where org_id = new.id and status = 'approved';
  end if;
  return new;
end;
$$;

create trigger organizations_rename_unverifies before update of name on public.organizations
  for each row execute function public.organizations_rename_unverifies();

-- Badge recopié sur toutes les publications de l'organisation quand il change
-- (« after update » sans liste de colonnes : le retrait par renommage vient d'un déclencheur).
create function public.organizations_sync_publications_verified()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.publications
  set publisher_verified = (new.kind = 'team' and new.verified_at is not null)
  where org_id = new.id;
  return null;
end;
$$;

create trigger organizations_sync_publications_verified after update on public.organizations
  for each row when (old.verified_at is distinct from new.verified_at)
  execute function public.organizations_sync_publications_verified();

-- ---------------------------------------------------------------------------
-- Demande (propriétaire ou administrateur de l'organisation)
-- ---------------------------------------------------------------------------

create function public.request_org_verification(
  p_org uuid,
  p_legal_name text,
  p_category public.org_category,
  p_country text,
  p_contact_email text,
  p_registration_number text default null,
  p_website text default null,
  p_contact_role text default null,
  p_proof_url text default null,
  p_description text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  org public.organizations;
  request uuid;
begin
  perform public.assert_org_admin(p_org);
  select * into org from public.organizations where id = p_org;
  if org.kind <> 'team' then
    raise exception 'Seules les organisations d''équipe peuvent être vérifiées' using errcode = '22023';
  end if;
  if org.verified_at is not null then
    raise exception 'Organisation déjà vérifiée' using errcode = '22023';
  end if;
  if exists (select 1 from public.organization_verifications where org_id = p_org and status = 'pending') then
    raise exception 'Une demande est déjà en cours d''examen' using errcode = '22023';
  end if;
  -- Pas plus de 3 demandes par organisation et par semaine.
  if (select count(*) from public.organization_verifications
      where org_id = p_org and created_at > now() - interval '7 days') >= 3 then
    raise exception 'Trop de demandes cette semaine, réessayez plus tard' using errcode = '54000';
  end if;
  insert into public.organization_verifications (org_id, requested_by, legal_name, category, country,
    registration_number, website, contact_email, contact_role, proof_url, description)
  values (p_org, (select auth.uid()), btrim(p_legal_name), p_category, upper(btrim(p_country)),
    nullif(btrim(p_registration_number), ''), nullif(btrim(p_website), ''), lower(btrim(p_contact_email)),
    nullif(btrim(p_contact_role), ''), nullif(btrim(p_proof_url), ''), nullif(btrim(p_description), ''))
  returning id into request;
  return request;
end;
$$;

create function public.withdraw_org_verification(p_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
begin
  select org_id into org from public.organization_verifications where id = p_request and status = 'pending';
  if org is null then
    raise exception 'Demande introuvable ou déjà examinée' using errcode = 'P0002';
  end if;
  perform public.assert_org_admin(org);
  update public.organization_verifications set status = 'withdrawn' where id = p_request;
end;
$$;

-- ---------------------------------------------------------------------------
-- Examen (équipe DataClira, rôle support, double authentification)
-- ---------------------------------------------------------------------------

create function public.platform_review_org_verification(p_request uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  req public.organization_verifications;
begin
  perform public.assert_platform_admin('support');
  select * into req from public.organization_verifications where id = p_request for update;
  if req.id is null or req.status <> 'pending' then
    raise exception 'Demande introuvable ou déjà examinée' using errcode = 'P0002';
  end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 5 then
    raise exception 'Expliquez le refus (5 caractères au moins)' using errcode = '22023';
  end if;
  update public.organization_verifications
  set status = case when p_approve then 'approved' else 'rejected' end::public.org_verification_status,
      review_note = nullif(btrim(p_note), ''), reviewed_by = (select auth.uid()), reviewed_at = now()
  where id = p_request;
  if p_approve then
    update public.organizations set verified_at = now() where id = req.org_id;
  end if;
  insert into public.platform_audit_logs (actor_id, action, target_org_id, payload)
  values ((select auth.uid()), case when p_approve then 'org.verified' else 'org.verification_rejected' end,
          req.org_id, jsonb_build_object('request_id', req.id));
end;
$$;

create function public.platform_revoke_org_verification(p_org uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_platform_admin('support');
  if char_length(btrim(coalesce(p_note, ''))) < 5 then
    raise exception 'Expliquez le retrait (5 caractères au moins)' using errcode = '22023';
  end if;
  update public.organizations set verified_at = null where id = p_org and verified_at is not null;
  if not found then
    raise exception 'Organisation introuvable ou non vérifiée' using errcode = 'P0002';
  end if;
  update public.organization_verifications
  set status = 'revoked', review_note = btrim(p_note), reviewed_by = (select auth.uid()), reviewed_at = now()
  where org_id = p_org and status = 'approved';
  insert into public.platform_audit_logs (actor_id, action, target_org_id, payload)
  values ((select auth.uid()), 'org.verification_revoked', p_org, '{}'::jsonb);
end;
$$;

-- File d'examen pour la console : demandes et organisations, avec quelques repères.
create function public.platform_org_verifications(p_status public.org_verification_status default 'pending')
returns table (
  id uuid, org_id uuid, org_name text, org_created_at timestamptz, org_verified_at timestamptz, members bigint,
  publications bigint, requester_name text, legal_name text, category public.org_category, country text,
  registration_number text, website text, contact_email text, contact_role text, proof_url text, description text,
  status public.org_verification_status, review_note text, created_at timestamptz, reviewed_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_platform_admin('observer');
  return query
  select v.id, o.id, o.name, o.created_at, o.verified_at,
         (select count(*) from public.organization_members m where m.org_id = o.id),
         (select count(*) from public.publications p where p.org_id = o.id and p.status = 'published'),
         pr.full_name, v.legal_name, v.category, v.country, v.registration_number, v.website, v.contact_email,
         v.contact_role, v.proof_url, v.description, v.status, v.review_note, v.created_at, v.reviewed_at
  from public.organization_verifications v
  join public.organizations o on o.id = v.org_id
  left join public.profiles pr on pr.id = v.requested_by
  where v.status = p_status
  order by case when p_status = 'pending' then v.created_at end asc, v.created_at desc
  limit 200;
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------

alter table public.organization_verifications enable row level security;

create policy organization_verifications_select on public.organization_verifications for select to authenticated
  using (public.has_org_role(org_id, 'admin') or public.is_platform_admin('observer'));

revoke all on public.organization_verifications from anon, authenticated;
grant select on public.organization_verifications to authenticated;
grant select, insert, update, delete on public.organization_verifications to service_role;

grant select (publisher_verified) on public.publications to anon, authenticated;

revoke execute on function
  public.request_org_verification(uuid, text, public.org_category, text, text, text, text, text, text, text),
  public.withdraw_org_verification(uuid),
  public.platform_review_org_verification(uuid, boolean, text),
  public.platform_revoke_org_verification(uuid, text),
  public.platform_org_verifications(public.org_verification_status),
  public.organizations_rename_unverifies(),
  public.organizations_sync_publications_verified()
  from public, anon;
grant execute on function
  public.request_org_verification(uuid, text, public.org_category, text, text, text, text, text, text, text),
  public.withdraw_org_verification(uuid),
  public.platform_review_org_verification(uuid, boolean, text),
  public.platform_revoke_org_verification(uuid, text),
  public.platform_org_verifications(public.org_verification_status)
  to authenticated;
