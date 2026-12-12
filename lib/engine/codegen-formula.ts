import type { ScriptContext } from "@/lib/engine/codegen";
import { FORMULA_FUNCTIONS, formulaColumns, parseFormula, usesGroupFunctions, type FormulaNode } from "@/lib/engine/formula";
import { tr } from "@/lib/i18n";
import type { DerivedVariable } from "@/types";

/**
 * Traduction d'une formule libre en R (dplyr), Python (pandas), Stata et SPSS.
 *
 * Même logique que le moteur (`formula.ts`) :
 * - une comparaison vaut 1 / 0, et manquant si une valeur manque ;
 * - `if(c, a, b)` prend la branche « non » quand la condition manque ;
 * - `and` / `or` suivent la logique à trois valeurs (FAUX et NA = FAUX) ;
 * - une colonne de type date vaut son nombre de jours (différence de dates = jours) ;
 * - fonctions de groupe : par identifiant, triées par visite.
 * SPSS : formules simples seulement ; sinon un commentaire décrit le calcul.
 */

const DAY_MS = 86_400_000;
const COMPARISONS = new Set(["==", "!=", "<", ">", "<=", ">="]);

function dateLiteralDays(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return null;
  const time = Date.parse(trimmed.length === 10 ? `${trimmed}T00:00:00Z` : trimmed);
  return Number.isNaN(time) ? null : Math.floor(time / DAY_MS);
}

class FormulaWriter {
  /** Stata : variables temporaires créées pour les fonctions de groupe (à supprimer à la fin). */
  readonly temps: string[] = [];
  readonly pre: string[] = [];
  private counter = 0;

  constructor(
    private readonly ctx: ScriptContext,
    private readonly item: DerivedVariable,
  ) {}

  private get lang() {
    return this.ctx.lang;
  }

  isDate(name: string) {
    return this.ctx.typeOf(name) === "date";
  }

  /** Le nœud produit du texte (concaténation avec `+`, `if` à branches texte…). */
  isText(node: FormulaNode): boolean {
    switch (node.type) {
      case "str":
        return dateLiteralDays(node.value) === null;
      case "col": {
        const type = this.ctx.typeOf(node.name);
        return type === "text" || type === "id" || (type === "categorical" && !this.ctx.isNumeric(node.name));
      }
      case "binary":
        return node.op === "+" && (this.isText(node.left) || this.isText(node.right));
      case "call":
        if (node.name === "if") return this.isText(node.args[1]) || this.isText(node.args[2]);
        if (["lower", "upper", "trim"].includes(node.name)) return true;
        if (["coalesce", "first", "last", "lag", "lead"].includes(node.name)) return this.isText(node.args[0]);
        return false;
      default:
        return false;
    }
  }

  column(name: string): string {
    const ref = this.ctx.col(name);
    if (!this.isDate(name)) return ref;
    if (this.lang === "r") return `as.numeric(as.Date(substr(as.character(${ref}), 1, 10)))`;
    if (this.lang === "python") return `_f_days(${ref})`;
    if (this.lang === "stata") return `date(substr(${ref}, 1, 10), "YMD")`;
    return ref;
  }

  write(node: FormulaNode, textContext = false): string {
    const lang = this.lang;
    switch (node.type) {
      case "num":
        return this.ctx.num(node.value);
      case "str":
        return this.ctx.str(node.value);
      case "na":
        if (lang === "stata") return textContext ? '""' : ".";
        if (lang === "python") return "np.nan";
        if (lang === "r") return textContext ? "NA_character_" : "NA";
        return "$SYSMIS";
      case "col":
        return this.column(node.name);
      case "unary": {
        const arg = this.write(node.arg);
        if (node.op === "-") return lang === "python" ? `(-_f_num(${arg}))` : `(-${arg})`;
        if (lang === "r") return `as.numeric(!as.logical(${arg}))`;
        if (lang === "python") return `_f_not(${arg})`;
        if (lang === "stata") return `cond(missing(${arg}), ., (${arg}) == 0)`;
        return `(NOT (${arg}))`;
      }
      case "binary":
        return this.binary(node);
      case "call":
        return this.call(node, textContext);
    }
  }

  private binary(node: Extract<FormulaNode, { type: "binary" }>): string {
    const lang = this.lang;
    const text = node.op === "+" && (this.isText(node.left) || this.isText(node.right));
    const a = this.write(node.left, text);
    const b = this.write(node.right, text);
    if (text) {
      if (lang === "r") return `ifelse(is.na(${a}) | is.na(${b}), NA_character_, paste0(${a}, ${b}))`;
      if (lang === "python") return `_f_cat(${a}, ${b})`;
      if (lang === "stata") return `(${a} + ${b})`;
      return `CONCAT(${a}, ${b})`;
    }
    if (COMPARISONS.has(node.op)) {
      const op = node.op;
      if (lang === "r") return `as.numeric(${a} ${op} ${b})`;
      if (lang === "python") return `_f_cmp(${a}, ${b}, ${JSON.stringify(op)})`;
      if (lang === "stata") return `cond(missing(${a}) | missing(${b}), ., (${a} ${op} ${b}))`;
      const spss = op === "==" ? "=" : op === "!=" ? "~=" : op;
      return `(${a} ${spss} ${b})`;
    }
    if (node.op === "and" || node.op === "or") {
      if (lang === "r") return `as.numeric(as.logical(${a}) ${node.op === "and" ? "&" : "|"} as.logical(${b}))`;
      if (lang === "python") return `_f_${node.op}(${a}, ${b})`;
      if (lang === "stata") {
        return node.op === "and"
          ? `cond((${a}) == 0 | (${b}) == 0, 0, cond(missing(${a}) | missing(${b}), ., 1))`
          : `cond((!missing(${a}) & (${a}) != 0) | (!missing(${b}) & (${b}) != 0), 1, cond(missing(${a}) | missing(${b}), ., 0))`;
      }
      return `(${a} ${node.op.toUpperCase()} ${b})`;
    }
    if (node.op === "^") {
      if (lang === "spss") return `(${a})**(${b})`;
      if (lang === "python") return `(_f_num(${a}) ** _f_num(${b}))`;
      return `(${a})^(${b})`;
    }
    if (lang === "python") return `(_f_num(${a}) ${node.op} _f_num(${b}))`;
    return `(${a} ${node.op} ${b})`;
  }

  private literalSteps(node: FormulaNode | undefined): number | null {
    if (!node) return 1;
    if (node.type === "num") return Math.round(node.value);
    if (node.type === "unary" && node.op === "-" && node.arg.type === "num") return -Math.round(node.arg.value);
    return null;
  }

  private call(node: Extract<FormulaNode, { type: "call" }>, textContext: boolean): string {
    const lang = this.lang;
    const { name, args } = node;
    const text = textContext || this.isText(node);
    const arg = (index: number, asText = false) => this.write(args[index], asText);
    if (FORMULA_FUNCTIONS[name]?.group) return this.group(node);

    if (name === "if") {
      const c = arg(0);
      const yes = arg(1, text);
      const no = arg(2, text);
      if (lang === "r") return `ifelse(!is.na(${c}) & as.logical(${c}), ${yes}, ${no})`;
      if (lang === "python") return `_f_if(${c}, ${yes}, ${no})`;
      if (lang === "stata") return `cond(!missing(${c}) & (${c}) != 0, ${yes}, ${no})`;
      throw new Unsupported();
    }
    if (name === "missing") {
      if (lang === "r") return `as.numeric(is.na(${arg(0)}))`;
      if (lang === "python") return `_f_S(${arg(0)}).isna().astype(float)`;
      if (lang === "stata") return `missing(${arg(0)})`;
      return `MISSING(${arg(0)})`;
    }
    if (name === "coalesce") {
      const parts = args.map((_, index) => arg(index, text));
      if (lang === "r") return `dplyr::coalesce(${parts.join(", ")})`;
      if (lang === "python") return parts.slice(1).reduce((acc, part) => `_f_S(${acc}).combine_first(_f_S(${part}))`, parts[0]);
      if (lang === "stata") return parts.reduceRight((acc, part) => `cond(!missing(${part}), ${part}, ${acc})`);
      throw new Unsupported();
    }
    if (name === "todate") {
      const inner = args[0];
      if (inner.type === "str") {
        const days = dateLiteralDays(inner.value);
        if (lang === "stata") return `date(${this.ctx.str(inner.value.slice(0, 10))}, "YMD")`;
        return this.ctx.num(days);
      }
      if (inner.type === "col" && !this.isDate(inner.name) && this.isText(inner)) {
        const ref = this.ctx.col(inner.name);
        if (lang === "r") return `as.numeric(as.Date(substr(as.character(${ref}), 1, 10)))`;
        if (lang === "python") return `_f_days(${ref})`;
        if (lang === "stata") return `date(substr(${ref}, 1, 10), "YMD")`;
      }
      return arg(0);
    }
    if (name === "lower" || name === "upper" || name === "trim") {
      const x = arg(0, true);
      if (lang === "r") return name === "trim" ? `trimws(as.character(${x}))` : `${name === "lower" ? "tolower" : "toupper"}(as.character(${x}))`;
      if (lang === "python") return `_f_S(${x}).map(lambda v: v if pd.isna(v) else str(v).${name === "trim" ? "strip" : name}())`;
      if (lang === "stata") return `${name === "trim" ? "strtrim" : name === "lower" ? "ustrlower" : "ustrupper"}(${x})`;
      return `${name === "trim" ? "LTRIM(RTRIM" : name.toUpperCase()}(${x})${name === "trim" ? ")" : ""}`;
    }
    if (name === "round") {
      const x = arg(0);
      const d = args[1] ? arg(1) : "0";
      if (lang === "r") return `(sign(${x}) * floor(abs(${x}) * 10^(${d}) + 0.5) / 10^(${d}))`;
      if (lang === "python") return `_f_round(${x}, ${d})`;
      if (lang === "stata") return `round(${x}, 10^(-(${d})))`;
      return `RND(${x}, 10**(-(${d})))`;
    }
    if (name === "min" || name === "max") {
      const parts = args.map((_, index) => arg(index));
      if (lang === "r") return `p${name}(${parts.join(", ")}, na.rm = TRUE)`;
      if (lang === "python") return `pd.concat([${parts.map((part) => `_f_num(${part})`).join(", ")}], axis=1).${name}(axis=1)`;
      if (lang === "stata") return parts.length === 1 ? parts[0] : `${name}(${parts.join(", ")})`;
      return `${name.toUpperCase()}(${parts.join(", ")})`;
    }
    const x = arg(0);
    const map: Record<string, Record<string, string>> = {
      abs: { r: "abs", python: "np.abs", stata: "abs", spss: "ABS" },
      floor: { r: "floor", python: "np.floor", stata: "floor", spss: "TRUNC" },
      ceil: { r: "ceiling", python: "np.ceil", stata: "ceil", spss: "" },
      sqrt: { r: "sqrt", python: "np.sqrt", stata: "sqrt", spss: "SQRT" },
      log: { r: "log", python: "np.log", stata: "ln", spss: "LN" },
      exp: { r: "exp", python: "np.exp", stata: "exp", spss: "EXP" },
    };
    const fn = map[name]?.[lang];
    if (!fn) throw new Unsupported();
    if (lang === "python") return `${fn}(_f_num(${x}))`;
    return `${fn}(${x})`;
  }

  /** Fonctions de groupe (lag, first, group_max…). */
  private group(node: Extract<FormulaNode, { type: "call" }>): string {
    const lang = this.lang;
    const { name, args } = node;
    const idVar = this.item.idVar;
    if (lang === "spss") throw new Unsupported();
    const steps = name === "lag" || name === "lead" ? this.literalSteps(args[1]) : 1;
    if (steps === null) throw new Unsupported();
    const signed = name === "lead" ? -steps : steps;

    if (lang === "r") {
      const x = args[0] ? this.write(args[0], this.isText(args[0])) : "";
      if (name === "lag" || name === "lead") return signed >= 0 ? `dplyr::lag(${x}, ${signed})` : `dplyr::lead(${x}, ${-signed})`;
      if (name === "first") return `dplyr::first(${x})`;
      if (name === "last") return `dplyr::last(${x})`;
      if (name === "rank") return "as.numeric(dplyr::row_number())";
      if (name === "group_count") return "as.numeric(dplyr::n())";
      if (name === "group_sum") return `sum(${x}, na.rm = TRUE)`;
      const fn = name === "group_mean" ? "mean" : name === "group_min" ? "min" : "max";
      return `(function(v) if (all(is.na(v))) NA_real_ else ${fn}(v, na.rm = TRUE))(${x})`;
    }

    if (lang === "python") {
      const by = idVar ? `${this.ctx.col(idVar)}` : "pd.Series(0, index=df.index)";
      const grouped = (x: string) => `_f_S(${x}).groupby(${by}, dropna=False)`;
      const x = args[0] ? this.write(args[0], this.isText(args[0])) : "";
      if (name === "lag" || name === "lead") return `${grouped(x)}.shift(${signed})`;
      if (name === "first") return `${grouped(x)}.transform(lambda s: s.iloc[0])`;
      if (name === "last") return `${grouped(x)}.transform(lambda s: s.iloc[-1])`;
      if (name === "rank") return `(${grouped("0")}.cumcount() + 1).astype(float)`;
      if (name === "group_count") return `${grouped("0")}.transform("size").astype(float)`;
      const fn = name.replace("group_", "");
      return `${grouped(`_f_num(${x})`)}.transform(${JSON.stringify(fn)})`;
    }

    // Stata : l'argument est d'abord matérialisé, puis lu dans le groupe trié.
    this.counter += 1;
    const by = idVar ? `by ${this.ctx.key(idVar)}: ` : "";
    const target = this.ctx.derived(this.item.name, `g${this.counter}`);
    this.temps.push(target);
    let source = "";
    if (args[0]) {
      source = this.ctx.derived(this.item.name, `a${this.counter}`);
      this.temps.push(source);
      this.pre.push(`gen ${source} = ${this.write(args[0], this.isText(args[0]))}`);
    }
    if (name === "lag" || name === "lead") this.pre.push(`${by}gen ${target} = ${source}[_n${signed >= 0 ? "-" : "+"}${Math.abs(signed)}]`);
    else if (name === "first") this.pre.push(`${by}gen ${target} = ${source}[1]`);
    else if (name === "last") this.pre.push(`${by}gen ${target} = ${source}[_N]`);
    else if (name === "rank") this.pre.push(`${by}gen ${target} = _n`);
    else if (name === "group_count") this.pre.push(`${by}gen ${target} = _N`);
    else {
      const fn = name === "group_sum" ? "total" : name.replace("group_", "");
      this.pre.push(`egen ${target} = ${fn}(${source})${idVar ? `, by(${this.ctx.key(idVar)})` : ""}`);
    }
    return target;
  }
}

class Unsupported extends Error {}

/** Fonctions Python partagées par les formules (définies une fois par script). */
export const pythonFormulaHelpers = () => `# ${tr("Formules libres : 1 / 0, et manquant si une valeur manque (comme dans l'application)", "Free formulas: 1 / 0, and missing when a value is missing (as in the application)")}
import operator as _f_op

def _f_S(x):
    return x if isinstance(x, pd.Series) else pd.Series(x, index=df.index)

def _f_num(x):
    s = _f_S(x)
    return s if pd.api.types.is_numeric_dtype(s) else pd.to_numeric(s, errors="coerce")

def _f_days(x):
    d = pd.to_datetime(_f_S(x).astype("string").str.slice(0, 10), errors="coerce")
    return (d - pd.Timestamp("1970-01-01")).dt.days.astype(float)

_F_OPS = {"==": _f_op.eq, "!=": _f_op.ne, "<": _f_op.lt, ">": _f_op.gt, "<=": _f_op.le, ">=": _f_op.ge}

def _f_cmp(a, b, op):
    a, b = _f_S(a), _f_S(b)
    if pd.api.types.is_numeric_dtype(a) or pd.api.types.is_numeric_dtype(b):
        a, b = _f_num(a), _f_num(b)
    r = _F_OPS[op](a, b).astype(float)
    r[a.isna() | b.isna()] = np.nan
    return r

def _f_true(x):
    s = _f_S(x)
    return s.notna() & (_f_num(s) != 0)

def _f_and(a, b):
    a, b = _f_S(a), _f_S(b)
    r = pd.Series(1.0, index=df.index)
    r[a.isna() | b.isna()] = np.nan
    r[(a.notna() & ~_f_true(a)) | (b.notna() & ~_f_true(b))] = 0.0
    return r

def _f_or(a, b):
    a, b = _f_S(a), _f_S(b)
    r = pd.Series(0.0, index=df.index)
    r[a.isna() | b.isna()] = np.nan
    r[_f_true(a) | _f_true(b)] = 1.0
    return r

def _f_not(a):
    a = _f_S(a)
    r = (~_f_true(a)).astype(float)
    r[a.isna()] = np.nan
    return r

def _f_if(c, a, b):
    return _f_S(a).where(_f_true(c), _f_S(b))

def _f_cat(a, b):
    a, b = _f_S(a), _f_S(b)
    r = a.astype("string") + b.astype("string")
    return r.astype(object).where(a.notna() & b.notna(), np.nan)

def _f_round(x, d):
    x, d = _f_num(x), _f_num(d)
    return np.sign(x) * np.floor(np.abs(x) * 10.0 ** d + 0.5 + 1e-9) / 10.0 ** d`;

export function translateFormula(item: DerivedVariable, ctx: ScriptContext): string {
  const lang = ctx.lang;
  const expression = item.expression ?? "";
  let node: FormulaNode;
  try {
    node = parseFormula(expression);
  } catch {
    return ctx.comment(tr(`Formule illisible pour ${item.name} : ${expression}`, `Unreadable formula for ${item.name}: ${expression}`));
  }
  const describe = ctx.comment(`${item.name} = ${expression}`);
  const outside = formulaColumns(node).filter((name) => !ctx.hasSource(name) && !ctx.isScriptColumn(name));
  const notes = outside.length
    ? [
        ctx.comment(
          tr(
            `Colonnes calculées dans l'application et absentes du fichier : ${outside.join(", ")} (à recalculer avant cette étape)`,
            `Columns computed in the application and missing from the file: ${outside.join(", ")} (recompute them before this step)`,
          ),
        ),
      ]
    : [];
  const writer = new FormulaWriter(ctx, item);
  const text = writer.isText(node);
  let expr: string;
  try {
    expr = writer.write(node, text);
  } catch (error) {
    if (!(error instanceof Unsupported)) throw error;
    return [
      ...notes,
      ctx.comment(
        tr(
          `Formule non traduite automatiquement en ${lang.toUpperCase()} — à écrire à la main :`,
          `Formula not translated automatically to ${lang.toUpperCase()} — write it by hand:`,
        ),
      ),
      describe,
    ].join("\n");
  }
  const grouped = usesGroupFunctions(node);
  const out = ctx.col(item.name);
  const id = item.idVar ? ctx.key(item.idVar) : null;
  const order = item.orderVar ? ctx.key(item.orderVar) : null;

  if (lang === "r") {
    const prefix = notes.map((note) => `  ${note}\n`).join("");
    if (!grouped) return `${prefix}  mutate(${ctx.lhs(out)} ${expr})`;
    const head = [id ? `group_by(${id})` : "", order ? `arrange(${order}, .by_group = TRUE)` : ""].filter(Boolean);
    return `${prefix}  ${head.length ? `${head.join(" %>% ")} %>%\n  ` : ""}mutate(${ctx.lhs(out)} ${expr})${id ? " %>%\n  ungroup()" : ""}`;
  }
  if (lang === "python") {
    const lines = [...notes];
    if (!ctx.flag("python-formula-helpers")) lines.push(pythonFormulaHelpers(), "");
    const sortKeys = [id, order].filter(Boolean);
    if (grouped && sortKeys.length) lines.push(`df = df.sort_values([${sortKeys.join(", ")}], kind="stable")`);
    lines.push(`${out} = ${expr}`);
    return lines.join("\n");
  }
  if (lang === "stata") {
    const lines = [...notes];
    if (grouped && (id || order)) lines.push(`sort ${[id, order].filter(Boolean).join(" ")}, stable`);
    lines.push(...writer.pre);
    lines.push(`gen ${text ? "str244 " : "double "}${out} = ${expr}`);
    if (writer.temps.length) lines.push(`drop ${writer.temps.join(" ")}`);
    return lines.join("\n");
  }
  if (text) return [...notes, ctx.comment(tr("Formule texte : à écrire à la main en SPSS :", "Text formula: write it by hand in SPSS:")), describe].join("\n");
  return [...notes, `COMPUTE ${out} = ${expr}.`].join("\n");
}
