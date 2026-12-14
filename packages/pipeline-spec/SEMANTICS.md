# Sémantique du pipeline v1

Ce document décrit le comportement **exact** du moteur de référence
(`lib/engine/wrangle.ts`, `panel.ts`, `who-zscore.ts`). Tout autre moteur (Polars, …)
doit produire le même résultat sur les cas de `fixtures/`. En cas de doute, le moteur de
référence et les fixtures font foi ; ce document doit alors être corrigé.

Les particularités marquées **⚠** sont des choix historiques, conservés pour la
compatibilité. Les changer impose une nouvelle `dsl_version` mineure et la mise à jour
des fixtures concernées.

## 1. Données

- Une ligne = un `_id` (entier ≥ 1, attribué à l'import dans l'ordre du fichier, jamais
  renuméroté — même après suppression de lignes).
- Valeur de cellule : `null`, nombre fini, texte ou booléen.
- Import CSV (`coerceValue`, `lib/engine/parse.ts`), après suppression des espaces :
  vide, `na`, `null` → `null` ; `true/false/oui/non/yes/no` (minuscules) → booléen ;
  nombre décimal (première virgule lue comme point) → nombre, **sauf** zéro initial
  (`007`) ou plus de 15 chiffres significatifs, qui restent du texte ; le reste reste
  texte. Les lignes entièrement vides sont ignorées. Les en-têtes sont normalisés par
  `normalizeHeaders` (hors périmètre du pipeline : les fixtures utilisent des en-têtes
  déjà normalisés).
- Chaque ligne porte deux listes ordonnées, sans doublons :
  - `_flags` : étiquettes techniques (`range:age`, `duplicate`, …) ;
  - `_anomalies` : messages lisibles, ajoutés **seulement** quand `action = flag`.

## 2. Ordre d'exécution (fixe)

1. **Corrections** `patches` (ordre du tableau ; la dernière gagne).
2. **Sentinelles du codebook** : pour chaque variable ayant `missingValues`, valeur
   correspondante → `null`, étiquette `missing:<var>`. Implicite, indépendant des règles.
3. **Dérivées `who_zscore`** (avant les règles, pour que `who_flag` puisse les lire).
4. **Règles** `rules` où `active = true`, dans l'ordre du tableau. Chaque règle voit le
   résultat de la précédente (une ligne supprimée n'existe plus pour la suivante).
5. **Autres dérivées** `derived` (hors `who_zscore`), dans l'ordre du tableau.

## 3. Primitives

| Primitive | Définition |
| --- | --- |
| `str(v)` ⚠ | Conversion texte façon JavaScript `String(v)` : `null` → `"null"`, `1.0` → `"1"`, `true` → `"true"` |
| `str0(v)` | `str(v)` mais `null` → `""` |
| `num(v)` | nombre fini → lui-même ; booléen → 1/0 ; texte non vide convertible (virgule décimale acceptée) → nombre ; sinon `null` |
| `blank(v)` | `null` ou texte vide après suppression des espaces |
| `missing(v)` | `null` ou `""` (sans suppression des espaces) |
| `order(v)` | `num(v)`, sinon date analysée (`Date.parse`, millisecondes UTC), sinon NaN |
| `quantile(p)` | interpolation linéaire type 7 (R par défaut) sur les valeurs **numériques** de la colonne |
| `sd` | écart-type n−1 |
| `lastDigit(x)` | `abs(trunc(x)) mod 10` |
| Groupes panel | lignes regroupées par `str0(idVar)`, triées par `order(orderVar)` croissant puis `_id` ; « précédente » = rang − 1 dans le groupe |

Bornes `null` (`min`, `max`, `minDelta`, `maxDelta`) = non bornées.

## 4. Actions

| Action | Effet sur une ligne « touchée » |
| --- | --- |
| `flag` | ajoute l'étiquette + un message dans `_anomalies` |
| `recode_missing` | met la variable cible à `null` + étiquette (pas de message) |
| `drop` | supprime la ligne |
| `winsorize` | `range` : ramène dans `[min, max]` ; outliers : ramène dans `[q1 − k·IQR, q3 + k·IQR]` (k défaut 1,5, même pour `outlier_z` ⚠) |
| `dedupe` | `duplicate` uniquement : supprime les doublons (comme `drop`) |

Une action non prévue pour un type de règle se comporte comme une étiquette seule.

## 5. Règles

| Règle | Ligne touchée si… | Étiquette |
| --- | --- | --- |
| `required` | `blank(cible)` | `required:<cible>` |
| `sentinel` | `str(cible)` ∈ `str(values)` (défaut : `missingValues` du codebook) ⚠ `recode_missing` **et** `winsorize`/`drop` mettent la cible à `null` ; seul `flag` la conserve | `sentinel:<cible>` |
| `range` | cible **numérique** et `< min` ou `> max` (texte ignoré) | `range:<cible>` |
| `equals`, `consent` | `str(cible) = str(equals)` | `equals:<cible>` |
| `outlier_iqr` | cible numérique hors `[q1 − k·IQR, q3 + k·IQR]` (k défaut 1,5) | `outlier:<cible>` |
| `outlier_z` | cible numérique et `|x − moy| / sd > z` (z défaut 3 ; rien si sd = 0) | `outlier:<cible>` |
| `duplicate` | la signature `str0` des `columns` (défaut : cible), jointe par `|`, a déjà été vue plus haut : **la première occurrence est conservée** | `duplicate` |
| `repeat_diff` | `num(cible)`, `num(variable2)` définis et `|a − b| > threshold` (défaut 0) | `repeat:<cible>` |
| `panel_delta` | ligne précédente du groupe existe ; δ = `(x − x_prec)·scale` (mode `abs`) ou `(x − x_prec)/x_prec·100` (mode `percent`, rien si x_prec = 0) ; δ < minDelta ou > maxDelta | `panel:<cible>` |
| `logic_if` | `cond(cible, ifOp, ifValue)` **et** `cond(thenVar, thenOp, thenValue)` | `logic:<cible>` |
| `who_flag` | `num(cible)` hors limites OMS de `index` (défaut `whz`) | `who:<index>` |
| `cross_compare` | `num` des deux définis et **non** `a op b` (op défaut `gt`) | `compare:<cible>` |
| `diff_range` | `num` des deux définis et `a − b` hors `[min, max]` | `diff:<cible>` |
| `date_order` | `order` des deux finis et **non** `a op (b + offsetDays jours)` (op défaut `gte`) | `date:<cible>` |
| `date_window` | `order` des deux finis et `(a − b)` en jours hors `[minDays (0), maxDays (365)]` | `window:<cible>` |
| `skip_logic` | `cond(ifVar, ifOp, ifValue)` et cible non `missing` | `skip:<cible>` |
| `digit_heaping` | `lastDigit(num(cible))` ∈ `digits` (défaut `[0, 5]`) | `heaping:<cible>` |
| `below_lod` | texte commençant par `<`, `≤` ou `<=`, ou `num(cible) < threshold` (défaut 0) | `lod:<cible>` |

`cond(v, op, x)` : `missing` / `not_missing` → `missing(v)` ; `eq` / `neq` → égalité de
`str0` ⚠ ; `lt`, `gt`, `lte`, `gte` → comparaison de `num` (faux si l'un est `null`).
Si `ifValue` est un tableau, seul son premier élément compte.

Limites OMS (`who_flag`) : haz [−6, 6], waz [−6, 5], whz [−5, 5], bmiz [−5, 5], acaz [−5, 5].

Messages `_anomalies` : leur texte exact fait partie du contrat (affiché et exporté) ;
il est fixé par les fixtures.

## 6. Corrections (`patches`)

Une correction s'applique à une ligne si `str0(ligne[matchVar]) = matchValue` au moment
de son application (les corrections précédentes sont visibles). `setValue` est converti :
vide, `na`, `null` → `null` ; `true/false/oui/non/yes/no` → booléen ; nombre (virgule
acceptée) → nombre ; sinon texte. Étiquette : `patch:<setVar>`.

Les imputations acceptées dans l'interface sont enregistrées comme des corrections sur
`_id` (`matchVar = "_id"`).

## 7. Dérivées

| Dérivée | Valeur |
| --- | --- |
| `cut_bin` | 1 + nombre de seuils `cuts` (triés) ≤ valeur ; `null` si `num` est `null` |
| `date_diff` | `(order(sourceVar2) − order(sourceVar))` en jours, puis `/365,25` (`years`, défaut), `/30,4375` (`months`) ou jours ; arrondi à 3 décimales |
| `lag_delta` | `(x − x_prec)·scale` (scale défaut 1) ; `null` sans précédente |
| `lag_pct` | `(x − x_prec)/x_prec·100` ; `null` si non fini |
| `first_by_id`, `last_by_id` | valeur de la première / dernière ligne du groupe trié, recopiée sur toutes les lignes du groupe |
| `gain_kgd` | `(x − x_prec)·1000 / x_prec / jours`, arrondi à 3 décimales ; jours depuis `sourceVar2` (défaut `orderVar`), voir `intervalDays` |
| `who_zscore` | z-scores OMS 2006 (méthode LMS, tables `lib/engine/who-lms/`) : colonnes `haz`, `waz`, `whz`, `bmiz`, `acaz` ; `zscoreMethod: "zscore06"` = variante Stata (Leroy) |
| `cmam_status` | `"MAS"` si œdème (`oedemaVar`) ou PB < 115 mm ou WHZ < −3 ; `"MAM"` si PB < 125 mm ou WHZ < −2 ; `"Normal"` si PB ou WHZ connu ; sinon `null`. PB en `muacUnit` (`mm` défaut, `cm` ×10) ; valeurs hors plages plausibles ignorées |
| `formula` | expression libre `expression` (évaluateur `lib/engine/formula.ts`) ; `resultType` `numeric` (défaut) ou `text` ; formule invalide → colonne de `null` |

Les dérivées par groupe (`lag_*`, `*_by_id`, `gain_kgd`) sont ignorées si `idVar` ou
`orderVar` manque.

## 8. Numérique

Flottants IEEE 754 double précision. Les fixtures comparent les nombres avec une
tolérance relative de 1e-9 (écarts d'ordre d'opérations entre moteurs).
