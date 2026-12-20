-- Site public : réglages du pied de page (contact, réseaux), logos d'organisation et vitrine
-- de la page d'accueil (organisations vérifiées, dernières publications). ADR 0016.
--
-- * site_settings : une seule ligne, lisible sans compte, modifiée par un superadmin
--   (double authentification) via platform_update_site_settings().
-- * Logos : bucket public « org-logos » (PNG, JPEG, WebP ; 512 Kio ; jamais de SVG, qui
--   peut porter du script). Chemin {org}/logo-{horodatage}.{ext}. Facultatif à la création,
--   exigé pour demander la vérification ; une organisation vérifiée ou en cours d'examen
--   ne peut pas retirer son logo.
-- * public_showcase() : organisations d'équipe vérifiées avec logo, pour la page d'accueil.

-- ---------------------------------------------------------------------------
-- Réglages du site
-- ---------------------------------------------------------------------------
create table public.site_settings (
  id boolean primary key default true check (id),
  tagline text check (char_length(tagline) <= 200),
  contact_email text check (char_length(contact_email) <= 320 and contact_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  contact_phone text check (contact_phone ~ '^\+?[0-9 ().-]{6,30}$'),
  address text check (char_length(address) <= 300),
  website_url text check (char_length(website_url) <= 300 and website_url ~* '^https://[^[:space:]]{3,}$'),
  facebook_url text check (char_length(facebook_url) <= 300 and facebook_url ~* '^https://[^[:space:]]{3,}$'),
  linkedin_url text check (char_length(linkedin_url) <= 300 and linkedin_url ~* '^https://[^[:space:]]{3,}$'),
  x_url text check (char_length(x_url) <= 300 and x_url ~* '^https://[^[:space:]]{3,}$'),
  youtube_url text check (char_length(youtube_url) <= 300 and youtube_url ~* '^https://[^[:space:]]{3,}$'),
  instagram_url text check (char_length(instagram_url) <= 300 and instagram_url ~* '^https://[^[:space:]]{3,}$'),
  github_url text check (char_length(github_url) <= 300 and github_url ~* '^https://[^[:space:]]{3,}$'),
  whatsapp_url text check (char_length(whatsapp_url) <= 300 and whatsapp_url ~* '^https://[^[:space:]]{3,}$'),
  -- Liens libres du pied de page : [{ "label": "...", "url": "https://..." }], 8 au plus.
  extra_links jsonb not null default '[]'::jsonb
    check (jsonb_typeof(extra_links) = 'array' and jsonb_array_length(extra_links) <= 8 and pg_column_size(extra_links) < 8192),
  show_partners boolean not null default true,
  show_publications boolean not null default true,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index site_settings_updated_by_idx on public.site_settings (updated_by);
insert into public.site_settings (id) values (true);

alter table public.site_settings enable row level security;
create policy site_settings_read on public.site_settings for select to anon, authenticated using (true);
revoke all on public.site_settings from anon, authenticated;
grant select on public.site_settings to anon, authenticated;
grant select, update on public.site_settings to service_role;

create function public.platform_update_site_settings(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  link jsonb;
  links jsonb := coalesce(p -> 'extra_links', '[]'::jsonb);
begin
  perform public.assert_platform_admin('superadmin');
  if jsonb_typeof(links) <> 'array' then
    raise exception 'Liens du pied de page : liste attendue' using errcode = '22023';
  end if;
  for link in select value from jsonb_array_elements(links) loop
    if jsonb_typeof(link) <> 'object'
       or char_length(btrim(coalesce(link ->> 'label', ''))) not between 1 and 40
       or coalesce(link ->> 'url', '') !~* '^(https://[^[:space:]]{3,}|/[a-z0-9/_-]*)$'
       or char_length(link ->> 'url') > 300 then
      raise exception 'Lien invalide : libellé (40 caractères) et adresse https:// ou chemin du site' using errcode = '22023';
    end if;
  end loop;
  update public.site_settings set
    tagline = nullif(btrim(p ->> 'tagline'), ''),
    contact_email = lower(nullif(btrim(p ->> 'contact_email'), '')),
    contact_phone = nullif(btrim(p ->> 'contact_phone'), ''),
    address = nullif(btrim(p ->> 'address'), ''),
    website_url = nullif(btrim(p ->> 'website_url'), ''),
    facebook_url = nullif(btrim(p ->> 'facebook_url'), ''),
    linkedin_url = nullif(btrim(p ->> 'linkedin_url'), ''),
    x_url = nullif(btrim(p ->> 'x_url'), ''),
    youtube_url = nullif(btrim(p ->> 'youtube_url'), ''),
    instagram_url = nullif(btrim(p ->> 'instagram_url'), ''),
    github_url = nullif(btrim(p ->> 'github_url'), ''),
    whatsapp_url = nullif(btrim(p ->> 'whatsapp_url'), ''),
    extra_links = (select coalesce(jsonb_agg(jsonb_build_object('label', btrim(l ->> 'label'), 'url', btrim(l ->> 'url'))), '[]'::jsonb)
                   from jsonb_array_elements(links) as l),
    show_partners = coalesce((p ->> 'show_partners')::boolean, true),
    show_publications = coalesce((p ->> 'show_publications')::boolean, true),
    updated_by = (select auth.uid()),
    updated_at = now()
  where id;
  insert into public.platform_audit_logs (actor_id, action, payload)
  values ((select auth.uid()), 'site.settings_updated', '{}'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Logos d'organisation
-- ---------------------------------------------------------------------------
alter table public.organizations add column logo_path text
  check (logo_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/logo-[0-9]{1,20}\.(png|jpg|webp)$');
alter table public.organizations add constraint organizations_logo_in_own_folder
  check (logo_path is null or split_part(logo_path, '/', 1) = id::text);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('org-logos', 'org-logos', true, 524288, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- Dépôt et suppression : administrateurs de l'organisation, dans son dossier seulement.
-- Lecture : bucket public (URL publique, sans jeton) ; par l'API, membres seulement (l'envoi
-- relit la ligne créée, et personne ne liste les logos des autres organisations).
create policy "org_logos_select" on storage.objects for select to authenticated
  using (bucket_id = 'org-logos'
         and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
         and public.has_org_role(split_part(name, '/', 1)::uuid, 'viewer'));
create policy "org_logos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'org-logos'
              and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/logo-[0-9]{1,20}\.(png|jpg|webp)$'
              and public.has_org_role(split_part(name, '/', 1)::uuid, 'admin'));
create policy "org_logos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'org-logos'
         and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
         and public.has_org_role(split_part(name, '/', 1)::uuid, 'admin'));

create function public.set_org_logo(p_org uuid, p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org public.organizations;
begin
  perform public.assert_org_admin(p_org);
  select * into org from public.organizations where id = p_org for update;
  if org.kind <> 'team' then
    raise exception 'Le logo concerne les organisations d''équipe' using errcode = '22023';
  end if;
  if p_path is null then
    if org.verified_at is not null
       or exists (select 1 from public.organization_verifications where org_id = p_org and status = 'pending') then
      raise exception 'Une organisation vérifiée ou en cours d''examen garde un logo : remplacez-le plutôt' using errcode = '22023';
    end if;
  else
    if split_part(p_path, '/', 1) <> p_org::text then
      raise exception 'Logo hors du dossier de l''organisation' using errcode = '42501';
    end if;
    if not exists (select 1 from storage.objects where bucket_id = 'org-logos' and name = p_path) then
      raise exception 'Fichier du logo introuvable : déposez-le d''abord' using errcode = 'P0002';
    end if;
  end if;
  update public.organizations set logo_path = p_path where id = p_org;
  perform public.log_audit(p_org, case when p_path is null then 'org.logo_removed' else 'org.logo_set' end,
                           'organization', p_org, jsonb_build_object('path', p_path));
end;
$$;

-- Vérification : logo exigé pour demander (il ne peut plus être retiré pendant l'examen).
create or replace function public.request_org_verification(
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
  if org.logo_path is null then
    raise exception 'Ajoutez le logo de l''organisation avant de demander la vérification' using errcode = '22023';
  end if;
  if exists (select 1 from public.organization_verifications where org_id = p_org and status = 'pending') then
    raise exception 'Une demande est déjà en cours d''examen' using errcode = '22023';
  end if;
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

-- L'examen montre le logo : la liste des demandes en attente renvoie son chemin.
create function public.platform_org_logo(p_org uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_platform_admin('observer');
  return (select logo_path from public.organizations where id = p_org);
end;
$$;

-- ---------------------------------------------------------------------------
-- Vitrine de la page d'accueil (sans compte)
-- ---------------------------------------------------------------------------
create function public.public_showcase(p_limit int default 24)
returns table (id uuid, name text, slug text, logo_path text, verified_at timestamptz, publications bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.name, o.slug, o.logo_path, o.verified_at,
         (select count(*) from public.publications p
          where p.org_id = o.id and p.status = 'published' and p.visibility = 'public')
  from public.organizations o
  where o.kind = 'team' and o.verified_at is not null and o.logo_path is not null
    and (select show_partners from public.site_settings where id)
  order by o.verified_at
  limit least(greatest(coalesce(p_limit, 24), 1), 60);
$$;

revoke execute on function public.platform_update_site_settings(jsonb) from public, anon;
revoke execute on function public.set_org_logo(uuid, text) from public, anon;
revoke execute on function public.platform_org_logo(uuid) from public, anon;
revoke execute on function public.public_showcase(int) from public;
grant execute on function public.platform_update_site_settings(jsonb) to authenticated;
grant execute on function public.set_org_logo(uuid, text) to authenticated;
grant execute on function public.platform_org_logo(uuid) to authenticated;
grant execute on function public.public_showcase(int) to anon, authenticated;
