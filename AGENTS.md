<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Instructions du projet

## Stack & commandes

- Framework : Next.js 16 / React 19 / Tailwind CSS v4
- `npm run dev` · `npm run build` · `npm run lint`
- Produit : DataClira
- Phase actuelle : local-first sans compte (`NEXT_PUBLIC_AUTH_ENABLED=false`), offre SaaS en pause (`NEXT_PUBLIC_SAAS_ENABLED=false`)
- Domaine : toutes les recherches scientifiques (enquêtes, essais cliniques, laboratoire, nutrition…) ; la malnutrition infantile (6–59 mois, OMS 2006 / CMAM) est un type de recherche parmi d'autres, avec ses moteurs dédiés
- Base cloud : Supabase (Postgres + RLS), migrations dans `supabase/migrations/` (`docs/SUPABASE.md`, schéma : `docs/DATABASE.md`). Pas d'ORM.
- Règles détaillées : `.cursor/rules/omnidata-product.mdc` (toujours) et `.cursor/rules/ui-ux-anti-ia.mdc` (fichiers UI)

Le bloc Next.js ci-dessus est réécrit par `next dev` — ne pas le supprimer. Ajouter le reste **en dessous**.

## Façon de travailler

- Répondre en français. Le dépôt GitHub est **public** : aucun secret dans un fichier versionné (`.env*`, `.mcp.json`, `supabase/.temp/` sont ignorés).
- Pour l'instant : commits poussés **directement sur `main`**, après tests (unitaires, types, lint, Playwright des écrans touchés). Les pull requests (une branche par lot, fusion en squash) reprendront plus tard.
- Code d'interface : skill `modern-web-guidance` d'abord. Supabase / Postgres : skills `supabase` et `supabase-postgres-best-practices` (toutes dans `.claude/skills/`).
- État du projet, travail en cours et prochain chantier : `docs/REPRISE-CLOUD.md`.
