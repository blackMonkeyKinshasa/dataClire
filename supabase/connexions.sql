-- DataClira — Étape 1 : connexions Kobo / ODK
-- À coller dans l'éditeur SQL Supabase APRÈS schema.sql (tables users + projects).
-- Ne stocke aucun secret en clair. Le déchiffrement se fera uniquement dans Next.js (étape 2+).

create type public.plateforme_collecte as enum ('kobo', 'odk');
create type public.statut_connexion as enum ('en_attente', 'connectee', 'erreur', 'deconnectee');
create type public.statut_sync as enum ('en_cours', 'reussie', 'echec', 'annulee');

-- Compte serveur (Kobo ou ODK) d'un chercheur.
create table public.connexions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  plateforme public.plateforme_collecte not null,
  url_serveur text not null,
  -- Paquet chiffré côté serveur (nonce + ciphertext). Jamais de token en text.
  identifiants_chiffres bytea not null,
  -- Affichage uniquement, ex. ****a1b2 — jamais le secret complet.
  identifiants_masque text not null,
  statut public.statut_connexion not null default 'en_attente',
  derniere_sync timestamptz,
  consentement_accepte_at timestamptz not null,
  dernier_erreur text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint connexions_https check (url_serveur ~* '^https://'),
  constraint connexions_pas_localhost check (url_serveur !~* 'localhost|127\.0\.0\.1|0\.0\.0\.0|::1'),
  constraint connexions_masque_court check (char_length(identifiants_masque) <= 16)
);

create index connexions_user_idx on public.connexions (user_id);

-- Un formulaire Kobo (asset uid) ou un formulaire ODK (projet + xmlFormId).
create table public.projets_connectes (
  id uuid primary key default gen_random_uuid(),
  connexion_id uuid not null references public.connexions (id) on delete cascade,
  -- Lien optionnel vers l'étude DataClira (workbench).
  projet_id uuid references public.projects (id) on delete set null,
  nom text not null,
  -- Kobo : uid de l'asset. ODK : id numérique du projet Central.
  source_projet_id text not null,
  -- ODK uniquement : xmlFormId. Null sur Kobo (l'asset EST le formulaire).
  source_form_id text,
  -- Curseurs de synchro incrémentale (doc Kobo : query {"_id":{"$gte": n}} ; ODK : $filter sur __system/submissionDate).
  curseur_pk text,
  curseur_at timestamptz,
  masquer_identifiants boolean not null default true,
  champs_sensibles text[] not null default '{}',
  actif boolean not null default true,
  cree_le timestamptz not null default now()
);

create index projets_connectes_connexion_idx on public.projets_connectes (connexion_id);
-- COALESCE : en PostgreSQL deux NULL ne sont pas égaux, donc sans ça on pourrait lier deux fois le même formulaire Kobo.
create unique index projets_connectes_source_uidx
  on public.projets_connectes (connexion_id, source_projet_id, coalesce(source_form_id, ''));

-- Une ligne = une soumission. Upsert sur (projet_connecte_id, source_uid).
create table public.soumissions (
  id uuid primary key default gen_random_uuid(),
  projet_connecte_id uuid not null references public.projets_connectes (id) on delete cascade,
  -- Kobo : rootUuid (stable même après édition). ODK : __id / instanceId.
  source_uid text not null,
  -- Kobo : _id (entier serveur, utile pour la reprise). ODK : souvent identique à source_uid.
  source_pk text,
  soumis_le timestamptz,
  payload jsonb not null default '{}'::jsonb,
  payload_masque boolean not null default false,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  unique (projet_connecte_id, source_uid)
);

create index soumissions_projet_date_idx on public.soumissions (projet_connecte_id, soumis_le desc);

create table public.journaux_sync (
  id uuid primary key default gen_random_uuid(),
  connexion_id uuid not null references public.connexions (id) on delete cascade,
  projet_connecte_id uuid references public.projets_connectes (id) on delete set null,
  statut public.statut_sync not null default 'en_cours',
  lignes_lues integer not null default 0,
  lignes_ajoutees integer not null default 0,
  lignes_mises_a_jour integer not null default 0,
  message text,
  debut_le timestamptz not null default now(),
  fin_le timestamptz
);

create index journaux_sync_connexion_idx on public.journaux_sync (connexion_id, debut_le desc);

-- Compteur pour limiter les tests de connexion (ex. 10 / 15 min, côté serveur).
create table public.connexion_essais (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  plateforme public.plateforme_collecte not null,
  url_serveur text not null,
  reussi boolean not null,
  code_http integer,
  message text,
  cree_le timestamptz not null default now()
);

create index connexion_essais_user_idx on public.connexion_essais (user_id, cree_le desc);

alter table public.connexions enable row level security;
alter table public.projets_connectes enable row level security;
alter table public.soumissions enable row level security;
alter table public.journaux_sync enable row level security;
alter table public.connexion_essais enable row level security;

create policy "own connexions" on public.connexions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own projets_connectes" on public.projets_connectes
  for all using (
    exists (select 1 from public.connexions c where c.id = connexion_id and c.user_id = auth.uid())
  )
  with check (
    exists (select 1 from public.connexions c where c.id = connexion_id and c.user_id = auth.uid())
  );

create policy "own soumissions" on public.soumissions
  for all using (
    exists (
      select 1
      from public.projets_connectes pc
      join public.connexions c on c.id = pc.connexion_id
      where pc.id = projet_connecte_id and c.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.projets_connectes pc
      join public.connexions c on c.id = pc.connexion_id
      where pc.id = projet_connecte_id and c.user_id = auth.uid()
    )
  );

create policy "own journaux_sync" on public.journaux_sync
  for all using (
    exists (select 1 from public.connexions c where c.id = connexion_id and c.user_id = auth.uid())
  )
  with check (
    exists (select 1 from public.connexions c where c.id = connexion_id and c.user_id = auth.uid())
  );

create policy "own connexion_essais" on public.connexion_essais
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Le navigateur ne doit jamais lire le blob chiffré (même pour « ses » lignes).
revoke all on public.connexions from anon;
revoke all on public.projets_connectes from anon;
revoke all on public.soumissions from anon;
revoke all on public.journaux_sync from anon;
revoke all on public.connexion_essais from anon;

revoke select (identifiants_chiffres) on public.connexions from authenticated, anon;
