# Collecte terrain (enquêtes, enquêteurs, application mobile)

DataClira contient son propre système de collecte, sur le modèle de KoboToolbox / ODK :

- **Superviseur** (`/app/collect`) : crée l'enquête, construit le questionnaire (= le
  dictionnaire des variables), le publie, crée les enquêteurs, suit les fiches reçues et
  les importe dans un projet DataClira pour le nettoyage et le rapport.
- **Enquêteur** (`/collect`) : application web installable (PWA) sur téléphone. Saisie
  une question par écran, hors ligne, envoi automatique au retour du réseau.

Deux modes, mêmes écrans :

- **Compte cloud** (connexion par e-mail ou Google) : tout passe par Supabase. Le
  chercheur choisit ou crée un projet de recherche ; aucun serveur local ni mot de passe
  superviseur. Les téléphones envoient depuis n'importe quel réseau (voir « Passage à
  Supabase »).
- **Sans compte cloud** : **serveur local** (fichiers dans `.collect-data/`, jamais
  versionné), téléphones sur le même Wi-Fi.

## Tester en local

### Sur l'ordinateur seul

```bash
npm run dev
```

1. Ouvrir `http://localhost:3000/app/collect`, créer l'organisation avec le code
   d'installation affiché dans le terminal (mot de passe de 10 caractères au moins), une enquête, des questions, puis « Publier la version 1 ».
2. Ajouter un enquêteur : son accès s'affiche une seule fois, sous deux formes au choix :
   - **QR code** : l'enquêteur le scanne avec l'appareil photo du téléphone (l'application
     s'ouvre et le connecte) ou avec « Scanner un QR code » sur l'écran de connexion
     (`BarcodeDetector` sur Android, décodage jsQR sinon) ;
   - **code** de 12 caractères à saisir.
   Le QR code contient `…/collect#code=XXXX-XXXX-XXXX` : le fragment n'est jamais envoyé au
   serveur et l'application l'efface de l'adresse dès la lecture (`lib/collect/access-link.ts`).
   Qui détient le QR code peut se connecter : le remettre en main propre, comme le code.
3. Ouvrir `http://localhost:3000/collect` dans une autre fenêtre (ou en mode « téléphone »
   des outils de développement), saisir le code, remplir une fiche.

### Avec de vrais téléphones (même Wi-Fi)

```bash
npm run dev:lan
```

Le terminal affiche l'adresse réseau (`Network: http://192.168.x.x:3000`). Sur le
téléphone, ouvrir `http://192.168.x.x:3000/collect`. Si le téléphone n'arrive pas à se
connecter, vérifier le pare-feu de l'ordinateur (port 3000).

Limites du test en `http` sur le réseau local (règles des navigateurs, pas de DataClira) :

| Fonction | `localhost` / `https` | `http://192.168…` |
| --- | --- | --- |
| Saisie, enregistrement sur le téléphone, envoi | oui | oui |
| Saisie sans réseau, page déjà ouverte | oui | oui |
| Rouvrir l'application sans aucun réseau (service worker) | oui (build de production) | **non** |
| Installer sur l'écran d'accueil comme une vraie appli | oui | partiel (raccourci) |
| Question GPS | oui | **non** (message clair à l'enquêteur) |

Tout fonctionne dès que l'application est servie en `https` (déploiement Vercel /
Supabase, ou un tunnel https pendant les essais).

## Importer des questions

Dans une enquête, onglet « Questionnaire », bouton **Importer des questions**. Les
questions importées rejoignent le **brouillon** (à la suite, ou à la place des questions
actuelles) et se modifient ensuite comme les autres, avant publication.

| Source | Ce qui est repris |
|---|---|
| **XLSForm** (export ODK, KoboToolbox, SurveyCTO : feuilles `survey` et `choices`) | type, nom, libellé (le français d'abord si traduit), aide, obligatoire, choix ; contraintes simples (`. >= 6 and . <= 59` → bornes) ; conditions simples (`${q} = 'x'`, `> 3`, `selected(${q}, 'x')`, `!= ''`, reliées par `and`) |
| **Liste de questions** CSV / Excel (modèle téléchargeable dans la fenêtre) | colonnes `name`, `label`, `type` (`texte`, `entier`, `decimal`, `choix_unique`, `choix_multiples`, `date`, `gps`, `note`, ou types XLSForm), `required`, `choices` (`1=Oui;2=Non`, ou `Oui;Non`), `min`, `max`, `unit`, `hint`, `relevant` |
| **Fichier de données** d'une autre base (CSV, Excel, ODS) | une question par colonne : type, bornes et modalités déduits des valeurs (5 000 premières lignes) |
| **Autre questionnaire** de l'organisation | copie de son brouillon |
| **Base d'un projet** (sur cet appareil) | une question par variable du dictionnaire : libellé, type, bornes, modalités, rôle |
| **KoboToolbox / ODK Central** (jeton Kobo, ou compte ODK) | le formulaire est lu par le relais `/api/connectors` (action `definition`) : contenu XLSForm de l'API Kobo v2, ou XLSForm déposé sur ODK Central (`.xlsx` / `.xls` ; un formulaire déposé en XML seul est refusé avec un message clair). Seules les questions sont lues, jamais les réponses ; jeton et mot de passe ne sont pas enregistrés |

Ce qui ne passe pas (calculs, groupes et répétitions aplatis, `or` / `not()`, contraintes
complexes, `or_other`, types médias) est listé dans « À vérifier après l'import » : rien
n'est exécuté, rien n'est perdu en silence. Les noms de variables invalides sont corrigés
(`chef-bis` → `chef_bis`), ceux déjà pris reçoivent un suffixe (`age_2`) et les conditions
suivent. Code : `lib/collect/import-questions.ts` (tests : `import-questions.test.ts`),
fenêtre : `components/collect/import-questions-dialog.tsx`.

## Envoi et suivi en direct

- **Le téléphone n'envoie rien tout seul.** Une fiche terminée reste « prête à envoyer » :
  l'enquêteur peut la rouvrir, relire ou corriger les erreurs signalées par le contrôle,
  puis appuie sur « Envoyer ». Les mises à jour automatiques (retour du réseau, retour
  sur l'application, chaque minute) ne font que recevoir les questionnaires à jour.
- **L'écran du chercheur se met à jour seul** (pastille « En direct ») : liste des
  enquêtes et nombre de fiches, enquêteurs (dernière connexion), fiches reçues. Relecture
  toutes les 8 s tant que l'onglet est affiché, aussitôt au retour sur l'onglet ; rien en
  arrière-plan. Une notification annonce les nouvelles fiches.
- **En mode cloud, c'est instantané** : la base envoie un signal Supabase Realtime
  (« Broadcast from the database », canal privé `collect:{projet}`, migration
  `20261216110000_collect_live.sql`) à chaque fiche reçue, enquête ou enquêteur modifié.
  Le signal ne contient aucune donnée ; seuls les membres qui voient le projet peuvent
  l'écouter (politique sur `realtime.messages`), et l'écran relit avec ses droits. La
  relecture périodique reste en secours (toutes les 60 s quand le canal est ouvert).
  Les partitions quotidiennes de `realtime.messages` sont créées par le service Realtime
  lui-même (le rôle `postgres` ne peut pas les créer), à sa première connexion à la base
  puis chaque jour. Sur un projet neuf, tant qu'aucun client ne s'est connecté, il n'y en
  a pas et `realtime.send` échoue sans bruit (simple avertissement) : un appel à l'API
  HTTP `POST /realtime/v1/api/broadcast` avec `"private": true` suffit à les faire créer
  (fait en production le 16/12). Une panne de Realtime ne bloque jamais l'écriture d'une
  fiche.

## Contrôle qualité automatique

Sur des dizaines de milliers de fiches, on ne relit pas ligne par ligne. Le téléphone
bloque déjà la saisie d'une question obligatoire vide et d'un nombre hors des bornes
min/max du formulaire. Le carton « Contrôle qualité automatique » (onglet « Données
reçues », `lib/collect/quality.ts`) refait ensuite, à chaque arrivée et sur **toutes**
les fiches, les contrôles qui restent :

- **Cases vides par question** : comptées seulement là où la question a été posée
  (présente dans la version du formulaire et visible selon ses conditions). Une question
  vide dans plus de 5 % des fiches est signalée.
- **Valeurs hors bornes** (min/max du formulaire, utile pour les fiches d'anciennes
  versions) et **valeurs aberrantes** : au-delà de Q1 − 3 × IQR ou Q3 + 3 × IQR (règle de
  Tukey, « extrêmes »), à partir de 20 réponses.
- **Fiches trop rapides** : durée de saisie sous le tiers de la médiane (dès 10 fiches).
- **Par enquêteur** : part de cases vides, valeurs à vérifier, fiches trop rapides, pour
  voir qui former ou recontacter en premier.

La liste des valeurs à vérifier (2 000 au plus, 50 par page, filtre par question) se
télécharge en CSV ; en mode cloud, « Demander une correction » ouvre directement la
demande décrite ci-dessous. Le calcul tient en une passe : 100 000 fiches en moins d'une
demi-seconde. Après import dans un projet, le moteur d'anomalies de l'atelier s'applique
aussi.

## Demandes de correction (données aberrantes)

En mode cloud, une valeur douteuse repérée dans les fiches reçues repart sur le terrain
(migration `20261216120000_submission_queries.sql`) :

1. **Signaler** (onglet « Données reçues », colonne « Contrôle ») : on coche les
   questions à revoir, on écrit un message, et on choisit qui corrige. Par défaut,
   l'enquêteur qui a saisi la fiche ; sinon un autre enquêteur actif du projet (s'il
   est indisponible). Signaler : analyst et plus ; choisir un autre enquêteur, valider,
   redemander, confier à un autre : researcher et plus. Une seule demande en cours par fiche.
2. **Sur le téléphone**, la demande apparaît dans « Corrections demandées » à la
   synchronisation suivante (ouverture, retour du réseau, chaque minute). L'enquêteur voit
   le message, les questions signalées avec la valeur enregistrée, le reste de la fiche
   en lecture, puis corrige ou confirme la valeur avec une note. Comme une fiche, la
   correction est gardée sur le téléphone et ne part qu'avec « Envoyer ».
3. **Le chercheur** voit la réponse arriver en direct (ancienne → nouvelle valeur, note)
   et **valide**, **redemande** (nouveau message, éventuellement à un autre enquêteur),
   ou **annule**. Une demande encore ouverte peut être **confiée à un autre enquêteur** :
   elle disparaît du premier téléphone et apparaît sur celui du second, avec le nom de qui
   a saisi la fiche.

La fiche reçue n'est **jamais modifiée** : les corrections validées s'appliquent
par-dessus, dans l'ordre de validation, dans l'aperçu (valeurs corrigées en vert) et à
l'import dans un projet. L'historique des demandes reste dans `submission_queries`.
Le serveur local (mode sans compte) n'a pas encore cette fonction.

## Sécurité et absence de perte

Sur le téléphone :

- chaque réponse est écrite dans le stockage du téléphone (IndexedDB) **dès qu'elle
  change**, avec des transactions « durables » : batterie vide, appel entrant ou
  fermeture de l'onglet ne font rien perdre ;
- l'application demande au navigateur un stockage **persistant** (non effacé quand
  la mémoire manque) ;
- une fiche reçoit un identifiant unique (UUID) à sa création, puis une **empreinte
  SHA-256** quand elle est terminée ;
- une fiche n'est **jamais effacée automatiquement** : elle passe « envoyée » seulement
  après l'accusé de réception du serveur ; l'enquêteur peut ensuite effacer les fiches
  envoyées s'il le souhaite ;
- chaque version de questionnaire reçue est gardée : un brouillon commencé sur la
  version 1 se termine sur la version 1, même si la version 2 est publiée entre-temps ;
- se déconnecter ne supprime rien ; un téléphone peut servir à plusieurs enquêteurs ;
- **Sauvegarder** (fichier) : export JSON complet, que le superviseur importe depuis
  « Collecte terrain » si un téléphone ne peut pas envoyer.

Sur le serveur :

- un envoi déjà reçu (même identifiant, même empreinte) est reconnu (« duplicate ») :
  l'enquêteur peut réessayer autant que nécessaire, jamais de doublon ;
- une fiche modifiée ou abîmée en route (empreinte différente) est refusée et **reste
  sur le téléphone** ; même identifiant avec un autre contenu = conflit, refusé ;
- rien n'est jeté : enquête fermée, version inconnue ou valeur hors bornes → la fiche
  est gardée avec le statut « à vérifier » ;
- écriture atomique (fichier temporaire + `fsync` + renommage, copie `.bak`), fiches en
  ajout seul (`.jsonl`), écrites sur le disque **avant** l'accusé de réception ;
- superviseur : mot de passe haché (scrypt), session signée (cookie `httpOnly`,
  `SameSite=Strict`, 12 h) ; enquêteur : code d'accès de 12 caractères stocké seulement
  sous forme d'empreinte HMAC, jeton signé de 30 jours, révocable (« Retirer l'accès »,
  « Nouveau code ») ; 8 essais ratés par quart d'heure au plus ; contrôle d'origine sur
  toutes les écritures ;
- première configuration protégée par un **code d'installation** : sans lui, la première
  personne qui ouvre `/app/collect` (par exemple sur le même Wi-Fi) deviendrait
  superviseur. Le code est affiché dans le terminal du serveur (ligne « Code
  d'installation : … ») ou fixé par `COLLECT_SETUP_CODE` ; il ne sert plus ensuite ;
- limite des essais : l'adresse du client n'est lue dans `x-forwarded-for` que derrière
  un proxy de confiance (`DATACLIRA_TRUST_PROXY=1`, Vercel reconnu automatiquement).
  Sinon tous les clients partagent un compteur (32 échecs par quart d'heure) : la limite
  ne peut plus être contournée en inventant une adresse.

Variables d'environnement facultatives :

- `COLLECT_DATA_DIR` : dossier des données (défaut `.collect-data/`) ;
- `COLLECT_SECRET` : clé de signature des sessions (sinon générée dans
  `.collect-data/secret.key`, droits 600) ;
- `COLLECT_SETUP_CODE` : code d'installation (sinon tiré au hasard dans
  `.collect-data/setup-code` et affiché dans le terminal) ;
- `DATACLIRA_TRUST_PROXY` : `1` derrière un proxy qui ajoute l'adresse du client.

## Passage à Supabase

Décision : [ADR 0010](adr/0010-collecte-multi-tenant.md). Schéma :
`supabase/migrations/20261214090000_field_collection.sql`, décrit dans
[DATABASE.md](DATABASE.md) §3.2. (L'ancien `supabase/collect.sql` est obsolète.)

| Local | Supabase |
| --- | --- |
| superviseur | membre `researcher` (ou plus) de l'organisation |
| enquêteur (code d'accès) | `field_agents` : code échangé contre une session anonyme (`claim_field_access`) |
| enquête | `surveys`, rattachée à un projet de recherche |
| version publiée | `survey_versions` (immuable) |
| attribution | `survey_assignments` |
| fiche | `submissions` (`id` = UUID du téléphone, `checksum`, `seq`, `status`) |
| — | lien public optionnel (`set_survey_public_access`, `submit_public`) |

En place depuis le 16/12 : écran chercheur `lib/collect/cloud/admin.ts` (sert les mêmes
chemins que `/api/collect/admin/*`), téléphone `lib/collect/client/cloud.ts`. Une session
de téléphone créée avant (serveur local) reste en mode local jusqu'à la déconnexion ; les
nouvelles connexions vont sur Supabase dès que les comptes sont activés. Prérequis en
production : connexions anonymes activées dans Supabase (Authentication → Sign In /
Providers), et de préférence le CAPTCHA (`NEXT_PUBLIC_HCAPTCHA_SITE_KEY`).

Les téléphones appellent Supabase directement (`receive_submissions(lot)`), sans passer
par Vercel. La base recalcule l'empreinte SHA-256, reconnaît les doublons et répond un
accusé par fiche, comme le serveur local. La liste de problèmes envoyée par le téléphone
n'est pas crue : le contrôle des réponses est refait à l'import.

Tester le schéma sans Docker :

```bash
bash scripts/pgtap-local/run.sh
```
