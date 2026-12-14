# DataClira — déploiement

## 1. Cible

```mermaid
flowchart LR
  GH[GitHub<br/>PR → dev → main] --> CI[GitHub Actions]
  CI --> V[Vercel<br/>apps/web]
  CI --> R[Registre d'images<br/>services/core]
  R --> H[Hébergeur conteneurs<br/>api + worker]
  CI --> SB[Supabase<br/>migrations]
  H --> SB
  H --> SEN[Sentry · OTel]
  V --> SEN
```

| Composant | Hébergement | Notes |
| --- | --- | --- |
| `apps/web` | Vercel | Aucun calcul lourd ; clé secrète Supabase en production seulement, pour `/api/health` |
| `services/core` (`api`, `worker`) | Conteneurs (Fly.io, Render, Cloud Run ou VM Docker) | Choix à trancher ; critères : région proche des utilisateurs, mémoire ≥ 16 Go par worker, mise à l'échelle des workers |
| Base, Auth, Storage, Queues | Supabase (un projet par environnement) | Région à choisir selon la résidence des données |
| Observabilité | Sentry + OpenTelemetry (traces API → job → worker) | `org_id` en attribut, jamais de données |

## 2. Environnements

| | Development | Staging | Production |
| --- | --- | --- | --- |
| Branche | locale / branches de fonctionnalité | `dev` | `main` |
| Supabase | `supabase start` (local, Docker) | projet staging | projet production |
| Données | fixtures synthétiques | jeux anonymisés | réelles |
| Déploiement | — | automatique à la fusion dans `dev` | manuel (tag), après validation staging |
| Migrations | `supabase db reset` | `supabase db push` en CI | `supabase db push` après approbation CTO |

Règles :

- Aucune modification directe de `main` ; toute évolution passe par une branche dédiée et
  une Pull Request vers `dev`.
- Migration destructive (suppression/renommage de colonne ou table) : PR dédiée,
  approbation explicite du CTO, sauvegarde vérifiée avant application.

## 3. Développement local

```bash
npm install
npm run dev                       # apps/web seul, mode local-first (comme aujourd'hui)

# Cible (P1+) :
supabase start                    # Postgres, Auth, Storage, Queues locaux
docker compose up core-api core-worker
```

`docker-compose.yml` (cible) : `core-api`, `core-worker` (même image, commande
différente), variables lues depuis `.env.local` non versionné.

## 4. CI (GitHub Actions)

| Job | Déclencheur | Bloquant |
| --- | --- | --- |
| `web` : lint, typecheck, `npm test`, build | toute PR | oui |
| `conformance` : fixtures DSL sur moteur TS et Polars | toute PR touchant `packages/pipeline-spec`, `lib/engine`, `services/core/dataclira/engine` | oui |
| `core` : ruff, mypy, pytest, import-linter | toute PR touchant `services/core` | oui |
| `db` : `supabase db reset` + pgTAP | toute PR touchant `supabase/` | oui |
| `security` : `npm audit`, `pip-audit`, recherche de secrets (gitleaks) | toute PR | oui (sévérité haute) |
| `wasm` : `cargo test` | PR touchant `engine-rs/` | oui |
| `deploy-staging` | fusion dans `dev` | — |
| `deploy-prod` | tag `v*` sur `main` + approbation manuelle | — |

## 5. Exploitation

- **Sauvegardes** : PITR Supabase en production ; Storage versionné ; test de
  restauration trimestriel documenté.
- **Alertes** : taux d'échec des jobs > 5 % sur 15 min, file en attente > 15 min,
  erreurs 5xx API, worker sans heartbeat, consommation de quota > 80 %.
- **Journaux** : JSON structurés (`trace_id`, `org_id`, `job_id`), sans données ni secrets.
- **Limites par organisation** : lignes, stockage, secondes de calcul, tokens IA
  (`usage_events`), vérifiées à la mise en file.
