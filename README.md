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

## Production (prévue)

- Schéma PostgreSQL + RLS : `supabase/schema.sql` puis `supabase/connexions.sql`
- ORM serveur : Prisma (`docs/PRISMA.md`) — `npm run prisma:studio`
- Auth (optionnelle) : email + OTP Supabase
- Variables : `.env.example`
- Architecture : `docs/ARCHITECTURE.md`
