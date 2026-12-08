import { cellOf, getColumn, type ColumnarTable } from "@/lib/engine/table";
import { uid } from "@/lib/utils";
import type { CellImputation, CellValue, CodebookVariable, DataRow } from "@/types";

const SKIP_ALWAYS = /email|note|comment|motif|reason|failure|description|desc|autre|other/i;
const KEY_CANDIDATES = [
  "operator",
  "currency",
  "status",
  "country",
  "city",
  "channel",
  "merchant_id",
  "transaction_type",
  "settlement_status",
  "sexe",
  "sex",
  "gender",
  "zone",
  "region",
];

type Guess = { value: CellValue; source: CellImputation["source"] };

/**
 * Accès en lecture par index de ligne, identique pour des lignes ou une table colonnaire :
 * aucune ligne n'est matérialisée, les groupes sont des listes d'index.
 */
interface Frame {
  size: number;
  get(index: number, name: string): CellValue | undefined;
  id(index: number): number;
}

function frameOf(source: DataRow[] | ColumnarTable): Frame {
  if (Array.isArray(source)) {
    return {
      size: source.length,
      get: (index, name) => {
        const value = source[index][name];
        return Array.isArray(value) ? undefined : value;
      },
      id: (index) => source[index]._id,
    };
  }
  const cache = new Map<string, ReturnType<typeof getColumn>>();
  return {
    size: source.rowCount,
    get: (index, name) => {
      let column = cache.get(name);
      if (column === undefined && !cache.has(name)) {
        column = getColumn(source, name);
        cache.set(name, column);
      }
      return column ? cellOf(column, index) : undefined;
    },
    id: (index) => source.ids[index],
  };
}

function isBlank(value: CellValue | undefined) {
  return value === null || value === undefined || value === "";
}

function toNumber(value: CellValue | undefined): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value.replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function modeOf(frame: Frame, indices: Iterable<number>, name: string): CellValue | null {
  const counts = new Map<string, { count: number; value: CellValue }>();
  for (const index of indices) {
    const value = frame.get(index, name);
    if (value === undefined || isBlank(value)) continue;
    const key = String(value);
    const prev = counts.get(key);
    if (prev) prev.count += 1;
    else counts.set(key, { count: 1, value });
  }
  let best: { count: number; value: CellValue } | null = null;
  for (const item of counts.values()) {
    if (!best || item.count > best.count) best = item;
  }
  return best ? best.value : null;
}

function medianOf(frame: Frame, indices: Iterable<number>, name: string): number | null {
  const values: number[] = [];
  for (const index of indices) {
    const n = toNumber(frame.get(index, name));
    if (n !== null) values.push(n);
  }
  if (!values.length) return null;
  const sorted = Float64Array.from(values).sort();
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function* range(size: number) {
  for (let i = 0; i < size; i += 1) yield i;
}

function serialize(value: CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

function filledRate(frame: Frame, name: string) {
  let filled = 0;
  for (let i = 0; i < frame.size; i += 1) if (!isBlank(frame.get(i, name))) filled += 1;
  return filled / Math.max(frame.size, 1);
}

function pickKeyColumns(codebook: CodebookVariable[], frame: Frame) {
  const names = codebook.map((variable) => variable.name);
  const preferred = KEY_CANDIDATES.map((alias) =>
    names.find((name) => name.toLowerCase().includes(alias.toLowerCase())),
  ).filter((name): name is string => Boolean(name));
  const categoricals = codebook
    .filter((variable) => variable.type === "categorical" || variable.type === "binary" || variable.type === "id")
    .map((variable) => variable.name)
    .filter((name) => !preferred.includes(name));
  const keys = [...new Set([...preferred, ...categoricals])].filter(
    (name) => filledRate(frame, name) >= 0.4,
  );
  return keys.slice(0, 4);
}

function groupKey(frame: Frame, index: number, keys: string[]) {
  return keys.map((key) => String(frame.get(index, key) ?? "")).join("|");
}

/** Colonnes de la formule montant = frais + net (mobile money, totaux…), résolues une fois. */
function formulaColumns(codebook: CodebookVariable[]) {
  const names = new Map(codebook.map((variable) => [variable.name.toLowerCase(), variable.name]));
  const amount = names.get("amount") ?? names.get("montant");
  const fee = names.get("fee_amount") ?? names.get("fee") ?? names.get("frais");
  const net = names.get("net_amount") ?? names.get("net") ?? names.get("montant_net");
  return amount && fee && net ? { amount, fee, net } : null;
}

function formulaGuess(
  frame: Frame,
  index: number,
  column: string,
  formula: ReturnType<typeof formulaColumns>,
): Guess | null {
  if (!formula) return null;
  const { amount, fee, net } = formula;
  if (column !== amount && column !== fee && column !== net) return null;
  const a = toNumber(frame.get(index, amount));
  const f = toNumber(frame.get(index, fee));
  const n = toNumber(frame.get(index, net));
  if (column === net && a !== null && f !== null) {
    return { value: Number((a - f).toFixed(2)), source: "formula" };
  }
  if (column === fee && a !== null && n !== null) {
    return { value: Number((a - n).toFixed(2)), source: "formula" };
  }
  if (column === amount && f !== null && n !== null) {
    return { value: Number((f + n).toFixed(2)), source: "formula" };
  }
  return null;
}

/**
 * Estime les cellules vides à partir des formules, puis des groupes (médiane / mode),
 * puis d'une référence globale. Ne remplit pas les données : renvoie des suggestions à valider.
 *
 * Complexité : O(variables × lignes) — statistiques de groupe et globales calculées une
 * seule fois par variable. Fonctionne directement sur la table colonnaire du résultat.
 */
export function suggestImputations(
  source: DataRow[] | ColumnarTable,
  codebook: CodebookVariable[],
): CellImputation[] {
  const frame = frameOf(source);
  const allKeys = pickKeyColumns(codebook, frame);
  const formula = formulaColumns(codebook);
  const out: CellImputation[] = [];
  /** Regroupements (listes d'index) par ensemble de clés (hors colonne cible). */
  const groupCache = new Map<string, Map<string, number[]>>();

  function groupsFor(keys: string[]) {
    const cacheKey = keys.join("\u0000");
    let byGroup = groupCache.get(cacheKey);
    if (!byGroup) {
      byGroup = new Map<string, number[]>();
      for (let i = 0; i < frame.size; i += 1) {
        const key = groupKey(frame, i, keys);
        const list = byGroup.get(key);
        if (list) list.push(i);
        else byGroup.set(key, [i]);
      }
      groupCache.set(cacheKey, byGroup);
    }
    return byGroup;
  }

  for (const variable of codebook) {
    const name = variable.name;
    if (SKIP_ALWAYS.test(`${name} ${variable.label}`)) continue;
    const fillRate = filledRate(frame, name);
    // Colonnes quasi vides (ex. email 0 %) : pas d'invention globale agressive
    if (fillRate < 0.05 || fillRate === 1) continue;

    const numeric = variable.type === "numeric";
    const keys = allKeys.filter((key) => key !== name);
    const byGroup = groupsFor(keys);
    /** Par groupe : nombre de pairs renseignés + estimation (calculés à la demande). */
    const groupStats = new Map<string, { peers: number; guess: CellValue | null }>();
    let globalGuess: CellValue | null | undefined;

    for (let index = 0; index < frame.size; index += 1) {
      if (!isBlank(frame.get(index, name))) continue;

      const fromFormula = formulaGuess(frame, index, name, formula);
      if (fromFormula) {
        out.push({
          id: uid("imp"),
          rowId: frame.id(index),
          column: name,
          value: serialize(fromFormula.value),
          source: fromFormula.source,
          status: "pending",
        });
        continue;
      }

      const key = groupKey(frame, index, keys);
      let stats = groupStats.get(key);
      if (!stats) {
        const peers = (byGroup.get(key) ?? []).filter((item) => !isBlank(frame.get(item, name)));
        stats = {
          peers: peers.length,
          guess: numeric ? medianOf(frame, peers, name) : modeOf(frame, peers, name),
        };
        groupStats.set(key, stats);
      }

      let guess = stats.guess;
      let source: CellImputation["source"] = numeric ? "group_median" : "group_mode";
      if (guess === null) {
        if (globalGuess === undefined) {
          globalGuess = numeric
            ? medianOf(frame, range(frame.size), name)
            : modeOf(frame, range(frame.size), name);
        }
        guess = globalGuess;
        source = "global";
      }
      if (numeric && typeof guess === "number") guess = Number(guess.toFixed(4));

      if (guess === null || isBlank(guess)) continue;
      // Exiger un minimum de soutien pour les guesses de groupe
      if (source !== "global" && stats.peers < 2 && !numeric) continue;
      if (source === "global" && fillRate < 0.25) continue;

      out.push({
        id: uid("imp"),
        rowId: frame.id(index),
        column: name,
        value: serialize(guess),
        source,
        status: "pending",
      });
    }
  }

  return out;
}
