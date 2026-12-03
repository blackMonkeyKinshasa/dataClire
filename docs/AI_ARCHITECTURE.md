# DataClira — assistant de recherche IA

Règle cardinale ([ADR 0008](adr/0008-ia-proposition-uniquement.md)) :
**l'IA propose des opérations du DSL ; un humain approuve ; le moteur exécute.**

## 1. Garanties imposées par le code (pas par le prompt)

| Garantie | Mécanisme |
| --- | --- |
| Ne modifie jamais les données | Outils de l'agent en lecture seule ; aucun accès Storage en écriture ; rôle base dédié sans `insert/update` sur les tables de données |
| N'invente pas de données | Le schéma DSL refuse toute `cell.impute` dont `method` n'est pas déterministe ; aucune valeur littérale produite par le modèle n'est acceptée comme imputation |
| Tout est documenté | `ai_sessions`, `ai_messages` ; chaque proposition devient une ligne `transformations` (`status = proposed`, `actor_kind = agent`, `rationale`) |
| Destructif = approbation explicite | `drop`, `dedupe`, `drop_column` : approbation une par une dans l'interface, jamais « tout accepter » |
| Rejouable | Les opérations approuvées sont des opérations DSL ordinaires |
| Retour arrière | Comme toute version (pointeur `current_version_id`) |
| Données minimales vers le LLM | Profil agrégé + échantillon ≤ 50 lignes, colonnes sensibles masquées ; aucun envoi si `organizations.ai_policy = 'off'` ou dataset `restricted` |

## 2. Phase 1 — agent unique outillé

```mermaid
sequenceDiagram
  participant C as Chercheur
  participant API as core/api
  participant AG as Agent
  participant T as Outils (lecture)
  participant M as LLM
  participant E as Moteur (dry-run)
  C->>API: « Analyse la version 3 »
  API->>AG: session (org, projet, version, politique IA)
  AG->>T: get_profile, get_codebook, get_rules, sample_rows(masqué)
  AG->>M: contexte + schéma de sortie
  M-->>AG: diagnostic + opérations DSL + justifications
  AG->>AG: validation JSON Schema (rejet → 1 nouvel essai max)
  AG->>E: plan(version 3, opérations)
  E-->>AG: lignes touchées, diff
  AG-->>C: propositions chiffrées
  C->>API: approuve / rejette chaque opération
  API->>API: job execute (opérations approuvées)
```

Outils exposés :

| Outil | Retour |
| --- | --- |
| `get_profile(version)` | statistiques par colonne, qualité |
| `get_codebook(dataset)` | types, rôles, plages, sentinelles |
| `get_rules(project)` / `get_history(dataset)` | règles actives, transformations passées |
| `sample_rows(version, filter, n≤50)` | lignes masquées selon `sensitive_fields` |
| `query_aggregate(version, sql)` | DuckDB, **agrégats uniquement** (requête analysée : `GROUP BY` / fonctions d'agrégat obligatoires, résultat ≤ 200 lignes) |
| `plan(version, ops)` | dry-run du moteur |
| `explain_stat(topic)` | fiches méthodologiques de `docs/scientific-methodology/` |

## 3. Phase 2 — graphe multi-agents (LangGraph)

```mermaid
flowchart TD
  IN[Dataset / question] --> OR{Research AI<br/>Orchestrator}
  OR --> PR[Data Profiler]
  PR --> QA[Data Quality]
  QA --> CL[Data Cleaning]
  OR --> ST[Statistical Assistant]
  OR --> RA[Research Assistant]
  CL --> HV[[Validation humaine<br/>interrupt LangGraph]]
  HV -- approuvé --> EX[Job execute]
  EX --> QC[Data Quality<br/>post-transformation]
  QC --> RP[Rapport]
  HV -- rejeté --> OR
```

- Chaque agent = un nœud avec ses outils et son schéma de sortie ; état du graphe
  persisté (checkpointer PostgreSQL) pour reprendre une session après approbation.
- La validation humaine est un `interrupt` : le graphe s'arrête, l'interface affiche les
  propositions, la reprise porte la décision.
- Passage en phase 2 seulement quand la phase 1 est stable (taux d'acceptation des
  propositions, taux d'erreurs de schéma mesurés).

## 4. Modèles

- Adaptateur `ai.llm.Provider` (complétion structurée + appels d'outils) ; fournisseur et
  modèle configurés par environnement, enregistrés dans chaque `ai_session`.
- Le choix du fournisseur et de la région d'hébergement est une décision ouverte
  (données de santé) — voir [ROADMAP](ROADMAP.md#décisions-ouvertes).
- Prompts versionnés dans le dépôt (`services/core/dataclira/ai/prompts/`), version
  enregistrée en session ; changement de prompt = revue de code.

## 5. Évaluation

- Jeu de datasets annotés (anomalies connues) dans `services/core/tests/ai_eval/`.
- Mesures : rappel des anomalies, précision des propositions, taux de schémas invalides,
  aucune proposition destructive sans justification. Exécution manuelle avant chaque
  changement de modèle ou de prompt.
- Quotas : `quota_ai_tokens_month` par organisation, vérifié avant chaque appel.
