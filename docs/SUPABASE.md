# DataClira — base Supabase

Source unique du schéma : les migrations SQL de `supabase/migrations/`
([ADR 0006](adr/0006-migrations-supabase-source-unique.md)). Pas d'ORM : le web utilise
`supabase-js` (types générés), les futurs services Python lisent la base en SQL.

## 1. Base locale

Prérequis : Docker Desktop démarré, Supabase CLI (`supabase --version`).

```bash
npm run db:start   # Postgres, Auth, Storage locaux — applique les migrations
npm run db:test    # tests pgTAP de supabase/tests/database/
npm run db:reset   # repart de zéro : rejoue toutes les migrations
npm run db:types   # régénère lib/supabase/database.types.ts
```

`supabase start` affiche l'URL de l'API et les clés **locales** (sans valeur en
dehors de votre machine) à mettre dans `.env.local` pour tester l'authentification :

```env
NEXT_PUBLIC_AUTH_ENABLED=true
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<clé « Publishable » affichée par supabase start>
```

Les e-mails (codes OTP) ne partent pas réellement : ils sont visibles dans la boîte de test locale
(URL affichée par `supabase start`, ligne « Inbucket » ou « Mailpit »).

## 2. Écrire une migration

```bash
supabase migration new nom_court    # crée supabase/migrations/<horodatage>_nom_court.sql
```

Règles :

- **une migration appliquée n'est jamais modifiée** : on en écrit une nouvelle ;
- toute table métier porte `org_id`, active la RLS et passe par `has_org_role()` /
  `can_read_project()` ([DATABASE.md §4](DATABASE.md#4-rls)) ;
- toute nouvelle table ou politique arrive avec ses tests pgTAP ;
- migration destructive (suppression, renommage) : PR dédiée et accord du CTO.

## 3. Déployer

| Environnement | Commande | Quand |
| --- | --- | --- |
| Staging | `supabase link --project-ref <staging>` puis `supabase db push` | après fusion dans `dev` |
| Production | idem avec le projet de production | après validation en staging et accord du CTO |

La première migration (`…_drop_legacy_schema.sql`) supprime les tables de l'ancien
schéma mono-utilisateur **uniquement si elles sont vides** ; sinon elle échoue sans rien
modifier.

Côté projet Supabase hébergé, régler une fois dans le tableau de bord :
Authentication → Email → modèle « Magic Link » avec `{{ .Token }}` (copie de
`supabase/templates/magic_link.html`), Site URL et Redirect URLs de l'application.

## 4. Ce que contient le socle (P1)

| Objet | Rôle |
| --- | --- |
| `profiles` | Profil lié à `auth.users` ; créé à l'inscription |
| `organizations` (`personal` / `team`) | Espace personnel créé à l'inscription ; équipes créées par `create_team_organization()` |
| `organization_members` | Rôles `owner` > `admin` > `researcher` > `analyst` > `viewer` |
| `organization_invitations` | Invitation par e-mail, acceptée par l'invité connecté avec cette adresse |
| `research_projects`, `project_members` | Projets ; accès nominatif aux projets restreints |
| `audit_logs` | Journal en ajout seul |
| bucket `datasets` | Fichiers sous `org/{org_id}/projects/{project_id}/…` |

Fonctions appelables depuis l'application (`supabase.rpc(...)`) :
`create_team_organization`, `invite_member`, `revoke_invitation`, `accept_invitation`,
`change_member_role`, `remove_member`, `set_ai_policy`, `log_audit`.
