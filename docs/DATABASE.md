# DataClira — base de données (cible)

> **Statut** : ADR 0006 et 0007 acceptés (CTO, 2026-12-03). Mise en œuvre progressive :
> **P1 (fait)** — profils, organisations, membres, projets, invitations, audit, stockage
> (`supabase/migrations/`, tests `supabase/tests/database/`) ; **P2/P3** — datasets,
> versions, transformations, jobs ; **P4** — connexions Kobo/ODK. Guide : [SUPABASE.md](SUPABASE.md).

## 1. Règles

- PostgreSQL (Supabase). Migrations **uniquement** dans `supabase/migrations/`.
- **Aucune donnée tabulaire** en base : fichiers et Parquet dans le stockage objet.
- `org_id` présent sur **toutes** les tables métier (dénormalisé) : politiques RLS simples
  et indexables, pas de jointures en cascade.
- Identifiants `uuid` (`gen_random_uuid()`), horodatages `timestamptz` (UTC en base).
- Noms de tables et colonnes en anglais, `snake_case`. Les tables de connexion actuelles
  (`connexions`, `soumissions`…) seront renommées lors de la migration de base.
- Montants en **cents USD** (`amount_cents`, `currency = 'usd'`).

## 2. Modèle

```mermaid
erDiagram
  profiles ||--o{ organization_members : "membre de"
  organizations ||--o{ organization_members : a
  organizations ||--o{ research_projects : possède
  organizations ||--o{ audit_logs : trace
  research_projects ||--o{ project_members : "accès restreint (optionnel)"
  research_projects ||--o{ datasets : contient
  datasets ||--o{ dataset_versions : versions
  dataset_versions ||--o{ dataset_versions : parent
  dataset_versions ||--o{ transformations : "produite par"
  dataset_versions ||--o{ validation_reports : contrôlée
  datasets ||--o{ codebooks : documente
  research_projects ||--o{ cleaning_rules : définit
  research_projects ||--o{ processing_jobs : exécute
  research_projects ||--o{ ai_sessions : assistant
  ai_sessions ||--o{ ai_messages : contient
  dataset_versions ||--o{ exports : exportée
  organizations ||--o{ source_connections : "Kobo / ODK"
  source_connections ||--o{ source_forms : formulaires
  source_forms ||--o{ sync_runs : synchros
```

## 3. Tables principales

```sql
create type org_kind      as enum ('personal', 'team');
create type org_role      as enum ('owner', 'admin', 'researcher', 'analyst', 'viewer');
create type version_stage as enum ('raw', 'working', 'validated');
create type job_status    as enum ('queued', 'running', 'succeeded', 'failed', 'cancelled');
create type transfo_status as enum ('proposed', 'approved', 'rejected', 'applied', 'reverted');
create type sensitivity   as enum ('public', 'internal', 'confidential', 'restricted');

create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  full_name text, institution text, country text, discipline text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz                                  -- RGPD : effacement différé
);

create table organizations (
  id uuid primary key default gen_random_uuid(),
  kind org_kind not null,
  name text not null,
  slug text not null unique,
  plan plan_id not null default 'free',
  quota_rows bigint not null,
  quota_storage_bytes bigint not null,
  quota_compute_seconds_month bigint not null,
  quota_ai_tokens_month bigint not null,
  ai_policy text not null default 'off' check (ai_policy in ('off', 'masked', 'full')),
  created_at timestamptz not null default now()
);

create table organization_members (
  org_id uuid not null references organizations (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  role org_role not null,
  invited_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index on organization_members (user_id);

create table research_projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  name text not null, discipline text, description text,
  restricted boolean not null default false,     -- true : seuls project_members y accèdent
  created_by uuid not null references profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index on research_projects (org_id);

create table datasets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null references research_projects (id) on delete cascade,
  name text not null,
  source data_source not null,
  sensitivity sensitivity not null default 'confidential',
  current_version_id uuid,                                -- FK ajoutée après dataset_versions
  created_by uuid not null references profiles (id),
  created_at timestamptz not null default now()
);
create index on datasets (org_id, project_id);

create table dataset_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  dataset_id uuid not null references datasets (id) on delete cascade,
  parent_id uuid references dataset_versions (id),
  stage version_stage not null,
  number int not null,                                    -- 1, 2, 3… par dataset
  label text,
  storage_prefix text,                                    -- null = non matérialisée
  original_filename text,
  content_sha256 text,                                    -- obligatoire pour 'raw'
  row_count bigint, column_count int,
  schema jsonb not null default '[]',                     -- colonnes, types Arrow
  profile jsonb,                                          -- résumé (pas les données)
  dsl_version text not null,
  frozen_at timestamptz,                                  -- 'validated' : non modifiable
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  unique (dataset_id, number),
  check (stage <> 'raw' or (parent_id is null and content_sha256 is not null))
);
alter table datasets add foreign key (current_version_id) references dataset_versions (id);

create table transformations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  base_version_id uuid not null references dataset_versions (id),
  result_version_id uuid references dataset_versions (id),
  seq int not null,
  operation jsonb not null,                               -- opération DSL validée
  dsl_version text not null,
  affected_rows bigint,
  status transfo_status not null default 'proposed',
  actor_kind text not null check (actor_kind in ('user', 'agent')),
  performed_by uuid references profiles (id),             -- humain à l'origine
  ai_session_id uuid,
  approved_by uuid references profiles (id),
  approved_at timestamptz,
  rationale text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  unique (base_version_id, seq)
);

create table processing_jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid references research_projects (id),
  kind text not null,               -- ingest | profile | execute | validate | export | sync | ai
  status job_status not null default 'queued',
  input jsonb not null,
  result jsonb,
  error text,                       -- message sans secret ni donnée personnelle
  attempts int not null default 0,
  idempotency_key text not null unique,
  requested_by uuid references profiles (id),
  compute_seconds numeric,
  queued_at timestamptz not null default now(),
  started_at timestamptz, finished_at timestamptz,
  heartbeat_at timestamptz
);
create index on processing_jobs (org_id, queued_at desc);
create index on processing_jobs (status) where status in ('queued', 'running');
```

Autres tables (même convention `org_id`) :

| Table | Colonnes clés |
| --- | --- |
| `project_members` | `project_id`, `user_id`, `role` — uniquement si `research_projects.restricted` |
| `codebooks` | `dataset_id`, `version_id`, `variables jsonb` (type, rôle, plages, sentinelles, catégories) |
| `cleaning_rules` | `project_id`, `operation jsonb` (DSL), `active`, `revision int` — règles réutilisables versionnées |
| `validation_reports` | `version_id`, `rules_revision`, `summary jsonb`, `storage_path` (détail ligne à ligne en Parquet) |
| `ai_sessions` | `project_id`, `dataset_id`, `model`, `prompt_version`, `status`, `tokens_in/out` |
| `ai_messages` | `session_id`, `role`, `content`, `tool_calls jsonb`, `input_digest` |
| `exports` | `version_id`, `format`, `storage_path`, `rows`, `expires_at` |
| `audit_logs` | `org_id`, `actor_id`, `action`, `entity`, `entity_id`, `payload jsonb`, `at` — **append-only** |
| `source_connections` | (ex-`connexions`) `platform`, `server_url`, `credentials_encrypted bytea`, `credentials_hint` |
| `source_forms` | (ex-`projets_connectes`) `source_form_id`, `cursor_pk`, `cursor_at`, `sensitive_fields text[]` |
| `sync_runs` | (ex-`journaux_sync`) compteurs, statut, message sans secret |
| `usage_events` | `org_id`, `kind` (rows, storage, compute, ai_tokens), `quantity`, `at` — base des quotas |

Changement par rapport à l'existant : `soumissions` (JSONB par soumission) disparaît ; les
soumissions Kobo/ODK sont écrites en Parquet comme toute autre source, la synchro
incrémentale produit une nouvelle version RAW (ou un append) du dataset lié.

## 4. RLS

```sql
-- Ordre de l'enum : owner < admin < researcher < analyst < viewer
create function public.has_org_role(p_org uuid, p_min org_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from organization_members m
    where m.org_id = p_org and m.user_id = auth.uid() and m.role <= p_min
  )
$$;

alter table datasets enable row level security;
create policy datasets_read  on datasets for select using (has_org_role(org_id, 'viewer'));
create policy datasets_write on datasets for insert with check (has_org_role(org_id, 'researcher'));
create policy datasets_upd   on datasets for update using (has_org_role(org_id, 'researcher'))
                                                     with check (has_org_role(org_id, 'researcher'));
create policy datasets_del   on datasets for delete using (has_org_role(org_id, 'admin'));
```

Matrice des droits :

| Action | owner | admin | researcher | analyst | viewer |
| --- | :-: | :-: | :-: | :-: | :-: |
| Lire projets, versions, rapports | ✓ | ✓ | ✓ | ✓ | ✓ |
| Lancer profilage, analyses, exports | ✓ | ✓ | ✓ | ✓ | — |
| Importer, proposer / approuver des transformations | ✓ | ✓ | ✓ | — | — |
| Figer une version VALIDATED | ✓ | ✓ | ✓ | — | — |
| Supprimer dataset / projet, gérer membres | ✓ | ✓ | — | — | — |
| Facturation, suppression organisation, politique IA | ✓ | — | — | — | — |

Projets `restricted` : la politique ajoute
`and (not restricted or exists (select 1 from project_members …))`.

`audit_logs` : `insert` via fonction `security definer` uniquement ; aucune politique
`update` / `delete` ; trigger qui lève une exception sur `update`/`delete`.

## 5. Index et volumétrie

- Toutes les clés étrangères et `org_id` indexés ; index composite `(org_id, created_at desc)`
  sur les tables listées dans l'interface.
- Partitionnement : **`audit_logs` et `usage_events` uniquement**, par mois
  (`pg_partman`). Les autres tables restent petites (métadonnées).
- `jsonb` volumineux interdit : `profile` et `summary` limités à un résumé (< 256 Ko),
  le détail va en Parquet.

## 6. Stockage objet

```
org/{org_id}/projects/{project_id}/datasets/{dataset_id}/
  raw/{sha256}.{ext}                 fichier d'origine, immuable
  versions/{version_id}/part-*.parquet
  reports/{report_id}.parquet
  exports/{export_id}.{csv|xlsx|parquet|sav|dta}
```

Politique Storage : le premier segment `org/{org_id}` est vérifié par
`has_org_role((storage.foldername(name))[2]::uuid, …)`. Accès client via URL signées
courtes (≤ 15 min). Chiffrement au repos assuré par le fournisseur.
