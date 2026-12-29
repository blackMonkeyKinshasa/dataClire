# Architecture Decision Records

Une décision structurante = un fichier `NNNN-titre.md`, jamais réécrit après acceptation :
on le remplace par un nouvel ADR (`Remplace : NNNN`).

Statuts : **Proposé** → **Accepté** / **Rejeté** → éventuellement **Remplacé**.
Les ADR marqués *Validation CTO requise* touchent le schéma de base ou la production :
ils ne passent en **Accepté** qu'après accord explicite du CTO.

| # | Décision | Statut |
| --- | --- | --- |
| [0001](0001-monolithe-python-modulaire.md) | Monolithe Python modulaire (API + workers, une image) | Proposé |
| [0002](0002-rls-source-unique-autorisation.md) | RLS PostgreSQL comme source unique d'autorisation | Proposé |
| [0003](0003-local-first-conserve.md) | Le mode local-first est conservé comme mode « données sensibles » | Proposé |
| [0004](0004-dsl-operations-et-conformite.md) | Langage d'opérations versionné + tests de conformité TS ↔ Polars | Proposé |
| [0005](0005-file-de-taches-postgres.md) | File de tâches dans PostgreSQL (pgmq) avant Redis | Proposé |
| [0006](0006-migrations-supabase-source-unique.md) | Migrations Supabase comme source unique du schéma | Accepté (Prisma retiré) |
| [0007](0007-modele-multi-tenant-et-versions.md) | Organisations + versions de datasets, données hors PostgreSQL | Accepté |
| [0008](0008-ia-proposition-uniquement.md) | L'IA propose des opérations, ne les exécute jamais | Proposé |
| [0009](0009-place-de-rust.md) | Rust : noyaux WASM aujourd'hui, plugins Polars partagés au cas par cas | Accepté |
| [0013](0013-publications.md) | Publications : instantané nettoyé, 90 % pour le public, lecture sans rien garder | Proposé |
| [0014](0014-verification-des-organisations.md) | Vérification des organisations : examen humain, badge, mention sur les publications | Proposé |
| [0015](0015-tableaux-de-bord.md) | Tableaux de bord par rôle : mesures, raisons, actions ; console de la plateforme | Proposé |
| [0016](0016-site-public-et-logos.md) | Site public : pied de page réglable, logos d'organisation, vitrine de l'accueil | Proposé |
| [0017](0017-equipe-assistance-budget-pseudonymes.md) | Droits par membre et rôles en lot, assistance (tickets), budget par projet, pseudonymes des enquêteurs | Proposé |
| [0018](0018-notifications-jaime-partage.md) | Notifications centrales, « j'aime », enregistrements et partage des publications | Proposé |
| [0019](0019-equipes-par-enquete.md) | Plusieurs superviseurs par enquête, chacun avec son équipe | Proposé |
| [0020](0020-organisation-facultative-invitations.md) | Organisation facultative, invitations par e-mail, personnes de terrain de l'organisation | Proposé |
| [0021](0021-gestion-financiere.md) | Gestion financière : financement, trésorerie, planification, contrôle interne, rapports | Proposé |
| [0022](0022-signalements-de-terrain.md) | Signalements de terrain et information du superviseur | Proposé |
| [0023](0023-missions-de-terrain.md) | Missions de terrain : enveloppe, avances et dépenses des superviseurs | Proposé |
| [0024](0024-rapports-de-mission.md) | Rapports de mission des superviseurs | Proposé |
| [0025](0025-photo-du-recu-des-depenses-de-mission.md) | Photo du reçu des dépenses de mission | Proposé |
| [0026](0026-rapports-budgetaires-et-logo.md) | Budget prévisionnel, apports et utilisations, logo dans les rapports | Proposé |
| [0027](0027-correcteur-orthographique.md) | Correcteur orthographique des champs de saisie | Proposé |
| [0028](0028-projets-par-compte-et-reprise-cloud.md) | Projets par compte et reprise sur un autre ordinateur | Proposé |
| [0029](0029-controle-de-securite-decembre-2026.md) | Contrôle de sécurité et de charge (décembre 2026) | Proposé |
| [0030](0030-quotas-et-renvoi-sans-doublon.md) | Quotas de fiches et renvoi d'une fiche sans doublon | Proposé |
| [0031](0031-mode-grand-volume.md) | Mode grand volume côté serveur | Proposé |
| [0032](0032-recensement-zones.md) | Recensement : zones, couverture, doublons de ménages, export par zone | Proposé |
| [0033](0033-conduite-de-campagne.md) | Conduite de campagne : limite par enquêteur, envoi étalé, photos compressées, guide de dimensionnement et test de charge | Proposé |
| [0034](0034-fichiers-joints.md) | Questions à fichier joint (photo, signature, dessin, photo annotée, son, vidéo, fichier) : envoi après la fiche, espace privé, import XLSForm | Proposé |
| [0035](0035-suivi-de-patients.md) | Suivi de patients et de cohortes : dossiers importés avec leurs visites passées, patient choisi ou inscrit sur le téléphone, retards, évolution | Proposé |

Modèle : [template.md](template.md).
