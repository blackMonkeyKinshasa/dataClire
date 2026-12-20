# 0023 — Missions de terrain : enveloppe, avances et dépenses des superviseurs

- **Statut** : Proposé
- **Date** : 2026-12-20
- **Décideurs** : équipe DataClira
- **Remplace / Remplacé par** : complète 0021 (gestion financière) et 0019 (superviseurs)

## Contexte

- Les superviseurs sont le plus souvent sur le terrain. Ils gèrent de l'argent pour le
  compte de l'organisation : transport, per diem, crédit, compensations des participants…
- L'organisation leur confie une mission (une affectation) et lui attribue un budget.
- Jusqu'ici, ces dépenses étaient saisies après coup par le chercheur, sans lien avec la
  personne qui avait l'argent en main ni avec ce qui lui avait été remis.

## Décision

- **Mission** (`field_missions`), créée dans l'onglet « Missions terrain » du budget du
  projet (rôle researcher et plus, comme la gestion du terrain) :
  - un superviseur actif de l'organisation, un intitulé, un lieu, des dates, une enquête
    (facultative) et une **enveloppe** ;
  - une ligne de budget et une source de financement facultatives, reprises par les
    dépenses acceptées.
- **Avances** (`mission_advances`) : l'argent remis au superviseur (espèces, mobile money,
  virement, autre ; référence de l'opération). Pas d'avance sur une mission clôturée.
- **Dépenses déclarées sur le téléphone** (`mission_expenses`) :
  - date, catégorie, objet, montant, bénéficiaire ;
  - hors réseau, la dépense reste sur le téléphone et part au retour du réseau
    (file d'attente commune `lib/collect/outbox.ts`, `client_id` contre les doublons) ;
  - le superviseur peut retirer une dépense tant qu'elle n'est pas examinée ;
  - notification `budget.mission_expense` aux chercheurs.
- **Examen** (`review_mission_expense`) :
  - acceptée : elle devient une **dépense payée du projet** (`project_expenses`, libellé
    « Mission … : … », référence `MIS-…`, ligne, source et enquête de la mission) et entre
    dans le pilotage, les alertes et les rapports financiers ;
  - refusée : le motif est obligatoire et le superviseur le voit sur son téléphone.
- **Solde** (`close_mission`) : impossible tant qu'une dépense attend l'examen. Le solde
  vaut avances − dépenses acceptées − reliquat rendu ; l'écran propose le reliquat à rendre
  (ou le montant à rembourser au superviseur). `reopen_mission` rouvre une mission.
- Le téléphone du superviseur montre ses missions ouvertes (et celles clôturées depuis
  moins de 90 jours) : enveloppe, avances reçues, accepté, en attente, reste, argent en main.
- Garde-fous : mission supprimable seulement sans dépense acceptée ; toutes les opérations
  sont journalisées (`budget.mission_*` dans `audit_logs`) ; 100 dépenses par jour et par
  superviseur ; le téléphone ne lit jamais les tables, seulement les fonctions.

## Conséquences

- L'argent confié au terrain est suivi de la remise au solde, par personne et par mission.
- Les dépenses du terrain arrivent dans le budget sans double saisie.
- Les enquêteurs n'ont pas de mission : l'argent passe par leur superviseur.
- Pas de pièce jointe (photo du reçu) sur le téléphone pour l'instant : le reçu peut être
  joint à la dépense du projet une fois acceptée.

## Fichiers

- Migration `supabase/migrations/20261229090000_field_missions.sql`, tests
  `supabase/tests/database/23_field_missions.test.sql` (38 tests).
- Calculs `lib/budget/missions.ts` (+ tests), accès `lib/budget/missions-client.ts`.
- Écrans `components/monitoring/org/missions.tsx` (chercheur) et
  `components/collect/field/field-missions.tsx` (téléphone du superviseur).
- E2E `e2e/field-missions-local-stack.spec.ts`.
