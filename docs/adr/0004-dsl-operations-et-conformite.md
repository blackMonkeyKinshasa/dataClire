# 0004 — Langage d'opérations versionné et tests de conformité

- **Statut** : Proposé
- **Date** : 2026-12-03

## Contexte

Les transformations sont déjà décrites de façon déclarative dans `types/index.ts` :
`CleaningRule` (19 `RuleKind`), `DerivedVariable` (8 `DerivedKind`), `CellPatch`,
`CellImputation`, plus les 13 moteurs métier (`RuleEngineId`) qui génèrent ces objets.
`lib/engine/codegen.ts` les traduit déjà en R / Stata / Python / SPSS.

Avec un deuxième moteur (Polars), le risque principal est que le même plan donne des
résultats différents selon l'endroit où il s'exécute.

## Décision

1. Le paquet `packages/pipeline-spec` contient le **JSON Schema** du langage
   d'opérations (`dsl_version` sémantique, v1 = document pipeline actuel : codebook,
   règles, dérivées, corrections, exécutés en étapes fixes) et sa **sémantique écrite**
   (`SEMANTICS.md`).
2. v1 : les types TypeScript existants restent écrits à la main mais un test vérifie
   leur alignement sur le schéma. La génération (TS + Pydantic) arrive avec le moteur
   Python, second consommateur du schéma.
3. `packages/pipeline-spec/fixtures/` contient des cas : dataset d'entrée (CSV),
   document pipeline, sortie attendue (valeurs, étiquettes, messages). Tous les moteurs
   exécutent tous les cas en CI ; tout écart bloque la fusion.
4. Sémantique numérique de référence : quantiles type 7 (comme R et le noyau Rust actuel),
   écart-type n−1, `NaN` = manquant, tri stable.
5. Un changement de comportement = nouvelle `dsl_version` mineure ou majeure ; une version
   stockée est toujours rejouée avec sa version d'origine.

## Conséquences

- Les propositions de l'IA sont validées par le même schéma (ADR 0008).
- Le générateur de scripts R/Stata/Python/SPSS devient un troisième « interpréteur » du DSL,
  vérifiable sur les mêmes cas quand R/Stata sont disponibles en CI.
