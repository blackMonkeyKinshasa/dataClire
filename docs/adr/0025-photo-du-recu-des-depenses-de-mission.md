# 0025 — Photo du reçu des dépenses de mission

- **Statut** : Proposé
- **Date** : 2026-12-20
- **Décideurs** : équipe DataClira
- **Remplace / Remplacé par** : complète 0023 (missions de terrain)

## Contexte

- Le superviseur déclare ses dépenses de mission depuis son téléphone (ADR 0023).
- Le chercheur les acceptait sur la seule parole du superviseur : le reçu papier restait
  dans la poche du superviseur jusqu'au retour, ou se perdait.
- Sur le terrain, le réseau est rare et lent (3G, coupures).

## Décision

- **Sur le téléphone** :
  - le superviseur photographie le reçu (appareil photo ou galerie) en déclarant la
    dépense ;
  - il peut aussi ajouter la photo plus tard, tant que la dépense n'est pas examinée ;
  - la photo est réduite sur le téléphone : JPEG, 1 600 px au plus sur le grand côté,
    souvent moins de 300 Ko ;
  - hors réseau, la photo attend dans IndexedDB, avec sa propre file d'envoi. Elle part
    après la dépense, puis `field_mission_expense_receipt` la rattache ;
  - repères affichés : « Photo du reçu jointe » ou « Photo du reçu en attente de réseau ».
- **Stockage** :
  - bucket privé `mission-receipts`, JPEG seulement, 5 Mio au plus ;
  - chemin `{superviseur}/{client_id de la dépense}.jpg` : un fichier par dépense ;
  - renvoyer une photo après une coupure ne crée pas de doublon.
- **Droits sur les fichiers** (`can_access_mission_receipt`) :
  - le superviseur dépose ou retire la photo d'une de ses dépenses encore à examiner ;
  - il relit ses propres photos ;
  - les chercheurs du projet (rôle researcher et plus) lisent toutes les photos.
- **Chez le chercheur** (onglet « Missions terrain ») :
  - vignette de la photo, qui s'ouvre en grand (URL signée valable une heure) ;
  - « Sans photo du reçu » signale une dépense à examiner sans reçu.
- **À l'acceptation** : l'application copie la photo parmi les pièces justificatives de la
  dépense créée dans le projet (`expense_receipts`, fichier `recu-MIS-….jpg`). Le reçu suit
  ainsi la dépense dans le budget et les rapports financiers.
- **Rapport de mission** : le tableau des dépenses gagne une colonne « Photo du reçu ».

## Conséquences

- Le chercheur voit le reçu avant d'accepter une dépense.
- La dépense acceptée garde sa pièce justificative dans le budget, sans ressaisie.
- La photo d'une dépense examinée ne change plus : ni dépôt ni retrait.
- Retirer une dépense retire d'abord sa photo.
- Si la copie échoue à l'acceptation, la dépense reste acceptée et un message invite à
  joindre la pièce depuis l'onglet Dépenses.
- Limites :
  - une seule photo par dépense ;
  - un format HEIC que le navigateur ne sait pas lire est refusé, avec un message.

## Fichiers

- Migration `supabase/migrations/20261231090000_mission_receipts.sql`.
- Tests `supabase/tests/database/25_mission_receipts.test.sql` (24 tests).
- Code :
  - `lib/budget/receipt-photo.ts` (réduction, file, IndexedDB) et ses tests ;
  - `lib/collect/client/cloud.ts` (`cloudMissionReceipt`) ;
  - `lib/budget/missions-client.ts` (`missionReceiptUrl`, `copyMissionReceipt`).
- Écrans :
  - `components/collect/field/field-missions.tsx` (téléphone) ;
  - `components/monitoring/org/missions.tsx` (chercheur).
- E2E : `e2e/field-missions-local-stack.spec.ts`.
