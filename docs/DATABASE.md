# Moko — schéma complet de la base de données

> État au 15/12/2026. Source unique du schéma : `supabase/migrations/` (ADR 0006).
> Tests : `supabase/tests/database/*.test.sql` (pgTAP). Sans Docker :
> `bash scripts/pgtap-local/run.sh` (PostgreSQL ≥ 15 et pgTAP installés) ; la référence
> reste la CI : `supabase start && supabase test db`.
>
> Les fichiers `supabase/schema.sql`, `connexions.sql`, `organisations.sql` et `collect.sql`
> décrivent l'**ancien modèle** (mono-utilisateur, en français) : ils ne sont plus appliqués
> et disparaîtront au rebase de `feat/p1-multi-tenant`.

## 1. Règles

- PostgreSQL (Supabase, version 17). Autorisation **uniquement par RLS** (ADR 0002), via
  `has_org_role()`, `can_read_project()` et les fonctions qui en dérivent.
- **Aucune donnée tabulaire** en base (ADR 0007) : fichiers bruts et Parquet dans le bucket
  `datasets`. Exception assumée : `submissions`, boîte de réception des fiches de collecte
  (ADR 0010 §7).
- `org_id` sur toutes les tables métier ; il est **recopié par trigger** ou vérifié par
  clé étrangère composite `(org_id, …)`, jamais cru tel qu'envoyé par le client.
- Écritures sensibles par fonctions `security definer` à `search_path = ''`, qui vérifient
  elles-mêmes les droits. Privilèges par colonne : un client n'écrit que les colonnes prévues.
- Identifiants `uuid`, horodatages `timestamptz`, noms anglais en `snake_case`.
- `anon` n'a accès à rien ; les sessions anonymes Supabase (téléphones) sont `authenticated`
  mais n'ont ni profil ni organisation.

## 2. Vue d'ensemble

```mermaid
erDiagram
  profiles ||--o{ organization_members : "membre de"
  organizations ||--o{ organization_members : a
  organizations ||--o{ organization_invitations : invite
  organizations ||--o{ audit_logs : trace
  organizations ||--o{ research_projects : possède
  research_projects ||--o{ project_members : "accès restreint"

  research_projects ||--o{ surveys : "enquêtes"
  surveys ||--o{ survey_versions : "versions publiées"
  research_projects ||--o{ field_agents : "équipe de terrain"
  field_agents ||--o{ field_agent_sessions : "téléphones liés"
  field_agents ||--o{ survey_assignments : attribué
  surveys ||--o{ survey_assignments : "remplie par"
  surveys ||--o{ survey_supervisors : "encadrée par"
  field_agents ||--o{ survey_supervisors : "supervise (équipe)"
  surveys ||--o{ submissions : reçoit
  field_agents |o--o{ submissions : envoie

  research_projects ||--o{ datasets : contient
  surveys |o--o{ datasets : "source collecte"
  datasets ||--o{ dataset_versions : versions
  dataset_versions |o--o{ dataset_versions : parent
  datasets ||--o{ codebooks : documente
  dataset_versions ||--o{ transformations : "base de"
  dataset_versions ||--o{ validation_reports : contrôlée
  dataset_versions ||--o{ exports : exportée
  research_projects ||--o{ cleaning_rules : définit
  research_projects ||--o{ processing_jobs : exécute
  surveys ||--o{ survey_imports : "importée dans"
  datasets ||--o{ survey_imports : alimente

  organizations ||--o{ source_connections : "Kobo / ODK"
  source_connections ||--o{ source_forms : formulaires
  source_forms ||--o{ sync_runs : synchros
  research_projects ||--o{ ai_sessions : assistant
  ai_sessions ||--o{ ai_messages : contient
  ai_sessions |o--o{ transformations : propose
  organizations ||--o{ usage_events : consomme
  plan_limits ||--o{ organizations : "limites de l'offre"
  organizations |o--o{ app_events : "erreurs"

  profiles ||--o| platform_admins : "équipe Moko"
  platform_admins ||--o{ platform_audit_logs : trace
  platform_admins ||--o{ platform_incidents : gère
```

## 3. Tables par domaine

### 3.1 Comptes, organisations, projets — `20261203090100_tenancy.sql`

| Table | Colonnes clés | Notes |
| --- | --- | --- |
| `profiles` | `id` (= `auth.users`), `email`, `full_name`, `institution`, `country`, `discipline`, `phone` (facultatif, E.164), `storage_preference` (`local` / `cloud` / null), `deleted_at` | Créé à l'inscription (sauf session anonyme). Téléphone invalide ignoré. |
| `organizations` | `kind` (`personal` / `team`), `name`, `slug`, `plan`, `quota_*`, `ai_policy` (`off` / `masked` / `full`), `default_storage` | Un espace personnel par compte (`default_storage` local) ; équipes en cloud par défaut (ADR 0012). |
| `organization_members` | `org_id`, `user_id`, `role` (`owner` < `admin` < `researcher` < `analyst` < `viewer`) | Ordre de l'enum = ordre des privilèges. |
| `research_projects` | `org_id`, `name`, `discipline`, `restricted`, `archived_at` | `restricted` : admins + `project_members` seulement. |
| `project_members` | `project_id`, `user_id` | Accès nominatif à un projet restreint. |
| `organization_invitations` | `email`, `role`, `expires_at`, `accepted_at`, `revoked_at` | Sans jeton : l'invité prouve son e-mail par OTP. |
| `audit_logs` | `org_id`, `actor_id`, `action`, `entity`, `entity_id`, `payload`, `at` | Ajout seul (trigger), lu par les admins. |

Stockage : quatre buckets **privés** (lecture par URL signée), jamais de réécriture
(pas de politique UPDATE), suppression réservée aux admins. Types de fichiers et tailles
contrôlés par l'API Storage, chemins par la RLS.

| Bucket | Chemin | Taille max | Lecture | Dépôt |
| --- | --- | --- | --- | --- |
| `datasets` (`20261203090200_storage.sql`) | `org/{org}/projects/{p}/datasets/{d}/…` | 300 Mio | viewer + accès au projet | researcher |
| `exports` (`20261215110000_storage_buckets.sql`) | `org/{org}/projects/{p}/exports/{fichier}` | 100 Mio | viewer + accès au projet | analyst |
| `collect-media` (idem) | `org/{org}/projects/{p}/surveys/{s}/{fiche}/{fichier}` | 20 Mio (images, sons, PDF) | analyst (comme les fiches) | enquêteur attribué (enquête ouverte) ou researcher ; pas le lien public |
| `org-assets` (idem) | `org/{org}/branding/{fichier}` | 2 Mio (PNG, JPEG, WebP ; pas de SVG) | membres | admin |

### 3.2 Collecte terrain — `20261214090000_field_collection.sql` (ADR 0010)

| Table | Colonnes clés | Notes |
| --- | --- | --- |
| `surveys` | `org_id`, `project_id`, `title`, `status` (`draft` / `open` / `closed`), `draft` (questionnaire), `public_enabled`, `public_token`, `public_max_submissions`, `public_closes_at` | Pas d'ouverture sans version ; pas de retour au brouillon. Jeton non lisible en direct. |
| `survey_versions` | `survey_id`, `version`, `definition`, `signature`, `published_at` | **Immuable** : mise en cache sans fin sur le téléphone. |
| `field_agents` | `org_id`, `project_id` (projet d'origine, facultatif depuis l'ADR 0020), `supervisor_id` (superviseur choisi par l'organisation), `role` (`enumerator` / `supervisor`), `display_name`, `phone`, `code_hash`, `code_hint`, `revoked_at`, `last_seen_at`, `pseudonym` | **Pas membre de l'organisation.** Code jamais stocké en clair. `pseudonym` (`ENQ-XXXX` / `SUP-XXXX`, ADR 0017) : tiré par la base, unique dans l'organisation, jamais modifié ; seul repris dans les données importées. |
| `field_agent_sessions` | `user_id` (session Supabase), `agent_id` | Supprimées au retrait d'accès ou au nouveau code. |
| `field_access_attempts` | `user_id`, `succeeded`, `at` | 8 échecs / session / 15 min ; 500 échecs / 15 min au total. |
| `survey_assignments` | `survey_id`, `agent_id`, `supervisor_id` | Enquêteur actif du même projet (trigger). `supervisor_id` = son équipe dans l'enquête (ADR 0019), clé composite vers `survey_supervisors` ; null = sans superviseur. |
| `survey_supervisors` (`20261225090000_survey_teams.sql`) | `survey_id`, `agent_id`, `assigned_by` | Superviseurs de l'enquête (actifs, même projet, trigger). Écrits par owner/admin/manager. Remplace `field_supervisions`. |
| `submissions` | `id` (UUID du téléphone), `seq`, `survey_id`, `version`, `source` (`agent` / `member` / `public`), `agent_id`, `checksum`, `payload`, `answers`, `status` (`received` / `review`), `server_issues`, `client_issues` | Jamais modifiée. `client_issues` indicatif, ne fixe pas le statut. |
| `submission_queries` (`20261216120000_submission_queries.sql`) | `submission_id`, `fields` (questions signalées), `message`, `agent_id` (qui corrige), `status` (`open` / `answered` / `accepted` / `cancelled`), `corrections`, `response_note`, `answered_by` | Demandes de correction. Une seule en cours par fiche. Lues par analyst et plus ; écrites par fonctions seulement. La fiche ne change pas : les corrections validées s'appliquent par-dessus (`submission_current_answers`, import dans un projet). |

### 3.3 Données et traitements — `20261214090100_datasets.sql` (ADR 0004, 0005, 0007)

| Table | Colonnes clés | Notes |
| --- | --- | --- |
| `datasets` | `project_id`, `name`, `source` (`upload` / `collect` / `kobo` / `odk` / `api`), `sensitivity`, `survey_id`, `current_version_id` | Retour arrière = déplacer `current_version_id`. |
| `dataset_versions` | `dataset_id`, `parent_id`, `stage` (`raw` / `working` / `validated`), `number`, `storage_prefix`, `content_sha256`, `row_count`, `schema`, `profile`, `dsl_version`, `frozen_at` | Numéro attribué par la base. RAW : sans parent, empreinte obligatoire, contenu figé une fois décrit. VALIDATED : figée (`freeze_version`). |
| `codebooks` | `dataset_id`, `version_id`, `variables` | Dictionnaire des variables. |
| `transformations` | `base_version_id`, `result_version_id`, `seq`, `operation`, `status`, `actor_kind` (`user` / `agent`), `approved_by`, `idempotency_key` | Opération non modifiable. Une proposition de l'IA exige un accord humain (ADR 0008). |
| `cleaning_rules` | `project_id`, `name`, `operation`, `active`, `revision` | Révision +1 à chaque changement d'opération. |
| `validation_reports` | `version_id`, `rules_revision`, `summary`, `storage_path` | Détail ligne à ligne en Parquet. |
| `processing_jobs` | `project_id`, `kind`, `status`, `input`, `result`, `error`, `idempotency_key`, `compute_seconds` | Mise en file par `enqueue_job` ; statut écrit par les workers. |
| `exports` | `version_id`, `format`, `storage_path`, `expires_at` | Visibles à partir d'`analyst`. |
| `survey_imports` | `survey_id`, `dataset_id`, `last_seq`, `imported_count` | Curseur de l'import incrémental ; ne recule jamais. |
| `survey_import_marks` | `survey_id`, `last_seq`, `imported_by`, `imported_at` | Dernière fiche reprise par un import complet fait dans le navigateur (migration `20270108090000`). Fermée aux clients : `mark_survey_imported`, `org_surveys_to_import`. |

### 3.4 Connexions, IA, consommation — `20261214090200_sources_ai_usage.sql`

| Table | Colonnes clés | Notes |
| --- | --- | --- |
| `source_connections` | `platform` (`kobo` / `odk`), `label`, `server_url` (https), `credentials_encrypted`, `credentials_hint`, `status` | Gérées par admin ; identifiants jamais relus par le client. |
| `source_forms` | `connection_id`, `project_id`, `dataset_id`, `source_form_id`, `cursor_pk`, `cursor_at`, `sensitive_fields` | Formulaire distant relié à un dataset. |
| `sync_runs` | `source_form_id`, `status`, `fetched`, `inserted`, `message` | Écrites par les workers. |
| `ai_sessions` | `project_id`, `dataset_id`, `model`, `prompt_version`, `status`, `tokens_in/out` | `start_ai_session` : refusée si politique `off` ou dataset `restricted`. |
| `ai_messages` | `session_id`, `role`, `content`, `tool_calls`, `input_digest` | Lues par l'auteur de la session et les admins. |
| `usage_events` | `org_id`, `kind`, `quantity`, `at` | Base des quotas ; lue par les admins. |

### 3.5 Supervision — `20261215090000_monitoring.sql` (ADR 0011)

| Table | Colonnes clés | Notes |
| --- | --- | --- |
| `plan_limits` | `plan`, `max_members`, `max_projects`, `rows`, `storage_bytes`, `compute_seconds_month`, `ai_tokens_month`, `submissions_month` | Limites par offre (free / pro / team), lisibles de tous. |
| `platform_admins` | `user_id`, `role` (`superadmin` < `support` < `observer`), `revoked_at` | Équipe Moko, hors organisations ; double authentification exigée. |
| `platform_audit_logs` | `actor_id`, `action`, `target_org_id`, `payload`, `at` | Actions de l'équipe Moko, ajout seul. |
| `app_events` | `level`, `source`, `code`, `message`, `org_id`, `user_id`, `request_id`, `release`, `context` | Erreurs et avertissements, sans donnée personnelle ; purgés après 90 jours. |
| `health_checks` | `component`, `status` (`ok` / `degraded` / `down`), `latency_ms` | Écrits par `/api/health` (auth, api, storage) et `record_db_health()` (database, jobs, collect), toutes les 5 min. |
| `platform_incidents` | `title`, `severity`, `status`, `components`, `public_message`, `internal_notes` | Message public en bandeau ; notes internes réservées à l'équipe. |

### 3.6 Publications — `20261216090000_publications.sql`, `20261217090000_publication_reports.sql`, `20261217100000_publication_replies.sql` (ADR 0013)

| Table | Colonnes clés | Notes |
| --- | --- | --- |
| `publications` | `org_id`, `publisher`, `title`, `summary`, `authors`, `visibility` (`internal` / `public`), `access` (`read` / `read_download`), `status` (`draft` / `published` / `withdrawn`), `codebook`, `completeness`, `column_completeness`, `row_count`, `column_count`, `storage_path` | Publiques lisibles sans compte ; internes par les membres (viewer et plus). Statut et complétude écrits par le serveur (`/api/publications/{id}/publish`) ; public seulement si `completeness >= 90` (contrainte). Seul le rapport final PDF est publié (`…/report.pdf`, bucket limité à `application/pdf`, contrainte `publications_pdf_only`) ; `codebook` et `column_completeness` ne sont plus remplis. Fichier dans le bucket privé `publications`, jamais lu directement par un lecteur. |
| `publication_comments` | `publication_id`, `parent_id` (réponse, un niveau), `author_id`, `author_name` (recopié du profil), `from_publisher` (badge « Auteur »), `body` (1–2 000 car.), `created_at` | Lecture et écriture : connecté qui peut lire la publication ; répondre dans un fil : son auteur, l'auteur de la publication ou un admin (`can_reply_publication_comment`) ; suppression : son auteur, l'auteur de la publication ou un admin (`can_moderate_publication`) ; 20 par auteur en 10 min. |

### 3.7 Fiche de première connexion — `20261216100000_profile_completion.sql`

| Table / colonne | Colonnes clés | Notes |
| --- | --- | --- |
| `profiles.onboarded_at` | horodatage | Nul tant que la fiche n'est pas complétée. Pas de droit d'écriture direct : posé par `complete_profile`. Contrainte : non nul ⇒ nom ≥ 2 caractères et pays ISO. Lu après chaque connexion (OTP, Google) pour envoyer un nouveau compte vers `/bienvenue`. |
| `profile_locations` | `user_id` (pk), `country` (ISO), `region`, `city`, `source` (`ip` / `manual`), `updated_at` | Visible et supprimable par l'utilisateur seul ; écrite par `complete_profile`. Pas d'adresse IP ni de coordonnées : pays et ville proposés depuis les en-têtes de l'hébergeur (`x-vercel-ip-country`, `x-vercel-ip-city`). |

Facturation (Stripe) : pas de table tant que l'offre SaaS est en pause
(`NEXT_PUBLIC_SAAS_ENABLED=false`) ; `organizations.plan` et `quota_*` suffisent.

### 3.8 Vérification des organisations — `20261219090000_organization_verification.sql` (ADR 0014)

| Table / colonne | Colonnes clés | Notes |
| --- | --- | --- |
| `organizations.verified_at` | horodatage | Non nul = organisation vérifiée (badge). Écrit seulement par les fonctions d'examen ; remis à nul si l'organisation est renommée. |
| `organization_verifications` | `org_id`, `requested_by`, `legal_name`, `category` (`ngo` / `university` / `research_institute` / `public_body` / `health_facility` / `company` / `other`), `country`, `registration_number`, `website`, `contact_email`, `contact_role`, `proof_url`, `description`, `status` (`pending` / `approved` / `rejected` / `withdrawn` / `revoked`), `review_note`, `reviewed_by`, `reviewed_at` | Lisible par les admins de l'organisation et l'équipe Moko ; aucune écriture directe. Une demande en cours par organisation, 3 par semaine au plus ; refus et retrait toujours motivés. |
| `site_settings` | une ligne : `tagline`, `contact_email`, `contact_phone`, `address`, `*_url` (site, LinkedIn, Facebook, X, YouTube, Instagram, GitHub, WhatsApp), `extra_links`, `show_partners`, `show_publications` | Lisible sans compte ; écrite par `platform_update_site_settings` (superadmin, aal2). ADR 0016. |
| `user_activity_days` | `user_id`, `day` | Un jour actif par personne ; aucune lecture directe, écrit par `record_activity()`, purgé après 400 jours. ADR 0015. |
| `publications.publisher_verified` | booléen | Recopié par la base (création, approbation, retrait, renommage), lisible sans compte. |

### 3.9 Assistance et budget — `20261222090000_team_support_budget.sql` (ADR 0017)

| Table | Colonnes clés | Notes |
| --- | --- | --- |
| `support_tickets` | `number`, `created_by`, `org_id`, `kind` (`bug` / `feature` / `chart` / `question` / `account` / `other`), `title`, `body`, `page`, `status` (`open` / `in_progress` / `waiting` / `resolved` / `closed`), `priority`, `assigned_to`, `awaiting_staff` | Lu par l'auteur et l'équipe Moko (`observer`) ; aucune écriture directe. 10 tickets par jour et par personne. |
| `support_ticket_messages` | `ticket_id`, `author_id`, `from_staff`, `internal`, `body` | Notes internes (`internal`) jamais lues par l'auteur ; 60 réponses par heure. |
| `project_budgets` | `project_id` (clé), `org_id`, `currency` (ISO 4217), `notes` | Un budget par projet, à part des enquêtes. `default_survey_id` : enquête reprise par les nouvelles lignes (`20270112090000_budget_units_default_survey.sql`). |
| `budget_lines` | `project_id`, `category` (salaires, per diem, transport…), `label`, `quantity`, `unit_cost`, `amount` (calculé), `survey_id` | Prévisions ; depuis l'ADR 0021 : `funding_id`, `starts_on` / `ends_on` (période de décaissement) ; `units` × `duration` (`day` / `week` / `month` / `piece` / `lump_sum`) = `quantity` quand la prévision porte sur une durée (`20270111090000_budget_line_duration.sql`). `project_budgets` reçoit `starts_on`, `ends_on`, `approval_threshold`. |
| `project_expenses` | `project_id`, `category`, `label`, `amount`, `spent_on`, `payee`, `reference`, `line_id`, `survey_id`, `field_agent_id` | Dépenses réelles ; depuis l'ADR 0021 : `funding_id`, `status` (engagée / payée), `approved_by` / `approved_at` (par `approve_expense`, jamais par la personne qui a saisi). Budget lu et écrit par researcher et plus ; chaque changement entre dans `audit_logs` (`budget.*`). |
| `expense_receipts` | `expense_id`, `storage_path`, `file_name`, `mime_type`, `size_bytes`, `uploaded_by` | Pièces justificatives d'une dépense (10 au plus, 10 Mo, PDF/JPEG/PNG/WebP) ; fichiers dans le bucket privé `budget-receipts`. Lecture researcher et plus ; écriture seulement par `add_expense_receipt` / `delete_expense_receipt` (`20261224090000_budget_receipts.sql`). |
| `funding_sources` | `project_id`, `name`, `kind` (grant, contract, own_funds, loan, in_kind, other), `reference`, `amount`, `indirect_rate` | Sources de financement du projet (ADR 0021). |
| `funding_tranches` | `funding_id`, `label`, `expected_on`, `amount`, `received_on`, `received_amount`, `reference` | Échéancier des versements, puis réception. |

### 3.10 Notifications et réactions — `20261223090000_notifications_social.sql` (ADR 0018)

| Table | Colonnes clés | Notes |
| --- | --- | --- |
| `notifications` | `user_id`, `org_id`, `kind` (`publication.comment`, `org.role_changed`…), `subject_id`, `data`, `link`, `actor_id`, `count`, `read_at` | Écrites par les triggers seulement (`notify`, non exécutable par l'API) ; regroupées par sujet tant qu'elles ne sont pas lues. Lues et effacées par leur destinataire. Purge : lues > 90 jours, toutes > 1 an. |
| `notification_preferences` | `user_id`, `muted` (types coupés) | Écrite par `set_notification_muted` (liste fermée). |
| `publication_likes`, `publication_saves` | `publication_id`, `user_id`, `created_at` | Chacun ne lit que ses lignes ; compteurs par `publication_social` (sans compte : publications grand public). |

### 3.11 Signalements de terrain — `20261228090000_field_reports.sql` (ADR 0022)

| Table | Colonnes clés | Notes |
| --- | --- | --- |
| `field_reports` | `survey_id`, `agent_id` (auteur), `supervisor_id` (superviseur de l'équipe au moment de l'envoi), `client_id` (créé par le téléphone, unique par auteur), `kind` (refusal, absent, access, safety, questionnaire, equipment, other), `message`, `status` (open / seen / resolved), `handled_note`, `handled_by_agent` / `handled_by`, `handled_at` | Écrite par les fonctions seulement ; lue par analyst et plus. 50 signalements par jour et par personne. Notification `collect.field_report` aux chercheurs. |

### 3.12 Missions de terrain — `20261229090000_field_missions.sql` (ADR 0023)

| Table | Colonnes clés | Notes |
| --- | --- | --- |
| `field_missions` | `agent_id` (superviseur actif de l'organisation), `survey_id`, `title`, `place`, `starts_on` / `ends_on`, `budget` (enveloppe), `line_id`, `funding_id`, `status` (open / closed), `returned_amount`, `closing_note`, `closed_at`, `closed_by` | researcher et plus (`can_manage_field`). Statut et solde changés par les fonctions seulement. Pas de suppression avec des dépenses acceptées. |
| `mission_advances` | `mission_id`, `amount`, `given_on`, `method` (cash, mobile_money, bank, other), `reference` | Pas d'avance sur une mission clôturée. |
| `mission_expenses` | `mission_id`, `agent_id`, `client_id` (unique par superviseur), `spent_on`, `category`, `label`, `amount`, `payee`, `status` (submitted / accepted / rejected), `review_note`, `reviewed_by`, `expense_id` (dépense du projet créée à l'acceptation) | Écrite par le téléphone via les fonctions ; 100 par jour. Notification `budget.mission_expense`. Journal `budget.mission_*`. |

### 3.13 Rapports de mission — `20261230090000_mission_reports.sql` (ADR 0024)

| Table | Colonnes clés | Notes |
| --- | --- | --- |
| `mission_reports` | `mission_id`, `agent_id`, `client_id` (unique par superviseur, renouvelé à chaque renvoi), `kind` (interim / final), `period_start` / `period_end`, `activities`, `results`, `difficulties`, `recommendations`, `status` (submitted / approved / changes_requested), `revision`, `review_note`, `reviewed_by`, `reviewed_at`, `submitted_at` | Écrite par les fonctions seulement ; lue par researcher et plus. Modifiable seulement après « compléments demandés ». Notification `budget.mission_report`. 20 par jour. |

### 3.14 Photo du reçu des dépenses de mission — `20261231090000_mission_receipts.sql` (ADR 0025)

| Objet | Colonnes / règles | Notes |
| --- | --- | --- |
| `mission_expenses` (colonnes ajoutées) | `receipt_path` (unique, `{agent}/{client_id}.jpg`), `receipt_size` (octets, relus du stockage) | Écrites par `field_mission_expense_receipt` seulement. |
| Bucket `mission-receipts` | privé, JPEG, 5 Mio | Dépôt et retrait : le superviseur, pour sa dépense encore à examiner. Lecture : lui, et researcher et plus. Règle commune : `can_access_mission_receipt(name, write)`. |

### 3.15 Travail des projets cloud — `20270101090000_project_workspaces.sql` (ADR 0028)

| Table | Colonnes clés | Notes |
| --- | --- | --- |
| `project_workspaces` | `project_id` (clé), `org_id`, `revision` (posée par la base, +1 à chaque enregistrement), `state` (JSON du travail, sans données, < 8 Mio), `raw_path` / `raw_sha256` (CSV RAW courant, dans le dossier du projet), `row_count`, `saved_at`, `saved_by` | Lecture : qui lit le projet. Écriture : researcher et plus, conditionnée à la révision lue. Suppression : admin. |

### 3.16 Connexion des téléphones — `20270102090000_field_access_ip_limit.sql` (ADR 0029)

| Objet | Changement | Notes |
| --- | --- | --- |
| `field_access_attempts` | colonne `ip` (inet) + index des échecs par adresse | Adresse posée par le proxy de Supabase (`cf-connecting-ip`). |
| `claim_field_access` | 8 échecs par session et 30 par adresse en 15 min ; plus de plafond global | Un attaquant ne bloque plus que lui-même. |

### 3.17 Quotas et renvoi des fiches — `20270103090000_quotas_resubmissions.sql` (ADR 0030)

| Objet | Changement | Notes |
| --- | --- | --- |
| `survey_supervisors`, `survey_assignments` | colonne `quota` (facultative, 1 à 10 000 000) | Somme des quotas des enquêteurs ≤ quota du superviseur (déclencheurs, verrou sur la ligne du superviseur). |
| `submissions` | colonnes `revision` (1 à 21) et `revised_at` | Même identifiant renvoyé : identique → `duplicate` ; corrigé par le même auteur → révision « à vérifier » (`resubmitted`). |
| `submission_revisions` | `submission_id`, `revision`, copie de l'ancienne version (`payload`, `answers`, `checksum`, `status`, `server_issues`…), `replaced_at` | Écrite par `ingest_submission` seulement ; lue par qui lit les données. 20 au plus par fiche. |
| `ingest_submission` | fiche au-delà du quota reçue avec `over_quota` / `team_over_quota` | Jamais refusée pour quota. |

### 3.18 Mode grand volume — `20270104090000_high_volume.sql` (ADR 0031)

| Objet | Colonnes / règles | Notes |
| --- | --- | --- |
| `submission_stats` | `survey_id`, `org_id`, `project_id`, `agent_id` (null : membre ou lien public), `source`, `day` (UTC), `received`, `review`, `revised`, `timed`, `first_received_at`, `last_received_at` ; unique (enquête, agent, source, jour) | Tenue par déclencheur sur `submissions` (insert, correction, suppression). Lecture : qui lit les données. Jamais écrite à la main. |
| `collect_signal_gate` | `project_id`, `last_at` | Un signal temps réel « fiches » toutes les 3 s au plus par projet. Interne. |
| Index de `submissions` | (enquête, agent, ordre), à vérifier, corrigées | Pages de 50 filtrées par la base. |
| Compression | lz4 sur `payload` et `answers` | Fiches et versions archivées. |

Lectures réécrites sur la synthèse : `quota_issues`, `survey_team_progress`, `field_assigned_surveys`, `field_my_teams`, `org_dashboard` (500 agents au plus + `agents_total`), `platform_dashboard`, `org_alerts`.

### 3.19 Recensement : zones — `20270105090000_census.sql` (ADR 0032)

| Objet | Colonnes / règles | Notes |
| --- | --- | --- |
| `project_geo_levels` | `project_id`, `levels` (1 à 6 noms) | Noms des niveaux du découpage. |
| `geo_zones` | `project_id`, `parent_id`, `level`, `code` (`[A-Za-z0-9.-]`), `name`, `path` (codes séparés par « / »), `expected`, `lat`, `lng` ; unique (projet, chemin) | Lecture : qui lit le projet. Écriture : `import_geo_zones`, `clear_geo_zones` (chercheur). |
| `survey_zone_assignments` | `survey_id`, `zone_id`, `agent_id` | Zone confiée (couvre ses sous-zones). Écriture : `set_zone_assignment` (chercheur). |
| `submissions` (+) | `zone_id`, `zone_path`, `sample_bucket` (0–99, généré) | Rangées à la réception d'après `answers._zone` ; index (enquête, chemin) et (enquête, échantillon). |
| `zone_stats` | `survey_id`, `zone_id`, `received`, `review`, `last_received_at` | Tenue par déclencheur. Lecture : qui lit les données. |

Indices « à vérifier » ajoutés : `unknown_zone`, `zone_not_assigned` (question `_zone`).

### 3.20 Conduite de campagne — `20270106090000_campaign.sql` (ADR 0033)

| Objet | Colonnes / règles | Notes |
| --- | --- | --- |
| `field_agents` (+) | `send_window_start`, `send_window_count` | Fenêtre d'une minute : 200 fiches au plus par personne de terrain (`field_send_limit`). |
| `field_send_admit` | interne | Appelée par `receive_submissions` ; au-delà, refus du lot entier, code `PT429` (HTTP 429). |
| `claim_field_access` | 8 échecs par session, 300 par adresse IP en 15 min | Au lieu de 30 par IP (réseaux mobiles partagés). |
| `submissions_zone_id_idx` | (`zone_id`) où renseigné | Suppression des zones sans parcourir toute la table. |
| `survey_submission_summary`, `project_submission_counts` | droit vérifié une fois, puis lecture de la synthèse | 33 s → 96 ms à 20 millions de fiches. |

Guide d'exploitation (dimensionnement, PITR, réplica, vagues, test de charge) : `docs/CAMPAGNE.md`.

### 3.21 Fichiers joints des fiches — `20270107090000_survey_media.sql` (ADR 0034)

| Objet | Colonnes / règles | Notes |
| --- | --- | --- |
| Bucket `survey-media` | privé, 50 Mio, types listés (ni SVG ni HTML) | Chemin `{enquête}/{fiche}/{uuid}.{ext}` ; la réponse de la question est le nom du fichier. |
| `media_extension_allowed(type, ext)` | immuable | Extensions admises par type de question (miroir de `MEDIA_RULES`). |
| `can_access_survey_media(name, mode)` | `write` : la personne de terrain de la fiche, si la fiche désigne le fichier pour une question à fichier du bon type ; `read` : qui lit les fiches (analyste et plus) ou la personne de terrain ; `delete` : researcher | Pas de règle de mise à jour : un fichier n'est jamais remplacé. |

### 3.22 Suivi de patients — `20270113090000_follow_up.sql` (ADR 0035)

| Objet | Colonnes / règles | Notes |
| --- | --- | --- |
| `surveys.follow_up`, `follow_up_days`, `follow_up_keys` | suivi actif, rythme (1 à 366 jours), 6 variables suivies au plus | Lecture par colonne (grant) ; écriture par `set_follow_up` (researcher). |
| `follow_up_cases` | code unique par enquête, nom, `attributes` (données de départ), `agent_id` responsable, `status` active/closed | RLS : `can_read_submissions`. Import `import_follow_up_cases` ; `set_case_agent`, `set_case_status`, `delete_follow_up_case` (refusé s'il y a des visites reçues). |
| `case_visits` | visites passées importées (date, valeurs) ; unique (dossier, date, valeurs) | `import_case_visits` ; codes inconnus renvoyés. |
| `submissions.case_id` | dossier de la visite | Fixé par `submission_case` à la réception (clés `_case`, `_case_code`, `_case_label`) ; « à vérifier » si inconnu, clos ou d'une autre infirmière. |
| Lecture | `follow_up_overview`, `case_timeline`, `follow_up_series` (analyste et plus) ; téléphone : `field_follow_up_surveys`, `field_my_cases` | |

## 4. Fonctions appelables (RPC)

| Domaine | Fonction | Rôle minimal |
| --- | --- | --- |
| Organisation | `create_team_organization`, `invite_member`, `revoke_invitation`, `accept_invitation`, `decline_invitation`, `invitation_has_account` (admin), `change_member_role`, `remove_member`, `set_ai_policy` | voir `tenancy.sql` |
| Collecte (chercheur) | `publish_survey_version`, `set_survey_public_access`, `create_field_agent`, `create_org_field_agent`, `renew_field_agent_code`, `revoke_field_agent` | researcher |
| Équipes d'enquête | `survey_team_progress` (fiches et « à vérifier » par enquêteur) | owner / admin / manager |
| Grand volume | `survey_submission_summary` (totaux, 500 personnes de terrain les plus actives, 90 derniers jours), `project_submission_counts` | qui lit les données |
| Recensement | `import_geo_zones`, `clear_geo_zones`, `set_zone_assignment` | chercheur du projet |
| Recensement | `zone_coverage` (un niveau), `household_duplicates` (zone ou enquête ≤ 200 000 fiches), `zone_label` | qui lit les données |
| Recensement (téléphone) | `field_my_zones` | personne de terrain (ses zones) |
| Quotas | `set_field_quota` (chercheur : tous ; superviseur de terrain : enquêteurs de son équipe) | researcher / session liée par code |
| Collecte (téléphone) | `claim_field_access`, `field_assigned_surveys`, `field_my_teams` (superviseur), `receive_submissions` | session liée par code |
| Corrections (chercheur) | `create_submission_query` (analyst ; choisir un autre enquêteur : researcher), `update_submission_query` (`reassign`, `accept`, `reopen`, `cancel` : researcher ; son auteur peut annuler) | analyst / researcher |
| Corrections (téléphone) | `field_open_queries`, `answer_submission_query` | session liée par code |
| Signalements (téléphone) | `field_report`, `field_my_reports` ; superviseur : `field_team_activity` (signalements et demandes de correction de son équipe, sans les valeurs), `field_handle_report` | session liée par code |
| Signalements (chercheur) | `handle_field_report` (vu, réglé, rouvert) | researcher |
| Missions (chercheur) | `review_mission_expense` (accepter → dépense payée du projet ; refuser avec motif), `close_mission`, `reopen_mission` | researcher |
| Missions (téléphone) | `field_my_missions` (avec les rapports), `field_mission_expense`, `field_withdraw_mission_expense`, `field_mission_report` (envoyer, ou renvoyer complété), `field_mission_expense_receipt` (rattacher la photo du reçu déposée) | session liée par code (superviseur) |
| Rapports de mission (supérieur) | `review_mission_report` (approuver, demander des compléments avec motif) | researcher |
| Lien public | `public_survey`, `submit_public` | session anonyme (captcha) |
| Données | `freeze_version`, `review_transformation` | researcher |
| Tâches | `enqueue_job` (analyst ; researcher pour `ingest`, `execute`, `sync`, `ai`), `cancel_job` | analyst |
| IA, quotas | `start_ai_session` (researcher), `current_month_usage` (admin) | — |
| Supervision du propriétaire | `org_overview`, `org_activity`, `org_member_activity`, `org_field_monitoring`, `org_recent_errors`, `org_alerts`, `org_limits` | admin de l'organisation |
| Supervision de la plateforme | `platform_overview`, `platform_org_stats`, `platform_job_stats`, `platform_error_summary`, `platform_timeseries` | équipe Moko `observer` (aal2) |
| Équipe Moko | `platform_upsert_incident` (support), `platform_set_admin` (superadmin) | aal2 |
| Profil | `complete_profile` (fiche + localisation, une transaction) | connecté, sur soi |
| Publications | `withdraw_publication` (auteur ou admin), `can_read_publication`, `can_moderate_publication`, `can_reply_publication_comment` | connecté / visiteur |
| Vérification | `request_org_verification`, `withdraw_org_verification` (admin de l'organisation) ; `platform_org_verifications` (observer), `platform_review_org_verification`, `platform_revoke_org_verification` (support) | voir ADR 0014 |
| Équipe et assistance | `change_member_roles` (admin ; rôles en lot, tout ou rien), `project_agent_pseudonyms` (analyst) ; `create_support_ticket`, `reply_support_ticket`, `close_my_support_ticket`, `support_ticket_thread` (connecté) ; `platform_support_tickets` (observer), `platform_update_ticket` (support) | voir ADR 0017 |
| Notifications et réactions | `unread_notification_count`, `mark_notifications_read`, `set_notification_muted`, `toggle_publication_like`, `toggle_publication_save`, `my_saved_publications` (connecté, vrai compte) ; `publication_social` (aussi sans compte) ; `purge_notifications` (service_role) | voir ADR 0018 |
| Tous | `active_incidents` (bandeau), `report_client_event` (erreurs du navigateur, 30 / heure) | connecté |
| Tâches planifiées | `record_db_health`, `purge_monitoring` (pg_cron si présent, sinon planificateur externe) | service_role |

## 5. Matrice des droits (membres de l'organisation)

| Action | owner | admin | researcher | analyst | viewer | terrain |
| --- | :-: | :-: | :-: | :-: | :-: | :-: |
| Lire projets, enquêtes, datasets, versions, rapports | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| Lire les fiches brutes de collecte, les exports | ✓ | ✓ | ✓ | ✓ | — | — |
| Lancer profilage, contrôles, exports | ✓ | ✓ | ✓ | ✓ | — | — |
| Créer enquêtes, publier, gérer l'équipe de terrain, lien public | ✓ | ✓ | ✓ | — | — | — |
| Importer, transformer, approuver, figer, règles, connexions (lecture) | ✓ | ✓ | ✓ | — | — | — |
| Supprimer enquête, dataset, projet ; gérer membres et connexions | ✓ | ✓ | — | — | — | — |
| Tableau de bord de supervision de l'organisation | ✓ | ✓ | — | — | — | — |
| Budget du projet (prévisions, dépenses, salaires) | ✓ | ✓ | ✓ | — | — | — |
| Changer les rôles (un à un ou en lot ; un admin ne touche pas aux admins ni aux propriétaires) | ✓ | ✓ | — | — | — | — |
| Facturation, suppression de l'organisation, politique IA | ✓ | — | — | — | — | — |
| Publier (interne, ou public à 90 % de cellules remplies) | ✓ | ✓ | ✓ | — | — | — |
| Lire les publications internes de l'organisation | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| Retirer la publication d'un autre membre | ✓ | ✓ | — | — | — | — |
| Remplir une enquête attribuée (sans rien relire) | — | — | ✓ | — | — | ✓ |

Projets `restricted` : chaque ligne ci-dessus exige en plus `can_read_project()`.

Équipe Moko (`platform_admins`) : indicateurs agrégés de toute la plateforme, erreurs,
santé, incidents ; **aucune lecture** des projets, fiches, datasets ou messages IA des
organisations (ADR 0011).

## 6. Mise en production

Les 9 premières migrations sont appliquées sur `clera_prod` (14/12/2026, sur demande du propriétaire du
projet). Contrôle : empreintes des fonctions, des politiques RLS et des droits par colonne
identiques à un rejeu local des fichiers ; aucune fonction exécutable par `anon` ; versions de
`supabase_migrations.schema_migrations` alignées sur les noms de fichiers (un `supabase db push`
n'appliquera que les nouvelles). pg_cron installé : `dataclira-db-health` (toutes les 5 min) et
`dataclira-purge-monitoring` (3 h 17). Bucket `docs` préexistant laissé tel quel.

`20261215120000_service_role_grants.sql` : les projets Supabase récents ne donnent plus
SELECT / INSERT / UPDATE / DELETE par défaut aux rôles de l'API ; `authenticated` les reçoit
table par table, `service_role` les reçoit désormais par cette migration (sans elle,
`/api/health` et les workers échouent en « permission denied »).

Vercel (14/12/2026) : `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
(tous environnements), `SUPABASE_SECRET_KEY` et `CRON_SECRET` (production, sensibles).
L'équipe Vercel est sur l'offre Hobby (une tâche planifiée par jour au plus) : `/api/health`
est appelée toutes les 5 minutes par GitHub Actions (`.github/workflows/health.yml`, secret
de dépôt `CRON_SECRET`, même valeur que dans Vercel).

Reste à régler dans le tableau de bord (non couvert par les migrations) : connexions anonymes
(`enable_anonymous_sign_ins`) et captcha **hCaptcha** (Authentication → Attack Protection, clé
secrète ; clé de site dans Vercel : `NEXT_PUBLIC_HCAPTCHA_SITE_KEY`, déjà lue par le formulaire
de code e-mail, et par la connexion anonyme de la collecte quand elle sera codée), double
authentification TOTP, modèle d'e-mail « code », Google si voulu (ADR 0012 ; le bouton apparaît seul dès que le fournisseur est activé). Côté Supabase : désactiver
les anciennes clés JWT `anon` / `service_role` (Settings → API Keys) une fois la production
vérifiée.
Premier superadmin : `insert into public.platform_admins (user_id, role) values ('<uuid>', 'superadmin');`
en SQL (service_role).

`organizations.logo_path` (ADR 0016) : logo dans le bucket public `org-logos`, posé par `set_org_logo` ; exigé pour demander la vérification. `public_showcase()` liste sans compte les organisations vérifiées qui ont un logo.
