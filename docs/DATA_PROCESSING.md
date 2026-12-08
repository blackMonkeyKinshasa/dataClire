# DataClira — traitement des données

Moteurs : **local** (TypeScript + WASM, navigateur, existant) et **cloud**
(Python : Polars, DuckDB, PyArrow — à construire). Les deux exécutent le même langage
d'opérations ([ADR 0004](adr/0004-dsl-operations-et-conformite.md)).

## 1. Cycle de vie

```mermaid
stateDiagram-v2
  [*] --> RAW: upload / synchro Kobo·ODK
  RAW --> WORKING: ingestion (Parquet + _row_id)
  WORKING --> WORKING: opérations approuvées → version N+1
  WORKING --> VALIDATED: figer (contrôle qualité OK)
  VALIDATED --> WORKING: nouvelle branche de travail
  WORKING --> WORKING: retour arrière (pointeur)
```

- **RAW** : octets du fichier d'origine, empreinte SHA-256, jamais modifiés.
- **WORKING** : version = parent + opérations. Parquet matérialisé à la demande,
  supprimable et recalculable.
- **VALIDATED** : figée (`frozen_at`), base des exports et analyses publiables.

## 2. Pipeline cloud

```mermaid
flowchart TD
  A[ingest] --> A1[détection format / encodage / séparateur]
  A1 --> A2[lecture en flux → Arrow]
  A2 --> A3[normalisation des en-têtes<br/>même règle que normalizeHeaders]
  A3 --> A4[_row_id stable + Parquet partitionné]
  A4 --> B[profile]
  B --> B1[DuckDB sur Parquet : n, NA, uniques, min/max,<br/>quantiles type 7, top-k, doublons]
  B1 --> B2[inférence codebook<br/>même logique que infer.ts]
  B2 --> C[plan : dry-run]
  C --> C1[lignes touchées, diff par colonne, aperçu]
  C1 --> D{approbation}
  D --> E[execute : Polars LazyFrame<br/>collect streaming]
  E --> F[validate : règles qualité → rapport]
  F --> G[version N+1]
```

### Tâches

| Job | Entrée | Sortie | Idempotence |
| --- | --- | --- | --- |
| `ingest` | `raw` (sha256) | version RAW + Parquet | clé = `ingest:{sha256}:{reader_version}` |
| `profile` | `version_id` | `dataset_versions.profile` | clé = `profile:{version_id}` |
| `plan` | `version_id` + opérations | diff, `affected_rows` (pas de version) | pas d'écriture durable |
| `execute` | `version_id` + transformations approuvées | nouvelle version | clé = hash(base, ops, dsl_version) |
| `validate` | `version_id` + révision des règles | `validation_reports` | clé = `validate:{version}:{rev}` |
| `export` | `version_id` + format | fichier + `exports` | clé = `export:{version}:{format}:{options}` |
| `sync` | `source_form_id` | nouvelle RAW / append | curseur `cursor_pk` / `cursor_at` |

Une tâche relancée après échec repart du début de son étape ; ses écritures dans le
stockage vont dans un préfixe temporaire renommé à la fin (pas de version à moitié écrite).

## 3. Volumétrie : principes

- **Jamais `collect()` d'un jeu complet** sans `streaming=True` ; aperçus limités et paginés.
- Parquet avec groupes de lignes de ~128 Mo, compression zstd ; partitionnement physique
  seulement si un filtre récurrent le justifie (vague d'enquête, site).
- Opérations par groupe (`first_by_id`, `lag_delta`, doublons) : tri externe Polars ;
  au-delà de la mémoire du worker, DuckDB (spill sur disque) comme repli.
- Plafond mémoire par worker (`POLARS_MAX_THREADS`, limite cgroup) et quota de lignes
  par organisation vérifié avant la mise en file.
- Cibles de performance (à mesurer en P2) : 10 M lignes × 50 colonnes, profilage < 2 min,
  pipeline de 20 opérations < 5 min sur un worker 4 vCPU / 16 Go.

## 4. Langage d'opérations (DSL v1)

Spécification : [`packages/pipeline-spec`](../packages/pipeline-spec/README.md)
(schéma JSON, [sémantique](../packages/pipeline-spec/SEMANTICS.md), 32 cas de conformité).

La v1 **reprend tel quel** le moteur actuel. L'unité n'est pas une opération isolée mais
un **document pipeline** exécuté en étapes fixes :

```json
{
  "dsl_version": "1.0.0",
  "codebook": [{ "name": "age_months", "type": "numeric", "missingValues": [-99], "…": "…" }],
  "patches":  [{ "matchVar": "_id", "matchValue": "12", "setVar": "age_months", "setValue": "24" }],
  "rules":    [{ "kind": "range", "targetVar": "age_months", "action": "flag",
                 "params": { "min": 0, "max": 59 }, "active": true, "…": "…" }],
  "derived":  [{ "kind": "who_zscore", "sexVar": "sexe", "ageVar": "age_months", "…": "…" }]
}
```

Ordre : corrections → sentinelles du codebook → z-scores OMS → règles actives → autres
dérivées. Une évolution future (v2) pourra passer à une liste unique d'opérations
ordonnées par `seq` ; elle se fera par conversion explicite v1 → v2.

Correspondance avec l'existant (`types/index.ts`) :

| Famille DSL | Existant | Opérations |
| --- | --- | --- |
| `rule.*` | `CleaningRule.kind` (19) | `required`, `sentinel`, `range`, `equals`, `outlier_iqr`, `outlier_z`, `duplicate`, `consent`, `repeat_diff`, `panel_delta`, `logic_if`, `who_flag`, `cross_compare`, `diff_range`, `date_order`, `date_window`, `skip_logic`, `digit_heaping`, `below_lod` |
| action | `RuleAction` | `recode_missing`, `flag`, `drop`, `winsorize`, `dedupe` |
| `derive.*` | `DerivedVariable.kind` (8) | `lag_delta`, `lag_pct`, `first_by_id`, `last_by_id`, `cut_bin`, `date_diff`, `who_zscore`, `gain_kgd` |
| `patches` | `CellPatch` | correction ciblée (`matchVar = matchValue` → `setVar = setValue`) |
| `patches` sur `_id` | `CellImputation` acceptée | une imputation acceptée devient une correction sur `_id` |
| `schema.*` (v1.x) | `column-map.ts` | `rename`, `cast`, `drop_column` — aujourd'hui appliqués à l'import, hors pipeline |
| — | `RuleEngineId` (13) | **pas une opération** : un préréglage qui *génère* des règles et dérivées |

Ajouts prévus v1.x : `recode.map` (harmonisation de catégories), `normalize.text`
(casse, espaces, accents), `parse.date` (formats explicites), `derive.expr`
(expression arithmétique bornée, pas de code arbitraire).

Destructivité : `action = drop | dedupe`, `schema.drop_column` → approbation explicite.

Sémantique imposée aux moteurs : quantiles type 7, écart-type n−1, manquant = `null`
(`NaN` dans les noyaux), ordre des lignes conservé, comparaisons texte façon
`String()` JavaScript (particularités marquées ⚠ dans `SEMANTICS.md`).

## 5. Conformité

`packages/pipeline-spec/fixtures/<cas>/{input.csv, pipeline.json, expected.json}` —
32 cas couvrant les 19 types de règles, les 8 dérivées, les corrections et l'ordre des
étapes.

- CI : `npm test` (moteur TS, en place) ; `pytest -m conformance` (Polars, P2).
- Comparaison : égalité stricte hors nombres ; nombres à 1e-9 × max(1, |attendu|).
- Tout nouveau type d'opération arrive avec au moins un cas nominal, un cas de valeurs
  manquantes et un cas limite.

## 6. Qualité des données

Score de qualité par version (affiché, jamais utilisé pour décider seul) :
complétude, validité (règles `rule.*` en mode `flag`), unicité (identifiants),
cohérence (règles inter-variables). Comparaison de versions : schéma, nombre de lignes,
diff par `_row_id` (ajouts, suppressions, cellules modifiées), dérive des distributions.

## 7. Import et export

| Format | Import | Export | Bibliothèque |
| --- | :-: | :-: | --- |
| CSV / TSV | ✓ | ✓ | Polars (détection encodage via `charset-normalizer`) |
| Excel `.xlsx` / `.xls` | ✓ | ✓ | `fastexcel` (calamine) / `xlsxwriter` |
| Parquet | ✓ | ✓ | PyArrow |
| KoboToolbox / ODK | ✓ (API) | — | `httpx`, curseurs incrémentaux |
| SPSS `.sav`, Stata `.dta` | P6 | P6 | `pyreadstat` (libellés de variables et de valeurs depuis le codebook) |
| Scripts R / Stata / Python / SPSS | — | ✓ | générateur existant `codegen.ts`, porté ou appelé |
