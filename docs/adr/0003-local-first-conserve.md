# 0003 — Le mode local-first est conservé

- **Statut** : Proposé
- **Date** : 2026-12-03

## Contexte

Le produit actuel fonctionne entièrement dans le navigateur : stockage colonnaire
(`lib/engine/table.ts`), Web Workers (`lib/engine/client.ts`), noyaux Rust/WASM
(`engine-rs/`), persistance IndexedDB (`lib/store/idb-storage.ts`). Plafonds actuels :
2 M lignes, 300 Mo, 2 000 colonnes (`lib/engine/parse.ts`).

Les données de santé et d'enquêtes nominatives sont souvent soumises à des accords qui
interdisent leur envoi vers un cloud tiers.

## Décision

Deux modes coexistent, avec le **même langage d'opérations** (ADR 0004) :

| | Mode local | Mode cloud |
| --- | --- | --- |
| Données | Restent dans le navigateur | Supabase Storage (Parquet) |
| Volume | ≤ ~1–2 M lignes | Dizaines de millions de lignes |
| Moteur | TypeScript + WASM | Python / Polars / DuckDB |
| Collaboration | Non | Organisations, rôles |
| IA | Désactivée par défaut | Selon niveau de sensibilité |

Un projet local peut être **publié** vers le cloud (action explicite de l'utilisateur) :
le fichier brut est envoyé, les opérations sont rejouées côté serveur, les résultats sont
comparés (empreintes de colonnes).

## Conséquences

- Deux moteurs à maintenir : la parité est garantie par les tests de conformité (ADR 0004).
- Le moteur local sert aussi d'aperçu instantané en mode cloud (sur un échantillon).
