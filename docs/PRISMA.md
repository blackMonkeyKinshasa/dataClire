# DataClira — Prisma + Supabase

Prisma gère les lectures/écritures serveur (API routes, sync Kobo/ODK).  
Les politiques RLS, triggers Auth et contraintes SQL avancées restent dans `supabase/*.sql`.

## 1. Récupérer les URLs Postgres

Dans le dashboard Supabase → **Project Settings → Database** :

| Variable | Où la prendre | Port |
| --- | --- | --- |
| `DATABASE_URL` | Connection string → **Transaction** (pooler) | `6543` |
| `DIRECT_URL` | Connection string → **Session** / Direct | `5432` |

Formats typiques (mot de passe URL-encodé si caractères spéciaux) :

```env
# Pooler — app Next.js / Prisma Client
DATABASE_URL="postgresql://postgres.VOTRE_REF:MOT_DE_PASSE@aws-0-REGION.pooler.supabase.com:6543/postgres?pgbouncer=true"

# Directe — migrations / db push / introspect
DIRECT_URL="postgresql://postgres.VOTRE_REF:MOT_DE_PASSE@aws-0-REGION.pooler.supabase.com:5432/postgres"
```

Ajoutez aussi (déjà prévus) :

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
```

Ne collez jamais ces secrets dans le chat.

## 2. Créer les tables une fois

**Recommandé** (RLS + trigger Auth inclus) :

1. SQL Editor → coller `supabase/schema.sql` → Run  
2. Puis `supabase/connexions.sql` → Run  
3. Puis `supabase/organisations.sql` → Run (organisations, rôles, collecte propre)  
4. Localement :

```bash
npx prisma generate
npx prisma db pull   # optionnel : resynchroniser le schema depuis la DB
npx prisma studio    # explorer / éditer les lignes
```

**Alternative** si la base est encore vide et que vous voulez pousser uniquement la structure Prisma :

```bash
npx prisma db push
```

Puis **recollez quand même** les politiques RLS et le trigger `handle_new_user` depuis les fichiers SQL (Prisma ne les crée pas).

## 3. Commandes npm

| Script | Rôle |
| --- | --- |
| `npm run prisma:generate` | Régénère le client TypeScript |
| `npm run prisma:studio` | UI pour voir / modifier les tables |
| `npm run prisma:push` | Applique le schema Prisma (structure) |
| `npm run prisma:pull` | Importe le schema depuis Supabase |
| `npm run prisma:validate` | Vérifie `prisma/schema.prisma` |

## 4. Usage dans le code (serveur uniquement)

```ts
import { prisma } from "@/lib/prisma";

const projects = await prisma.project.findMany({
  where: { userId },
  orderBy: { updatedAt: "desc" },
});
```

Ne jamais importer `@/lib/prisma` dans un Client Component : la clé DB resterait exposable.

## 5. Répartition des responsabilités

| Couche | Outil |
| --- | --- |
| Workbench + sauvegarde | Zustand (navigateur) — **actif** |
| Auth email + OTP | Supabase Auth — **en pause** (`NEXT_PUBLIC_AUTH_ENABLED`) |
| Tables métier | Prisma — prévu |
| RLS / triggers / check HTTPS | `supabase/*.sql` — prévu |

## 6. Organisations et rôles (prévu, pas encore activé)

`supabase/organisations.sql` crée les organisations, les membres, les supervisions,
les formulaires de collecte, les fiches et le rapport des données aberrantes, avec les
règles d'accès (RLS). Les mêmes règles sont dans `lib/auth/roles.ts` pour l'interface.

| Rôle | Fiches collectées | Données aberrantes | Modifier | Télécharger |
| --- | --- | --- | --- | --- |
| Investigateur | toutes | toutes | oui | tout |
| Contrôleur de terrain | toutes (lecture) | toutes | non | rapports d'anomalies seulement |
| Superviseur | aucune | celles de ses enquêteurs | non | rapports d'anomalies de ses enquêteurs |
| Enquêteur | aucune, même les siennes | aucune | saisie seulement | rien |

- Le créateur d'une organisation en devient investigateur.
- Une supervision relie un superviseur à un enquêteur de la même organisation (vérifié par trigger).
- L'enquêteur d'une anomalie est recopié depuis la fiche : impossible de l'attribuer à un autre.
- Un membre désactivé (`actif = false`) perd tout accès.
- Limite : la base ne distingue pas « voir » et « télécharger ». Le contrôleur lit les
  fiches ; c'est l'application qui ne lui propose pas d'export (`can(role, "data.download")`).
- L'enquêteur envoie ses fiches sans les relire : côté client, `insert` sans `.select()`.

Tester les règles sur un Postgres local jetable (PostgreSQL ≥ 15) :

```bash
bash supabase/tests/run.sh
```
