# 0002 — RLS PostgreSQL comme source unique d'autorisation

- **Statut** : Proposé
- **Date** : 2026-12-03

## Contexte

Deux backends vont toucher la base : Next.js (Supabase JS) et FastAPI. Si chacun implémente
ses propres contrôles d'accès, ils divergeront et une fuite entre organisations deviendra
probable. Le dépôt utilise déjà la RLS (`supabase/schema.sql`), mais en mode mono-utilisateur
(`user_id = auth.uid()`).

## Décision

- Les politiques RLS sont **la** définition des droits (lecture, écriture, rôle minimal).
  Une seule fonction `has_org_role(org_id, rôle_min)` est utilisée par toutes les politiques.
- **Next.js** fait le CRUD métier (projets, membres, règles, métadonnées) avec la clé
  `anon` + jeton utilisateur. Il n'utilise jamais la clé `service_role`.
- **FastAPI** vérifie le JWT Supabase puis exécute ses requêtes dans une transaction
  où il positionne `request.jwt.claims` et `role = authenticated` : la RLS s'applique.
- **Workers** : seule couche autorisée à utiliser `service_role`. Chaque tâche porte un
  `org_id` et un `requested_by` vérifiés au moment de la mise en file (par l'API, sous RLS) ;
  toute requête worker filtre explicitement sur `org_id`.

## Alternatives écartées

- **Autorisation dans FastAPI uniquement** (base en `service_role`) : la sécurité repose sur
  chaque développeur qui n'oublie jamais un `where org_id = …`.
- **CRUD complet dans FastAPI** : duplique ce que Supabase fournit déjà, double le travail
  côté interface.

## Conséquences

- Tests pgTAP obligatoires en CI (voir `docs/SECURITY.md`).
- Les politiques doivent rester simples et indexées (`org_id` dénormalisé sur chaque table).
