import type {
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
import { applyWhoZscores } from "@/lib/engine/who-zscore";

function cloneRows(rows: DataRow[]): DataRow[] {
  return rows.map((row) => ({
    ...row,
    _anomalies: [],
    _flags: [],
  }));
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
    const next = { ...row };
    if (rule.action === "recode_missing") next[rule.targetVar] = null;
    addFlag(next, flagKey);
    if (rule.action === "flag") addAnomaly(next, rule.name);
    return next;
  });
}

export function detectOutliers(rows: DataRow[], name: string, method: "iqr" | "zscore", k = 1.5, z = 3) {
  const values = numericValues(rows, name);
  const flagged = new Set<number>();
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

export function applyCellPatches(rows: DataRow[], patches: CellPatch[]) {
  if (!patches.length) return rows;
  return rows.map((row) => {
    let current = row;
    for (const patch of patches) {
      if (String(current[patch.matchVar] ?? "") !== String(patch.matchValue)) continue;
      if (current === row) current = { ...row };
      current[patch.setVar] = coercePatchValue(patch.setValue);
      addFlag(current, `patch:${patch.setVar}`);
    }
    return current;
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
    });
  }
  return next;
}

export function applyPipeline(
  rawRows: DataRow[],
  codebook: CodebookVariable[],
  rules: CleaningRule[],
  derived: DerivedVariable[] = [],
  patches: CellPatch[] = [],
): DataRow[] {
  let rows = applyCellPatches(cloneRows(rawRows), patches);
  const byName = new Map(codebook.map((variable) => [variable.name, variable]));

  for (const variable of codebook) {
    rows = rows.map((row) => {
      const next = { ...row };
      const current = next[variable.name];
      const isSentinel = variable.missingValues.some((value) => String(current) === String(value));
      if (isSentinel) {
        next[variable.name] = null;
        addFlag(next, `missing:${variable.name}`);
      }
      return next;
    });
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
          const next = { ...row };
          addFlag(next, `required:${rule.targetVar}`);
          addAnomaly(next, `${rule.name || "Champ obligatoire"}: ${rule.targetVar} manquant`);
          return next;
        });
      }
    }

    if (rule.kind === "sentinel") {
      const sentinels = (rule.params.values as Array<string | number> | undefined) ??
        byName.get(rule.targetVar)?.missingValues ??
        [];
      rows = rows.map((row) => {
        if (!sentinels.some((value) => String(row[rule.targetVar]) === String(value))) return row;
        const next = { ...row, [rule.targetVar]: rule.action === "flag" ? row[rule.targetVar] : null };
        addFlag(next, `sentinel:${rule.targetVar}`);
        if (rule.action === "flag") addAnomaly(next, `Sentinelle sur ${rule.targetVar}`);
        return next;
      });
    }

    if (rule.kind === "range") {
      const min = Number(rule.params.min);
      const max = Number(rule.params.max);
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
          const next = { ...row };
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
          const next = { ...row };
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
        rows = rows.map((row) => {
          if (!flagged.has(row._id)) return row;
          const next = { ...row };
          if (rule.action === "recode_missing") next[rule.targetVar] = null;
          if (rule.action === "winsorize") {
            const values = numericValues(rows, rule.targetVar);
            const q1 = quantile(values, 0.25);
            const q3 = quantile(values, 0.75);
            const current = next[rule.targetVar];
            if (q1 !== null && q3 !== null && typeof current === "number") {
              const k = Number(rule.params.k ?? 1.5);
              const iqr = q3 - q1;
              next[rule.targetVar] = Math.min(q3 + k * iqr, Math.max(q1 - k * iqr, current));
            }
          }
          addFlag(next, `outlier:${rule.targetVar}`);
          if (rule.action === "flag") addAnomaly(next, `Outlier ${method.toUpperCase()} sur ${rule.targetVar}`);
          return next;
        });
      }
    }

    if (rule.kind === "duplicate") {
      const keys = (rule.params.columns as string[] | undefined) ?? [rule.targetVar];
      const seen = new Set<string>();
      const duplicateIds = new Set<number>();
      for (const row of rows) {
        const signature = keys.map((key) => String(row[key] ?? "")).join("|");
        if (seen.has(signature)) duplicateIds.add(row._id);
        else seen.add(signature);
      }
      if (rule.action === "drop" || rule.action === "dedupe") {
        rows = rows.filter((row) => !duplicateIds.has(row._id));
      } else {
        rows = rows.map((row) => {
          if (!duplicateIds.has(row._id)) return row;
          const next = { ...row };
          addFlag(next, "duplicate");
          if (rule.action === "flag") addAnomaly(next, "Doublon détecté");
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
          const next = { ...row };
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
          const next = { ...row };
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
          const next = { ...row };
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
          const next = { ...row };
          if (rule.action === "recode_missing") next[rule.targetVar] = null;
          addFlag(next, `who:${index}`);
          if (rule.action === "flag") {
            addAnomaly(next, `${limits.label} hors plage OMS (${row[rule.targetVar]})`);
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

  rows = applyDerived(
    rows,
    derived.filter((item) => item.kind !== "who_zscore"),
  );
  return rows.map((row, index) => ({ ...row, _id: index + 1 }));
}

export function defaultRulesFromCodebook(codebook: CodebookVariable[]): CleaningRule[] {
  const rules: CleaningRule[] = [];
  for (const variable of codebook) {
    if (variable.missingValues.length) {
      rules.push({
        id: `RULE_${variable.name}_NA`,
        name: `Sentinelles → manquant (${variable.name})`,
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
        name: `Champ obligatoire (${variable.name})`,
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
        name: `Validation de plage (${variable.name})`,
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
        name: "Conformité du consentement éclairé",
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
      name: `Champ obligatoire (${variable.name})`,
      kind: "required",
      targetVar: variable.name,
      action: "flag",
      params: {},
      active: true,
    });
  }
  return next;
}
