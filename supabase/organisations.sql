-- DataClira — Organisations, rôles et collecte propre (phase cloud, PAS ENCORE ACTIVÉE)
-- À coller dans l'éditeur SQL Supabase APRÈS schema.sql et connexions.sql.
-- Les mêmes règles sont décrites côté application dans lib/auth/roles.ts.
--
-- Rôles dans une organisation :
--   investigateur : accès total (fiches, formulaires, équipe, rapports).
--   controleur    : lit toutes les fiches, ne modifie rien ; ne télécharge que les
--                   rapports de données aberrantes (le blocage du téléchargement des
--                   fiches est fait par l'application : ce qui s'affiche peut toujours
--                   être recopié, la base ne peut pas l'empêcher).
--   superviseur   : ne lit que les données aberrantes des enquêteurs placés sous sa
--                   supervision ; aucune fiche brute.
--   enqueteur     : envoie des fiches ; ne peut en relire aucune, pas même les siennes.

create type public.org_role as enum ('investigateur', 'controleur', 'superviseur', 'enqueteur');
create type public.statut_anomalie as enum ('a_verifier', 'corrigee', 'confirmee');

create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  nom text not null check (char_length(nom) between 2 and 120),
  cree_par uuid not null default auth.uid() references public.users (id),
  cree_le timestamptz not null default now()
);

create table public.membres (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  role public.org_role not null,
  actif boolean not null default true,
  ajoute_le timestamptz not null default now(),
  primary key (organisation_id, user_id)
);

create index membres_user_idx on public.membres (user_id);

-- Quel superviseur suit quel enquêteur.
create table public.supervisions (
  organisation_id uuid not null,
  superviseur_id uuid not null,
  enqueteur_id uuid not null,
  primary key (organisation_id, superviseur_id, enqueteur_id),
  foreign key (organisation_id, superviseur_id) references public.membres (organisation_id, user_id) on delete cascade,
  foreign key (organisation_id, enqueteur_id) references public.membres (organisation_id, user_id) on delete cascade
);

create index supervisions_enqueteur_idx on public.supervisions (organisation_id, enqueteur_id);

-- Formulaires de collecte propres à l'organisation (questions, contrôles, versions).
create table public.formulaires (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  nom text not null,
  version integer not null default 1,
  definition jsonb not null default '{}'::jsonb,
  publie boolean not null default false,
  cree_le timestamptz not null default now(),
  unique (organisation_id, nom, version)
);

-- Une fiche saisie dans l'application par un enquêteur.
create table public.fiches (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  formulaire_id uuid not null references public.formulaires (id) on delete restrict,
  enqueteur_id uuid not null default auth.uid() references public.users (id),
  -- Identifiant métier (ex. child_id), pour le rapport terrain.
  identifiant text,
  donnees jsonb not null,
  -- Heure de saisie sur le téléphone (hors ligne possible) / de réception.
  saisie_le timestamptz,
  recu_le timestamptz not null default now()
);

create index fiches_org_idx on public.fiches (organisation_id, recu_le desc);
create index fiches_enqueteur_idx on public.fiches (organisation_id, enqueteur_id);

-- Rapport des données aberrantes : une ligne par problème sur une fiche.
create table public.anomalies_fiches (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  fiche_id uuid not null references public.fiches (id) on delete cascade,
  -- Recopié depuis la fiche par trigger : sert au filtre du superviseur.
  enqueteur_id uuid not null,
  identifiant text,
  variable text not null,
  valeur text,
  probleme text not null,
  a_verifier text,
  statut public.statut_anomalie not null default 'a_verifier',
  cree_le timestamptz not null default now(),
  traitee_le timestamptz
);

create index anomalies_org_enqueteur_idx on public.anomalies_fiches (organisation_id, enqueteur_id);

-- ——— Fonctions d'aide (security definer : lisent `membres` sans boucler sur sa RLS)

create or replace function public.mon_role(org uuid)
returns public.org_role
language sql stable security definer set search_path = public as $$
  select role from public.membres
  where organisation_id = org and user_id = auth.uid() and actif
$$;

create or replace function public.je_supervise(org uuid, enqueteur uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.supervisions s
    join public.membres m on m.organisation_id = s.organisation_id and m.user_id = s.superviseur_id
    where s.organisation_id = org and s.superviseur_id = auth.uid() and s.enqueteur_id = enqueteur
      and m.actif and m.role = 'superviseur'
  )
$$;

revoke all on function public.mon_role(uuid) from public;
revoke all on function public.je_supervise(uuid, uuid) from public;
grant execute on function public.mon_role(uuid) to authenticated;
grant execute on function public.je_supervise(uuid, uuid) to authenticated;

-- ——— Cohérence

-- Le créateur d'une organisation en devient investigateur.
create or replace function public.org_createur_investigateur()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.membres (organisation_id, user_id, role) values (new.id, new.cree_par, 'investigateur');
  return new;
end;
$$;

create trigger organisations_createur
  after insert on public.organisations
  for each row execute function public.org_createur_investigateur();

-- Une supervision relie un superviseur à un enquêteur de la même organisation.
create or replace function public.supervision_roles()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select role from public.membres where organisation_id = new.organisation_id and user_id = new.superviseur_id) <> 'superviseur' then
    raise exception 'supervision : % n''est pas superviseur', new.superviseur_id;
  end if;
  if (select role from public.membres where organisation_id = new.organisation_id and user_id = new.enqueteur_id) <> 'enqueteur' then
    raise exception 'supervision : % n''est pas enquêteur', new.enqueteur_id;
  end if;
  return new;
end;
$$;

create trigger supervisions_roles
  before insert or update on public.supervisions
  for each row execute function public.supervision_roles();

-- L'enquêteur et l'organisation d'une anomalie sont ceux de la fiche (pas ceux envoyés).
create or replace function public.anomalie_depuis_fiche()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select f.organisation_id, f.enqueteur_id, coalesce(new.identifiant, f.identifiant)
    into new.organisation_id, new.enqueteur_id, new.identifiant
  from public.fiches f where f.id = new.fiche_id;
  return new;
end;
$$;

create trigger anomalies_depuis_fiche
  before insert or update on public.anomalies_fiches
  for each row execute function public.anomalie_depuis_fiche();

-- ——— Sécurité par ligne

alter table public.organisations enable row level security;
alter table public.membres enable row level security;
alter table public.supervisions enable row level security;
alter table public.formulaires enable row level security;
alter table public.fiches enable row level security;
alter table public.anomalies_fiches enable row level security;

-- Organisations : visibles par leurs membres ; créées par tout compte ; modifiées par l'investigateur.
create policy "org lue par ses membres" on public.organisations
  for select using (public.mon_role(id) is not null or cree_par = auth.uid());
create policy "org creee par un compte" on public.organisations
  for insert to authenticated with check (cree_par = auth.uid());
create policy "org modifiee par investigateur" on public.organisations
  for update using (public.mon_role(id) = 'investigateur') with check (public.mon_role(id) = 'investigateur');
create policy "org supprimee par investigateur" on public.organisations
  for delete using (public.mon_role(id) = 'investigateur');

-- Membres : chacun se voit ; l'investigateur voit et gère toute l'équipe ;
-- le superviseur voit ses enquêteurs (noms pour le suivi).
create policy "membres lus" on public.membres
  for select using (
    user_id = auth.uid()
    or public.mon_role(organisation_id) = 'investigateur'
    or public.je_supervise(organisation_id, user_id)
  );
create policy "membres geres par investigateur" on public.membres
  for all using (public.mon_role(organisation_id) = 'investigateur')
  with check (public.mon_role(organisation_id) = 'investigateur');

-- Supervisions : gérées par l'investigateur, lues par le superviseur concerné.
create policy "supervisions lues" on public.supervisions
  for select using (public.mon_role(organisation_id) = 'investigateur' or superviseur_id = auth.uid());
create policy "supervisions gerees par investigateur" on public.supervisions
  for all using (public.mon_role(organisation_id) = 'investigateur')
  with check (public.mon_role(organisation_id) = 'investigateur');

-- Formulaires : l'enquêteur lit ceux publiés (pour saisir) ; l'investigateur gère.
create policy "formulaires lus" on public.formulaires
  for select using (
    public.mon_role(organisation_id) in ('investigateur', 'controleur')
    or (publie and public.mon_role(organisation_id) is not null)
  );
create policy "formulaires geres par investigateur" on public.formulaires
  for all using (public.mon_role(organisation_id) = 'investigateur')
  with check (public.mon_role(organisation_id) = 'investigateur');

-- Fiches : envoyées par l'enquêteur (à son nom, formulaire publié de son organisation),
-- lues par l'investigateur et le contrôleur, modifiées par l'investigateur seul.
-- L'enquêteur n'a AUCUNE politique de lecture : il ne relit rien, même ses fiches
-- (côté client, insérer sans « .select() »).
create policy "fiches envoyees par enqueteur" on public.fiches
  for insert to authenticated with check (
    enqueteur_id = auth.uid()
    and public.mon_role(organisation_id) in ('enqueteur', 'investigateur')
    and exists (
      select 1 from public.formulaires f
      where f.id = formulaire_id and f.organisation_id = fiches.organisation_id and f.publie
    )
  );
create policy "fiches lues" on public.fiches
  for select using (public.mon_role(organisation_id) in ('investigateur', 'controleur'));
create policy "fiches modifiees par investigateur" on public.fiches
  for update using (public.mon_role(organisation_id) = 'investigateur')
  with check (public.mon_role(organisation_id) = 'investigateur');
create policy "fiches supprimees par investigateur" on public.fiches
  for delete using (public.mon_role(organisation_id) = 'investigateur');

-- Données aberrantes : investigateur et contrôleur voient tout ; le superviseur voit
-- celles de ses enquêteurs ; seul l'investigateur les crée et les traite.
create policy "anomalies lues" on public.anomalies_fiches
  for select using (
    public.mon_role(organisation_id) in ('investigateur', 'controleur')
    or public.je_supervise(organisation_id, enqueteur_id)
  );
create policy "anomalies gerees par investigateur" on public.anomalies_fiches
  for all using (public.mon_role(organisation_id) = 'investigateur')
  with check (public.mon_role(organisation_id) = 'investigateur');
