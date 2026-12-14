# pipeline-spec — langage d'opérations DataClira

Contrat partagé entre les moteurs qui exécutent un pipeline de nettoyage :
le moteur navigateur (TypeScript, référence) et, à venir, le moteur serveur (Polars).
Décision : [ADR 0004](../../docs/adr/0004-dsl-operations-et-conformite.md).

| Fichier | Rôle |
| --- | --- |
| [`schema/pipeline.v1.schema.json`](schema/pipeline.v1.schema.json) | JSON Schema (2020-12) du document pipeline v1 : codebook, règles, dérivées, corrections |
| [`SEMANTICS.md`](SEMANTICS.md) | Comportement exact : ordre des étapes, primitives, effet de chaque règle |
| `fixtures/<cas>/` | `input.csv` + `pipeline.json` → `expected.json` (lignes, valeurs, étiquettes, messages) |

## Vérifications (CI)

`npm test` exécute notamment :

- `lib/engine/spec.test.ts` : énumérations du schéma = listes `RULE_KINDS`,
  `RULE_ACTIONS`, `DERIVED_KINDS` de `types/index.ts` ; chaque fixture, les règles par
  défaut et les sorties des 13 moteurs métier (après passage par JSON) sont valides.
- `lib/engine/conformance.test.ts` : chaque fixture, exécutée par le moteur de référence,
  donne exactement `expected.json` (nombres à 1e-9 × max(1, |attendu|)).

## Ajouter ou modifier un cas

1. Créer `fixtures/NNN-nom/input.csv`, `pipeline.json` et un `README.md` d'une ligne.
2. `npm run conformance:update -- NNN` pour produire `expected.json`.
3. **Relire `expected.json` ligne à ligne** : c'est le contrat que les autres moteurs
   devront respecter. Un résultat surprenant est un bug ou une particularité à documenter
   dans `SEMANTICS.md` (marque ⚠).

Changer le comportement d'une règle existante = nouvelle `dsl_version` + mise à jour des
fixtures concernées dans la même PR.

## Choix v1 : types vérifiés, pas générés

Les types TypeScript restent écrits à la main dans `types/index.ts` ; un test garantit
qu'ils restent alignés sur le schéma (énumérations) et que tout ce que l'application
produit est valide. La génération automatique (TS et Pydantic) sera mise en place avec
le moteur Python (P2), quand le schéma aura un second consommateur.
