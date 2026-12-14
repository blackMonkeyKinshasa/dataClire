# DataClira — architecture

> Plateforme de traitement, nettoyage, validation et analyse de données scientifiques.
> Ce document décrit **l'existant** (§1) puis **la cible** (§2–§6). Les décisions
> structurantes sont dans [`docs/adr/`](adr/README.md) ; tant qu'un ADR est « Proposé »,
> la cible correspondante n'est pas encore engagée.

Documents liés : [DATABASE](DATABASE.md) · [DATA_PROCESSING](DATA_PROCESSING.md) ·
[AI_ARCHITECTURE](AI_ARCHITECTURE.md) · [SECURITY](SECURITY.md) ·
[DEPLOYMENT](DEPLOYMENT.md) · [ROADMAP](ROADMAP.md) · [SUPABASE](SUPABASE.md)

---

## 1. Existant (décembre 2026)

Application Next.js 16 / React 19, **entièrement local-first** : aucune donnée ne quitte le
navigateur, aucun compte requis (`NEXT_PUBLIC_AUTH_ENABLED=false`).

| Couche | Fichiers | Rôle |
| --- | --- | --- |
| Interface | `app/`, `components/workbench/` | Import → Dictionnaire → Règles → EDA → Scripts → Rapport → Export |
| État | `lib/store/app-store.ts` | Zustand persisté ; source de vérité actuelle |
| Persistance | `lib/store/idb-storage.ts` | IndexedDB : métadonnées + tables colonnaires binaires |
| Stockage mémoire | `lib/engine/table.ts`, `result.ts` | Colonnes typées (`Uint8Array` tags, `Float64Array`, dictionnaire de chaînes) |
| Import | `lib/engine/parse.ts`, `infer.ts` | PapaParse / SheetJS ; inférence types, rôles, sentinelles. Plafonds : 300 Mo, 2 M lignes, 2 000 colonnes |
| Pipeline | `lib/engine/wrangle.ts`, `panel.ts`, `impute.ts`, `who-zscore.ts` | 19 types de règles, 8 variables dérivées, corrections, imputations à valider |
| Moteurs métier | `lib/engine/engines.ts` | 13 préréglages (OMS, nutrition, constantes, dates cliniques, LOD…) |
| Calcul | `lib/engine/client.ts`, `workers/` | Web Workers ; pipeline « dernière demande gagnante » |
| Noyaux | `engine-rs/` → `public/engine/dataclira_core.wasm` | Rust/WASM : quantiles type 7, outliers |
| Reproductibilité | `lib/engine/codegen.ts` | Scripts R / Stata / Python / SPSS des règles actives |
| Rapports | `lib/engine/report*.ts` | Rapport d'audit Markdown, export HTML / Office |
| Cloud (en construction, P1) | `supabase/migrations/`, `lib/supabase/` | Socle multi-tenant : organisations, rôles, projets, invitations, audit, stockage |

**Limites constatées**

1. Le pipeline matérialise des objets ligne (`tableToRows` → `DataRow[]`) : le gain
   colonnaire est perdu pendant le calcul ; plafond structurel ~1–2 M lignes.
2. Schéma cloud mono-utilisateur, données en JSONB (`datasets.raw_payload`), pas de versions.
3. Schéma dupliqué SQL / Prisma maintenu à la main.
4. `audit_logs.details` en texte libre : non rejouable.
5. Nommage `dataclera` / `dataclira` (corrigé en P0, sauf identifiants de stockage local
   figés dans `lib/brand.ts`) ; tables FR et EN mélangées ;
   `invoices.currency` par défaut `eur` alors que la tarification est en USD.
6. Pas de CI.

## 2. Principes de la cible

1. **Deux modes, un langage** : local (navigateur) et cloud (serveur) exécutent le même
   DSL d'opérations versionné ([ADR 0003](adr/0003-local-first-conserve.md),
   [0004](adr/0004-dsl-operations-et-conformite.md)).
2. **Données hors PostgreSQL** : Parquet dans le stockage objet ; la base ne garde que des
   métadonnées ([ADR 0007](adr/0007-modele-multi-tenant-et-versions.md)).
3. **RAW immuable, versions par opérations**, retour arrière sans suppression.
4. **RLS = autorisation** ([ADR 0002](adr/0002-rls-source-unique-autorisation.md)).
5. **Monolithe modulaire** côté Python ([ADR 0001](adr/0001-monolithe-python-modulaire.md)).
6. **Rien de lourd dans Vercel** : Next.js met en file, les workers calculent.
7. **L'IA propose, l'humain approuve, le moteur exécute**
   ([ADR 0008](adr/0008-ia-proposition-uniquement.md)).

## 3. Vue d'ensemble

```mermaid
flowchart LR
  subgraph Navigateur
    W[apps/web<br/>Next.js 16 · Vercel]
    L[Moteur local<br/>TS · Web Workers · WASM]
  end
  subgraph Supabase
    A[Auth OTP]
    PG[(PostgreSQL<br/>RLS)]
    Q[[pgmq]]
    S[(Storage<br/>RAW + Parquet)]
    RT[Realtime]
  end
  subgraph Core["services/core · une image Docker"]
    API[FastAPI · data plane]
    WK[Workers<br/>Polars · DuckDB · PyArrow]
    AI[Module IA]
  end
  LLM[(Fournisseur LLM<br/>via adaptateur)]
  KO[(Kobo / ODK)]

  W --> L
  W -- jeton utilisateur --> A
  W -- CRUD sous RLS --> PG
  W -- upload signé --> S
  W -- JWT --> API
  API -- RLS --> PG
  API -- enqueue --> Q
  Q --> WK
  WK <--> S
  WK -- service_role + org_id --> PG
  WK --> KO
  API --> AI
  AI -- profils + échantillons masqués --> LLM
  PG -- statut des jobs --> RT --> W
```

## 4. Responsabilités par composant

| Composant | Fait | Ne fait pas |
| --- | --- | --- |
| `apps/web` | Interface, CRUD métier sous RLS, upload direct vers Storage (URL signée), aperçu local, suivi des jobs (Realtime) | Calcul lourd, `service_role`, appels LLM |
| `services/core` — `api` | Vérifie le JWT, crée les jobs, sert profils/diffs/aperçus paginés, sessions IA | CRUD que la RLS couvre déjà |
| `services/core` — `worker` | Ingestion, profilage, exécution DSL, contrôle qualité, exports, synchro Kobo/ODK | Décisions d'autorisation (vérifiées à la mise en file) |
| `services/core` — `ai` | Agents, outils lecture seule, propositions DSL | Écriture de données |
| PostgreSQL | Métadonnées, droits, historique, file de tâches | Données tabulaires |
| Storage | RAW, Parquet de versions, exports | — |

## 5. Organisation du monorepo cible

```
dataclira/
  apps/
    web/                     Next.js (code actuel déplacé tel quel)
  services/
    core/                    pyproject (uv) — package `dataclira`
      dataclira/
        api/                 FastAPI : routes, auth JWT, schémas
        engine/              DSL → Polars ; profilage DuckDB ; qualité
        jobs/                file, handlers, idempotence
        ai/                  agents, outils, adaptateurs LLM
        storage/             chemins, URLs signées, Parquet
        db/                  accès SQLAlchemy Core (sans migrations)
      tests/
  packages/
    pipeline-spec/           JSON Schema du DSL + fixtures de conformité
    shared-types/            types TS générés (DSL + base)
    api-client/              client TS généré depuis OpenAPI
  engine-rs/                 noyaux Rust/WASM (inchangé)
  supabase/
    migrations/              SEULE source du schéma
    tests/                   pgTAP (RLS)
  infrastructure/
    docker/                  Dockerfile core, compose local
    monitoring/
  docs/
    adr/  architecture/  api/  scientific-methodology/
  docker-compose.yml
```

Écart volontaire avec la structure initiale proposée : `api`, `processing-engine`,
`ai-orchestrator` et `background-workers` sont des **modules** d'un même service
(ADR 0001) ; `design-system` reste dans `apps/web/components/ui` tant qu'une seule
application l'utilise.

## 6. Flux principal (cloud)

```mermaid
sequenceDiagram
  participant U as Chercheur
  participant W as apps/web
  participant S as Storage
  participant API as core/api
  participant Q as pgmq
  participant K as core/worker
  participant PG as PostgreSQL
  U->>W: dépose un fichier
  W->>API: POST /datasets/{id}/uploads
  API->>PG: dataset (RLS) + URL signée
  W->>S: PUT fichier brut
  W->>API: POST /datasets/{id}/ingest
  API->>PG: processing_jobs + message (même transaction)
  Q->>K: ingest
  K->>S: RAW → Parquet (+ _row_id)
  K->>PG: dataset_versions(raw) + job.succeeded
  K->>Q: profile
  PG-->>W: Realtime : statut
  U->>W: règles / propositions IA
  W->>API: POST /versions/{v}/plan (dry-run)
  API-->>W: lignes touchées, diff
  U->>W: approuve
  W->>API: POST /versions/{v}/apply
  Q->>K: execute → version N+1 + QC
```

## Notes sur l'existant (reprises de `main`)

- Plafonds SaaS inactifs tant que `NEXT_PUBLIC_SAAS_ENABLED` n'est pas `true` : seule la
  limite technique `HARD_ROW_CAP` s'applique. Plan Gratuit = 3 projets / 25 000 lignes /
  R uniquement ; Pro et Institution déverrouillent Stata, Python, SPSS et le volume.
- Zustand persiste projets et session en local. Le format persisté est versionné
  (`lib/store/migrations.ts`) : tout changement de forme des types sauvegardés incrémente
  `PERSIST_VERSION` et ajoute une étape de migration testée.
- Comptes, choix cloud / local par projet et supervision : ADR 0011 et 0012,
  schéma dans `docs/DATABASE.md`.
