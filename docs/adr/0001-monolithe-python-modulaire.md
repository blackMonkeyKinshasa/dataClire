# 0001 — Monolithe Python modulaire

- **Statut** : Proposé
- **Date** : 2026-12-03

## Contexte

Le cahier des charges cite quatre services (API, moteur de traitement, orchestrateur IA,
workers) et, dans le même temps, interdit les microservices prématurés. L'équipe est petite,
le produit n'a pas encore d'utilisateurs cloud, et les quatre « services » partagent le même
modèle de données, le même langage d'opérations et les mêmes dépendances (Polars, PyArrow).

## Décision

Un seul paquet Python `services/core` (package `dataclira`), une seule image Docker,
lancée dans deux rôles :

- `dataclira api` — FastAPI (data plane : jobs, profilage, IA, exports) ;
- `dataclira worker` — consommateur de la file de tâches.

Modules internes à frontières explicites : `api`, `engine`, `jobs`, `ai`, `storage`, `db`.
`engine` n'importe jamais `api` ni `ai` ; `ai` n'appelle `engine` qu'au travers de `jobs`.
Une règle d'import (import-linter) le vérifie en CI.

## Alternatives écartées

- **4 services séparés** : 4 pipelines CI, 4 versions à aligner, appels réseau entre modules
  qui partagent le même code — coût élevé sans bénéfice mesurable aujourd'hui.
- **Tout dans Next.js** : impossible pour Polars / statsmodels et limité par la durée
  d'exécution des fonctions Vercel.

## Conséquences

- Mise à l'échelle indépendante quand même possible : on augmente le nombre de réplicas
  `worker` sans toucher à `api`.
- Critère de découpage futur (nouvel ADR) : un module a un rythme de déploiement, une charge
  ou un profil de sécurité différent (ex. orchestrateur IA avec clés LLM isolées).
