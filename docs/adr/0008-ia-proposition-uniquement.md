# 0008 — L'IA propose des opérations, elle ne les exécute jamais

- **Statut** : Proposé
- **Date** : 2026-12-03

## Contexte

L'assistant de recherche doit expliquer les anomalies et proposer des plans de
nettoyage. Les données sont scientifiques, parfois médicales ; une erreur silencieuse ou
une valeur inventée invalide une étude.

## Décision

- Sortie unique de l'IA : une liste d'opérations **du DSL** (ADR 0004) + justification.
  Validée par JSON Schema, puis passée en dry-run (lignes touchées, diff) avant affichage.
- Outils de l'agent : **lecture seule** (profil, échantillon masqué, codebook, règles,
  historique). Aucun outil n'écrit dans le stockage ni dans les tables métier.
- Exécution : par le moteur, dans une tâche, après approbation humaine
  (`transformations.status = 'approved'`, `approved_by` renseigné). Les opérations
  destructives (`drop`, `dedupe`, suppression de colonne) exigent une approbation explicite
  ligne à ligne, jamais par lot implicite.
- Interdit : toute imputation dont la valeur est produite par le modèle. L'IA peut
  proposer une **méthode** déterministe (médiane par groupe, formule) exécutée par le moteur.
- Traçabilité : `ai_sessions` + `ai_messages` (modèle, version du prompt, empreinte des
  entrées, propositions, décisions).
- Démarrage avec **un agent unique outillé** ; passage au graphe LangGraph multi-agents
  quand le flux est stabilisé (voir `docs/AI_ARCHITECTURE.md`).

## Conséquences

- L'IA ne peut rien faire que l'utilisateur ne pourrait faire à la main avec le même DSL.
- Les propositions IA sont rejouables et auditables comme n'importe quelle opération.
