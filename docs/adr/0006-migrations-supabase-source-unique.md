# 0006 — Migrations Supabase comme source unique du schéma

- **Statut** : Accepté — option **(b)** : Prisma retiré
- **Date** : 2026-12-03
- **Décideurs** : CTO

## Contexte

Le schéma existe aujourd'hui en deux exemplaires maintenus à la main :
`supabase/schema.sql` + `supabase/connexions.sql` (avec RLS, triggers) et
`prisma/schema.prisma` (« miroir »). Prisma ne gère ni RLS ni triggers ni `auth.users`.
Un troisième client arrivera avec Python. Trois définitions = dérive garantie.

## Décision

- Le schéma est défini **uniquement** par des migrations SQL versionnées dans
  `supabase/migrations/` (Supabase CLI : `supabase migration new`, `supabase db reset`
  en local, `supabase db push` en CI vers staging puis production).
- Les types TypeScript sont générés (`supabase gen types typescript`).
- Python lit la base avec SQLAlchemy Core / psycopg, **sans** migrations propres.
- Pour Prisma, deux options à trancher par le CTO :
  - **(a)** Prisma conservé comme client typé, `schema.prisma` régénéré par
    `prisma db pull` en CI (jamais édité à la main, jamais `db push`) ;
  - **(b)** Prisma retiré au profit de `supabase-js` typé (moins de dépendances,
    passe naturellement par la RLS). **Retenu** (supprime aussi les 4 vulnérabilités
    « hautes » remontées par l'audit npm via Prisma).

## Conséquences

- `npm run prisma:push` disparaît des scripts (risque d'écraser la RLS).
- Base de production vierge (ADR 0007) : pas de migration « baseline ». Les fichiers
  `supabase/schema.sql` / `connexions.sql` sont retirés ; une migration de nettoyage
  supprime leurs objets **seulement si leurs tables sont vides** (sinon elle échoue).
