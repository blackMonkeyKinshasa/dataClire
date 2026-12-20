# 0026 — Budget prévisionnel, apports et utilisations, logo dans les rapports

- **Statut** : Proposé
- **Date** : 2026-12-20
- **Décideurs** : équipe DataClira
- **Remplace / Remplacé par** : complète 0021 (gestion financière)

## Contexte

- Les rapports financiers (ADR 0021) suivaient l'exécution : prévu et réalisé, trésorerie,
  rapport au bailleur, journal.
- Deux besoins restaient :
  - présenter le **budget prévisionnel** seul, avant ou pendant le projet (proposition au
    bailleur, revue avec les collaborateurs) ;
  - rendre compte des **apports et des utilisations** des fonds à n'importe quelle date de
    l'exercice, comme un relevé.
- Les documents envoyés aux bailleurs n'avaient pas l'identité de l'organisation.

## Décision

- Onglet Rapports du budget : deux types de rapport en plus, en PDF (impression), Word et
  Excel.
- **Budget prévisionnel** :
  - présentation, puis récapitulatif par catégorie (montant, part du budget, graphique) ;
  - détail des postes : quantité, coût unitaire, montant, enquête, source, période ;
    sous-total par catégorie et total général ;
  - plan de financement avec le besoin restant à financer ;
  - versements attendus, puis visa ;
  - la période choisie ne s'applique pas : le rapport présente le plan entier.
- **Apports et utilisations des fonds** :
  - période libre : mois, trimestre, année, ou « Du … Au … ». Sans date de début, le relevé
    part du début du projet et s'arrête à la date choisie ;
  - solde d'ouverture = versements reçus − dépenses payées avant la période ;
  - puis chaque apport reçu et chaque dépense payée, dans l'ordre des dates, avec le solde
    après chaque opération, et le solde de clôture ;
  - les dépenses engagées non payées sont rappelées à part : elles ne sont pas encore
    sorties de la caisse ;
  - totaux par source et par catégorie ;
  - filtre facultatif sur une source de financement, pour le rapport à un bailleur.
- **Logo** :
  - en tête du PDF et du Word de tous les rapports financiers, portefeuille compris ;
  - par défaut, le logo de l'organisation (ADR 0016), sinon une image choisie pour le
    rapport (PNG, JPEG ou WebP, réduite en PNG sur l'appareil) ;
  - une case permet de l'enlever ;
  - l'Excel reste sans logo, pour rester un tableau à recalculer.

## Conséquences

- Aucune migration : les rapports sont calculés dans le navigateur à partir des données
  du budget déjà chargées.
- L'image choisie pour un rapport n'est pas enregistrée : le logo durable se règle dans
  l'organisation.

## Fichiers

- `lib/budget/finance-report.ts` : `forecastSections`, `fundsOperations`,
  `operationsSections`, `PERIODLESS_REPORTS`. Tests dans
  `lib/budget/finance-report.test.ts`.
- `lib/engine/report-export.ts` et `lib/engine/report-print.ts` : `ReportModel.logo`.
- `lib/engine/report-logo.ts` : conversion du logo ; `lib/organisations/logo.ts` :
  `orgLogoPath`.
- Écran : `components/monitoring/org/finance.tsx` (`ReportsPanel`, `ReportLogoPicker`).
- E2E : `e2e/finance-local-stack.spec.ts`.
