import { tr } from "@/lib/i18n";
import type { CellValue, DataRow } from "@/types";

/**
 * Formules libres (équivalent de `gen` / `egen` de Stata, `mutate` de R).
 *
 * Syntaxe :
 * - colonnes par leur nom (`poids`), ou entre accents graves si le nom contient
 *   des espaces ou des signes (`` `poids kg` ``) ;
 * - nombres (`1.5`), textes entre guillemets (`"MAS"`), `NA` pour une valeur manquante ;
 * - `+ - * / ^`, comparaisons `== != < > <= >=` (vrai = 1, faux = 0),
 *   `and` / `or` / `not` (ou `& | !`) ;
 * - fonctions de ligne : `if(c, a, b)`, `missing(x)`, `coalesce(a, b, …)`, `abs`, `round(x, d)`,
 *   `floor`, `ceil`, `sqrt`, `log`, `exp`, `min(…)`, `max(…)`, `todate(x)`,
 *   `lower(x)`, `upper(x)`, `trim(x)` (texte) ;
 * - fonctions de groupe (par identifiant, triées par visite, comme `bysort id (visite):`) :
 *   `lag(x, n)`, `lead(x, n)`, `first(x)`, `last(x)`, `rank()`, `group_count()`,
 *   `group_sum(x)`, `group_mean(x)`, `group_min(x)`, `group_max(x)`.
 *
 * Valeurs manquantes : un calcul qui touche une valeur manquante donne une valeur
 * manquante (comme R). `min` / `max` / `coalesce` et les agrégats de groupe ignorent
 * les manquants. Une date dans un calcul vaut son nombre de jours depuis le 1970-01-01 :
 * `date_sortie - date_admission` donne une durée en jours.
 */

export type FormulaValue = number | string | null;

export type FormulaNode =
  | { type: "num"; value: number }
  | { type: "str"; value: string }
  | { type: "na" }
  | { type: "col"; name: string }
  | { type: "unary"; op: "-" | "not"; arg: FormulaNode }
  | { type: "binary"; op: BinaryOp; left: FormulaNode; right: FormulaNode }
  | { type: "call"; name: string; args: FormulaNode[] };

export type BinaryOp = "+" | "-" | "*" | "/" | "^" | "==" | "!=" | "<" | ">" | "<=" | ">=" | "and" | "or";

export class FormulaError extends Error {
  constructor(
    message: string,
    readonly position: number,
  ) {
    super(message);
    this.name = "FormulaError";
  }
}

type FunctionSpec = { min: number; max: number; group?: boolean; text?: boolean };

/** Fonctions reconnues (nom en minuscules → nombre d'arguments). */
export const FORMULA_FUNCTIONS: Record<string, FunctionSpec> = {
  if: { min: 3, max: 3 },
  missing: { min: 1, max: 1 },
  coalesce: { min: 1, max: 20 },
  abs: { min: 1, max: 1 },
  round: { min: 1, max: 2 },
  floor: { min: 1, max: 1 },
  ceil: { min: 1, max: 1 },
  sqrt: { min: 1, max: 1 },
  log: { min: 1, max: 1 },
  exp: { min: 1, max: 1 },
  min: { min: 1, max: 20 },
  max: { min: 1, max: 20 },
  todate: { min: 1, max: 1 },
  lower: { min: 1, max: 1, text: true },
  upper: { min: 1, max: 1, text: true },
  trim: { min: 1, max: 1, text: true },
  lag: { min: 1, max: 2, group: true },
  lead: { min: 1, max: 2, group: true },
  first: { min: 1, max: 1, group: true },
  last: { min: 1, max: 1, group: true },
  rank: { min: 0, max: 0, group: true },
  group_count: { min: 0, max: 0, group: true },
  group_sum: { min: 1, max: 1, group: true },
  group_mean: { min: 1, max: 1, group: true },
  group_min: { min: 1, max: 1, group: true },
  group_max: { min: 1, max: 1, group: true },
};

// ---------------------------------------------------------------------------
// Analyse
// ---------------------------------------------------------------------------

type Token =
  | { kind: "num"; value: number; pos: number }
  | { kind: "str"; value: string; pos: number }
  | { kind: "ident"; value: string; quoted: boolean; pos: number }
  | { kind: "op"; value: string; pos: number }
  | { kind: "end"; pos: number };

const OPERATORS = ["==", "!=", "<>", "<=", ">=", "&&", "||", "+", "-", "*", "/", "^", "<", ">", "(", ")", ",", "&", "|", "!", "="];

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const char = source[i];
    if (/\s/.test(char)) {
      i += 1;
      continue;
    }
    const start = i;
    if (/[0-9]/.test(char) || (char === "." && /[0-9]/.test(source[i + 1] ?? ""))) {
      const match = /^(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(source.slice(i));
      if (!match) throw new FormulaError(tr("Nombre illisible", "Unreadable number"), i);
      tokens.push({ kind: "num", value: Number(match[0]), pos: start });
      i += match[0].length;
      continue;
    }
    if (char === '"' || char === "'") {
      let j = i + 1;
      let text = "";
      while (j < source.length && source[j] !== char) {
        if (source[j] === "\\" && j + 1 < source.length) {
          text += source[j + 1];
          j += 2;
          continue;
        }
        text += source[j];
        j += 1;
      }
      if (j >= source.length) throw new FormulaError(tr("Guillemet non fermé", "Unclosed quote"), start);
      tokens.push({ kind: "str", value: text, pos: start });
      i = j + 1;
      continue;
    }
    if (char === "`") {
      const end = source.indexOf("`", i + 1);
      if (end < 0) throw new FormulaError(tr("Accent grave non fermé", "Unclosed backtick"), start);
      tokens.push({ kind: "ident", value: source.slice(i + 1, end), quoted: true, pos: start });
      i = end + 1;
      continue;
    }
    if (/[\p{L}_]/u.test(char)) {
      const match = /^[\p{L}_][\p{L}\p{N}_.]*/u.exec(source.slice(i))!;
      tokens.push({ kind: "ident", value: match[0], quoted: false, pos: start });
      i += match[0].length;
      continue;
    }
    const op = OPERATORS.find((candidate) => source.startsWith(candidate, i));
    if (!op) throw new FormulaError(tr(`Caractère inattendu « ${char} »`, `Unexpected character “${char}”`), i);
    tokens.push({ kind: "op", value: op, pos: start });
    i += op.length;
  }
  tokens.push({ kind: "end", pos: source.length });
  return tokens;
}

const KEYWORD_OPS: Record<string, "and" | "or" | "not"> = { and: "and", or: "or", not: "not", et: "and", ou: "or", non: "not" };

class Parser {
  private index = 0;
  constructor(private readonly tokens: Token[]) {}

  private peek() {
    return this.tokens[this.index];
  }

  private next() {
    const token = this.tokens[this.index];
    this.index += 1;
    return token;
  }

  private isOp(...values: string[]) {
    const token = this.peek();
    return token.kind === "op" && values.includes(token.value);
  }

  private isKeyword(word: "and" | "or" | "not") {
    const token = this.peek();
    return token.kind === "ident" && !token.quoted && KEYWORD_OPS[token.value.toLowerCase()] === word;
  }

  parse(): FormulaNode {
    if (this.peek().kind === "end") throw new FormulaError(tr("Formule vide", "Empty formula"), 0);
    const node = this.or();
    const rest = this.peek();
    if (rest.kind !== "end") {
      throw new FormulaError(tr("Élément en trop dans la formule", "Unexpected extra element in the formula"), rest.pos);
    }
    return node;
  }

  private or(): FormulaNode {
    let left = this.and();
    while (this.isOp("|", "||") || this.isKeyword("or")) {
      this.next();
      left = { type: "binary", op: "or", left, right: this.and() };
    }
    return left;
  }

  private and(): FormulaNode {
    let left = this.not();
    while (this.isOp("&", "&&") || this.isKeyword("and")) {
      this.next();
      left = { type: "binary", op: "and", left, right: this.not() };
    }
    return left;
  }

  private not(): FormulaNode {
    if (this.isOp("!") || this.isKeyword("not")) {
      this.next();
      return { type: "unary", op: "not", arg: this.not() };
    }
    return this.comparison();
  }

  private comparison(): FormulaNode {
    const left = this.additive();
    if (this.isOp("==", "=", "!=", "<>", "<", ">", "<=", ">=")) {
      const raw = this.next() as { value: string };
      const op = (raw.value === "=" ? "==" : raw.value === "<>" ? "!=" : raw.value) as BinaryOp;
      return { type: "binary", op, left, right: this.additive() };
    }
    return left;
  }

  private additive(): FormulaNode {
    let left = this.multiplicative();
    while (this.isOp("+", "-")) {
      const op = (this.next() as { value: string }).value as BinaryOp;
      left = { type: "binary", op, left, right: this.multiplicative() };
    }
    return left;
  }

  private multiplicative(): FormulaNode {
    let left = this.unary();
    while (this.isOp("*", "/")) {
      const op = (this.next() as { value: string }).value as BinaryOp;
      left = { type: "binary", op, left, right: this.unary() };
    }
    return left;
  }

  private unary(): FormulaNode {
    if (this.isOp("-")) {
      this.next();
      return { type: "unary", op: "-", arg: this.unary() };
    }
    if (this.isOp("+")) {
      this.next();
      return this.unary();
    }
    return this.power();
  }

  private power(): FormulaNode {
    const base = this.primary();
    if (this.isOp("^")) {
      this.next();
      return { type: "binary", op: "^", left: base, right: this.unary() };
    }
    return base;
  }

  private primary(): FormulaNode {
    const token = this.next();
    if (token.kind === "num") return { type: "num", value: token.value };
    if (token.kind === "str") return { type: "str", value: token.value };
    if (token.kind === "op" && token.value === "(") {
      const inner = this.or();
      this.expect(")");
      return inner;
    }
    if (token.kind === "ident") {
      if (!token.quoted && this.isOp("(")) {
        const name = token.value.toLowerCase();
        const spec = FORMULA_FUNCTIONS[name];
        if (!spec) throw new FormulaError(tr(`Fonction inconnue : ${token.value}`, `Unknown function: ${token.value}`), token.pos);
        this.next();
        const args: FormulaNode[] = [];
        if (!this.isOp(")")) {
          args.push(this.or());
          while (this.isOp(",")) {
            this.next();
            args.push(this.or());
          }
        }
        this.expect(")");
        if (args.length < spec.min || args.length > spec.max) {
          const expected = spec.min === spec.max ? String(spec.min) : `${spec.min}–${spec.max}`;
          throw new FormulaError(
            tr(`${name}() attend ${expected} argument(s)`, `${name}() expects ${expected} argument(s)`),
            token.pos,
          );
        }
        return { type: "call", name, args };
      }
      if (!token.quoted && /^(na|null)$/i.test(token.value)) return { type: "na" };
      return { type: "col", name: token.value };
    }
    if (token.kind === "end") throw new FormulaError(tr("Formule incomplète", "Incomplete formula"), token.pos);
    throw new FormulaError(tr(`« ${token.value} » inattendu`, `Unexpected “${token.value}”`), token.pos);
  }

  private expect(value: string) {
    const token = this.next();
    if (token.kind !== "op" || token.value !== value) {
      throw new FormulaError(tr(`« ${value} » attendu`, `“${value}” expected`), token.pos);
    }
  }
}

export function parseFormula(source: string): FormulaNode {
  return new Parser(tokenize(source)).parse();
}

/** Colonnes citées par la formule (ordre d'apparition, sans doublon). */
export function formulaColumns(node: FormulaNode, out: string[] = []): string[] {
  if (node.type === "col") {
    if (!out.includes(node.name)) out.push(node.name);
  } else if (node.type === "unary") formulaColumns(node.arg, out);
  else if (node.type === "binary") {
    formulaColumns(node.left, out);
    formulaColumns(node.right, out);
  } else if (node.type === "call") for (const arg of node.args) formulaColumns(arg, out);
  return out;
}

export function usesGroupFunctions(node: FormulaNode): boolean {
  if (node.type === "call") return Boolean(FORMULA_FUNCTIONS[node.name]?.group) || node.args.some(usesGroupFunctions);
  if (node.type === "unary") return usesGroupFunctions(node.arg);
  if (node.type === "binary") return usesGroupFunctions(node.left) || usesGroupFunctions(node.right);
  return false;
}

const PLAIN_NAME = /^[\p{L}_][\p{L}\p{N}_.]*$/u;

function nameText(name: string) {
  const keyword = /^(na|null)$/i.test(name) || Boolean(KEYWORD_OPS[name.toLowerCase()]);
  return PLAIN_NAME.test(name) && !keyword ? name : `\`${name}\``;
}

const PRECEDENCE: Record<BinaryOp, number> = {
  or: 1,
  and: 2,
  "==": 4,
  "!=": 4,
  "<": 4,
  ">": 4,
  "<=": 4,
  ">=": 4,
  "+": 5,
  "-": 5,
  "*": 6,
  "/": 6,
  "^": 8,
};

/** Formule réécrite (forme canonique) — sert au renommage de colonnes. */
export function formatFormula(node: FormulaNode, parent = 0): string {
  switch (node.type) {
    case "num":
      return String(node.value);
    case "str":
      return JSON.stringify(node.value);
    case "na":
      return "NA";
    case "col":
      return nameText(node.name);
    case "unary": {
      const text = node.op === "-" ? `-${formatFormula(node.arg, 7)}` : `not ${formatFormula(node.arg, 3)}`;
      const own = node.op === "-" ? 7 : 3;
      return own < parent ? `(${text})` : text;
    }
    case "binary": {
      const own = PRECEDENCE[node.op];
      const rightPrec = node.op === "^" ? own : own + 1;
      const text = `${formatFormula(node.left, node.op === "^" ? own + 1 : own)} ${node.op} ${formatFormula(node.right, rightPrec)}`;
      return own < parent ? `(${text})` : text;
    }
    case "call":
      return `${node.name}(${node.args.map((arg) => formatFormula(arg)).join(", ")})`;
  }
}

export function renameFormulaColumns(source: string, map: Map<string, string>): string {
  let node: FormulaNode;
  try {
    node = parseFormula(source);
  } catch {
    return source;
  }
  if (!formulaColumns(node).some((name) => map.has(name))) return source;
  const rename = (current: FormulaNode): FormulaNode => {
    if (current.type === "col") return { ...current, name: map.get(current.name) ?? current.name };
    if (current.type === "unary") return { ...current, arg: rename(current.arg) };
    if (current.type === "binary") return { ...current, left: rename(current.left), right: rename(current.right) };
    if (current.type === "call") return { ...current, args: current.args.map(rename) };
    return current;
  };
  return formatFormula(rename(node));
}

/** Vérifie la formule contre les colonnes disponibles. Renvoie un message d'erreur ou `null`. */
export function checkFormula(source: string, columns: Iterable<string>): string | null {
  let node: FormulaNode;
  try {
    node = parseFormula(source);
  } catch (error) {
    if (error instanceof FormulaError) {
      return tr(`${error.message} (position ${error.position + 1})`, `${error.message} (position ${error.position + 1})`);
    }
    throw error;
  }
  const known = new Set(columns);
  const unknown = formulaColumns(node).filter((name) => !known.has(name));
  if (unknown.length) return tr(`Colonne inconnue : ${unknown.join(", ")}`, `Unknown column: ${unknown.join(", ")}`);
  return null;
}

// ---------------------------------------------------------------------------
// Évaluation (vectorisée : chaque nœud renvoie une colonne entière)
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;
const DATE_TEXT = /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function toValue(cell: CellValue | number | string[] | undefined): FormulaValue {
  if (cell === null || cell === undefined || cell === "") return null;
  if (typeof cell === "number") return Number.isFinite(cell) ? cell : null;
  if (typeof cell === "boolean") return cell ? 1 : 0;
  if (Array.isArray(cell)) return null;
  return cell;
}

/** Nombre, ou date → jours depuis 1970-01-01, ou `null`. */
function toNumber(value: FormulaValue): number | null {
  if (value === null) return null;
  if (typeof value === "number") return value;
  const text = value.trim();
  if (text === "") return null;
  const n = Number(text.replace(",", "."));
  if (Number.isFinite(n)) return n;
  if (DATE_TEXT.test(text)) {
    const time = Date.parse(text.length === 10 ? `${text}T00:00:00Z` : text);
    if (!Number.isNaN(time)) return Math.floor(time / DAY_MS);
  }
  return null;
}

function finite(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

function truthy(value: FormulaValue): boolean | null {
  if (value === null) return null;
  if (typeof value === "number") return value !== 0;
  const n = toNumber(value);
  if (n !== null) return n !== 0;
  return value.trim() !== "";
}

function compare(op: BinaryOp, a: FormulaValue, b: FormulaValue): FormulaValue {
  if (a === null || b === null) return null;
  const left = toNumber(a);
  const right = toNumber(b);
  let order: number;
  if (left !== null && right !== null) order = left === right ? 0 : left < right ? -1 : 1;
  else {
    const x = String(a);
    const y = String(b);
    order = x === y ? 0 : x < y ? -1 : 1;
  }
  switch (op) {
    case "==":
      return order === 0 ? 1 : 0;
    case "!=":
      return order !== 0 ? 1 : 0;
    case "<":
      return order < 0 ? 1 : 0;
    case ">":
      return order > 0 ? 1 : 0;
    case "<=":
      return order <= 0 ? 1 : 0;
    default:
      return order >= 0 ? 1 : 0;
  }
}

function arithmetic(op: BinaryOp, a: FormulaValue, b: FormulaValue): FormulaValue {
  if (op === "+" && (typeof a === "string" || typeof b === "string") && (toNumber(a) === null || toNumber(b) === null)) {
    // Concaténation de textes (« "lot_" + village »).
    if (a === null || b === null) return null;
    return `${a}${b}`;
  }
  const x = toNumber(a);
  const y = toNumber(b);
  if (x === null || y === null) return null;
  switch (op) {
    case "+":
      return finite(x + y);
    case "-":
      return finite(x - y);
    case "*":
      return finite(x * y);
    case "/":
      return y === 0 ? null : finite(x / y);
    default:
      return finite(x ** y);
  }
}

export interface FormulaGroupOptions {
  idVar?: string;
  orderVar?: string;
}

interface GroupIndex {
  /** Pour chaque ligne : identifiant du groupe et position dans le groupe trié. */
  groupOf: Int32Array;
  positionOf: Int32Array;
  /** Indices de lignes de chaque groupe, triés par visite. */
  members: number[][];
}

function orderKey(cell: CellValue | number | string[] | undefined): number {
  const value = toValue(cell);
  const n = toNumber(value);
  if (n !== null) return n;
  if (typeof value === "string") {
    const time = Date.parse(value);
    if (!Number.isNaN(time)) return time / DAY_MS;
  }
  return Number.NaN;
}

function buildGroups(rows: DataRow[], options: FormulaGroupOptions): GroupIndex {
  const byKey = new Map<string, number[]>();
  for (let i = 0; i < rows.length; i += 1) {
    const key = options.idVar ? String(rows[i][options.idVar] ?? "") : "";
    const list = byKey.get(key);
    if (list) list.push(i);
    else byKey.set(key, [i]);
  }
  const members = [...byKey.values()];
  const groupOf = new Int32Array(rows.length);
  const positionOf = new Int32Array(rows.length);
  members.forEach((list, groupIndex) => {
    if (options.orderVar) {
      const orderVar = options.orderVar;
      const keys = new Map(list.map((index) => [index, orderKey(rows[index][orderVar])]));
      list.sort((a, b) => {
        const x = keys.get(a)!;
        const y = keys.get(b)!;
        // Valeurs de tri manquantes en dernier (comme `sort` de Stata).
        if (Number.isNaN(x) || Number.isNaN(y)) {
          if (Number.isNaN(x) && !Number.isNaN(y)) return 1;
          if (!Number.isNaN(x) && Number.isNaN(y)) return -1;
        } else if (x !== y) return x - y;
        return rows[a]._id - rows[b]._id;
      });
    } else list.sort((a, b) => rows[a]._id - rows[b]._id);
    list.forEach((rowIndex, position) => {
      groupOf[rowIndex] = groupIndex;
      positionOf[rowIndex] = position;
    });
  });
  return { groupOf, positionOf, members };
}

class Evaluator {
  private groups: GroupIndex | null = null;

  constructor(
    private readonly rows: DataRow[],
    private readonly options: FormulaGroupOptions,
  ) {}

  private group() {
    if (!this.groups) this.groups = buildGroups(this.rows, this.options);
    return this.groups;
  }

  private fill(value: FormulaValue): FormulaValue[] {
    return new Array<FormulaValue>(this.rows.length).fill(value);
  }

  evaluate(node: FormulaNode): FormulaValue[] {
    const n = this.rows.length;
    switch (node.type) {
      case "num":
        return this.fill(node.value);
      case "str":
        return this.fill(node.value);
      case "na":
        return this.fill(null);
      case "col": {
        const out = new Array<FormulaValue>(n);
        for (let i = 0; i < n; i += 1) out[i] = toValue(this.rows[i][node.name]);
        return out;
      }
      case "unary": {
        const arg = this.evaluate(node.arg);
        if (node.op === "-") return arg.map((value) => {
          const x = toNumber(value);
          return x === null ? null : -x;
        });
        return arg.map((value) => {
          const t = truthy(value);
          return t === null ? null : t ? 0 : 1;
        });
      }
      case "binary": {
        const left = this.evaluate(node.left);
        const right = this.evaluate(node.right);
        const out = new Array<FormulaValue>(n);
        for (let i = 0; i < n; i += 1) {
          const a = left[i];
          const b = right[i];
          if (node.op === "and" || node.op === "or") {
            const x = truthy(a);
            const y = truthy(b);
            // Logique à trois valeurs (comme R) : FAUX & NA = FAUX, VRAI | NA = VRAI.
            if (node.op === "and") out[i] = x === false || y === false ? 0 : x === null || y === null ? null : 1;
            else out[i] = x === true || y === true ? 1 : x === null || y === null ? null : 0;
          } else if (["==", "!=", "<", ">", "<=", ">="].includes(node.op)) out[i] = compare(node.op, a, b);
          else out[i] = arithmetic(node.op, a, b);
        }
        return out;
      }
      case "call":
        return this.call(node.name, node.args);
    }
  }

  private call(name: string, args: FormulaNode[]): FormulaValue[] {
    const n = this.rows.length;
    const numeric = (fn: (x: number) => number) =>
      this.evaluate(args[0]).map((value) => {
        const x = toNumber(value);
        return x === null ? null : finite(fn(x));
      });
    switch (name) {
      case "if": {
        const cond = this.evaluate(args[0]);
        const yes = this.evaluate(args[1]);
        const no = this.evaluate(args[2]);
        return cond.map((value, i) => {
          const t = truthy(value);
          // Condition manquante → branche « non » (comme `ifelse` + `replace … if` de Stata).
          return t ? yes[i] : no[i];
        });
      }
      case "missing":
        return this.evaluate(args[0]).map((value) => (value === null ? 1 : 0));
      case "coalesce": {
        const columns = args.map((arg) => this.evaluate(arg));
        return Array.from({ length: n }, (_, i) => {
          for (const column of columns) if (column[i] !== null) return column[i];
          return null;
        });
      }
      case "abs":
        return numeric(Math.abs);
      case "floor":
        return numeric(Math.floor);
      case "ceil":
        return numeric(Math.ceil);
      case "sqrt":
        return numeric((x) => (x < 0 ? Number.NaN : Math.sqrt(x)));
      case "log":
        return numeric((x) => (x <= 0 ? Number.NaN : Math.log(x)));
      case "exp":
        return numeric(Math.exp);
      case "todate":
        return this.evaluate(args[0]).map((value) => toNumber(value));
      case "lower":
      case "upper":
      case "trim":
        return this.evaluate(args[0]).map((value) => {
          if (value === null) return null;
          const textValue = String(value);
          return name === "lower" ? textValue.toLowerCase() : name === "upper" ? textValue.toUpperCase() : textValue.trim();
        });
      case "round": {
        const values = this.evaluate(args[0]);
        const digits = args[1] ? this.evaluate(args[1]) : this.fill(0);
        return values.map((value, i) => {
          const x = toNumber(value);
          const d = toNumber(digits[i]);
          if (x === null || d === null) return null;
          const factor = 10 ** Math.round(d);
          // Arrondi « au plus loin de zéro » (Stata, Excel), pas l'arrondi bancaire de R.
          return finite((Math.sign(x) * Math.round(Math.abs(x) * factor + 1e-9)) / factor);
        });
      }
      case "min":
      case "max": {
        const columns = args.map((arg) => this.evaluate(arg));
        return Array.from({ length: n }, (_, i) => {
          let best: number | null = null;
          for (const column of columns) {
            const x = toNumber(column[i]);
            if (x === null) continue;
            if (best === null || (name === "min" ? x < best : x > best)) best = x;
          }
          return best;
        });
      }
      default:
        return this.groupCall(name, args);
    }
  }

  private groupCall(name: string, args: FormulaNode[]): FormulaValue[] {
    const { groupOf, positionOf, members } = this.group();
    const n = this.rows.length;
    const values = args[0] ? this.evaluate(args[0]) : [];
    const out = new Array<FormulaValue>(n).fill(null);
    if (name === "lag" || name === "lead") {
      const steps = args[1] ? this.evaluate(args[1]) : this.fill(1);
      for (let i = 0; i < n; i += 1) {
        const k = toNumber(steps[i]);
        if (k === null) continue;
        const list = members[groupOf[i]];
        const target = positionOf[i] + (name === "lag" ? -Math.round(k) : Math.round(k));
        if (target >= 0 && target < list.length) out[i] = values[list[target]];
      }
      return out;
    }
    if (name === "rank") {
      for (let i = 0; i < n; i += 1) out[i] = positionOf[i] + 1;
      return out;
    }
    if (name === "group_count") {
      for (let i = 0; i < n; i += 1) out[i] = members[groupOf[i]].length;
      return out;
    }
    const perGroup = members.map((list) => {
      if (name === "first") return values[list[0]] ?? null;
      if (name === "last") return values[list[list.length - 1]] ?? null;
      const numbers = list.map((index) => toNumber(values[index])).filter((x): x is number => x !== null);
      if (!numbers.length) return name === "group_sum" ? 0 : null;
      if (name === "group_sum") return numbers.reduce((sum, x) => sum + x, 0);
      if (name === "group_mean") return numbers.reduce((sum, x) => sum + x, 0) / numbers.length;
      if (name === "group_min") return Math.min(...numbers);
      return Math.max(...numbers);
    });
    for (let i = 0; i < n; i += 1) out[i] = perGroup[groupOf[i]];
    return out;
  }
}

/** Évalue la formule sur toutes les lignes (une valeur par ligne, dans l'ordre des lignes). */
export function evaluateFormula(
  source: string | FormulaNode,
  rows: DataRow[],
  options: FormulaGroupOptions = {},
): FormulaValue[] {
  const node = typeof source === "string" ? parseFormula(source) : source;
  return new Evaluator(rows, options).evaluate(node).map((value) =>
    typeof value === "number" ? (Number.isInteger(value) ? value : Number(value.toPrecision(12))) : value,
  );
}

/** Type de sortie déduit d'un échantillon de résultats. */
export function formulaResultType(values: FormulaValue[]): "numeric" | "text" {
  return values.some((value) => typeof value === "string") ? "text" : "numeric";
}
