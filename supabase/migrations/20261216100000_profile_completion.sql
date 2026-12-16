-- Profil complété à la première connexion.
--
-- Connexion et inscription partagent une seule page (code e-mail ou Google). Une fois
-- connecté, l'application vérifie `profiles.onboarded_at` pour l'identifiant de
-- l'utilisateur : vide, elle l'envoie sur /bienvenue (nom, institution, discipline,
-- pays, région, ville, téléphone facultatif). Le pays, la région et la ville sont
-- proposés d'après l'adresse IP (en-têtes de la plateforme, côté serveur), modifiables.
--
-- La localisation est dans une table à part, lisible par son seul propriétaire :
-- `profiles` est visible des membres des mêmes organisations, pas la ville.

alter table public.profiles
  add column onboarded_at timestamptz,
  add constraint profiles_onboarded_complete check (
    onboarded_at is null
    or (char_length(btrim(coalesce(full_name, ''))) >= 2 and country ~ '^[A-Z]{2}$')
  );

create type public.location_source as enum ('ip', 'manual');

create table public.profile_locations (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- Code ISO 3166-1 alpha-2, comme profiles.country.
  country text not null check (country ~ '^[A-Z]{2}$'),
  region text check (char_length(region) <= 100),
  city text check (char_length(city) <= 100),
  -- « ip » : proposé par le serveur et accepté tel quel ; « manual » : saisi ou corrigé.
  source public.location_source not null default 'manual',
  updated_at timestamptz not null default now()
);

alter table public.profile_locations enable row level security;

create policy profile_locations_select on public.profile_locations for select to authenticated
  using (user_id = (select auth.uid()));
create policy profile_locations_delete on public.profile_locations for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.profile_locations from anon, authenticated;
grant select, delete on public.profile_locations to authenticated;
grant select, insert, update, delete on public.profile_locations to service_role;

-- Enregistre la fiche en une fois : profil, localisation, date de complétion.
-- Seulement pour soi-même ; les contrôles de format restent ceux des tables.
create function public.complete_profile(
  p_full_name text,
  p_institution text,
  p_discipline text,
  p_country text,
  p_region text default null,
  p_city text default null,
  p_phone text default null,
  p_location_source public.location_source default 'manual'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  phone_value text := nullif(regexp_replace(coalesce(p_phone, ''), '[\s().-]', '', 'g'), '');
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then
    raise exception 'Profil introuvable' using errcode = 'P0002';
  end if;
  if char_length(btrim(coalesce(p_full_name, ''))) < 2 then
    raise exception 'Nom complet requis' using errcode = '22023';
  end if;
  if coalesce(upper(p_country), '') !~ '^[A-Z]{2}$' then
    raise exception 'Pays requis (code ISO)' using errcode = '22023';
  end if;

  update public.profiles set
    full_name = left(btrim(p_full_name), 200),
    institution = nullif(left(btrim(coalesce(p_institution, '')), 200), ''),
    discipline = nullif(left(btrim(coalesce(p_discipline, '')), 100), ''),
    country = upper(p_country),
    phone = phone_value,
    onboarded_at = coalesce(onboarded_at, now()),
    updated_at = now()
  where id = me;

  insert into public.profile_locations (user_id, country, region, city, source, updated_at)
  values (
    me,
    upper(p_country),
    nullif(left(btrim(coalesce(p_region, '')), 100), ''),
    nullif(left(btrim(coalesce(p_city, '')), 100), ''),
    coalesce(p_location_source, 'manual'),
    now()
  )
  on conflict (user_id) do update set
    country = excluded.country,
    region = excluded.region,
    city = excluded.city,
    source = excluded.source,
    updated_at = excluded.updated_at;
end;
$$;

revoke execute on function public.complete_profile(text, text, text, text, text, text, text, public.location_source)
  from public, anon;
grant execute on function public.complete_profile(text, text, text, text, text, text, text, public.location_source)
  to authenticated;
