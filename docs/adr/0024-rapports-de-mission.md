# 0024 — Rapports de mission des superviseurs

- **Statut** : Proposé
- **Date** : 2026-12-20
- **Décideurs** : équipe DataClira
- **Remplace / Remplacé par** : complète 0023 (missions de terrain)

## Contexte

- Le superviseur en mission (ADR 0023) rend compte à son supérieur : ce qui a été fait,
  les résultats, les difficultés et ce qu'il recommande.
- Ce compte rendu circulait hors de l'application (messages, papier) et restait séparé de
  l'argent remis et des dépenses de la mission.

## Décision

- **Rédaction sur le téléphone**, dans la carte de chaque mission (« Rapports à mon
  supérieur ») :
  - type : rapport intermédiaire ou final (proposé selon les dates de la mission) ;
  - période couverte, puis quatre rubriques : activités réalisées (obligatoire),
    résultats et avancement, difficultés et solutions, recommandations et prochaines
    étapes ;
  - le brouillon est gardé sur le téléphone à chaque frappe (« Reprendre le brouillon ») ;
  - hors réseau, le rapport attend dans la file du téléphone (`client_id` contre les
    doublons) ;
  - possible aussi après la clôture de la mission (rapport final).
- **Examen par le supérieur** (rôle researcher et plus, onglet « Missions terrain ») :
  - le rapport s'affiche dans la mission ; notification `budget.mission_report` ;
  - « Approuver » (avis facultatif) ou « Demander des compléments » (motif obligatoire) ;
  - le superviseur voit l'avis ; s'il doit compléter, il reprend son rapport, le modifie
    et le renvoie : même rapport, version + 1, de nouveau « à examiner ».
- **Export Word et PDF** : rubriques du rapport, plus la situation financière de la
  mission calculée à l'export (enveloppe, avances, dépenses acceptées, en attente,
  refusées, reliquat, solde), le détail des dépenses et des avances, l'avis du supérieur
  et des lignes de visa.
- Garde-fous : un rapport ne se modifie que s'il a été renvoyé pour compléments ; le
  téléphone n'écrit jamais la table, seulement les fonctions ; 20 rapports par jour et par
  superviseur ; examens journalisés (`budget.mission_report_*`).

## Conséquences

- Le compte rendu de mission et l'argent de la mission sont dans le même document.
- Le supérieur suit les rapports à examiner avec les dépenses (indicateur « À examiner »).
- Pas de photo jointe au rapport pour l'instant.

## Fichiers

- Migration `supabase/migrations/20261230090000_mission_reports.sql`, tests
  `supabase/tests/database/24_mission_reports.test.sql` (32 tests).
- `lib/budget/mission-report.ts` (libellés, brouillon, file, modèle d'export) + tests.
- Écrans : `components/collect/field/field-missions.tsx` (téléphone),
  `components/monitoring/org/missions.tsx` (supérieur).
- E2E : `e2e/field-missions-local-stack.spec.ts`.
