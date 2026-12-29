# 0017 — Équipe, assistance, budget par projet, pseudonymes des enquêteurs

- **Statut** : Proposé
- **Date** : 2026-12-20
- **Décideurs** : équipe DataClira
- **Remplace / Remplacé par** : complète 0010 (collecte), 0011 (supervision) et 0015 (tableaux de bord)

## Contexte

- Un propriétaire ne voyait pas, membre par membre, ce que chacun peut faire, et changeait
  les rôles un par un.
- Aucun moyen dans l'application de signaler un problème ni de demander une fonctionnalité
  ou un graphique ; l'équipe DataClira n'avait aucune vue d'ensemble de ces demandes.
- Les dépenses d'une enquête (salaires, transport, matériel…) étaient suivies hors de
  l'outil, dans des tableurs.
- Le nom réel de l'enquêteur partait dans la colonne `_enumerator` du jeu de données
  importé, puis dans les exports et les publications.

## Décision

- **Droits** : 13 droits, chacun avec un rôle minimal (`lib/monitoring/roles.ts`,
  `privileges()`), affichés pour chaque membre (« Droits : x sur 13 ») et dans le tableau
  « Qui peut faire quoi ». Le texte suit les fonctions SQL, qui restent la seule règle.
- **Rôles en lot** : `change_member_roles(org, users[], role)` (500 au plus) appelle
  `change_member_role` pour chacun, dans une seule transaction : tout ou rien. Mêmes règles
  qu'à l'unité : un admin ne touche pas aux admins ni aux propriétaires ; il reste toujours
  au moins un propriétaire.
- **Assistance** : tables `support_tickets` et `support_ticket_messages`, aucune écriture
  directe. Tout compte (pas une session de collecte anonyme) crée un ticket (10 par jour) :
  problème, fonctionnalité, graphique, question, compte, autre ; page d'origine gardée.
  L'auteur voit ses tickets ; l'équipe DataClira (`observer`, aal2) les voit tous, les
  ouvre en onglet « Assistance » de `/admin` avec chiffres et part par type. Le `support`
  change l'état, la priorité, prend le ticket (journal de la plateforme) et répond ; les
  **notes internes** ne sont jamais montrées à l'auteur, ni le nom de la personne qui
  répond (« Équipe DataClira »). Un membre de l'équipe qui écrit son propre ticket est
  traité comme un auteur.
- **Budget** : tables séparées des enquêtes et des fiches — `project_budgets` (devise),
  `budget_lines` (prévisions : quantité × coût unitaire), `project_expenses` (dépenses,
  liées ou non à une prévision, une enquête, un agent de terrain). Lecture et écriture
  pour researcher et plus, sur un projet lisible. Chaque changement est journalisé
  (`budget.*` dans `audit_logs`, avec le montant). Onglet « Budget » de
  `/app/organisation` : prévu, dépensé, reste, salaires, par catégorie, par enquête, par
  mois, par agent (pseudonyme), export CSV.
- **Pseudonymes** : chaque agent de terrain reçoit à sa création un pseudonyme
  (`ENQ-XXXX` ou `SUP-XXXX`, alphabet sans caractères ambigus), unique dans le projet,
  tiré par la base et jamais modifiable. Le jeu de données importé, les exports, le
  budget et les graphiques n'utilisent que lui ; le nom reste dans l'écran de l'équipe de
  terrain (researcher et plus). `project_agent_pseudonyms` le donne aux analystes.
  Le mode local suit la même règle (pseudonyme ajouté aux enquêteurs existants).

## Alternatives écartées

- Budget dans les métadonnées de l'enquête : mélange les finances et les données
  collectées, et un analyste verrait les salaires.
- Pseudonyme saisi à la main : risque d'y retrouver le nom.
- Outil d'assistance externe : les demandes de graphiques doivent rester au plus près de
  l'écran qui les motive, sans compte tiers.

## Conséquences

- Les jeux de données déjà importés gardent l'ancienne colonne ; un nouvel import la
  remplace par les pseudonymes.
- Migration `20261222090000_team_support_budget.sql` (82 tests pgTAP), appliquée sur
  clera_prod le 20/12 (le code lit `field_agents.pseudonym`).

## Addendum (20/12) : pièces justificatives

- Chaque dépense peut porter jusqu'à **dix pièces** (facture, reçu, bon de caisse) :
  PDF, JPEG, PNG ou WebP, **10 Mo au plus**. Elles se joignent dans le formulaire de
  dépense ou plus tard depuis la colonne « Justificatifs » ; un bandeau signale les
  dépenses sans pièce et l'export CSV en donne le nombre.
- Fichiers dans le bucket **privé** `budget-receipts`, chemin
  `{org}/{projet}/{dépense}/{uuid}.{ext}` ; les politiques de `storage.objects` passent
  par `can_access_receipt_path` (même règle que le budget : researcher et plus).
  La ligne `expense_receipts` n'est créée que par `add_expense_receipt`, qui vérifie que
  l'objet existe et lit son type et sa taille dans le stockage (pas dans le navigateur).
- Ouverture par **URL signée de 5 minutes** : aucun lien durable ne circule.
- Ajout et retrait entrent dans `audit_logs` (`budget.receipt_added`,
  `budget.receipt_removed`). Supprimer une dépense retire d'abord ses fichiers, puis la
  ligne (cascade). Si le navigateur échoue entre l'envoi et l'enregistrement, un fichier
  orphelin peut rester dans le bucket : il n'est lisible par personne d'autre que l'équipe
  budget du projet.
- Migration `20261224090000_budget_receipts.sql` (20 tests pgTAP), appliquée sur
  clera_prod le 20/12, après les deux précédentes.

## Complément (28 décembre 2026)

- **Sans collecte** : un budget s'ouvre pour tout projet. Un projet resté sur l'appareil
  reçoit un projet cloud qui ne contient que son nom et son budget (`Project.budget`) ;
  ses données ne partent pas. Envoyé plus tard dans le cloud, il rejoint ce même projet.
- **Nombre × durée** : une prévision peut détailler `units` × `duration` (jours, semaines,
  mois) ; `quantity` reste le total qui multiplie le coût unitaire.
- **Unités** : le formulaire parle de Poste, Unité 1, Fréquence 1, Unité 2, Fréquence 2, Coût unitaire, Coût total. Unité 1
  est la colonne `category`, élargie à personne, forfait, litre et pièce.
- **Enquête une seule fois** : choisie à l'ouverture du budget (`default_survey_id`), reprise par
  chaque prévision ; une dépense suit l'enquête et la catégorie de sa prévision.
