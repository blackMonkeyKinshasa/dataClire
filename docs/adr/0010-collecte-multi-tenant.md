# 0010 — Collecte terrain multi-tenant sur Supabase

- **Statut** : Proposé — *Validation CTO requise* (schéma de base)
- **Date** : 2026-12-14
- **Décideurs** : CTO
- **Remplace / Remplacé par** : — (s'appuie sur 0002, 0003, 0007)

## Contexte

La collecte terrain fonctionne aujourd'hui sur un **serveur local** (`lib/collect/server`,
fichiers dans `.collect-data/`) : un ordinateur de superviseur, des téléphones sur le même
Wi-Fi. Pour que les enquêtes soient remplies partout, il faut un serveur en ligne.

Contraintes :

- **Ne pas charger Vercel** : des milliers de téléphones qui synchronisent ne doivent pas
  passer par des fonctions serverless facturées à l'appel.
- **Aucune perte, aucun doublon** : les garanties actuelles sont conservées (UUID créé sur
  le téléphone, empreinte SHA-256 du JSON canonique, accusé par fiche, rien n'est jeté —
  voir `docs/COLLECTE.md`).
- **Deux usages** (décision du 14/12/2026, « les deux ») :
  (a) des enquêteurs **attribués** à une enquête (code d'accès ou compte), par défaut ;
  (b) en option, activée enquête par enquête par le chercheur, un **lien public** que
  n'importe qui peut remplir.
- Le modèle d'organisation retenu est celui de `feat/p1-multi-tenant` (ADR 0007) :
  `organizations`, `organization_members` (owner / admin / researcher / analyst / viewer),
  `research_projects`, tables en anglais, autorisation par RLS seule (ADR 0002).
- `supabase/collect.sql` (sur `main`, jamais activé) repose sur l'ancien modèle
  (`organisations`, `membres`, rôles `investigateur`…) et **croit la liste de problèmes
  envoyée par le téléphone** : un téléphone modifié peut déclarer « conforme » une fiche
  hors bornes.

## Décision

### 1. Les téléphones parlent directement à Supabase

- Application enquêteur : `supabase-js` + clé publique (`anon`), jeton de session
  Supabase. Vercel ne sert que les fichiers statiques et le shell PWA (CDN).
- Écritures uniquement par fonctions RPC `security definer` à `search_path = ''`, qui
  vérifient elles-mêmes les droits de l'appelant. Aucun `insert` direct sur les tables de
  collecte pour les rôles `anon` et `authenticated`.
- Envoi **par lots** (50 fiches au plus, 256 Kio au plus par fiche ; les photos et fichiers
  iront dans Storage, jamais dans la fiche).

### 2. Schéma (sur le socle de `feat/p1-multi-tenant`)

| Table | Rôle |
| --- | --- |
| `surveys` | Enquête rattachée à un `research_projects` (`org_id`, `project_id`), statut `draft` / `open` / `closed`, brouillon du questionnaire, réglages de l'accès public. |
| `survey_versions` | Une ligne par version publiée, **immuable** (trigger) : `definition`, `signature`, `published_at`. |
| `field_agents` | Personne de terrain d'un projet : `enumerator` ou `supervisor`, nom affiché, empreinte du code d'accès, `revoked_at`. **N'est pas membre de l'organisation.** |
| `field_agent_sessions` | Lien entre une session Supabase (`auth.uid()`) et un `field_agent`. |
| `survey_assignments` | Quelles enquêtes chaque enquêteur peut remplir. |
| `field_supervisions` | Quel superviseur suit quel enquêteur. |
| `submissions` | Fiches reçues : `id` = UUID du téléphone, `survey_id`, `version`, `checksum`, `payload` (texte canonique haché), `answers`, `started_at`, `completed_at`, `received_at`, `source` (`agent` / `member` / `public`), auteur, `seq` (ordre de réception). |

Les enquêteurs et superviseurs de terrain **ne sont jamais** dans
`organization_members` : `has_org_role()` est faux pour eux, ils ne voient donc aucun
projet, dataset ni membre, par construction. Les membres de l'organisation gardent leurs
droits habituels : gestion des enquêtes à partir de `researcher`, lecture des fiches à
partir de `analyst`, toujours sous `can_read_project()` (projets restreints compris). Un
membre `researcher` ou plus peut aussi remplir une enquête de son projet (`source = 'member'`).

### 3. Enquêteur attribué : code d'accès échangé contre une session Supabase

1. Le téléphone ouvre une **session anonyme** Supabase (`signInAnonymously`, captcha
   exigé par Supabase Auth).
2. Il appelle `claim_field_access(code)` : la base retrouve l'agent par l'empreinte
   SHA-256 du code (12 caractères aléatoires, ≥ 60 bits : un hachage lent est inutile) et
   lie `auth.uid()` à l'agent dans `field_agent_sessions`.
3. Limite des essais **dans la base** : 8 échecs par session et par quart d'heure, et un
   plafond global par projet ; les essais sont journalisés.
4. « Retirer l'accès » ou « Nouveau code » remplit `revoked_at` ou change l'empreinte et
   **supprime les liens de session** : le téléphone perd l'accès à la requête suivante
   (ses fiches non envoyées restent sur le téléphone, comme aujourd'hui).
5. Plusieurs enquêteurs sur un même téléphone : une session Supabase par enquêteur.

Un compte e-mail reste possible (membre de l'organisation, `source = 'member'`) mais
n'est jamais exigé d'un enquêteur.

### 4. Lien public (option par enquête, désactivée par défaut)

- Le chercheur active l'accès public d'une enquête : la base tire un jeton aléatoire
  (≥ 128 bits) qui forme le lien ; le désactiver ou le renouveler invalide l'ancien lien.
- **Plafond obligatoire** : `public_max_submissions` doit être renseigné pour activer le
  lien ; date de fin facultative.
- Anti-robot : la session anonyme n'est ouverte qu'avec un captcha (Turnstile ou
  hCaptcha, réglage `auth.captcha` de Supabase), en plus de la limite par adresse IP de
  Supabase Auth.
- Limite par session : 20 fiches par heure au plus, vérifiée par `submit_public(...)`.
- Le répondant public ne lit que la dernière version publiée de cette enquête, rien
  d'autre. Ses fiches portent `source = 'public'` et aucun agent.
- L'interface avertit le chercheur qu'une enquête publique ne doit pas demander de
  données nominatives sans base légale.

### 5. Réception : `receive_submissions(lot)` et `submit_public(token, lot)`

- L'empreinte SHA-256 est **recalculée par la base** sur le texte reçu ; une fiche dont
  l'empreinte diffère est refusée et reste sur le téléphone.
- Même `id` et même empreinte : `duplicate` ; même `id`, autre contenu : `conflict`.
- Rien n'est jeté : version inconnue, enquête fermée, attribution retirée alors que
  l'enquêteur garde son accès au projet → fiche gardée avec un **problème structurel**
  constaté par la base (`unknown_version`, `survey_closed`, `not_assigned`).
- Seules exceptions, refusées et donc **gardées sur le téléphone** : empreinte fausse,
  conflit d'identifiant, accès retiré, et pour le lien public plafond atteint ou limite
  horaire dépassée (sinon le plafond ne protégerait rien).
- **La liste de problèmes envoyée par le téléphone n'est pas crue.** Elle est conservée à
  titre indicatif (`client_issues`) mais ne fixe jamais le statut. Le contrôle des
  réponses (`checkSubmission` de `lib/collect/form.ts`) est **refait dans le navigateur
  du chercheur** à l'import, sur la version exacte du questionnaire : une seule
  implémentation des règles, en TypeScript.
- Accusé par fiche, identique au serveur local : `stored` / `review` / `duplicate` /
  `rejected` (+ raison). Le téléphone et son code de synchronisation ne changent pas de
  logique, seulement de transport.

### 6. Versions publiées immuables, donc mises en cache sans fin

Une version publiée n'est jamais modifiée (trigger). Le téléphone garde chaque version
reçue dans IndexedDB et ne la redemande jamais ; la liste des enquêtes attribuées ne
renvoie que `(survey_id, latest_version)`. Le trafic de synchronisation se réduit donc
aux fiches.

### 7. Traitement dans le navigateur, import incrémental

- Les données restent traitées dans le navigateur (moteur local, Workers, WASM, ADR 0003).
- `submissions.seq` (identité croissante) permet l'**import incrémental** : le navigateur
  demande `seq > dernier_seq_importé` par pages de 1 000, contrôle, puis ajoute au projet.
- Exception assumée à l'ADR 0007 (« pas de données dans PostgreSQL ») : `submissions` est
  une **boîte de réception** de petites fiches, pas un dataset. Elle donne gratuitement
  l'idempotence, la RLS et l'accusé atomique. Une version RAW de dataset (Parquet) pourra
  en être tirée plus tard ; pas de photos ni de fichiers en base.

### 8. Le mode local reste

Le serveur local (`FileStore`, routes `/api/collect/*`) reste le mode « données
sensibles / sans internet » (ADR 0003). Côté navigateur, une interface de transport
commune aura deux implémentations : HTTP local et Supabase. L'idée initiale d'une
« implémentation Supabase de `CollectStore` » est abandonnée : elle ferait passer les
téléphones par Vercel.

## Alternatives écartées

- **Routes Next.js sur Vercel devant Supabase** (garder `CollectStore`) : chaque
  synchronisation devient un appel serverless facturé, sans gain de sécurité puisque la
  RLS et les RPC vérifient déjà tout.
- **Enquêteurs membres de l'organisation** (rôle `enqueteur` dans `org_role`, comme
  `collect.sql`) : chaque politique RLS existante devrait les exclure ; un oubli ouvrirait
  les datasets à des personnes de terrain. Deux types `org_role` incompatibles en prime.
- **Comptes e-mail obligatoires pour les enquêteurs** : terrain sans e-mail, téléphones
  partagés ; le code d'accès est l'usage actuel et il marche.
- **Jeton maison signé par une Edge Function** à la place de la session anonyme : un
  secret de plus à gérer, un renouvellement de jeton à réécrire ; Supabase Auth le fait.
- **Validation des réponses en SQL** : deuxième implémentation des règles du
  questionnaire, à tenir en parité avec TypeScript ; refaire le contrôle à l'import suffit
  puisque rien n'est jeté à la réception.
- **Lien public sans plafond** : un robot ou une campagne malveillante remplirait la base
  et le quota de l'organisation.

## Conséquences

- Activer `enable_anonymous_sign_ins` et `auth.captcha` dans `supabase/config.toml` et sur
  le projet ; nettoyer les utilisateurs anonymes inactifs (tâche planifiée).
- Le statut « à vérifier » vu par le chercheur dépend désormais de l'import (contrôle
  refait) et non de l'envoi ; l'écran de suivi l'affiche après import.
- Migration `supabase/migrations/20261214090000_field_collection.sql`, écrite sur le socle
  de `feat/p1-multi-tenant`, avec tests pgTAP (`03_field_collection.test.sql` : accès
  croisés entre organisations, agent révoqué, lien public désactivé, empreinte fausse,
  plafond atteint, viewer sans accès aux fiches).
- `supabase/collect.sql`, `organisations.sql` et la table `fiches` de `main` disparaissent
  au rebase de `feat/p1-multi-tenant` ; `docs/COLLECTE.md` sera réécrit en conséquence.
- À surveiller : coût des utilisateurs anonymes, taille de `submissions` (archivage vers
  Storage au-delà d'un seuil), abus du lien public (journal + désactivation en un clic).
