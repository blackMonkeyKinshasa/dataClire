# 0012 — Comptes sans mot de passe et choix « cloud ou local »

- **Statut** : Proposé — *Validation CTO requise* (schéma de base)
- **Date** : 2026-12-15
- **Décideurs** : CTO
- **Remplace / Remplacé par** : — (s'appuie sur 0002, 0010, 0011)

## Contexte

DataClira est local-first : sans compte, tout reste dans le navigateur. Avec l'arrivée de
Supabase, il faut décider comment on se connecte et où vivent les projets. Demande produit :

- connexion **sans mot de passe** (code reçu par e-mail) ou **Google**, pour tous sauf les
  agents de terrain ;
- **numéro de téléphone recueilli, mais facultatif** ;
- les organisations travaillent en général dans le cloud, mais **chacun doit pouvoir
  choisir** cloud ou local seulement, surtout pour un compte personnel.

## Décision

### 1. Connexion

- **Code à 6 chiffres par e-mail** (OTP Supabase, modèle `supabase/templates/confirmation.html`).
  Aucun mot de passe n'existe.
- **Google** (OAuth, retour sur `/auth/callback`), affiché dès que le fournisseur est
  activé dans Supabase : le bouton lit `/auth/v1/settings` (public), sans variable à
  régler (15/12/2026 ; remplace `NEXT_PUBLIC_AUTH_GOOGLE_ENABLED`). En local :
  `[auth.external.google]`, identifiants seulement par variables d'environnement.
- **Agents de terrain** : ni e-mail ni Google. Ils gardent le **code d'accès** de l'ADR 0010
  (session anonyme). La page de connexion renvoie vers `/collect`.
- **Double authentification TOTP** activée côté Supabase ; exigée seulement pour la console
  `/admin` (ADR 0011), facultative ailleurs.

### 2. Téléphone facultatif

- `profiles.phone` : format international E.164 (`+243812345678`), contrôlé par la base.
- À l'inscription, la valeur saisie est normalisée (espaces, points, tirets, parenthèses
  retirés) et **ignorée si elle est invalide** : l'inscription n'échoue jamais à cause du
  téléphone. Modifiable ou effaçable depuis la page Compte.

### 3. Cloud ou local, projet par projet

- `organizations.default_storage` (`local` / `cloud`) : **cloud par défaut pour une équipe,
  local pour l'espace personnel**. Modifiable par un admin de l'espace (page Supervision).
- `profiles.storage_preference` : préférence de la personne (`null` = suivre l'espace).
- À la création d'un projet, un choix « Seulement sur cet appareil / Dans le cloud de
  l'organisation » est proposé, pré-rempli par la préférence puis l'espace. Sans compte,
  le choix n'apparaît pas : le projet reste local.
- **Cloud** = la version **RAW** part : CSV dans le stockage
  (`org/{org}/projects/{p}/datasets/{d}/raw/{sha256}.csv`) + `research_projects`,
  `datasets`, `dataset_versions` (stage `raw`, empreinte, nombre de lignes, schéma).
  Tout passe par supabase-js avec le jeton de la personne : RLS s'applique (rôle
  `researcher` minimum). Le travail de nettoyage reste local pour l'instant ; la
  synchronisation des transformations (ADR 0005) viendra ensuite.
- Un projet local peut être **envoyé plus tard** (bouton « Cloud » de la liste) ; un projet
  cloud absent de l'appareil apparaît dans « Dans le cloud, pas encore sur cet appareil »
  et s'ouvre localement depuis sa version RAW.
- Supprimer un projet cloud de l'appareil ne touche pas la copie du cloud.

### 4. Santé et purge planifiées

- `/api/health` (Bearer `CRON_SECRET`) sonde Auth, l'API et le stockage, écrit
  `health_checks`, et appelle `record_db_health()` (base, tâches, collecte).
  À appeler toutes les 5 minutes : GitHub Actions (`.github/workflows/health.yml`) tant que
  Vercel est sur l'offre Hobby ; Vercel Cron possible avec l'offre Pro.
- Si `pg_cron` est disponible (Supabase), la migration planifie aussi
  `record_db_health()` toutes les 5 minutes et `purge_monitoring()` chaque nuit (3 h 17).

## Conséquences

- La migration `20261215100000_accounts_storage_choice.sql` remplace `handle_new_user`.
- Un fichier RAW envoyé dans le cloud est immuable ; le renvoyer crée un nouveau projet
  cloud (pas de fusion automatique).
- Google ne peut pas être testé sur la pile locale sans identifiants OAuth réels.
