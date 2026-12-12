# DataClira

Studio no-code de nettoyage et d'analyse des données de **malnutrition infantile** (enfants de 6 à 59 mois, standards OMS 2006 / CMAM). Stack : Next.js, TypeScript, Tailwind CSS, Zustand, PapaParse, Recharts.

## Démarrer

```bash
npm install
npm run dev
```

Ouvrez [http://localhost:3000](http://localhost:3000). Le projet démo (dépistage nutritionnel) est déjà chargé : **Ouvrir le studio**.

## Parcours

1. Importer un CSV/Excel ou utiliser le jeu d'exemple
2. Documenter le codebook : âge (mois), sexe, poids (kg), taille (cm), PB/MUAC (mm) et œdèmes sont reconnus, avec des plages plausibles pour les 6–59 mois
3. Z-scores OMS 2006 (HAZ, WAZ, WHZ…) et statut nutritionnel calculés automatiquement : MAS si PB < 115 mm, WHZ < −3 ou œdèmes ; MAM si PB 115–124 mm ou WHZ entre −3 et −2
4. Ajuster les règles de nettoyage (IQR, Z-score, doublons, consentement)
5. Explorer (complétude, histogrammes, tableaux croisés)
6. Télécharger les scripts R / Stata / Python / SPSS et le rapport d'audit

## Mode actuel (local-first)

Auth cloud et Supabase sont **en pause**. Tout tourne dans le navigateur : import, règles, EDA, scripts, rapport — avec sauvegarde Zustand (`dataclera-workbench`), **sans compte**.

Pour réactiver l’OTP plus tard : `NEXT_PUBLIC_AUTH_ENABLED=true` + clés dans `.env.example`.

L'offre SaaS (tarifs, abonnement, limites de plan) est aussi **en pause** : aucune limite de projets, tous les langages de script, pages `/pricing` et `/app/billing` masquées. Réactivation : `NEXT_PUBLIC_SAAS_ENABLED=true`.

## Import KoboToolbox / ODK Central

À la création d’un projet, « Source des données » propose **KoboToolbox** (jeton d’API) ou **ODK Central** (e-mail + mot de passe). Les serveurs Kobo / ODK refusant les appels directs du navigateur (CORS), la route `app/api/connectors/[provider]` sert de **relais sans stockage** : elle transmet la requête et renvoie les soumissions, sans rien enregistrer ni journaliser. Le nettoyage reste local.

- Seules les adresses publiques en HTTPS sont jointes (pas de `localhost` ni de réseau interne, redirections refusées).
- ODK Central installé sur le réseau local d’un projet : `DATACLIRA_CONNECTOR_ALLOW_PRIVATE=1`.
- Le jeton et le mot de passe ne sont jamais mémorisés ; seuls l’adresse du serveur (et l’e-mail ODK) le sont, dans le navigateur.

## Langue (français / anglais)

Le bouton **FR / EN** de l’en-tête change toute l’interface, l’aide « ? », les messages, les noms de règles générés et les rapports exportés (Word, PowerPoint, Excel, HTML / PDF, scripts). Le choix est gardé dans le navigateur ; par défaut, la langue du navigateur. Dans le code, chaque texte est écrit en paire au plus près de son usage : `tr("Nom du projet", "Project name")` (`lib/i18n`). Les noms de règles et le journal d’audit sont rédigés dans la langue active au moment où ils sont créés.

## Production (prévue)

- Schéma PostgreSQL + RLS : `supabase/schema.sql` puis `supabase/connexions.sql`
- ORM serveur : Prisma (`docs/PRISMA.md`) — `npm run prisma:studio`
- Auth (optionnelle) : email + OTP Supabase
- Variables : `.env.example`
- Architecture : `docs/ARCHITECTURE.md`
