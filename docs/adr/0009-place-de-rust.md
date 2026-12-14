# 0009 — Place de Rust dans les moteurs

- **Statut** : Accepté
- **Date** : 2026-12-03
- **Décideurs** : porteur du produit (sur recommandation de l'analyse d'architecture)
- **Précise** : [ADR 0004](0004-dsl-operations-et-conformite.md)

## Contexte

- Rust est déjà utilisé côté navigateur : `engine-rs/` (crate `dataclira-core`, ~200 lignes,
  38 Ko en WebAssembly) fournit statistiques descriptives, barrières d'aberrants et tri,
  avec quantiles type 7 identiques à R. Le reste du pipeline est en TypeScript
  (`wrangle.ts`, `panel.ts`, `who-zscore.ts`, `impute.ts`, ~1 700 lignes).
- Côté serveur, Polars (Rust), DuckDB (C++) et Arrow font le travail lourd : le moteur
  Python orchestre, il ne calcule pas en Python pur.
- L'ADR 0004 impose deux implémentations de la même sémantique (TS et Polars), tenues
  alignées par les cas de conformité de `packages/pipeline-spec/fixtures`.

## Décision

1. **Maintenant — option A** : moteur TypeScript (navigateur) + Polars (serveur), parité
   garantie par les fixtures. Rust reste limité aux noyaux numériques WASM.
2. **Évolution ciblée — option B** : quand une opération est difficile à exprimer
   fidèlement en Polars, elle est écrite **une fois** en Rust dans `engine-rs/`, compilée
   en WASM pour le navigateur **et** en plugin d'expression Polars (`pyo3-polars`) pour le
   serveur. Candidats identifiés : z-scores OMS (tables LMS), `gain_kgd` (`intervalDays`),
   comparaisons texte à la JavaScript (`String()`). Décision opération par opération,
   pendant P2, sur constat d'un écart ou d'un coût de maintenance.
3. **Écartée — option C** (cœur Rust unique pour tout le pipeline) : réécriture de
   plusieurs semaines, binaire WASM plus lourd, débogage plus difficile, équipe à former,
   pour un gain que l'option B obtient en grande partie.

Règles pour tout code Rust partagé :

- fonctions pures sur colonnes (`&[f64]`, masques de validité, dictionnaires), sans état
  global, sans dépendance au transport (WASM ou PyO3 sont des adaptateurs minces) ;
- `unsafe` cantonné aux frontières d'ABI, chaque bloc documenté (`# Safety`) ;
- chaque opération partagée reste couverte par les fixtures de conformité, exécutées
  sur les deux cibles.

## Conséquences

- Pas de nouvelle chaîne de compilation avant P2 ; `maturin` arrivera avec le premier
  plugin, s'il y en a un.
- Améliorations mémoire du noyau WASM actuel planifiées (ROADMAP, DC-R.x) : la mémoire
  linéaire WebAssembly ne rétrécit jamais, un Worker qui a traité une grande colonne garde
  ce point haut jusqu'à sa destruction.
- À réévaluer (nouvel ADR) si plus de trois opérations passent en option B : le coût de
  l'option C devient alors comparable.
