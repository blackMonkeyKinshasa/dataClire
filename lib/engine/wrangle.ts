import type {
  ColumnTransform,
  CellPatch,
  CellValue,
  CleaningRule,
  CodebookVariable,
  CompareOp,
  DataRow,
  DerivedVariable,
  LogicOp,
} from "@/types";
import {
  applyDerived,
  compareNumbers,
  groupSorted,
  isBelowLod,
  lastDigit,
  matchLogic,
  numericCell,
  orderCell,
  previousInGroup,
  scalarParam,
  WHO_LIMITS,
} from "@/lib/engine/panel";
import { mean, quantile, std, numericValues } from "@/lib/engine/stats";
import { numericColumn, wasmFor } from "@/lib/engine/kernels";
import { copyRow, withCell } from "@/lib/engine/row";
import { EMPTY_LIST, tableToRows, type ColumnarTable } from "@/lib/engine/table";
import { applyWhoZscores } from "@/lib/engine/who-zscore";
import { applyTransforms } from "@/lib/engine/transform";
import { anthroUnitLabel, detectAnthro } from "@/lib/engine/anthropometry";
import { tr } from "@/lib/i18n";

function cloneRows(rows: DataRow[]): DataRow[] {
  return rows.map((row) => {
    const next = copyRow(row);
    next._anomalies = EMPTY_LIST;
    next._flags = EMPTY_LIST;
    return next;
  });
}

function addAnomaly(row: DataRow, message: string) {
  if (!row._anomalies.includes(message)) row._anomalies = [...row._anomalies, message];
}

function addFlag(row: DataRow, flag: string) {
  if (!row._flags.includes(flag)) row._flags = [...row._flags, flag];
}

function applyHit(rows: DataRow[], rule: CleaningRule, hit: (row: DataRow) => boolean, flagKey: string) {
  if (rule.action === "drop") return rows.filter((row) => !hit(row));
  return rows.map((row) => {
    if (!hit(row)) return row;
    const next = copyRow(row);
    if (rule.action === "recode_missing") next[rule.targetVar] = null;
    addFlag(next, flagKey);
    if (rule.action === "flag") addAnomaly(next, rule.name);
    return next;
  });
}

export function detectOutliers(rows: DataRow[], name: string, method: "iqr" | "zscore", k = 1.5, z = 3) {
  const flagged = new Set<number>();
  // Noyau Rust/WASM si chargé (mêmes bornes : quantiles type 7, écart-type n−1).
  const wasm = wasmFor(rows.length);
  if (wasm) {
    const mask = wasm.outliers(numericColumn(rows, name), method, method === "iqr" ? k : z);
    for (let i = 0; i < rows.length; i += 1) if (mask[i]) flagged.add(rows[i]._id);
    return flagged;
  }
  const values = numericValues(rows, name);
  if (method === "iqr") {
    const q1 = quantile(values, 0.25);
    const q3 = quantile(values, 0.75);
    if (q1 === null || q3 === null) return flagged;
    const iqr = q3 - q1;
    const low = q1 - k * iqr;
    const high = q3 + k * iqr;
    rows.forEach((row) => {
      const value = row[name];
      if (typeof value === "number" && (value < low || value > high)) flagged.add(row._id);
    });
  } else {
    const avg = mean(values);
    const sd = std(values);
    if (avg === null || sd === null || sd === 0) return flagged;
    rows.forEach((row) => {
      const value = row[name];
      if (typeof value === "number" && Math.abs((value - avg) / sd) > z) flagged.add(row._id);
    });
  }
  return flagged;
}

function coercePatchValue(value: string): CellValue {
  const text = value.trim();
  if (text === "" || text.toLowerCase() === "na" || text.toLowerCase() === "null") return null;
  if (/^(true|false|oui|non|yes|no)$/i.test(text)) return /^(true|oui|yes)$/i.test(text);
  const numeric = text.replace(",", ".");
  if (/^-?\d+(\.\d+)?$/.test(numeric)) return Number(numeric);
  return text;
}

function isBlankCell(value: CellValue | number | string[] | undefined) {
  if (value === null || value === undefined) return true;
  if (typeof value === "string" && value.trim() === "") return true;
  return false;
}

/**
 * Applique les patches dans leur ordre de création (le dernier gagne).
 * Index par (matchVar → matchValue) : O(lignes × variables de correspondance)
 * au lieu de O(lignes × patches) — indispensable quand des milliers
 * d'imputations acceptées deviennent des patches sur `_id`.
 */
function patchMatches(row: DataRow, patch: CellPatch) {
  if (String(row[patch.matchVar] ?? "") !== String(patch.matchValue)) return false;
  if (patch.matchVar2 && String(row[patch.matchVar2] ?? "") !== String(patch.matchValue2 ?? "")) return false;
  return true;
}

/** Duplications (`expand`) : les copies reçoivent un `_id` neuf, après le plus grand existant. */
function applyExpansions(rows: DataRow[], expansions: CellPatch[]) {
  let next = rows;
  let maxId = rows.reduce((max, row) => (row._id > max ? row._id : max), 0);
  for (const patch of expansions) {
    const copies = Math.max(1, Math.floor(Number(patch.expand) || 1));
    const out: DataRow[] = [];
    for (const row of next) {
      if (!patchMatches(row, patch)) {
        out.push(row);
        continue;
      }
      const original = copyRow(row);
      original[patch.setVar] = 0;
      addFlag(original, `patch:${patch.setVar}`);
      out.push(original);
      for (let k = 1; k < copies; k += 1) {
        const copy = copyRow(original);
        maxId += 1;
        copy._id = maxId;
        copy[patch.setVar] = k;
        out.push(copy);
      }
    }
    next = out;
  }
  return next;
}

export function applyCellPatches(rows: DataRow[], allPatches: CellPatch[]) {
  if (!allPatches.length) return rows;
  const expansions = allPatches.filter((patch) => patch.expand !== undefined && patch.expand !== null);
  const patches = expansions.length ? allPatches.filter((patch) => !expansions.includes(patch)) : allPatches;
  if (expansions.length) rows = applyExpansions(rows, expansions);
  if (!patches.length) return rows;
  const index = new Map<string, Map<string, number[]>>();
  patches.forEach((patch, position) => {
    let byValue = index.get(patch.matchVar);
    if (!byValue) {
      byValue = new Map();
      index.set(patch.matchVar, byValue);
    }
    const key = String(patch.matchValue);
    const list = byValue.get(key);
    if (list) list.push(position);
    else byValue.set(key, [position]);
  });
  const matchVars = [...index.keys()];
  const coerced = patches.map((patch) => coercePatchValue(patch.setValue));

  // Patches chaînés (un patch réécrit une variable de correspondance, ex. old_id → new_id
  // puis new_id → …) : l'index ne verrait pas les nouvelles valeurs, on garde le parcours séquentiel.
  const conditionVars = new Set(patches.flatMap((patch) => (patch.matchVar2 ? [patch.matchVar, patch.matchVar2] : [patch.matchVar])));
  if (patches.some((patch) => conditionVars.has(patch.setVar))) {
    return rows.map((row) => {
      let current = row;
      patches.forEach((patch, position) => {
        if (!patchMatches(current, patch)) return;
        if (current === row) current = copyRow(row);
        current[patch.setVar] = coerced[position];
        addFlag(current, `patch:${patch.setVar}`);
      });
      return current;
    });
  }

  return rows.map((row) => {
    let hits: number[] | null = null;
    for (const matchVar of matchVars) {
      const list = index.get(matchVar)!.get(String(row[matchVar] ?? ""));
      if (!list) continue;
      hits = hits ? [...hits, ...list] : list;
    }
    if (!hits) return row;
    if (matchVars.length > 1) hits = hits.toSorted((a, b) => a - b);
    // Les patches successifs voient les valeurs déjà corrigées (comportement historique) :
    // on revérifie la correspondance au fil de l'application.
    let current: DataRow | null = null;
    for (const position of hits) {
      const patch = patches[position];
      if (!patchMatches(current ?? row, patch)) continue;
      current ??= copyRow(row);
      current[patch.setVar] = coerced[position];
      addFlag(current, `patch:${patch.setVar}`);
    }
    return current ?? row;
  });
}

function applyWhoDerived(rows: DataRow[], derived: DerivedVariable[]) {
  let next = rows;
  for (const item of derived) {
    if (item.kind !== "who_zscore") continue;
    const sexVar = item.sexVar;
    const ageVar = item.ageVar ?? item.sourceVar;
    if (!sexVar || !ageVar) continue;
    next = applyWhoZscores(next, {
      sexVar,
      ageVar,
      ageUnit: item.ageUnit ?? "months",
      weightVar: item.weightVar,
      heightVar: item.heightVar,
      muacVar: item.muacVar,
      measureVar: item.measureVar,
      oedemaVar: item.oedemaVar,
      method: item.zscoreMethod,
    });
  }
  return next;
}

export interface PipelineInputs {
  codebook: CodebookVariable[];
  rules: CleaningRule[];
  derived?: DerivedVariable[];
  patches?: CellPatch[];
  transforms?: ColumnTransform[];
}

export function applyPipeline(
  rawRows: DataRow[],
  codebook: CodebookVariable[],
  rules: CleaningRule[],
  derived: DerivedVariable[] = [],
  patches: CellPatch[] = [],
  transforms: ColumnTransform[] = [],
): DataRow[] {
  return runOwnedRows(cloneRows(rawRows), codebook, rules, derived, patches, transforms);
}

/** Pipeline depuis le stockage colonnaire : les lignes matérialisées sont neuves, pas de copie de plus. */
export function applyPipelineToTable(table: ColumnarTable, inputs: PipelineInputs): DataRow[] {
  return runOwnedRows(
    tableToRows(table),
    inputs.codebook,
    inputs.rules,
    inputs.derived ?? [],
    inputs.patches ?? [],
    inputs.transforms ?? [],
  );
}

function runOwnedRows(
  owned: DataRow[],
  codebook: CodebookVariable[],
  rules: CleaningRule[],
  derived: DerivedVariable[],
  patches: CellPatch[],
  transforms: ColumnTransform[] = [],
): DataRow[] {
  // Lignes possédées (copies) : la passe sentinelles peut muter en place
  // (une seule passe sur les lignes au lieu d'une copie complète par variable).
  // Transformations de colonnes d'abord (unités), puis les corrections ciblées : une
  // correction saisie à la main garde le dernier mot.
  let rows = applyCellPatches(applyTransforms(owned, transforms), patches);
  const byName = new Map(codebook.map((variable) => [variable.name, variable]));

  const sentinelSets = codebook
    .filter((variable) => variable.missingValues.length > 0)
    .map((variable) => ({
      name: variable.name,
      values: new Set(variable.missingValues.map(String)),
    }));
  if (sentinelSets.length) {
    for (const row of rows) {
      for (const { name, values } of sentinelSets) {
        if (!values.has(String(row[name]))) continue;
        row[name] = null;
        addFlag(row, `missing:${name}`);
      }
    }
  }

  rows = applyWhoDerived(rows, derived);

  for (const rule of rules.filter((item) => item.active)) {
    if (rule.kind === "required") {
      const hit = (row: DataRow) => isBlankCell(row[rule.targetVar]);
      if (rule.action === "drop") {
        rows = rows.filter((row) => !hit(row));
      } else {
        rows = rows.map((row) => {
          if (!hit(row)) return row;
          const next = copyRow(row);
          addFlag(next, `required:${rule.targetVar}`);
          addAnomaly(next, tr(
              `${rule.name || "Champ obligatoire"}: ${rule.targetVar} manquant`,
              `${rule.name || "Required field"}: ${rule.targetVar} missing`,
            ));
          return next;
        });
      }
    }

    if (rule.kind === "sentinel") {
      const sentinels = (rule.params.values as Array<string | number> | undefined) ??
        byName.get(rule.targetVar)?.missingValues ??
        [];
      const sentinelSet = new Set(sentinels.map(String));
      rows = rows.map((row) => {
        if (!sentinelSet.has(String(row[rule.targetVar]))) return row;
        const next = rule.action === "flag" ? copyRow(row) : withCell(row, rule.targetVar, null);
        addFlag(next, `sentinel:${rule.targetVar}`);
        if (rule.action === "flag") addAnomaly(next, tr(`Sentinelle sur ${rule.targetVar}`, `Sentinel code on ${rule.targetVar}`));
        return next;
      });
    }

    if (rule.kind === "range") {
      // `null` = non bornée : c'est ce que devient ±Infinity après la sauvegarde JSON.
      // `Number(null)` valait 0 et signalait toutes les valeurs négatives après rechargement.
      const min = Number(rule.params.min ?? Number.NEGATIVE_INFINITY);
      const max = Number(rule.params.max ?? Number.POSITIVE_INFINITY);
      const hit = (row: DataRow) => {
        const value = row[rule.targetVar];
        return typeof value === "number" && (value < min || value > max);
      };
      if (rule.action === "drop") {
        rows = rows.filter((row) => !hit(row));
      } else {
        rows = rows.map((row) => {
          if (!hit(row)) return row;
          const value = row[rule.targetVar] as number;
          const next = copyRow(row);
          if (rule.action === "recode_missing") next[rule.targetVar] = null;
          if (rule.action === "winsorize") next[rule.targetVar] = Math.min(max, Math.max(min, value));
          addFlag(next, `range:${rule.targetVar}`);
          if (rule.action === "flag") addAnomaly(next, `${rule.name}: ${rule.targetVar}=${value}`);
          return next;
        });
      }
    }

    if (rule.kind === "equals" || rule.kind === "consent") {
      const expected = rule.params.equals;
      const hit = (row: DataRow) => String(row[rule.targetVar]) === String(expected);
      if (rule.action === "drop") {
        rows = rows.filter((row) => !hit(row));
      } else {
        rows = rows.map((row) => {
          if (!hit(row)) return row;
          const next = copyRow(row);
          if (rule.action === "recode_missing") next[rule.targetVar] = null;
          addFlag(next, `equals:${rule.targetVar}`);
          if (rule.action === "flag") addAnomaly(next, rule.name);
          return next;
        });
      }
    }

    if (rule.kind === "outlier_iqr" || rule.kind === "outlier_z") {
      const method = rule.kind === "outlier_iqr" ? "iqr" : "zscore";
      const flagged = detectOutliers(
        rows,
        rule.targetVar,
        method,
        Number(rule.params.k ?? 1.5),
        Number(rule.params.z ?? 3),
      );
      if (rule.action === "drop") {
        rows = rows.filter((row) => !flagged.has(row._id));
      } else {
        // Bornes de winsorisation calculées une seule fois (et non à chaque ligne signalée).
        let bounds: { low: number; high: number } | null = null;
        if (rule.action === "winsorize" && flagged.size) {
          const values = numericValues(rows, rule.targetVar);
          const q1 = quantile(values, 0.25);
          const q3 = quantile(values, 0.75);
          if (q1 !== null && q3 !== null) {
            const k = Number(rule.params.k ?? 1.5);
            const iqr = q3 - q1;
            bounds = { low: q1 - k * iqr, high: q3 + k * iqr };
          }
        }
        rows = rows.map((row) => {
          if (!flagged.has(row._id)) return row;
          const next = copyRow(row);
          if (rule.action === "recode_missing") next[rule.targetVar] = null;
          if (rule.action === "winsorize") {
            const current = next[rule.targetVar];
            if (bounds && typeof current === "number") {
              next[rule.targetVar] = Math.min(bounds.high, Math.max(bounds.low, current));
            }
          }
          addFlag(next, `outlier:${rule.targetVar}`);
          if (rule.action === "flag") addAnomaly(next, tr(`Outlier ${method.toUpperCase()} sur ${rule.targetVar}`, `${method.toUpperCase()} outlier on ${rule.targetVar}`));
          return next;
        });
      }
    }

    if (rule.kind === "duplicate") {
      const keys = (rule.params.columns as string[] | undefined) ?? [rule.targetVar];
      const seen = new Set<string>();
      const duplicateIds = new Set<number>();
      for (const row of rows) {
        // Clé entièrement vide (identifiant oublié) : ce n'est pas le même enfant, juste une
        // case manquante — signalée par « Champ obligatoire », jamais supprimée comme doublon.
        if (keys.every((key) => row[key] === null || row[key] === undefined || String(row[key]).trim() === "")) continue;
        const signature = keys.map((key) => String(row[key] ?? "")).join("|");
        if (seen.has(signature)) duplicateIds.add(row._id);
        else seen.add(signature);
      }
      if (rule.action === "drop" || rule.action === "dedupe") {
        rows = rows.filter((row) => !duplicateIds.has(row._id));
      } else {
        rows = rows.map((row) => {
          if (!duplicateIds.has(row._id)) return row;
          const next = copyRow(row);
          addFlag(next, "duplicate");
          if (rule.action === "flag") addAnomaly(next, tr("Doublon détecté", "Duplicate found"));
          return next;
        });
      }
    }

    if (rule.kind === "repeat_diff") {
      const other = String(rule.params.variable2 ?? "");
      const threshold = Number(rule.params.threshold ?? 0);
      const hit = (row: DataRow) => {
        const left = numericCell(row[rule.targetVar]);
        const right = numericCell(row[other]);
        if (left === null || right === null) return false;
        return Math.abs(left - right) > threshold;
      };
      if (rule.action === "drop") {
        rows = rows.filter((row) => !hit(row));
      } else {
        rows = rows.map((row) => {
          if (!hit(row)) return row;
          const next = copyRow(row);
          if (rule.action === "recode_missing") next[rule.targetVar] = null;
          addFlag(next, `repeat:${rule.targetVar}`);
          if (rule.action === "flag") {
            addAnomaly(
              next,
              `${rule.name}: ${row[rule.targetVar]} vs ${row[other]}`,
            );
          }
          return next;
        });
      }
    }

    if (rule.kind === "panel_delta") {
      const idVar = String(rule.params.idVar ?? "");
      const orderVar = String(rule.params.orderVar ?? "");
      const mode = String(rule.params.mode ?? "abs");
      const minDelta = Number(rule.params.minDelta ?? Number.NEGATIVE_INFINITY);
      const maxDelta = Number(rule.params.maxDelta ?? Number.POSITIVE_INFINITY);
      const scale = Number(rule.params.scale ?? 1);
      const groups = groupSorted(rows, idVar, orderVar);
      const hit = (row: DataRow) => {
        const prev = previousInGroup(groups, row, idVar);
        if (!prev) return false;
        const current = numericCell(row[rule.targetVar]);
        const before = numericCell(prev[rule.targetVar]);
        if (current === null || before === null) return false;
        const delta =
          mode === "percent"
            ? ((current - before) / (before === 0 ? Number.NaN : before)) * 100
            : (current - before) * scale;
        if (!Number.isFinite(delta)) return false;
        return delta < minDelta || delta > maxDelta;
      };
      if (rule.action === "drop") {
        rows = rows.filter((row) => !hit(row));
      } else {
        rows = rows.map((row) => {
          if (!hit(row)) return row;
          const next = copyRow(row);
          if (rule.action === "recode_missing") next[rule.targetVar] = null;
          addFlag(next, `panel:${rule.targetVar}`);
          if (rule.action === "flag") addAnomaly(next, rule.name);
          return next;
        });
      }
    }

    if (rule.kind === "logic_if") {
      const ifOp = String(rule.params.ifOp ?? "eq") as LogicOp;
      const thenOp = String(rule.params.thenOp ?? "missing") as LogicOp;
      const thenVar = String(rule.params.thenVar ?? "");
      const hit = (row: DataRow) =>
        matchLogic(row[rule.targetVar], ifOp, scalarParam(rule.params.ifValue)) &&
        matchLogic(row[thenVar], thenOp, scalarParam(rule.params.thenValue));
      if (rule.action === "drop") {
        rows = rows.filter((row) => !hit(row));
      } else {
        rows = rows.map((row) => {
          if (!hit(row)) return row;
          const next = copyRow(row);
          addFlag(next, `logic:${rule.targetVar}`);
          if (rule.action === "flag") addAnomaly(next, rule.name);
          return next;
        });
      }
    }

    if (rule.kind === "who_flag") {
      const index = String(rule.params.index ?? "whz") as keyof typeof WHO_LIMITS;
      const limits = WHO_LIMITS[index] ?? WHO_LIMITS.whz;
      const hit = (row: DataRow) => {
        const value = numericCell(row[rule.targetVar]);
        if (value === null) return false;
        return value < limits.min || value > limits.max;
      };
      if (rule.action === "drop") {
        rows = rows.filter((row) => !hit(row));
      } else {
        rows = rows.map((row) => {
          if (!hit(row)) return row;
          const next = copyRow(row);
          if (rule.action === "recode_missing") next[rule.targetVar] = null;
          addFlag(next, `who:${index}`);
          if (rule.action === "flag") {
            addAnomaly(next, tr(`${limits.label} hors plage OMS (${row[rule.targetVar]})`, `${limits.label} outside the WHO range (${row[rule.targetVar]})`));
          }
          return next;
        });
      }
    }

    if (rule.kind === "cross_compare") {
      const other = String(rule.params.variable2 ?? "");
      const op = String(rule.params.op ?? "gt") as CompareOp;
      rows = applyHit(
        rows,
        rule,
        (row) => {
          const left = numericCell(row[rule.targetVar]);
          const right = numericCell(row[other]);
          if (left === null || right === null) return false;
          return !compareNumbers(left, op, right);
        },
        `compare:${rule.targetVar}`,
      );
    }

    if (rule.kind === "diff_range") {
      const other = String(rule.params.variable2 ?? "");
      const min = Number(rule.params.min ?? Number.NEGATIVE_INFINITY);
      const max = Number(rule.params.max ?? Number.POSITIVE_INFINITY);
      rows = applyHit(
        rows,
        rule,
        (row) => {
          const left = numericCell(row[rule.targetVar]);
          const right = numericCell(row[other]);
          if (left === null || right === null) return false;
          const diff = left - right;
          return diff < min || diff > max;
        },
        `diff:${rule.targetVar}`,
      );
    }

    if (rule.kind === "date_order") {
      const other = String(rule.params.variable2 ?? "");
      const op = String(rule.params.op ?? "gte") as CompareOp;
      const offset = Number(rule.params.offsetDays ?? 0) * 86_400_000;
      rows = applyHit(
        rows,
        rule,
        (row) => {
          const left = orderCell(row[rule.targetVar]);
          const right = orderCell(row[other]);
          if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
          return !compareNumbers(left, op, right + offset);
        },
        `date:${rule.targetVar}`,
      );
    }

    if (rule.kind === "date_window") {
      const other = String(rule.params.variable2 ?? "");
      const minDays = Number(rule.params.minDays ?? 0);
      const maxDays = Number(rule.params.maxDays ?? 365);
      rows = applyHit(
        rows,
        rule,
        (row) => {
          const visit = orderCell(row[rule.targetVar]);
          const origin = orderCell(row[other]);
          if (!Number.isFinite(visit) || !Number.isFinite(origin)) return false;
          const days = (visit - origin) / 86_400_000;
          return days < minDays || days > maxDays;
        },
        `window:${rule.targetVar}`,
      );
    }

    if (rule.kind === "skip_logic") {
      const ifVar = String(rule.params.ifVar ?? "");
      const ifOp = String(rule.params.ifOp ?? "eq") as LogicOp;
      rows = applyHit(
        rows,
        rule,
        (row) =>
          matchLogic(row[ifVar], ifOp, scalarParam(rule.params.ifValue)) &&
          matchLogic(row[rule.targetVar], "not_missing"),
        `skip:${rule.targetVar}`,
      );
    }

    if (rule.kind === "digit_heaping") {
      const digits = ((rule.params.digits as number[] | undefined) ?? [0, 5]).map(Number);
      rows = applyHit(
        rows,
        rule,
        (row) => {
          const value = numericCell(row[rule.targetVar]);
          if (value === null) return false;
          return digits.includes(lastDigit(value));
        },
        `heaping:${rule.targetVar}`,
      );
    }

    if (rule.kind === "below_lod") {
      const threshold = Number(rule.params.threshold ?? 0);
      rows = applyHit(
        rows,
        rule,
        (row) => isBelowLod(row[rule.targetVar], threshold),
        `lod:${rule.targetVar}`,
      );
    }
  }

  // `_id` reste celui de la ligne brute : les corrections, imputations et l'audit
  // (« Ligne #12 ») ciblent `_id` sur rawRows. Renuméroter après une règle « drop »
  // décalait toutes les corrections suivantes vers la mauvaise ligne.
  return applyDerived(
    rows,
    derived.filter((item) => item.kind !== "who_zscore"),
  );
}

function unitSuffix(variable: CodebookVariable, spec: NonNullable<ReturnType<typeof detectAnthro>>) {
  const fromLabel = variable.label.match(/\(([^()]+)\)\s*$/)?.[1];
  const text = fromLabel ?? (spec.unit ? anthroUnitLabel(spec.unit) : "");
  return text ? ` ${text}` : "";
}

/** Nom lisible d'une règle de plage : unité et population cible (6–59 mois) pour les mesures. */
function rangeRuleName(variable: CodebookVariable) {
  const spec = detectAnthro(variable.name);
  if (!spec) return tr(`Validation de plage (${variable.name})`, `Range check (${variable.name})`);
  const bounds = `[${variable.min ?? "−∞"} ; ${variable.max ?? "+∞"}]`;
  const what = spec.kind === "age"
      ? tr("Âge hors population cible", "Age outside the target population")
      : tr(`${spec.label.replace(/\s*\(.*$/, "")} implausible`, `Implausible ${spec.label.replace(/\s*\(.*$/, "").toLowerCase()}`);
  // Unité détectée à l'import (« Poids (g) ») ; sinon l'unité par défaut de la mesure.
  const unit = unitSuffix(variable, spec);
  return `${what} ${bounds}${unit} (${variable.name})`;
}

export function defaultRulesFromCodebook(codebook: CodebookVariable[]): CleaningRule[] {
  const rules: CleaningRule[] = [];
  for (const variable of codebook) {
    if (variable.missingValues.length) {
      rules.push({
        id: `RULE_${variable.name}_NA`,
        name: tr(`Sentinelles → manquant (${variable.name})`, `Sentinel codes → missing (${variable.name})`),
        kind: "sentinel",
        targetVar: variable.name,
        action: "recode_missing",
        params: { values: variable.missingValues },
        active: true,
      });
    }
    // Un identifiant vide est une anomalie ; les autres manquants restent « normaux »
    // tant qu’aucune règle « Champ obligatoire » n’est ajoutée (skip logic, optionnel…).
    if (variable.type === "id" || variable.role === "ID") {
      rules.push({
        id: `RULE_${variable.name}_REQUIRED`,
        name: tr(`Champ obligatoire (${variable.name})`, `Required field (${variable.name})`),
        kind: "required",
        targetVar: variable.name,
        action: "flag",
        params: {},
        active: true,
      });
    }
    if (variable.type === "numeric" && (variable.min != null || variable.max != null)) {
      rules.push({
        id: `RULE_${variable.name}_RANGE`,
        name: rangeRuleName(variable),
        kind: "range",
        targetVar: variable.name,
        action: "flag",
        params: { min: variable.min ?? -Infinity, max: variable.max ?? Infinity },
        active: true,
      });
    }
    if (variable.role === "Ethics" && variable.type === "binary") {
      rules.push({
        id: `RULE_${variable.name}_ETHICS`,
        name: tr("Conformité du consentement éclairé", "Informed consent compliance"),
        kind: "consent",
        targetVar: variable.name,
        action: "flag",
        params: { equals: 0 },
        active: true,
      });
    }
  }
  return rules;
}

/** Ajoute les règles « obligatoire » manquantes pour les identifiants (projets déjà créés). */
export function ensureIdRequiredRules(
  rules: CleaningRule[],
  codebook: CodebookVariable[],
): CleaningRule[] {
  const next = [...rules];
  for (const variable of codebook) {
    if (variable.type !== "id" && variable.role !== "ID") continue;
    const exists = next.some(
      (rule) => rule.kind === "required" && rule.targetVar === variable.name,
    );
    if (exists) continue;
    next.push({
      id: `RULE_${variable.name}_REQUIRED`,
      name: tr(`Champ obligatoire (${variable.name})`, `Required field (${variable.name})`),
      kind: "required",
      targetVar: variable.name,
      action: "flag",
      params: {},
      active: true,
    });
  }
  return next;
}
