# 0021 — Gestion financière des projets : financement, trésorerie, planification, contrôle, rapports

- **Statut** : Proposé
- **Date** : 2026-12-20
- **Décideurs** : équipe DataClira
- **Remplace / Remplacé par** : complète 0017 (budget par projet)

## Contexte

Le budget de l'ADR 0017 compare le prévu et le dépensé. Pour piloter un projet comme
le ferait un directeur administratif et financier, il manque :

- **les ressources** : qui finance, combien, quand l'argent arrive (sans cela, pas de
  trésorerie ni de rapport au bailleur) ;
- **le temps** : dates du projet, rythme de décaissement prévu ; sans elles, impossible
  de dire si 40 % dépensés est « en avance » ou « en retard » ;
- **les engagements** : une commande signée réserve le budget avant d'être payée ;
- **le contrôle interne** : seuil d'approbation, séparation des tâches, justificatifs ;
- **des rapports** à remettre à la direction et aux bailleurs (PDF, Word, Excel).

## Décision

Migration `20261227090000_finance_planning.sql`, mêmes droits que le budget
(`can_manage_field` : chercheur et plus, sur un projet lisible) :

| Élément | Contenu |
|---|---|
| `project_budgets` | + `starts_on`, `ends_on` (période du projet), `approval_threshold` |
| `funding_sources` | bailleur, contrat, fonds propres, prêt, nature : montant accordé, n° de convention, frais de gestion autorisés (0–50 % des coûts directs) |
| `funding_tranches` | échéancier : date et montant attendus, puis date et montant reçus |
| `budget_lines` | + `funding_id` (financé par), `starts_on` / `ends_on` (période de décaissement) |
| `project_expenses` | + `funding_id` (imputée à), `status` (`committed` engagée / `paid` payée, défaut `paid` : rien ne change pour l'existant), `approved_by` / `approved_at` |
| `approve_expense(id)` | administrateur ou propriétaire, **jamais la personne qui a saisi la dépense** ; journalisé (`budget.expense_approved`). Changer montant, catégorie, source, date ou libellé annule l'approbation (déclencheur). Les colonnes d'approbation ne sont pas modifiables directement. |
| Journal | `budget.funding_*`, `budget.tranche_*` dans `audit_logs` |

Calculs purs dans `lib/budget/finance.ts` (testés, au centime) :

- **Exécution** = payé / prévu ; **engagement** = (payé + engagé) / prévu ;
  **disponible** = prévu − payé − engagé ; comparés au **temps écoulé**.
- **Plan de décaissement** : chaque prévision répartie à parts égales sur ses mois
  (sa période, sinon celle du projet).
- **Plan de trésorerie** mensuel : solde réel (reçu − payé) jusqu'au mois d'arrêté ;
  solde projeté ensuite (− engagements, + versements attendus — un versement en retard
  est attendu le mois d'arrêté —, − reste du plan ; le retard pris sur le plan est
  réparti sur les mois restants, l'avance est retranchée des mois suivants).
- **Rythme** : dépense mensuelle moyenne des 90 derniers jours ; **autonomie** de
  trésorerie et date d'épuisement ; **coût final estimé** = payé ÷ temps écoulé (à
  partir de 15 % du temps), jamais sous l'engagé.
- **Alertes avec action recommandée**, triées critique → à surveiller → information :
  budget ou catégorie dépassés, catégorie à 90 %, dépenses sans prévision, dépassement
  prévu au rythme actuel, avance ou sous-exécution par rapport au calendrier, budget non
  couvert, versement en retard, trésorerie négative ou insuffisante à venir, moins de deux
  mois d'autonomie, accord d'un bailleur dépassé, frais de gestion au-delà du plafond,
  dépenses à approuver, paiements sans justificatif, engagements de plus de 45 jours,
  dépenses hors période, dépenses sans source, reliquat en fin de projet.
- **Portefeuille** : tous les projets de l'organisation, totaux par devise (jamais
  additionnées entre elles), projets en alerte critique d'abord.

Interface (onglet « Budget » de `/app/organisation`, par projet) : **Pilotage**
(indicateurs, alertes et actions, trésorerie mois par mois, courbe d'exécution),
**Budget et dépenses** (prévisions financées et étalées, dépenses engagées ou payées,
approbation), **Financement** (sources, échéancier, « Marquer reçu »),
**Planification** (dates, seuil, plan de trésorerie), **Rapports**.

Rapports (`lib/budget/finance-report.ts`, sur les exportateurs communs
`lib/engine/report-export` / `report-print`) en **PDF** (impression), **Word** et
**Excel**, pour une période (mois ou trimestre précédent, année en cours, période
choisie ou cumul) :

1. Rapport de gestion financière complet (synthèse rédigée, alertes et actions,
   indicateurs, exécution par catégorie et par poste, financement, trésorerie, contrôle
   interne, visa) ;
2. Suivi budgétaire prévu / réalisé (période et cumul) ;
3. Plan de trésorerie ;
4. Rapport financier au bailleur (une source : convention, fonds reçus, utilisation par
   catégorie, solde, journal des dépenses imputées, visa) ;
5. Journal des dépenses (statut, approbation, justificatifs ; agents par pseudonyme) ;
6. Portefeuille des projets de l'organisation.

## Conséquences

- Sans la migration, l'application garde le budget de l'ADR 0017 seul (lecture de
  repli si les nouvelles colonnes manquent).
- Les montants des tableaux exportés sont des nombres (la devise est dans l'en-tête de
  colonne) : les fichiers Excel restent calculables.
- Une seule devise par projet : pas de conversion ; le portefeuille totalise par devise.
- Le rôle « approbateur » est celui d'administrateur ; un rôle financier dédié pourra
  venir plus tard sans changer le modèle.
- Tests : `21_finance_planning` (pgTAP, 36), `lib/budget/finance.test.ts`,
  `lib/budget/finance-report.test.ts`, `e2e/finance-local-stack.spec.ts`.
