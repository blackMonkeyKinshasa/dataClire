import { CMAM_THRESHOLDS, OEDEMA_YES_VALUES, plausibleRange } from "@/lib/engine/anthropometry";
import { APP_NAME } from "@/lib/brand";
import { tr } from "@/lib/i18n";
import { translateFormula } from "@/lib/engine/codegen-formula";
import { scalarParam, WHO_LIMITS } from "@/lib/engine/panel";
import { describeTransform } from "@/lib/engine/transform";
import type {
  ColumnTransform,
  CellPatch,
  CleaningRule,
  CodeLang,
  CodebookVariable,
  DerivedVariable,
  JoinRecord,
  LogicOp,
} from "@/types";

/**
 * Génération des scripts R / Stata / Python / SPSS.
 *
 * Les noms de colonnes et les valeurs viennent de fichiers de terrain : jamais
 * interpolés tels quels. Chaque langage a ses règles :
 * - R : noms entre backticks dès qu'ils ne sont pas syntaxiques ; chaînes JSON (échappées).
 * - Python : `df["…"]` avec chaînes échappées.
 * - Stata / SPSS : identifiants ASCII valides, uniques, tronqués (32 / 64 caractères) ;
 *   les colonnes sont renommées par position à l'import, l'ancien nom devient le libellé.
 * - Commentaires ramenés sur une ligne (un saut de ligne dans un nom de règle
 *   ne doit pas pouvoir sortir du commentaire).
 *
 * Le fichier lu par les scripts est `data_raw.csv`, exporté depuis l'onglet Scripts :
 * mêmes colonnes, même ordre et mêmes noms que dans l'application.
 */

export const SCRIPT_DATA_FILE = "data_raw.csv";

type Scalar = string | number | boolean | null | undefined;

export interface ScriptOptions {
  /** Colonnes de `data_raw.csv`, dans l'ordre (par défaut : le dictionnaire). */
  sourceColumns?: string[];
  /** Date imprimée dans l'en-tête (tests reproductibles). */
  stamp?: string;
  /** Fusions de bases déjà présentes dans `data_raw.csv` (rappelées en commentaire). */
  joins?: JoinRecord[];
  /** Transformations de colonnes (unités…), appliquées avant les corrections. */
  transforms?: ColumnTransform[];
}

// ---------------------------------------------------------------------------
// Littéraux et identifiants
// ---------------------------------------------------------------------------

const R_RESERVED = new Set([
  "if", "else", "repeat", "while", "function", "for", "next", "break", "in",
  "TRUE", "FALSE", "NULL", "Inf", "NaN", "NA", "NA_integer_", "NA_real_",
  "NA_character_", "NA_complex_", "T", "F",
]);
const STATA_RESERVED = new Set([
  "byte", "double", "float", "if", "in", "int", "long", "using", "with", "strl",
]);
const SPSS_RESERVED = new Set(["all", "and", "by", "eq", "ge", "gt", "le", "lt", "ne", "not", "or", "to", "with"]);

function oneLine(text: string) {
  return text.replace(/[\r\n\u2028\u2029\u0085]+/g, " ").trim();
}

/** Chaîne Python : la syntaxe JSON est valide (source Python toujours lue en UTF-8). */
function pyString(text: string) {
  return JSON.stringify(text);
}

/**
 * Chaîne R : syntaxe JSON (valide en R), caractères non ASCII en `\uXXXX` / `\UXXXXXXXX`
 * — le script reste juste quelle que soit la locale (R en C ou latin1).
 */
function rString(text: string) {
  return JSON.stringify(text).replace(/[^\x00-\x7f]/gu, (char) => {
    const code = char.codePointAt(0) ?? 0;
    return code > 0xffff ? `\\U${code.toString(16).padStart(8, "0")}` : `\\u${code.toString(16).padStart(4, "0")}`;
  });
}

function rIdent(name: string) {
  const syntactic = /^(?:[A-Za-z]|\.(?![0-9]))[A-Za-z0-9._]*$/.test(name) && !R_RESERVED.has(name);
  return syntactic ? name : `\`${name.replace(/\\/g, "\\\\").replace(/`/g, "\\`")}\``;
}

/** Chaîne Stata : `"…"` (sans macro-expansion) ; les guillemets passent par `char(34)`. */
function stataString(text: string) {
  const parts = oneLine(text)
    .split('"')
    .map((part) => `"${part.replace(/\\/g, "\\\\").replace(/\$/g, "\\$").replace(/`/g, "\\`")}"`);
  return parts.length === 1 ? parts[0] : parts.join(" + char(34) + ");
}

function spssString(text: string) {
  return `"${oneLine(text).replace(/"/g, '""')}"`;
}

function asciiFold(text: string) {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/œ/g, "oe")
    .replace(/Œ/g, "OE")
    .replace(/æ/g, "ae")
    .replace(/Æ/g, "AE")
    .replace(/ß/g, "ss");
}

/** Valeur numérique sûre (ou le manquant du langage si la valeur n'est pas un nombre fini). */
function numberOrNull(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

const NUMERIC_TEXT = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

export class ScriptContext {
  private readonly ids = new Map<string, string>();
  private readonly used = new Set<string>();
  private readonly maxLength: number;
  private readonly sources: Set<string>;
  /** Colonnes créées plus haut dans le script (variables calculées). */
  private readonly scripted = new Set<string>();
  private readonly flags = new Set<string>();

  constructor(
    readonly lang: CodeLang,
    columns: string[],
    private readonly types: Map<string, CodebookVariable["type"]> = new Map(),
    private readonly categories: Map<string, string[] | undefined> = new Map(),
  ) {
    this.maxLength = lang === "stata" ? 32 : 64;
    this.sources = new Set(columns);
    // Les colonnes source sont enregistrées d'abord : leurs noms restent les plus lisibles.
    for (const column of columns) this.col(column);
  }

  /**
   * Référence à une colonne. R : nom nu s'il est syntaxique et ASCII, sinon `.data[["…"]]`
   * (chaîne échappée : indépendant de la locale). Affectation R : voir `lhs()`.
   */
  col(name: string): string {
    if (this.lang === "r") return rIdent(name) === name ? name : `.data[[${rString(name)}]]`;
    if (this.lang === "python") return `df[${pyString(name)}]`;
    return this.identifier(name, name);
  }

  /** Nom de colonne comme clé (sélection de colonnes, groupby…). */
  key(name: string): string {
    if (this.lang === "r") return this.col(name);
    if (this.lang === "python") return pyString(name);
    return this.identifier(name, name);
  }

  /** Partie gauche d'une affectation dans `mutate()` (R) : `nom =` ou `"…" :=`. */
  lhs(reference: string): string {
    const match = /^\.data\[\[(.*)\]\]$/.exec(reference);
    return match ? `${match[1]} :=` : `${reference} =`;
  }

  /** Colonne générée `<nom>_<suffixe>` : en Stata/SPSS, le suffixe reste lisible après troncature. */
  derived(name: string, suffix: string): string {
    if (this.lang === "r" || this.lang === "python") return this.col(`${name}_${suffix}`);
    const base = this.identifier(name, name);
    const room = Math.max(1, this.maxLength - suffix.length - 1);
    return this.identifier(`${name}\u0000${suffix}`, `${base.slice(0, room)}_${suffix}`);
  }

  /** Identifiant Stata / SPSS associé à un nom de l'application (stable dans un script). */
  identifier(key: string, wanted: string): string {
    const known = this.ids.get(key);
    if (known) return known;
    let base = asciiFold(wanted)
      .replace(/[^A-Za-z0-9_]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "");
    if (!base) base = "var";
    const mustStartWithLetter = this.lang === "spss" ? !/^[A-Za-z]/.test(base) : /^[0-9]/.test(base);
    if (mustStartWithLetter) base = `v_${base}`;
    base = base.slice(0, this.maxLength).replace(/_+$/, "") || "var";
    const reserved = this.lang === "spss" ? SPSS_RESERVED : STATA_RESERVED;
    if (reserved.has(base.toLowerCase()) || /^str\d+$/i.test(base)) base = `${base}_v`;
    let candidate = base;
    let index = 2;
    while (this.used.has(candidate.toLowerCase())) {
      const suffix = `_${index}`;
      candidate = `${base.slice(0, this.maxLength - suffix.length)}${suffix}`;
      index += 1;
    }
    this.used.add(candidate.toLowerCase());
    this.ids.set(key, candidate);
    return candidate;
  }

  str(text: string): string {
    if (this.lang === "stata") return stataString(text);
    if (this.lang === "spss") return spssString(text);
    return this.lang === "python" ? pyString(text) : rString(text);
  }

  /** Nombre fini, sinon la valeur manquante du langage. */
  num(value: unknown): string {
    const parsed = numberOrNull(value);
    if (parsed !== null) return String(parsed);
    if (this.lang === "r") return "NA";
    if (this.lang === "python") return "np.nan";
    if (this.lang === "stata") return ".";
    return "$SYSMIS";
  }

  lit(value: Scalar): string {
    if (typeof value === "number") return this.num(value);
    if (typeof value === "boolean") {
      if (this.lang === "python") return value ? "True" : "False";
      if (this.lang === "r") return value ? "TRUE" : "FALSE";
      return value ? "1" : "0";
    }
    return this.str(String(value ?? ""));
  }

  /** Texte saisi par l'utilisateur : un nombre écrit en texte (« 12 ») est comparé comme nombre. */
  smart(value: Scalar): string {
    if (typeof value === "string" && NUMERIC_TEXT.test(value.trim())) return this.num(value);
    return this.lit(value);
  }

  /** Colonne présente dans le fichier lu par le script (et non calculée par l'application). */
  hasSource(name: string) {
    return this.sources.has(name);
  }

  /** Colonne calculée par une étape du script. */
  isScriptColumn(name: string) {
    return this.scripted.has(name);
  }

  addScriptColumn(name: string) {
    this.scripted.add(name);
  }

  typeOf(name: string) {
    return this.types.get(name);
  }

  /** Vrai si l'étiquette a déjà été posée (puis la pose) : code partagé émis une seule fois. */
  flag(key: string) {
    if (this.flags.has(key)) return true;
    this.flags.add(key);
    return false;
  }

  /** Oui/non stocké en 0/1 dans le CSV (et non en « true » / « oui »). */
  isNumericBinary(name: string) {
    if (!this.isNumeric(name)) return false;
    const labels = this.categories.get(name);
    return !labels?.length || labels.every((label) => NUMERIC_TEXT.test(label));
  }

  isNumeric(name: string) {
    const type = this.types.get(name);
    return type === "numeric" || type === "binary";
  }

  comment(text: string) {
    const line = oneLine(text);
    if (this.lang === "r" || this.lang === "python") return `# ${line}`;
    if (this.lang === "stata") {
      return `* ${line.replace(/\/\/\//g, "/ / /").replace(/\\/g, "\\\\").replace(/\$/g, "\\$").replace(/`/g, "\\`")}`;
    }
    // SPSS : un commentaire court jusqu'au point final de ligne.
    return `* ${line.replace(/\.$/, "")}.`;
  }
}

// ---------------------------------------------------------------------------
// En-têtes et pieds
// ---------------------------------------------------------------------------

function spssFormat(variable: CodebookVariable | undefined) {
  if (variable?.type === "numeric") return "F12.4";
  // Oui/non importés en « true » / « false » : chaîne dans le CSV, pas 0/1.
  if (variable?.type === "binary" && (variable.categories ?? []).every((label) => NUMERIC_TEXT.test(label))) {
    return "F12.4";
  }
  return "A255";
}

function header(ctx: ScriptContext, columns: string[], codebook: CodebookVariable[], stamp: string) {
  const byName = new Map(codebook.map((variable) => [variable.name, variable]));
  const source = tr(
    `${SCRIPT_DATA_FILE} : export « ${SCRIPT_DATA_FILE} » de l'onglet Scripts (mêmes colonnes que dans ${APP_NAME})`,
    `${SCRIPT_DATA_FILE}: “${SCRIPT_DATA_FILE}” export from the Scripts tab (same columns as in ${APP_NAME})`,
  );

  if (ctx.lang === "r") {
    return `# ========================================================
# ${tr("Script généré par", "Script generated by")} ${APP_NAME} — ${stamp}
${tr("# Standards Open Science & reproductibilité", "# Open Science & reproducibility standards")}
${tr("# Données :", "# Data:")} ${source}
# ========================================================
library(tidyverse)

raw_data <- read_csv(${rString(SCRIPT_DATA_FILE)}, show_col_types = FALSE)

expected_cols <- c(
  ${columns.map(rString).join(",\n  ")}
)
missing_cols <- setdiff(expected_cols, names(raw_data))
if (length(missing_cols) > 0) {
  stop("${tr("Colonnes absentes de", "Columns missing from")} ${SCRIPT_DATA_FILE} : ", paste(missing_cols, collapse = ", "))
}
`;
  }

  if (ctx.lang === "python") {
    return `# ========================================================
# ${tr("Script généré par", "Script generated by")} ${APP_NAME} — ${stamp}
${tr("# Données :", "# Data:")} ${source}
# ========================================================
import warnings

import numpy as np
import pandas as pd

${tr("# Une colonne ajoutée par règle : pandas signale une fragmentation sans conséquence.", "# One column added per rule: pandas warns about harmless fragmentation.")}
warnings.simplefilter("ignore", pd.errors.PerformanceWarning)

df = pd.read_csv(${pyString(SCRIPT_DATA_FILE)}, encoding="utf-8-sig")

EXPECTED_COLS = [
    ${columns.map(pyString).join(",\n    ")},
]
_missing = [name for name in EXPECTED_COLS if name not in df.columns]
if _missing:
    raise SystemExit(f"${tr("Colonnes absentes de", "Columns missing from")} ${SCRIPT_DATA_FILE} : {_missing}")
`;
  }

  if (ctx.lang === "stata") {
    const renames = columns.map((name, index) => `rename v${index + 1} ${ctx.key(name)}`);
    const labels = columns.map((name) => {
      const label = byName.get(name)?.label || name;
      return `label variable ${ctx.key(name)} ${stataString(label.slice(0, 80))}`;
    });
    return `* ========================================================
* ${tr("Script généré par", "Script generated by")} ${APP_NAME} — ${stamp}
${tr("* Données :", "* Data:")} ${oneLine(source)}
${tr("* Les colonnes sont renommées par position en identifiants Stata valides.", "* Columns are renamed by position into valid Stata names.")}
* ========================================================
version 17
clear all
set more off
import delimited using ${stataString(SCRIPT_DATA_FILE)}, varnames(nonames) rowrange(2) bindquote(strict) encoding("utf-8") clear
assert c(k) == ${columns.length}
${renames.join("\n")}
${labels.join("\n")}
`;
  }

  const variables = columns.map((name) => `    ${ctx.key(name)} ${spssFormat(byName.get(name))}`);
  const labels = columns.map((name) => `  ${ctx.key(name)} ${spssString(byName.get(name)?.label || name)}`);
  return `* ========================================================.
* ${tr("Script généré par", "Script generated by")} ${APP_NAME} — ${stamp}.
${tr("* Données :", "* Data:")} ${oneLine(source)}.
${tr("* Les colonnes sont lues par position sous des noms SPSS valides.", "* Columns are read by position under valid SPSS names.")}
* ========================================================.
GET DATA /TYPE=TXT
  /FILE=${spssString(SCRIPT_DATA_FILE)}
  /ENCODING='UTF8'
  /DELIMITERS=","
  /QUALIFIER='"'
  /ARRANGEMENT=DELIMITED
  /FIRSTCASE=2
  /VARIABLES=
${variables.join("\n")}.

VARIABLE LABELS
${labels.join("\n  /")}.
`;
}

/** Colonnes décochées « Dans l'export » : retirées juste avant d'enregistrer la base propre. */
function dropUnexported(ctx: ScriptContext, names: string[]) {
  if (!names.length) return "";
  const note = ctx.comment(
    tr("Colonnes non gardées dans la base propre (décochées dans le dictionnaire)", "Columns left out of the clean dataset (unticked in the dictionary)"),
  );
  if (ctx.lang === "r") return `${note}\nclean_data <- clean_data %>% select(-any_of(c(${names.map(rString).join(", ")})))\n`;
  if (ctx.lang === "python") return `${note}\ndf = df.drop(columns=[${names.map(pyString).join(", ")}], errors="ignore")\n`;
  if (ctx.lang === "stata") return `${note}\ndrop ${names.map((name) => ctx.key(name)).join(" ")}\n`;
  return `${note}\nDELETE VARIABLES ${names.map((name) => ctx.key(name)).join(" ")}.\n`;
}

function footer(lang: CodeLang) {
  if (lang === "r") {
    return `write_csv(clean_data, "data_cleaned.csv")
write_rds(clean_data, "data_cleaned.rds")`;
  }
  if (lang === "stata") return `save "data_cleaned.dta", replace`;
  if (lang === "python") {
    return `df.to_csv("data_cleaned.csv", index=False)
print("${tr("Lignes restantes:", "Rows left:")}", len(df))`;
  }
  return `SAVE OUTFILE="data_cleaned.sav".\nEXECUTE.`;
}

// ---------------------------------------------------------------------------
// Règles
// ---------------------------------------------------------------------------

/**
 * Liste de valeurs sentinelles adaptée au type de la variable (même test que le moteur :
 * comparaison du texte de la cellule). Stata et SPSS refusent de comparer texte et nombre.
 */
function sentinelList(ctx: ScriptContext, name: string, values: Array<string | number>) {
  const numbers: number[] = [];
  const texts: string[] = [];
  for (const value of values) {
    const parsed = numberOrNull(value);
    if (parsed !== null) numbers.push(parsed);
    else texts.push(String(value));
  }
  const numeric = ctx.isNumeric(name);
  if (ctx.lang === "r" || ctx.lang === "python") {
    const items = [...numbers.map((value) => ctx.num(value)), ...texts.map((value) => ctx.str(value))];
    // pandas lit parfois des codes en texte : on compare aussi la forme texte des nombres.
    if (ctx.lang === "python" && !numeric) items.push(...numbers.map((value) => ctx.str(String(value))));
    return ctx.lang === "r" ? `c(${items.join(", ")})` : `[${items.join(", ")}]`;
  }
  const separator = ctx.lang === "spss" ? " " : ", ";
  if (numeric) return numbers.length ? numbers.map((value) => ctx.num(value)).join(separator) : "";
  return [...numbers.map(String), ...texts].map((value) => ctx.str(value)).join(separator);
}

function translateSentinel(ctx: ScriptContext, name: string, values: Array<string | number>) {
  const v = ctx.col(name);
  const list = sentinelList(ctx, name, values);
  if (!list) return ctx.comment(tr(`Aucune valeur sentinelle numérique pour ${name}`, `No numeric sentinel value for ${name}`));
  const numeric = ctx.isNumeric(name);
  if (ctx.lang === "r") return `  mutate(${ctx.lhs(v)} ifelse(${v} %in% ${list}, NA, ${v}))`;
  if (ctx.lang === "python") return `${v} = ${v}.replace(${list}, np.nan)`;
  if (ctx.lang === "stata") return `replace ${v} = ${numeric ? "." : '""'} if inlist(${v}, ${list})`;
  return `RECODE ${v} (${list} = ${numeric ? "SYSMIS" : '""'}).`;
}

const CMP_SYMBOLS: Record<string, { code: string; spss: string }> = {
  gt: { code: ">", spss: ">" },
  gte: { code: ">=", spss: ">=" },
  lt: { code: "<", spss: "<" },
  lte: { code: "<=", spss: "<=" },
  eq: { code: "==", spss: "=" },
  neq: { code: "!=", spss: "~=" },
};

function translateRule(rule: CleaningRule, ctx: ScriptContext): string {
  const lang = ctx.lang;
  const v = ctx.col(rule.targetVar);
  const flag = (suffix: string) => ctx.derived(rule.targetVar, suffix);
  const param = (name: string) => rule.params[name] as Scalar;
  const values = (rule.params.values as Array<string | number> | undefined) ?? [];
  const other = () => ctx.col(String(param("variable2") ?? ""));

  if (rule.kind === "required") {
    if (rule.action === "drop") {
      if (lang === "r") return `  filter(!is.na(${v}) & trimws(as.character(${v})) != "")`;
      if (lang === "stata") return `drop if missing(${v})`;
      if (lang === "python") return `df = df[${v}.notna() & (${v}.astype(str).str.strip() != "")]`;
      return `SELECT IF (NOT MISSING(${v})).`;
    }
    const out = flag("missing");
    if (lang === "r") return `  mutate(${ctx.lhs(out)} as.integer(is.na(${v}) | trimws(as.character(${v})) == ""))`;
    if (lang === "stata") return `gen ${out} = missing(${v})`;
    if (lang === "python") return `${out} = (${v}.isna() | (${v}.astype(str).str.strip() == "")).astype(int)`;
    return `COMPUTE ${out} = MISSING(${v}).`;
  }

  if (rule.kind === "sentinel") {
    if (!values.length) return ctx.comment(`Aucune valeur sentinelle pour ${rule.targetVar}`);
    return translateSentinel(ctx, rule.targetVar, values);
  }

  if (rule.kind === "range") {
    const min = ctx.num(param("min"));
    const max = ctx.num(param("max"));
    if (rule.action === "drop") {
      if (lang === "r") return `  filter(is.na(${v}) | (${v} >= ${min} & ${v} <= ${max}))`;
      if (lang === "stata") return `drop if !missing(${v}) & (${v} < ${min} | ${v} > ${max})`;
      if (lang === "python") return `df = df[${v}.isna() | ((${v} >= ${min}) & (${v} <= ${max}))]`;
      return `SELECT IF (MISSING(${v}) OR (${v} >= ${min} AND ${v} <= ${max})).`;
    }
    const out = flag("outlier");
    if (lang === "r") return `  mutate(${ctx.lhs(out)} as.integer(!is.na(${v}) & (${v} < ${min} | ${v} > ${max})))`;
    if (lang === "stata") return `gen ${out} = (!missing(${v}) & (${v} < ${min} | ${v} > ${max}))`;
    if (lang === "python") return `${out} = (${v}.notna() & ((${v} < ${min}) | (${v} > ${max}))).astype(int)`;
    return `COMPUTE ${out} = (NOT MISSING(${v}) AND (${v} < ${min} OR ${v} > ${max})).`;
  }

  if (rule.kind === "consent" || rule.kind === "equals") {
    const equals = ctx.smart(param("equals"));
    if (rule.action === "drop") {
      if (lang === "r") return `  filter(is.na(${v}) | ${v} != ${equals})`;
      if (lang === "stata") return `drop if ${v} == ${equals}`;
      if (lang === "python") return `df = df[${v} != ${equals}]`;
      return `SELECT IF (MISSING(${v}) OR ${v} <> ${equals}).`;
    }
    const out = flag("flag");
    if (lang === "r") return `  mutate(${ctx.lhs(out)} as.integer(!is.na(${v}) & ${v} == ${equals}))`;
    if (lang === "stata") return `gen ${out} = (${v} == ${equals})`;
    if (lang === "python") return `${out} = (${v} == ${equals}).astype(int)`;
    return `COMPUTE ${out} = (${v} = ${equals}).`;
  }

  if (rule.kind === "outlier_iqr") {
    const k = ctx.num(param("k") ?? 1.5);
    const out = flag("iqr_flag");
    if (lang === "r") {
      return `  mutate(${ctx.lhs(out)} {
    q <- quantile(${v}, probs = c(0.25, 0.75), na.rm = TRUE)
    iqr <- q[2] - q[1]
    as.integer(!is.na(${v}) & (${v} < q[1] - ${k} * iqr | ${v} > q[2] + ${k} * iqr))
  })`;
    }
    if (lang === "stata") {
      const q1 = flag("q1");
      const q3 = flag("q3");
      return `egen ${q1} = pctile(${v}), p(25)
egen ${q3} = pctile(${v}), p(75)
gen ${out} = (${v} < ${q1} - ${k}*(${q3}-${q1}) | ${v} > ${q3} + ${k}*(${q3}-${q1})) if !missing(${v})
drop ${q1} ${q3}`;
    }
    if (lang === "python") {
      return `_q1, _q3 = ${v}.quantile(0.25), ${v}.quantile(0.75)
_iqr = _q3 - _q1
${out} = ((${v} < _q1 - ${k} * _iqr) | (${v} > _q3 + ${k} * _iqr)).astype(int)`;
    }
    return `${ctx.comment(tr(`IQR non traduit en SPSS : calculer Q1/Q3 (EXAMINE) puis compléter ${out}`, `IQR not translated to SPSS: compute Q1/Q3 (EXAMINE) then fill in ${out}`))}
COMPUTE ${out} = $SYSMIS.`;
  }

  if (rule.kind === "outlier_z") {
    const z = ctx.num(param("z") ?? 3);
    const out = flag("z_flag");
    if (lang === "r") return `  mutate(${ctx.lhs(out)} as.integer(!is.na(${v}) & abs(as.numeric(scale(${v}))) > ${z}))`;
    if (lang === "stata") {
      const score = flag("z");
      return `egen ${score} = std(${v})\ngen ${out} = abs(${score}) > ${z} if !missing(${score})\ndrop ${score}`;
    }
    if (lang === "python") return `${out} = (((${v} - ${v}.mean()) / ${v}.std()).abs() > ${z}).astype(int)`;
    const mean = flag("mean");
    const sd = flag("sd");
    return `AGGREGATE /OUTFILE=* MODE=ADDVARIABLES /${mean}=MEAN(${v}) /${sd}=SD(${v}).
COMPUTE ${out} = (ABS((${v} - ${mean}) / ${sd}) > ${z}).
DELETE VARIABLES ${mean} ${sd}.`;
  }

  if (rule.kind === "duplicate") {
    // Une clé entièrement vide (identifiant oublié) n'est jamais un doublon (comme le moteur).
    const names = (rule.params.columns as string[] | undefined) ?? [rule.targetVar];
    const keys = names.map((name) => ctx.key(name));
    const remove = rule.action === "drop" || rule.action === "dedupe";
    const out = flag("dup_flag");
    if (lang === "r") {
      const cols = `all_of(c(${names.map((name) => rString(name)).join(", ")}))`;
      const isDup = `duplicated(across(${cols})) & !if_all(${cols}, ~ is.na(.x) | trimws(as.character(.x)) == "")`;
      return remove ? `  filter(!(${isDup}))` : `  mutate(${ctx.lhs(out)} as.integer(${isDup}))`;
    }
    if (lang === "stata") {
      const order = flag("order");
      const empty = flag("nokey");
      const isDup = remove ? flag("dup") : out;
      const lines = [
        `gen long ${order} = _n`,
        `gen byte ${empty} = ${keys.map((key) => `missing(${key})`).join(" & ")}`,
        `bysort ${keys.join(" ")} (${order}): gen byte ${isDup} = _n > 1 & !${empty}`,
        ...(remove ? [`drop if ${isDup}`, `drop ${isDup}`] : []),
        `sort ${order}`,
        `drop ${order} ${empty}`,
      ];
      return lines.join("\n");
    }
    if (lang === "python") {
      const subset = `[${keys.join(", ")}]`;
      const isDup = `(df.duplicated(subset=${subset}) & ~df[${subset}].apply(lambda s: s.isna() | (s.astype(str).str.strip() == "")).all(axis=1))`;
      return remove ? `df = df[~${isDup}]` : `${out} = ${isDup}.astype(int)`;
    }
    const first = flag("first");
    const empty = names.map((name) => (ctx.isNumeric(name) ? `MISSING(${ctx.key(name)})` : `${ctx.key(name)} = ""`)).join(" AND ");
    return `SORT CASES BY ${keys.join(" ")}.
MATCH FILES FILE=* /BY ${keys.join(" ")} /FIRST=${first}.
${remove ? `SELECT IF ${first} OR (${empty}).` : `COMPUTE ${out} = 1 - ${first}.\nIF (${empty}) ${out} = 0.`}
DELETE VARIABLES ${first}.`;
  }

  if (rule.kind === "repeat_diff") {
    const second = other();
    const threshold = ctx.num(param("threshold"));
    const out = flag("repeat_flag");
    if (lang === "r") return `  mutate(${ctx.lhs(out)} as.integer(!is.na(${v}) & !is.na(${second}) & abs(${v} - ${second}) > ${threshold}))`;
    if (lang === "stata") return `gen ${out} = (abs(${v} - ${second}) > ${threshold}) if !missing(${v}) & !missing(${second})`;
    if (lang === "python") return `${out} = ((${v} - ${second}).abs() > ${threshold}).astype(int)`;
    return `COMPUTE ${out} = (ABS(${v} - ${second}) > ${threshold}).`;
  }

  if (rule.kind === "panel_delta") {
    const idName = String(param("idVar") ?? "");
    const orderName = String(param("orderVar") ?? "");
    const minDelta = ctx.num(param("minDelta"));
    const maxDelta = ctx.num(param("maxDelta"));
    const scale = ctx.num(param("scale") ?? 1);
    const percent = param("mode") === "percent";
    const delta = flag("d");
    const out = flag("panel_flag");
    const id = ctx.key(idName);
    const order = ctx.key(orderName);
    if (lang === "stata") {
      const expr = percent ? `((${v} - ${v}[_n-1]) / ${v}[_n-1]) * 100` : `(${v} - ${v}[_n-1]) * ${scale}`;
      return `sort ${id} ${order}\nbysort ${id}: gen ${delta} = ${expr} if _n > 1\ngen ${out} = (${delta} < ${minDelta} | ${delta} > ${maxDelta}) if !missing(${delta})`;
    }
    if (lang === "r") {
      const expr = percent
        ? `((${v} - dplyr::lag(${v})) / dplyr::lag(${v})) * 100`
        : `(${v} - dplyr::lag(${v})) * ${scale}`;
      return `  group_by(${id}) %>% arrange(${order}, .by_group = TRUE) %>%
  mutate(${ctx.lhs(delta)} ${expr},
         ${ctx.lhs(out)} as.integer(!is.na(${delta}) & (${delta} < ${minDelta} | ${delta} > ${maxDelta}))) %>%
  ungroup()`;
    }
    if (lang === "python") {
      const expr = percent
        ? `(df.groupby(${id})[${pyString(rule.targetVar)}].diff() / df.groupby(${id})[${pyString(rule.targetVar)}].shift()) * 100`
        : `df.groupby(${id})[${pyString(rule.targetVar)}].diff() * ${scale}`;
      return `df = df.sort_values([${id}, ${order}])
${delta} = ${expr}
${out} = ((${delta} < ${minDelta}) | (${delta} > ${maxDelta})).astype(int)`;
    }
    return ctx.comment(tr(`Contrôle longitudinal ${rule.targetVar} (trier par ${idName} ${orderName} puis LAG)`, `Longitudinal check ${rule.targetVar} (sort by ${idName} ${orderName} then LAG)`));
  }

  if (rule.kind === "logic_if") {
    const thenName = String(param("thenVar") ?? "");
    const ifOp = String(param("ifOp") ?? "eq") as LogicOp;
    const thenOp = String(param("thenOp") ?? "missing") as LogicOp;
    const left = logicExpr(ctx, rule.targetVar, ifOp, scalarParam(rule.params.ifValue));
    const right = logicExpr(ctx, thenName, thenOp, scalarParam(rule.params.thenValue));
    const out = flag("logic_flag");
    if (lang === "stata") return `gen ${out} = (${left}) & (${right})`;
    if (lang === "r") return `  mutate(${ctx.lhs(out)} as.integer((${left}) & (${right})))`;
    if (lang === "python") return `${out} = ((${left}) & (${right})).astype(int)`;
    return `COMPUTE ${out} = ((${left}) AND (${right})).`;
  }

  if (rule.kind === "who_flag") {
    const index = String(param("index") ?? "whz") as keyof typeof WHO_LIMITS;
    const limits = WHO_LIMITS[index] ?? WHO_LIMITS.whz;
    if (!ctx.hasSource(rule.targetVar)) {
      // z-score calculé dans l'application, absent du fichier lu par le script.
      const note = ctx.comment(
        tr(`${rule.targetVar} calculé dans ${APP_NAME} (OMS 2006) : contrôle hors [${limits.min} ; ${limits.max}] à refaire après anthro / zscore06`, `${rule.targetVar} computed in ${APP_NAME} (WHO 2006): redo the outside [${limits.min}; ${limits.max}] check after anthro / zscore06`),
      );
      return lang === "r" ? `  ${note}\n  identity()` : note;
    }
    const out = flag("who_flag");
    if (lang === "stata") return `gen ${out} = (${v} < ${limits.min} | ${v} > ${limits.max}) if !missing(${v})`;
    if (lang === "r") return `  mutate(${ctx.lhs(out)} as.integer(!is.na(${v}) & (${v} < ${limits.min} | ${v} > ${limits.max})))`;
    if (lang === "python") return `${out} = ((${v} < ${limits.min}) | (${v} > ${limits.max})).astype(int)`;
    return `COMPUTE ${out} = (${v} < ${limits.min} OR ${v} > ${limits.max}).`;
  }

  if (rule.kind === "cross_compare") {
    const second = other();
    const symbol = CMP_SYMBOLS[String(param("op") ?? "gt")] ?? CMP_SYMBOLS.gt;
    const out = flag("cmp_flag");
    if (lang === "stata") return `gen ${out} = !(${v} ${symbol.code} ${second}) if !missing(${v}) & !missing(${second})`;
    if (lang === "r") return `  mutate(${ctx.lhs(out)} as.integer(!is.na(${v}) & !is.na(${second}) & !(${v} ${symbol.code} ${second})))`;
    if (lang === "python") return `${out} = (~(${v} ${symbol.code} ${second})).astype(int)`;
    return `COMPUTE ${out} = NOT (${v} ${symbol.spss} ${second}).`;
  }

  if (rule.kind === "diff_range") {
    const second = other();
    const min = ctx.num(param("min"));
    const max = ctx.num(param("max"));
    const out = flag("diff_flag");
    if (lang === "stata") return `gen ${out} = ((${v} - ${second}) < ${min} | (${v} - ${second}) > ${max}) if !missing(${v}) & !missing(${second})`;
    if (lang === "r") return `  mutate(${ctx.lhs(out)} as.integer(!is.na(${v}) & !is.na(${second}) & ((${v} - ${second}) < ${min} | (${v} - ${second}) > ${max})))`;
    if (lang === "python") return `${out} = (((${v} - ${second}) < ${min}) | ((${v} - ${second}) > ${max})).astype(int)`;
    return `COMPUTE ${out} = ((${v} - ${second}) < ${min} OR (${v} - ${second}) > ${max}).`;
  }

  if (rule.kind === "date_order") {
    const second = other();
    const out = flag("date_flag");
    if (lang === "stata") return `gen ${out} = (${v} < ${second}) if !missing(${v}) & !missing(${second})`;
    if (lang === "r") return `  mutate(${ctx.lhs(out)} as.integer(!is.na(${v}) & !is.na(${second}) & as.Date(${v}) < as.Date(${second})))`;
    if (lang === "python") return `${out} = (pd.to_datetime(${v}, errors="coerce") < pd.to_datetime(${second}, errors="coerce")).astype(int)`;
    return `COMPUTE ${out} = (${v} < ${second}).`;
  }

  if (rule.kind === "date_window") {
    const second = other();
    const minDays = ctx.num(param("minDays") ?? 0);
    const maxDays = ctx.num(param("maxDays") ?? 365);
    const out = flag("win_flag");
    if (lang === "stata") return `gen ${out} = !inrange((${v} - ${second}), ${minDays}, ${maxDays})`;
    if (lang === "r") return `  mutate(${ctx.lhs(out)} as.integer(!is.na(${v}) & !is.na(${second}) & (as.numeric(as.Date(${v}) - as.Date(${second})) < ${minDays} | as.numeric(as.Date(${v}) - as.Date(${second})) > ${maxDays})))`;
    if (lang === "python") {
      return `_days = (pd.to_datetime(${v}, errors="coerce") - pd.to_datetime(${second}, errors="coerce")).dt.days
${out} = ((_days < ${minDays}) | (_days > ${maxDays})).astype(int)`;
    }
    return ctx.comment(tr(`Fenêtre de visite ${rule.targetVar} : à compléter`, `Visit window ${rule.targetVar}: to complete`));
  }

  if (rule.kind === "skip_logic") {
    const ifVar = ctx.col(String(param("ifVar") ?? ""));
    const ifValue = ctx.smart(scalarParam(rule.params.ifValue));
    const out = flag("skip_flag");
    if (lang === "stata") return `gen ${out} = (${ifVar} == ${ifValue}) & !missing(${v})`;
    if (lang === "r") return `  mutate(${ctx.lhs(out)} as.integer(!is.na(${ifVar}) & ${ifVar} == ${ifValue} & !is.na(${v})))`;
    if (lang === "python") return `${out} = ((${ifVar} == ${ifValue}) & ${v}.notna()).astype(int)`;
    return `COMPUTE ${out} = (${ifVar} = ${ifValue} AND NOT MISSING(${v})).`;
  }

  if (rule.kind === "digit_heaping") {
    const out = flag("heap_flag");
    if (lang === "stata") return `gen ${out} = inlist(mod(abs(int(${v})), 10), 0, 5) if !missing(${v})`;
    if (lang === "r") return `  mutate(${ctx.lhs(out)} as.integer(!is.na(${v}) & abs(trunc(${v})) %% 10 %in% c(0, 5)))`;
    if (lang === "python") return `${out} = (${v}.notna() & (${v}.abs().fillna(0).astype(int) % 10).isin([0, 5])).astype(int)`;
    return `COMPUTE ${out} = ANY(MOD(ABS(TRUNC(${v})), 10), 0, 5).`;
  }

  if (rule.kind === "below_lod") {
    const threshold = ctx.num(param("threshold") ?? 0);
    if (lang === "stata") return `replace ${v} = . if ${v} < ${threshold}`;
    if (lang === "r") return `  mutate(${ctx.lhs(v)} ifelse(${v} < ${threshold}, NA, ${v}))`;
    if (lang === "python") return `${v} = ${v}.mask(${v} < ${threshold})`;
    return `RECODE ${v} (LOWEST THRU ${threshold} = SYSMIS).`;
  }

  return lang === "r" ? `  identity()` : ctx.comment(tr("Règle personnalisée : à traduire manuellement", "Custom rule: translate by hand"));
}

function logicExpr(ctx: ScriptContext, name: string, op: LogicOp, value: Scalar) {
  const v = ctx.col(name);
  const lang = ctx.lang;
  if (op === "missing") {
    if (lang === "stata") return `missing(${v})`;
    if (lang === "r") return `is.na(${v})`;
    if (lang === "python") return `${v}.isna()`;
    return `MISSING(${v})`;
  }
  if (op === "not_missing") {
    if (lang === "stata") return `!missing(${v})`;
    if (lang === "r") return `!is.na(${v})`;
    if (lang === "python") return `${v}.notna()`;
    return `NOT MISSING(${v})`;
  }
  const symbol = CMP_SYMBOLS[op] ?? CMP_SYMBOLS.eq;
  const right = ctx.smart(value);
  if (lang === "spss") return `${v} ${symbol.spss} ${right}`;
  if (lang === "r") return `!is.na(${v}) & ${v} ${symbol.code} ${right}`;
  return `${v} ${symbol.code} ${right}`;
}

function translatePatch(patch: CellPatch, ctx: ScriptContext) {
  const match = ctx.smart(patch.matchValue);
  const next = ctx.smart(patch.setValue);
  const matchVar = ctx.col(patch.matchVar);
  const setVar = ctx.col(patch.setVar);
  const second = patch.matchVar2 ? { col: ctx.col(patch.matchVar2), value: ctx.smart(patch.matchValue2 ?? "") } : null;
  const lang = ctx.lang;
  const cond = (() => {
    if (lang === "stata") return `${matchVar} == ${match}${second ? ` & ${second.col} == ${second.value}` : ""}`;
    if (lang === "r") return `!is.na(${matchVar}) & ${matchVar} == ${match}${second ? ` & !is.na(${second.col}) & ${second.col} == ${second.value}` : ""}`;
    if (lang === "python") return `(${matchVar} == ${match})${second ? ` & (${second.col} == ${second.value})` : ""}`;
    return `${matchVar} = ${match}${second ? ` AND ${second.col} = ${second.value}` : ""}`;
  })();
  if (patch.expand !== undefined && patch.expand !== null) {
    const copies = Math.max(1, Math.floor(Number(patch.expand) || 1));
    if (lang === "stata") {
      const flag = ctx.derived(patch.setVar, "new");
      return `capture gen ${setVar} = .
gen byte ${flag} = (${cond})
expand ${copies} if ${flag}
bysort ${flag} ${ctx.key(patch.matchVar)}${second ? ` ${ctx.key(patch.matchVar2!)}` : ""}: replace ${setVar} = _n - 1 if ${flag}
drop ${flag}`;
    }
    if (lang === "r") {
      const name = rString(patch.setVar);
      return `  (function(d) {
    .hit <- dplyr::pull(dplyr::transmute(d, .h = ${cond}), .h)
    .hit[is.na(.hit)] <- FALSE
    .n <- ifelse(.hit, ${copies}, 1)
    .src <- rep(seq_len(nrow(d)), .n)
    d <- d[.src, , drop = FALSE]
    .copy <- sequence(.n) - 1
    if (!(${name} %in% names(d))) d[[${name}]] <- NA_real_
    d[[${name}]][.hit[.src]] <- .copy[.hit[.src]]
    d
  })`;
    }
    if (lang === "python") {
      const name = pyString(patch.setVar);
      return `_hit = (${cond}).fillna(False).to_numpy(dtype=bool)
_n = np.where(_hit, ${copies}, 1)
df = df.iloc[np.repeat(np.arange(len(df)), _n)].reset_index(drop=True)
_copy = np.concatenate([np.arange(k) for k in _n]) if len(_n) else np.array([])
_rep = np.repeat(_hit, _n)
if ${name} not in df.columns:
    df[${name}] = np.nan
df.loc[_rep, ${name}] = _copy[_rep]`;
    }
    return ctx.comment(tr(`Dupliquer ${copies} fois les lignes où ${patch.matchVar} = ${patch.matchValue} (numéro de copie dans ${patch.setVar})`, `Duplicate ${copies} times the rows where ${patch.matchVar} = ${patch.matchValue} (copy number in ${patch.setVar})`));
  }
  if (lang === "stata") return `replace ${setVar} = ${next} if ${cond}`;
  // replace() garde la classe de la colonne (une date reste une date, contrairement à ifelse).
  if (lang === "r") return `  mutate(${ctx.lhs(setVar)} replace(${setVar}, which(${cond}), ${next}))`;
  if (lang === "python") return `df.loc[${cond}, ${pyString(patch.setVar)}] = ${next}`;
  return `IF (${cond}) ${setVar} = ${next}.`;
}

function translateTransform(transform: ColumnTransform, ctx: ScriptContext): string {
  const lang = ctx.lang;
  const v = ctx.col(transform.variable);
  const k = ctx.num(transform.value);
  let expr: string;
  if (transform.op === "round") {
    const digits = Math.max(0, Math.round(transform.value));
    if (lang === "r") expr = `round(${v}, ${digits})`;
    else if (lang === "python") expr = `${v}.round(${digits})`;
    else if (lang === "stata") expr = `round(${v}, ${ctx.num(10 ** -digits)})`;
    else expr = `RND(${v}, ${ctx.num(10 ** -digits)})`;
  } else {
    const sign = transform.op === "divide" ? "/" : transform.op === "multiply" ? "*" : "+";
    expr = `${v} ${sign} ${k}`;
  }
  const when = transform.when;
  if (!when) {
    if (lang === "r") return `  mutate(${ctx.lhs(v)} ${expr})`;
    if (lang === "python") return `df[${pyString(transform.variable)}] = ${expr}`;
    if (lang === "stata") return `replace ${v} = ${expr}`;
    return `COMPUTE ${v} = ${expr}.`;
  }
  const op = when.op === "gt" ? ">" : "<";
  const t = ctx.num(when.value);
  if (lang === "r") return `  mutate(${ctx.lhs(v)} ifelse(!is.na(${v}) & ${v} ${op} ${t}, ${expr}, ${v}))`;
  if (lang === "python") return `df.loc[${v} ${op} ${t}, ${pyString(transform.variable)}] = ${expr}`;
  if (lang === "stata") return `replace ${v} = ${expr} if ${v} ${op} ${t} & !missing(${v})`;
  return `IF (${v} ${op} ${t}) ${v} = ${expr}.`;
}

function translateDerived(item: DerivedVariable, ctx: ScriptContext): string {
  const lang = ctx.lang;
  if (item.kind === "who_zscore") {
    const sex = item.sexVar ?? "sex";
    const age = item.ageVar ?? item.sourceVar;
    if (lang === "r" && item.zscoreMethod !== "zscore06") {
      return `  ${tr("# HAZ/WAZ/WHZ/BMIZ/ACAZ : tables LMS OMS 2006 (igrowup). Équivalent R : anthro::zscores()", "# HAZ/WAZ/WHZ/BMIZ/ACAZ: WHO 2006 LMS tables (igrowup). R equivalent: anthro::zscores()")}
  identity()`;
    }
    if (item.zscoreMethod === "zscore06") {
      const unit = item.ageUnit ?? "months";
      const ageMonths = unit === "months" ? age : unit === "days" ? `${age} / 30.4375` : `${age} * 12`;
      const lines = [
        tr(`z-scores calculés dans ${APP_NAME} avec la méthode zscore06 (sexe=${sex}, âge=${age}, unité=${unit}).`, `z-scores computed in ${APP_NAME} with the zscore06 method (sex=${sex}, age=${age}, unit=${unit}).`),
        tr("Pour les recalculer dans Stata (sexe codé 1 = garçon, 2 = fille ; âge en mois) :", "To recompute them in Stata (sex coded 1 = boy, 2 = girl; age in months):"),
        "  ssc install zscore06",
        ...(unit === "months" ? [] : [`  gen age_mois_z06 = ${ageMonths}`]),
        `  zscore06, a(${unit === "months" ? age : "age_mois_z06"}) s(${sex}) h(${item.heightVar ?? "height"}) w(${item.weightVar ?? "weight"}) male(1) female(2)`,
        tr("  zscore06 écrit 99 quand le calcul est impossible ; DataClira laisse vide :", "  zscore06 writes 99 when it cannot compute; DataClira leaves the cell empty:"),
        ...["haz06", "waz06", "whz06", "bmiz06"].map((z) => `  replace ${z} = . if ${z} == 99`),
      ];
      if (lang === "r") return lines.map((line) => `  # ${line}`).join("\n") + "\n  identity()";
      return lines.map((line) => ctx.comment(line)).join("\n");
    }
    return ctx.comment(
      tr(`z-scores OMS 2006 calculés dans ${APP_NAME} (sexe=${sex}, âge=${age}, unité=${item.ageUnit ?? "months"}) : zanthro / igrowup pour les recalculer`, `WHO 2006 z-scores computed in ${APP_NAME} (sex=${sex}, age=${age}, unit=${item.ageUnit ?? "months"}): use zanthro / igrowup to recompute them`),
    );
  }
  if (item.kind === "cmam_status") return translateCmamStatus(item, ctx);
  if (item.kind === "formula") return translateFormula(item, ctx);
  const v = ctx.col(item.name);
  const s = ctx.col(item.sourceVar);
  const sKey = pyString(item.sourceVar);
  const id = ctx.key(item.idVar ?? "id");
  const order = ctx.key(item.orderVar ?? "visit");
  const scale = ctx.num(item.scale ?? 1);
  const cuts = (item.cuts ?? []).map((cut) => ctx.num(cut));

  if (item.kind === "date_diff") {
    const other = ctx.col(item.sourceVar2 ?? "date_end");
    const divisor = item.unit === "days" ? 1 : item.unit === "months" ? 30.4375 : 365.25;
    if (lang === "stata") return `gen ${v} = (${other} - ${s}) / ${divisor}`;
    if (lang === "r") return `  mutate(${ctx.lhs(v)} as.numeric(as.Date(${other}) - as.Date(${s}), units = "days") / ${divisor})`;
    if (lang === "python") return `${v} = (pd.to_datetime(${other}, errors="coerce") - pd.to_datetime(${s}, errors="coerce")).dt.days / ${divisor}`;
    return `COMPUTE ${v} = (${other} - ${s}) / ${divisor}.`;
  }
  if (item.kind === "cut_bin") {
    const breaks = cuts.join(", ");
    if (lang === "stata") return `egen ${v} = cut(${s}), at(${breaks}) icodes`;
    if (lang === "r") return `  mutate(${ctx.lhs(v)} cut(${s}, breaks = c(-Inf, ${breaks}, Inf), labels = FALSE))`;
    if (lang === "python") return `${v} = pd.cut(${s}, bins=[-np.inf, ${breaks}, np.inf], labels=False) + 1`;
    return `RECODE ${s} (LOWEST THRU ${cuts[0] ?? 0} = 1) INTO ${v}.`;
  }
  if (item.kind === "gain_kgd") {
    const dateName = item.sourceVar2 || item.orderVar || "visit";
    const date = ctx.col(dateName);
    const fallback = ctx.num(item.scale && item.scale > 0 ? item.scale : 7);
    if (lang === "stata") {
      const days = ctx.derived(item.name, "days");
      return `sort ${id} ${order}
bysort ${id}: gen ${days} = (${date} - ${date}[_n-1])
replace ${days} = ${fallback} if missing(${days}) | ${days} <= 0
bysort ${id}: gen ${v} = ((${s} - ${s}[_n-1]) * 1000 / ${s}[_n-1] / ${days}) if _n > 1
drop ${days}`;
    }
    if (lang === "r") {
      return `  group_by(${id}) %>% arrange(${order}, .by_group = TRUE) %>%
  mutate(
    .days = as.numeric(as.Date(${date}) - dplyr::lag(as.Date(${date})), units = "days"),
    .days = ifelse(is.na(.days) | .days <= 0, ${fallback}, .days),
    ${ctx.lhs(v)} ((${s} - dplyr::lag(${s})) * 1000) / dplyr::lag(${s}) / .days
  ) %>%
  select(-.days) %>%
  ungroup()`;
    }
    if (lang === "python") {
      return `df = df.sort_values([${id}, ${order}])
_prev = df.groupby(${id})[${sKey}].shift()
_days = pd.to_datetime(${date}, errors="coerce").groupby(df[${id}]).diff().dt.days
_days = _days.where(_days.notna() & (_days > 0), ${fallback})
${v} = (${s} - _prev) * 1000 / _prev / _days`;
    }
    return ctx.comment(tr(`${item.name} = (${item.sourceVar} - précédent) * 1000 / précédent / jours`, `${item.name} = (${item.sourceVar} - previous) * 1000 / previous / days`));
  }
  if (item.kind === "lag_delta" || item.kind === "lag_pct") {
    const percent = item.kind === "lag_pct";
    if (lang === "stata") {
      const expr = percent ? `((${s} - ${s}[_n-1]) / ${s}[_n-1]) * 100` : `(${s} - ${s}[_n-1]) * ${scale}`;
      return `sort ${id} ${order}\nbysort ${id}: gen ${v} = ${expr} if _n > 1`;
    }
    if (lang === "r") {
      const expr = percent ? `((${s} - dplyr::lag(${s})) / dplyr::lag(${s})) * 100` : `(${s} - dplyr::lag(${s})) * ${scale}`;
      return `  group_by(${id}) %>% arrange(${order}, .by_group = TRUE) %>%
  mutate(${ctx.lhs(v)} ${expr}) %>%
  ungroup()`;
    }
    if (lang === "python") {
      const expr = percent
        ? `(df.groupby(${id})[${sKey}].diff() / df.groupby(${id})[${sKey}].shift()) * 100`
        : `df.groupby(${id})[${sKey}].diff() * ${scale}`;
      return `df = df.sort_values([${id}, ${order}])\n${v} = ${expr}`;
    }
    return ctx.comment(tr(`${item.name} = ${percent ? "variation %" : "écart"} de ${item.sourceVar} vs visite précédente`, `${item.name} = ${percent ? "% change" : "change"} of ${item.sourceVar} vs previous visit`));
  }
  const first = item.kind === "first_by_id";
  if (lang === "stata") return `sort ${id} ${order}\nbysort ${id}: gen ${v} = ${s}[${first ? "1" : "_N"}]`;
  if (lang === "r") {
    return `  group_by(${id}) %>% arrange(${order}, .by_group = TRUE) %>%
  mutate(${ctx.lhs(v)} dplyr::${first ? "first" : "last"}(${s})) %>%
  ungroup()`;
  }
  if (lang === "python") {
    return `df = df.sort_values([${id}, ${order}])\n${v} = df.groupby(${id})[${sKey}].transform(${pyString(first ? "first" : "last")})`;
  }
  return ctx.comment(tr(`${item.name} = ${first ? "première" : "dernière"} valeur de ${item.sourceVar} par ${item.idVar ?? "id"}`, `${item.name} = ${first ? "first" : "last"} value of ${item.sourceVar} by ${item.idVar ?? "id"}`));
}

/**
 * Statut MAS / MAM / Normal (OMS, CMAM) — même logique que `classifyAcuteMalnutrition`.
 * Le WHZ n'est utilisé que s'il est une colonne du fichier : les z-scores calculés
 * dans l'application ne sont pas recalculés par le script.
 */
function translateCmamStatus(item: DerivedVariable, ctx: ScriptContext): string {
  const lang = ctx.lang;
  const out = ctx.col(item.name);
  const muacBounds = plausibleRange("muac", "mm")!;
  const whzBounds = plausibleRange("whz")!;
  const t = CMAM_THRESHOLDS;
  const muacName = item.muacVar && ctx.hasSource(item.muacVar) ? item.muacVar : undefined;
  const whzName = item.whzVar && ctx.hasSource(item.whzVar) ? item.whzVar : undefined;
  const oedemaName = item.oedemaVar && ctx.hasSource(item.oedemaVar) ? item.oedemaVar : undefined;
  const notes: string[] = [];
  if (item.whzVar && !whzName) {
    notes.push(
      ctx.comment(
        tr(`WHZ calculé dans ${APP_NAME} (tables OMS 2006) : absent du fichier, le statut ci-dessous n'utilise que le PB et les œdèmes. Ajoutez whz (anthro / zscore06) pour l'inclure.`, `WHZ computed in ${APP_NAME} (WHO 2006 tables): not in the file, so the status below only uses MUAC and oedema. Add whz (anthro / zscore06) to include it.`),
      ),
    );
  }
  const scale = item.muacUnit === "cm" ? " * 10" : "";
  // Scripts : comparaison en minuscules, accents compris (« présent »).
  const yes = [...OEDEMA_YES_VALUES, "présent", "présente"];

  const muacRef = muacName ? (scale ? `(${ctx.col(muacName)}${scale})` : ctx.col(muacName)) : null;
  if (lang === "r") {
    const m = muacRef;
    const w = whzName ? ctx.col(whzName) : null;
    const mOk = m ? `!is.na(${m}) & ${m} >= ${muacBounds.min} & ${m} <= ${muacBounds.max}` : null;
    const wOk = w ? `!is.na(${w}) & ${w} >= ${whzBounds.min} & ${w} <= ${whzBounds.max}` : null;
    const cases: string[] = [];
    if (oedemaName) {
      cases.push(`tolower(trimws(as.character(${ctx.col(oedemaName)}))) %in% c(${yes.map(rString).join(", ")}) ~ "MAS"`);
    }
    if (mOk) cases.push(`${mOk} & ${m} < ${t.muacSamMm} ~ "MAS"`);
    if (wOk) cases.push(`${wOk} & ${w} < ${t.whzSam} ~ "MAS"`);
    if (mOk) cases.push(`${mOk} & ${m} < ${t.muacMamMm} ~ "MAM"`);
    if (wOk) cases.push(`${wOk} & ${w} < ${t.whzMam} ~ "MAM"`);
    const known = [mOk, wOk].filter(Boolean).map((cond) => `(${cond})`);
    if (known.length) cases.push(`${known.join(" | ")} ~ "Normal"`);
    cases.push("TRUE ~ NA_character_");
    const prefix = notes.map((note) => `  ${note}\n`).join("");
    return `${prefix}  mutate(${ctx.lhs(out)} dplyr::case_when(\n    ${cases.join(",\n    ")}\n  ))`;
  }

  if (lang === "python") {
    const lines = [...notes, `_oed = pd.Series(False, index=df.index)`, `_mok = pd.Series(False, index=df.index)`, `_wok = pd.Series(False, index=df.index)`];
    if (oedemaName) {
      lines.push(
        `_oed = ${ctx.col(oedemaName)}.astype("string").str.strip().str.lower().isin([${[...yes, "1.0"].map(pyString).join(", ")}]).fillna(False)`,
      );
    }
    if (muacName) {
      lines.push(`_m = pd.to_numeric(${ctx.col(muacName)}, errors="coerce")${scale}`);
      lines.push(`_mok = _m.between(${muacBounds.min}, ${muacBounds.max})`);
    } else {
      lines.push(`_m = pd.Series(np.nan, index=df.index)`);
    }
    if (whzName) {
      lines.push(`_w = pd.to_numeric(${ctx.col(whzName)}, errors="coerce")`);
      lines.push(`_wok = _w.between(${whzBounds.min}, ${whzBounds.max})`);
    } else {
      lines.push(`_w = pd.Series(np.nan, index=df.index)`);
    }
    lines.push(`${out} = pd.Series(np.select(
    [_oed, _mok & (_m < ${t.muacSamMm}), _wok & (_w < ${t.whzSam}), _mok & (_m < ${t.muacMamMm}), _wok & (_w < ${t.whzMam}), _mok | _wok],
    ["MAS", "MAS", "MAS", "MAM", "MAM", "Normal"],
    default="",
), index=df.index).replace("", np.nan)`);
    return lines.join("\n");
  }

  // Stata / SPSS : du moins grave au plus grave, chaque étape écrase la précédente.
  const m = muacRef;
  const w = whzName ? ctx.col(whzName) : null;
  const oedema = oedemaName ? ctx.col(oedemaName) : null;
  const oedemaNumeric = oedemaName ? ctx.isNumericBinary(oedemaName) : false;
  if (lang === "stata") {
    const mOk = m ? `(!missing(${m}) & ${m} >= ${muacBounds.min} & ${m} <= ${muacBounds.max})` : null;
    const wOk = w ? `(!missing(${w}) & ${w} >= ${whzBounds.min} & ${w} <= ${whzBounds.max})` : null;
    const oed = oedema
      ? oedemaNumeric
        ? `${oedema} == 1`
        : [yes.slice(0, 9), yes.slice(9)]
            .filter((chunk) => chunk.length)
            .map((chunk) => `inlist(lower(strtrim(${oedema})), ${chunk.map(stataString).join(", ")})`)
            .join(" | ")
      : null;
    const lines = [...notes, `gen str6 ${out} = ""`];
    const known = [mOk, wOk].filter(Boolean);
    if (known.length) lines.push(`replace ${out} = "Normal" if ${known.join(" | ")}`);
    const mam = [mOk && `(${mOk} & ${m} < ${t.muacMamMm})`, wOk && `(${wOk} & ${w} < ${t.whzMam})`].filter(Boolean);
    if (mam.length) lines.push(`replace ${out} = "MAM" if ${mam.join(" | ")}`);
    const mas = [mOk && `(${mOk} & ${m} < ${t.muacSamMm})`, wOk && `(${wOk} & ${w} < ${t.whzSam})`, oed && `(${oed})`].filter(Boolean);
    if (mas.length) lines.push(`replace ${out} = "MAS" if ${mas.join(" | ")}`);
    return lines.join("\n");
  }
  const mOk = m ? `(NOT MISSING(${m}) AND ${m} >= ${muacBounds.min} AND ${m} <= ${muacBounds.max})` : null;
  const wOk = w ? `(NOT MISSING(${w}) AND ${w} >= ${whzBounds.min} AND ${w} <= ${whzBounds.max})` : null;
  const oed = oedema
    ? oedemaNumeric
      ? `(${oedema} = 1)`
      : `ANY(LOWER(LTRIM(RTRIM(${oedema}))), ${yes.map(spssString).join(", ")})`
    : null;
  const lines = [...notes, `STRING ${out} (A6).`];
  const known = [mOk, wOk].filter(Boolean);
  if (known.length) lines.push(`IF (${known.join(" OR ")}) ${out} = 'Normal'.`);
  const mam = [mOk && `(${mOk} AND ${m} < ${t.muacMamMm})`, wOk && `(${wOk} AND ${w} < ${t.whzMam})`].filter(Boolean);
  if (mam.length) lines.push(`IF (${mam.join(" OR ")}) ${out} = 'MAM'.`);
  const mas = [mOk && `(${mOk} AND ${m} < ${t.muacSamMm})`, wOk && `(${wOk} AND ${w} < ${t.whzSam})`, oed].filter(Boolean);
  if (mas.length) lines.push(`IF (${mas.join(" OR ")}) ${out} = 'MAS'.`);
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Assemblage
// ---------------------------------------------------------------------------

export function generateScript(
  rules: CleaningRule[],
  codebook: CodebookVariable[],
  lang: CodeLang,
  derived: DerivedVariable[] = [],
  patches: CellPatch[] = [],
  options: ScriptOptions = {},
) {
  const columns = options.sourceColumns?.length
    ? options.sourceColumns
    : codebook.map((variable) => variable.name);
  const stamp = options.stamp ?? new Date().toISOString().slice(0, 10);
  const ctx = new ScriptContext(
    lang,
    columns,
    new Map(codebook.map((variable) => [variable.name, variable.type])),
    new Map(codebook.map((variable) => [variable.name, variable.categories])),
  );
  const active = rules.filter((rule) => rule.active);
  const whoFirst = derived.filter((item) => item.kind === "who_zscore");
  const otherDerived = derived.filter((item) => item.kind !== "who_zscore");
  for (const item of otherDerived) ctx.addScriptColumn(item.name);

  const steps = [
    // Même ordre que le moteur : transformations de colonnes (unités) avant tout le reste.
    ...(options.transforms ?? []).map((transform) => ({
      title: tr(`Transformation : ${describeTransform(transform)}`, `Transform: ${describeTransform(transform)}`),
      code: translateTransform(transform, ctx),
    })),
    // Même ordre que le moteur : duplications (expand) avant les corrections.
    ...[...patches.filter((patch) => patch.expand != null), ...patches.filter((patch) => patch.expand == null)].map((patch) => ({
      title: `${patch.expand != null ? `Expand ×${patch.expand}` : "Correction"} ${patch.matchVar}=${patch.matchValue}${patch.matchVar2 ? ` & ${patch.matchVar2}=${patch.matchValue2 ?? ""}` : ""} → ${patch.setVar}${patch.note ? ` (${patch.note})` : ""}`,
      code: translatePatch(patch, ctx),
    })),
    // Même ordre que le moteur : corrections, valeurs manquantes du dictionnaire, z-scores, règles.
    ...codebook
      .filter((variable) => variable.missingValues.length > 0 && columns.includes(variable.name))
      .map((variable) => ({
        title: tr(`Valeurs manquantes déclarées (${variable.name})`, `Declared missing values (${variable.name})`),
        code: translateSentinel(ctx, variable.name, variable.missingValues),
      })),
    ...whoFirst.map((item) => ({ title: item.label || item.name, code: translateDerived(item, ctx) })),
    ...active.map((rule) => ({ title: rule.name, code: translateRule(rule, ctx) })),
    ...otherDerived.map((item) => ({ title: item.label || item.name, code: translateDerived(item, ctx) })),
  ];
  const joinNotes = (options.joins ?? []).map((join) =>
    ctx.comment(
      tr(
        `${SCRIPT_DATA_FILE} contient déjà la fusion avec ${join.source} (${join.leftKey} = ${join.rightKey}, ${join.how === "inner" ? "lignes sans correspondance retirées" : "toutes les lignes gardées"}) : équivalent Stata « merge m:1 ${join.leftKey} using … »`,
        `${SCRIPT_DATA_FILE} already contains the merge with ${join.source} (${join.leftKey} = ${join.rightKey}, ${join.how === "inner" ? "unmatched rows removed" : "all rows kept"}): Stata equivalent “merge m:1 ${join.leftKey} using …”`,
      ),
    ),
  );
  const unexported = codebook.filter((variable) => variable.exported === false).map((variable) => variable.name);
  const head = `${header(ctx, columns, codebook, stamp)}${joinNotes.length ? `\n${joinNotes.join("\n")}\n` : ""}`;

  if (lang === "r") {
    const chain = steps.map((step) => `${ctx.comment(step.title)}\n${step.code}`).join(" %>%\n");
    const labelled = codebook.filter((variable) => columns.includes(variable.name));
    const labels = labelled.length
      ? `
var_labels <- setNames(
  list(
    ${labelled.map((variable) => rString(variable.label || variable.name)).join(",\n    ")}
  ),
  c(
    ${labelled.map((variable) => rString(variable.name)).join(",\n    ")}
  )
)
if (requireNamespace("labelled", quietly = TRUE)) {
  clean_data <- labelled::set_variable_labels(clean_data, .labels = var_labels, .strict = FALSE)
}
`
      : "";
    return `${head}
clean_data <- raw_data${chain ? ` %>%\n${chain}` : ""}
${labels}
${dropUnexported(ctx, unexported)}${footer(lang)}
`;
  }

  const body = steps.map((step) => `${ctx.comment(step.title)}\n${step.code}`).join("\n\n");
  return `${head}\n${body}${body ? "\n\n" : ""}${dropUnexported(ctx, unexported)}${footer(lang)}\n`;
}

function markdownCell(text: string) {
  return oneLine(text).replace(/\|/g, "\\|");
}

export function generateCodebookMarkdown(codebook: CodebookVariable[]) {
  const rows = codebook
    .map(
      (variable) =>
        `| \`${markdownCell(variable.name)}\` | ${markdownCell(variable.label)} | ${variable.type} | ${variable.role} | ${
          variable.missingValues.length ? markdownCell(variable.missingValues.join(", ")) : "—"
        } | ${variable.min ?? "—"} | ${variable.max ?? "—"} |`,
    )
    .join("\n");
  return `${tr("# Dictionnaire de données", "# Data dictionary")}

${tr("| Variable | Libellé | Type | Rôle | Sentinelles | Min | Max |", "| Variable | Label | Type | Role | Sentinel codes | Min | Max |")}
| --- | --- | --- | --- | --- | --- | --- |
${rows}
`;
}
