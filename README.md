# DataClira

SaaS no-code d'analyse et de traitement de données pour chercheurs. Stack : Next.js, TypeScript, Tailwind CSS, Zustand, PapaParse, Recharts.

## Démarrer

```bash
npm install
npm run dev
```

Ouvrez [http://localhost:3000](http://localhost:3000). Le projet démo Kobo est déjà chargé : **Ouvrir le studio**.

## Parcours

1. Importer un CSV/Excel ou utiliser le jeu d'exemple
2. Documenter le codebook (types, sentinelles, plages)
3. Activer des règles de nettoyage (IQR, Z-score, doublons, consentement)
4. Explorer (complétude, histogrammes, tableaux croisés)
5. Télécharger les scripts R / Stata / Python / SPSS et le rapport d'audit

## Mode actuel (local-first)

Auth cloud et Supabase sont **en pause**. Tout tourne dans le navigateur : import, règles, EDA, scripts, rapport — avec sauvegarde Zustand (`dataclera-workbench`), **sans compte**.

Pour réactiver l’OTP plus tard : `NEXT_PUBLIC_AUTH_ENABLED=true` + clés dans `.env.example`.

## Architecture cible (en cours de validation)

DataClira évolue vers une plateforme SaaS multi-tenant capable de traiter des dizaines de
millions de lignes, tout en conservant le mode local-first pour les données sensibles.

| Document | Contenu |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Existant, cible, composants, monorepo |
| [docs/DATA_PROCESSING.md](docs/DATA_PROCESSING.md) | RAW / WORKING / VALIDATED, pipeline Polars, langage d'opérations |
| [docs/DATABASE.md](docs/DATABASE.md) | Schéma multi-tenant, RLS, stockage objet |
| [docs/AI_ARCHITECTURE.md](docs/AI_ARCHITECTURE.md) | Assistant IA : propose, l'humain approuve, le moteur exécute |
| [docs/SECURITY.md](docs/SECURITY.md) | Isolation, secrets, données sensibles, audit |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Environnements, CI/CD, exploitation |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Phases, tickets, critères d'acceptation, décisions ouvertes |
| [docs/adr/](docs/adr/README.md) | Décisions d'architecture (ADR) |

## Production (prévue)

- Schéma PostgreSQL + RLS : migrations `supabase/migrations/` (appliquées par `supabase db push`)
- Base locale : `npm run db:start` puis `npm run db:test` (Docker requis) — guide `docs/SUPABASE.md`
- Auth (optionnelle) : email + OTP Supabase
- Variables : `.env.example`
- Architecture : `docs/ARCHITECTURE.md`
