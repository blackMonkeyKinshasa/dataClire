# DataClira — architecture

## 1. Base de données relationnelle

Tables prévues (voir `supabase/schema.sql`) :

| Table | Rôle |
| --- | --- |
| `users` | Profil chercheur lié à `auth.users` (RGPD : `deleted_at`) |
| `subscriptions` | Plan, statut Stripe/Flutterwave, sièges, période |
| `invoices` | Factures / reçus téléchargeables |
| `projects` | Espaces de travail (une étude = un projet) |
| `datasets` | Fichier brut + payload nettoyé (Storage + JSONB) |
| `codebooks` | Dictionnaire de variables (JSONB typé) |
| `cleaning_rules` | Règles no-code du wrangler |
| `audit_logs` | Provenance immuable des actions |
| `export_history` | Historique CSV/MD/scripts |

Connexions terrain (`supabase/connexions.sql`) :

| Table | Rôle |
| --- | --- |
| `connexions` | Compte Kobo ou ODK (URL HTTPS, identifiants **chiffrés** en `bytea`, masque `****xxxx`) |
| `projets_connectes` | Formulaires choisis (uid Kobo, ou projet + `xmlFormId` ODK) + curseurs de synchro |
| `soumissions` | JSONB brut, upsert sur `source_uid` (`rootUuid` Kobo / `__id` ODK) |
| `journaux_sync` | Compteurs et erreurs **sans** secrets |
| `connexion_essais` | Rate limiting des tests de connexion |

Row Level Security : chaque chercheur ne lit/écrit que ses lignes. La colonne `identifiants_chiffres` est retirée du rôle `authenticated`. Les fichiers bruts vont dans **Supabase Storage** (`datasets.storage_path`).

**Phase actuelle** : auth cloud désactivée (`NEXT_PUBLIC_AUTH_ENABLED=false`). Sauvegarde locale Zustand, sans compte. Auth prévue : email + OTP (`signInWithOtp` / `verifyOtp` type `email`), modèle Magic Link `{{ .Token }}`. Identifiants Kobo/ODK à part (jeton ou email/mot de passe API, chiffrés).

Plafonds SaaS (inactifs tant que `NEXT_PUBLIC_SAAS_ENABLED` n’est pas `true` : seule la limite technique `HARD_ROW_CAP` s’applique) : plan Gratuit = 3 projets / 25 000 lignes / R uniquement ; Pro et Institution déverrouillent Stata, Python, SPSS et le volume. Import au-delà de la limite : option de troncature.

## 2. Architecture UI/UX

Identité reprise de la maquette `reference/omnidata_studio_universal_research_data_workbench.tsx` :

- Fond `slate-950`, cartes `slate-900`, bordures `slate-800`
- Accent cyan → indigo, statuts émeraude / ambre / rose
- Mode clair via `next-themes`
- Guidage : landing → onboarding fichier → onglets Workbench

Parcours no-code : **Importer → Dictionnaire → Règles → EDA → Scripts → Export**.

## 3. Logique applicative

Le moteur tourne **dans le navigateur** (fichiers moyens) :

1. `parse.ts` — PapaParse / SheetJS
2. `infer.ts` — types, rôles, sentinelles
3. `wrangle.ts` — pipeline déterministe (NA, plages, IQR, Z-score, doublons, consentement)
4. `stats.ts` — complétude, descriptives, histogrammes, tableaux croisés
5. `codegen.ts` — traduction des règles actives vers R / Stata / Python / SPSS
6. `report.ts` — rapport d'audit Markdown

Zustand persiste projets et session en local (source de vérité actuelle). Le format persisté est versionné (`lib/store/migrations.ts`) : tout changement de forme des types sauvegardés incrémente `PERSIST_VERSION` et ajoute une étape de migration testée — sinon Zustand ignore l'ancien état et les projets sont perdus. Prisma + Postgres / Auth OTP restent préparés mais hors chemin critique tant que `NEXT_PUBLIC_AUTH_ENABLED` n’est pas `true`. Guide : `docs/PRISMA.md`. Branchement futur : sync store ↔ Prisma + webhooks Stripe.
