# 0011 — Supervision : équipe DataClira et propriétaires de compte

- **Statut** : Proposé — *Validation CTO requise* (schéma de base)
- **Date** : 2026-12-15
- **Décideurs** : CTO
- **Remplace / Remplacé par** : — (s'appuie sur 0002, 0007, 0010)

## Contexte

Le schéma du 14/12 n'avait que le journal d'audit par organisation. Il manquait :

1. pour l'**équipe DataClira** (administration système) : savoir si le service va bien
   (base, stockage, workers, collecte), voir les erreurs, les tâches bloquées, la
   croissance, les organisations qui consomment ou qui ont des problèmes ;
2. pour les **propriétaires de compte** (owner / admin d'une organisation) : leur
   consommation face aux limites de l'offre, l'activité de l'équipe, l'avancement de la
   collecte terrain, les tâches en échec, des alertes.

Contrainte forte : DataClira traite des données de santé et d'enquêtes nominatives.
L'équipe DataClira ne doit pas pouvoir lire les données de recherche de ses clients.

## Décision

### 1. Équipe DataClira : agrégats seulement

- Table `platform_admins` (rôles `superadmin` < `support` < `observer`), **hors** des
  organisations. Le premier superadmin est ajouté en SQL (service_role) ; les suivants
  par `platform_set_admin()`, journalisé dans `platform_audit_logs` (ajout seul).
- **Double authentification exigée** : chaque fonction vérifie le jeton `aal2`.
- Fonctions de supervision : `platform_overview()`, `platform_org_stats()`,
  `platform_job_stats()`, `platform_error_summary()`, `platform_timeseries()`.
  Elles renvoient des **comptes, tailles, durées et métadonnées**. Aucune politique RLS
  ne donne aux admins de la plateforme l'accès aux fiches, datasets, versions, projets ou
  messages IA : un superadmin voit qu'une organisation a 1 200 fiches, pas leur contenu.
- Incidents (`platform_incidents`) : gérés par `support` et plus ; un message public
  s'affiche aux utilisateurs (`active_incidents()`), les notes internes restent privées.

### 2. Propriétaires : tableau de bord de leur organisation

Réservé à `owner` et `admin` (`assert_org_admin`) : `org_overview()`, `org_activity()`,
`org_member_activity()`, `org_field_monitoring()`, `org_recent_errors()`, `org_alerts()`.
Les limites viennent de `plan_limits` (offre) ou des `quota_*` propres à l'organisation.
Alertes calculées à la lecture : quotas à 80 % et 100 %, tâches en échec, lien public
presque plein, enquêteur silencieux depuis 3 jours, fiches non importées depuis 7 jours,
invitations qui expirent, incident en cours.

### 3. Sources des données techniques

| Donnée | Écrite par |
| --- | --- |
| `app_events` (erreurs, avertissements) | serveur et workers (service_role) ; navigateur via `report_client_event()` : `warn` / `error` seulement, 30 par heure et par utilisateur, organisation acceptée seulement si l'utilisateur en est membre |
| `health_checks` | Edge Function planifiée (pg_cron, toutes les minutes) qui teste base, stockage, auth, file de tâches |
| `processing_jobs`, `usage_events` | workers (existant) |
| `submissions`, `field_*` | collecte (ADR 0010) |

**Règle des émetteurs** : jamais de donnée personnelle ni de contenu de recherche dans
`message` ou `context` (code d'erreur, identifiants techniques, durées seulement).

Rétention : `purge_monitoring()` (tâche planifiée) supprime les événements après 90 jours,
les contrôles de santé après 30 jours, les essais de code d'accès après 30 jours.

### 4. Hors base

Les journaux de Vercel et de Supabase (Logs Explorer, advisors) restent la source pour
l'infrastructure ; une sonde externe (uptime) surveille la page publique et l'API. Un
outil de suivi d'erreurs (Sentry ou équivalent) pourra s'ajouter sans changer ce schéma.

## Alternatives écartées

- **Superadmin qui contourne la RLS** (service_role dans l'interface d'administration) :
  une seule session compromise exposerait toutes les données de santé de tous les clients.
- **Accès support temporaire aux données d'un client** : utile, mais à décider à part
  (consentement explicite du propriétaire, durée limitée, journalisé) ; pas dans ce lot.
- **Vues matérialisées rafraîchies** : prématuré au volume actuel ; les fonctions lisent
  des index existants. À revoir si `platform_org_stats` devient lent.

## Conséquences

- Migration `supabase/migrations/20261215090000_monitoring.sql`, tests
  `05_monitoring.test.sql` (43 tests : cloisonnement entre organisations, aal2,
  rôles de l'équipe, aucune lecture des données de recherche par un superadmin).
- À faire : écrans `/admin` (équipe DataClira) et `/app/organisation/supervision`
  (propriétaires), Edge Function de contrôle de santé, planification de la purge.
- Suspension d'une organisation (impayé, abus) : non traitée ici, elle toucherait
  `has_org_role()` et toutes les politiques.
