import { APP_NAME } from "@/lib/brand";
import { scalarParam, WHO_LIMITS } from "@/lib/engine/panel";
import type { CellPatch, CleaningRule, CodeLang, CodebookVariable, DerivedVariable, LogicOp } from "@/types";

function header(lang: CodeLang) {
  const stamp = new Date().toISOString().slice(0, 10);
  if (lang === "r") {
    return `# ========================================================
# Script généré par ${APP_NAME} — ${stamp}
# Standards Open Science & reproductibilité
# ========================================================
library(tidyverse)
library(janitor)

raw_data <- read_csv("data_raw.csv") %>%
  clean_names()

clean_data <- raw_data`;
  }
  if (lang === "stata") {
    return `* ========================================================
* Script généré par ${APP_NAME} — ${stamp}
* ========================================================
version 17
clear all
set more off
import delimited "data_raw.csv", bindquote(strict) varnames(1)
`;
  }
  if (lang === "python") {
    return `# ========================================================
# Script généré par ${APP_NAME} — ${stamp}
# ========================================================
import pandas as pd
import numpy as np

df = pd.read_csv("data_raw.csv")
`;
  }
  return `* ========================================================
* Script généré par ${APP_NAME} — ${stamp}
* ========================================================
GET DATA /TYPE=TXT
  /FILE="data_raw.csv"
  /DELIMITERS=","
  /ARRANGEMENT=DELIMITED
  /FIRSTCASE=2
  /VARIABLES=.
`;
}

function footer(lang: CodeLang) {
  if (lang === "r") {
    return `
write_csv(clean_data, "data_cleaned.csv")
write_rds(clean_data, "data_cleaned.rds")`;
  }
  if (lang === "stata") return `\nsave "data_cleaned.dta", replace`;
  if (lang === "python") {
    return `\ndf.to_csv("data_cleaned.csv", index=False)
print("Lignes restantes:", len(df))`;
  }
  return `\nSAVE OUTFILE="data_cleaned.sav".\nEXECUTE.`;
}

function listLiteral(values: Array<string | number>, lang: CodeLang) {
  const nums = values.filter((value) => typeof value === "number");
  const texts = values.filter((value) => typeof value !== "number");
  if (lang === "r") {
    const n = nums.length ? `c(${nums.join(", ")})` : "";
    const t = texts.length ? `c(${texts.map((v) => `"${v}"`).join(", ")})` : "";
    return [n, t].filter(Boolean).join(", ");
  }
  if (lang === "python") return `[${values.map((v) => (typeof v === "number" ? v : `'${v}'`)).join(", ")}]`;
  if (lang === "stata") return nums.length ? nums.join(", ") : texts.map((v) => `"` + v + `"`).join(", ");
  return nums.length ? nums.join(", ") : texts.map((v) => `"${v}"`).join(", ");
}

/** Borne finie, ou `null` si non bornée (null, vide, ±Infinity : JSON écrit ±Infinity en null). */
function finiteBound(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Condition « hors bornes » dans la syntaxe cible ; `null` si aucune borne n'est finie. */
function outsideBounds(expr: string, min: unknown, max: unknown, lang: CodeLang): string | null {
  const parts: string[] = [];
  const low = finiteBound(min);
  const high = finiteBound(max);
  if (low !== null) parts.push(`(${expr} < ${low})`);
  if (high !== null) parts.push(`(${expr} > ${high})`);
  if (!parts.length) return null;
  return parts.join(lang === "spss" ? " OR " : " | ");
}

/** Étape neutre (règle sans borne finie : aucune ligne concernée). Reste une étape de pipe en R. */
function noBoundStep(lang: CodeLang) {
  if (lang === "r") return "  identity()";
  if (lang === "python") return "# Aucune borne finie : règle sans effet.";
  return "* Aucune borne finie : règle sans effet.";
}

function translateRule(rule: CleaningRule, lang: CodeLang) {
  const v = rule.targetVar;
  const values = (rule.params.values as Array<string | number> | undefined) ?? [];
  if (rule.kind === "required") {
    if (rule.action === "drop") {
      if (lang === "r") return `  filter(!is.na(${v}) & ${v} != "")`;
      if (lang === "stata") return `drop if missing(${v})`;
      if (lang === "python") return `df = df[df['${v}'].notna() & (df['${v}'].astype(str).str.strip() != "")]`;
      return `SELECT IF (NOT MISSING(${v})).`;
    }
    if (lang === "r") return `  mutate(${v}_missing = ifelse(is.na(${v}) | ${v} == "", 1, 0))`;
    if (lang === "stata") return `gen ${v}_missing = missing(${v})`;
    if (lang === "python") return `df['${v}_missing'] = df['${v}'].isna() | (df['${v}'].astype(str).str.strip() == "")`;
    return `COMPUTE ${v}_missing = (MISSING(${v})).`;
  }
  if (rule.kind === "sentinel") {
    if (lang === "r") return `  mutate(${v} = ifelse(${v} %in% c(${listLiteral(values, "r")}), NA, ${v}))`;
    if (lang === "stata") return `replace ${v} = . if inlist(${v}, ${listLiteral(values, "stata")})`;
    if (lang === "python") return `df['${v}'] = df['${v}'].replace(${listLiteral(values, "python")}, np.nan)`;
    return `RECODE ${v} (${listLiteral(values, "spss")} = SYSMIS).`;
  }
  if (rule.kind === "range") {
    const column = lang === "python" ? `df['${v}']` : v;
    const outside = outsideBounds(column, rule.params.min, rule.params.max, lang);
    if (outside === null) return noBoundStep(lang);
    if (rule.action === "drop") {
      if (lang === "r") return `  filter(is.na(${v}) | !(${outside}))`;
      if (lang === "stata") return `drop if !missing(${v}) & (${outside})`;
      if (lang === "python") return `df = df[df['${v}'].isna() | ~(${outside})]`;
      return `SELECT IF (MISSING(${v}) OR NOT (${outside})).`;
    }
    if (lang === "r") return `  mutate(${v}_outlier = ifelse(!is.na(${v}) & (${outside}), 1, 0))`;
    if (lang === "stata") return `gen ${v}_outlier = (!missing(${v}) & (${outside}))`;
    if (lang === "python") return `df['${v}_outlier'] = np.where(df['${v}'].notna() & (${outside}), 1, 0)`;
    return `COMPUTE ${v}_outlier = (${outside}).`;
  }
  if (rule.kind === "consent" || rule.kind === "equals") {
    const equals = rule.params.equals;
    if (rule.action === "drop") {
      if (lang === "r") return `  filter(${v} != ${equals})`;
      if (lang === "stata") return `drop if ${v} == ${equals}`;
      if (lang === "python") return `df = df[df['${v}'] != ${equals}]`;
      return `SELECT IF (${v} <> ${equals}).`;
    }
    if (lang === "r") return `  mutate(${v}_flag = ifelse(${v} == ${equals}, 1, 0))`;
    if (lang === "stata") return `gen ${v}_flag = (${v} == ${equals})`;
    if (lang === "python") return `df['${v}_flag'] = np.where(df['${v}'] == ${equals}, 1, 0)`;
    return `COMPUTE ${v}_flag = (${v} = ${equals}).`;
  }
  if (rule.kind === "outlier_iqr") {
    if (lang === "r") {
      return `  mutate(
    ${v}_iqr_flag = {
      q <- quantile(${v}, probs = c(0.25, 0.75), na.rm = TRUE)
      ifelse(${v} < q[1] - 1.5 * IQR(${v}, na.rm = TRUE) | ${v} > q[2] + 1.5 * IQR(${v}, na.rm = TRUE), 1, 0)
    }
  )`;
    }
    if (lang === "stata") return `egen ${v}_q1 = pctile(${v}), p(25)\negen ${v}_q3 = pctile(${v}), p(75)\ngen ${v}_iqr_flag = (${v} < ${v}_q1 - 1.5*(${v}_q3-${v}_q1) | ${v} > ${v}_q3 + 1.5*(${v}_q3-${v}_q1)) if !missing(${v})`;
    if (lang === "python") {
      return `q1, q3 = df['${v}'].quantile(0.25), df['${v}'].quantile(0.75)
iqr = q3 - q1
df['${v}_iqr_flag'] = ((df['${v}'] < q1 - 1.5 * iqr) | (df['${v}'] > q3 + 1.5 * iqr)).astype(int)`;
    }
    return `COMPUTE ${v}_iqr_flag = (${v} < 0). /* Remplacer par IQR calculé */`;
  }
  if (rule.kind === "outlier_z") {
    if (lang === "r") return `  mutate(${v}_z = scale(${v})[,1], ${v}_z_flag = ifelse(abs(${v}_z) > 3, 1, 0))`;
    if (lang === "stata") return `egen ${v}_z = std(${v})\ngen ${v}_z_flag = abs(${v}_z) > 3 if !missing(${v}_z)`;
    if (lang === "python") return `df['${v}_z_flag'] = ((df['${v}'] - df['${v}'].mean()) / df['${v}'].std()).abs().gt(3).astype(int)`;
    return `COMPUTE ${v}_z_flag = 0.`;
  }
  if (rule.kind === "duplicate") {
    const cols = (rule.params.columns as string[] | undefined) ?? [v];
    if (lang === "r") return `  distinct(${cols.join(", ")}, .keep_all = TRUE)`;
    if (lang === "stata") return `duplicates drop ${cols.join(" ")}, force`;
    if (lang === "python") return `df = df.drop_duplicates(subset=${JSON.stringify(cols)})`;
    return `SORT CASES BY ${cols.join(" ")}.\nMATCH FILES FILE=* /BY ${cols.join(" ")} /FIRST=first_rec.\nSELECT IF first_rec.`;
  }
  if (rule.kind === "repeat_diff") {
    const other = rule.params.variable2;
    const threshold = rule.params.threshold;
    if (lang === "r") {
      return `  mutate(${v}_repeat_flag = ifelse(!is.na(${v}) & !is.na(${other}) & abs(${v} - ${other}) > ${threshold}, 1, 0))`;
    }
    if (lang === "stata") {
      return `gen ${v}_repeat_flag = (abs(${v} - ${other}) > ${threshold}) if !missing(${v}) & !missing(${other})`;
    }
    if (lang === "python") {
      return `df['${v}_repeat_flag'] = ((df['${v}'] - df['${other}']).abs() > ${threshold}).astype(int)`;
    }
    return `COMPUTE ${v}_repeat_flag = (ABS(${v} - ${other}) > ${threshold}).`;
  }
  if (rule.kind === "panel_delta") {
    const idVar = rule.params.idVar;
    const orderVar = rule.params.orderVar;
    const scale = rule.params.scale ?? 1;
    const mode = rule.params.mode;
    const outside = outsideBounds(
      lang === "python" ? `df['${v}_d']` : `${v}_d`,
      rule.params.minDelta,
      rule.params.maxDelta,
      lang,
    );
    if (outside === null) return noBoundStep(lang);
    if (lang === "stata") {
      const expr =
        mode === "percent"
          ? `((${v} - ${v}[_n-1]) / ${v}[_n-1]) * 100`
          : `(${v} - ${v}[_n-1]) * ${scale}`;
      return `sort ${idVar} ${orderVar}\nbysort ${idVar}: gen ${v}_d = ${expr} if _n > 1\ngen ${v}_panel_flag = (${outside}) if !missing(${v}_d)`;
    }
    if (lang === "r") {
      const expr =
        mode === "percent"
          ? `((${v} - dplyr::lag(${v})) / dplyr::lag(${v})) * 100`
          : `(${v} - dplyr::lag(${v})) * ${scale}`;
      return `  group_by(${idVar}) %>% arrange(${orderVar}, .by_group = TRUE) %>%
  mutate(${v}_d = ${expr},
         ${v}_panel_flag = ifelse(!is.na(${v}_d) & (${outside}), 1, 0)) %>%
  ungroup()`;
    }
    if (lang === "python") {
      const expr =
        mode === "percent"
          ? `(df.groupby('${idVar}')['${v}'].diff() / df.groupby('${idVar}')['${v}'].shift()) * 100`
          : `df.groupby('${idVar}')['${v}'].diff() * ${scale}`;
      return `df = df.sort_values(['${idVar}', '${orderVar}'])
df['${v}_d'] = ${expr}
df['${v}_panel_flag'] = (${outside}).astype(int)`;
    }
    return `* Contrôle longitudinal ${v} (trier par ${idVar} ${orderVar} puis lag).`;
  }
  if (rule.kind === "logic_if") {
    const thenVar = String(rule.params.thenVar ?? "");
    const ifOp = String(rule.params.ifOp ?? "eq") as LogicOp;
    const thenOp = String(rule.params.thenOp ?? "missing") as LogicOp;
    const left = logicExpr(v, ifOp, scalarParam(rule.params.ifValue), lang);
    const right = logicExpr(thenVar, thenOp, scalarParam(rule.params.thenValue), lang);
    if (lang === "stata") return `gen ${v}_logic_flag = (${left}) & (${right})`;
    if (lang === "r") return `  mutate(${v}_logic_flag = ifelse(${left} & ${right}, 1, 0))`;
    if (lang === "python") return `df['${v}_logic_flag'] = ((${left}) & (${right})).astype(int)`;
    return `COMPUTE ${v}_logic_flag = (${left} AND ${right}).`;
  }
  if (rule.kind === "who_flag") {
    const index = String(rule.params.index ?? "whz") as keyof typeof WHO_LIMITS;
    const limits = WHO_LIMITS[index] ?? WHO_LIMITS.whz;
    if (lang === "stata") return `gen ${v}_who_flag = (${v} < ${limits.min} | ${v} > ${limits.max}) if !missing(${v})`;
    if (lang === "r") {
      return `  mutate(${v}_who_flag = ifelse(!is.na(${v}) & (${v} < ${limits.min} | ${v} > ${limits.max}), 1, 0))`;
    }
    if (lang === "python") {
      return `df['${v}_who_flag'] = ((df['${v}'] < ${limits.min}) | (df['${v}'] > ${limits.max})).astype(int)`;
    }
    return `COMPUTE ${v}_who_flag = (${v} < ${limits.min} OR ${v} > ${limits.max}).`;
  }
  if (rule.kind === "cross_compare") {
    const other = rule.params.variable2;
    const op = String(rule.params.op ?? "gt");
    const symbol = op === "gte" ? ">=" : op === "lte" ? "<=" : op === "neq" ? "!=" : op === "eq" ? "==" : op === "lt" ? "<" : ">";
    if (lang === "stata") return `gen ${v}_cmp_flag = !(${v} ${symbol} ${other}) if !missing(${v}) & !missing(${other})`;
    if (lang === "r") return `  mutate(${v}_cmp_flag = ifelse(!is.na(${v}) & !is.na(${other}) & !(${v} ${symbol} ${other}), 1, 0))`;
    if (lang === "python") return `df['${v}_cmp_flag'] = (~(df['${v}'] ${symbol} df['${other}'])).astype(int)`;
    return `COMPUTE ${v}_cmp_flag = NOT (${v} ${symbol} ${other}).`;
  }
  if (rule.kind === "diff_range") {
    const other = rule.params.variable2;
    const diff = lang === "python" ? `(df['${v}'] - df['${other}'])` : `(${v} - ${other})`;
    const outside = outsideBounds(diff, rule.params.min, rule.params.max, lang);
    if (outside === null) return noBoundStep(lang);
    if (lang === "stata") return `gen ${v}_diff_flag = (${outside}) if !missing(${v}) & !missing(${other})`;
    if (lang === "r") return `  mutate(${v}_diff_flag = ifelse(!is.na(${v}) & !is.na(${other}) & (${outside}), 1, 0))`;
    if (lang === "python") return `df['${v}_diff_flag'] = (${outside}).astype(int)`;
    return `COMPUTE ${v}_diff_flag = (${outside}).`;
  }
  if (rule.kind === "date_order") {
    const other = rule.params.variable2;
    if (lang === "stata") return `gen ${v}_date_flag = (${v} < ${other}) if !missing(${v}) & !missing(${other})`;
    if (lang === "r") return `  mutate(${v}_date_flag = ifelse(!is.na(${v}) & !is.na(${other}) & ${v} < ${other}, 1, 0))`;
    if (lang === "python") return `df['${v}_date_flag'] = (pd.to_datetime(df['${v}']) < pd.to_datetime(df['${other}'])).astype(int)`;
    return `COMPUTE ${v}_date_flag = (${v} < ${other}).`;
  }
  if (rule.kind === "date_window") {
    const other = rule.params.variable2;
    if (lang === "stata") return `gen ${v}_win_flag = !inrange((${v} - ${other}), ${rule.params.minDays ?? 0}, ${rule.params.maxDays ?? 365})`;
    if (lang === "r") return `  mutate(${v}_win_flag = ifelse(!is.na(${v}) & !is.na(${other}) & (as.numeric(${v} - ${other}) < ${rule.params.minDays ?? 0} | as.numeric(${v} - ${other}) > ${rule.params.maxDays ?? 365}), 1, 0))`;
    if (lang === "python") return `df['${v}_win_flag'] = 0  # fenêtre ${other} + [${rule.params.minDays}, ${rule.params.maxDays}] j`;
    return `* Fenêtre de visite ${v} vs ${other}.`;
  }
  if (rule.kind === "skip_logic") {
    const ifVar = rule.params.ifVar;
    if (lang === "stata") return `gen ${v}_skip_flag = (${ifVar} == ${literal(scalarParam(rule.params.ifValue), "stata")}) & !missing(${v})`;
    if (lang === "r") return `  mutate(${v}_skip_flag = ifelse(${ifVar} == ${literal(scalarParam(rule.params.ifValue), "r")} & !is.na(${v}), 1, 0))`;
    if (lang === "python") return `df['${v}_skip_flag'] = ((df['${ifVar}'] == ${literal(scalarParam(rule.params.ifValue), "python")}) & df['${v}'].notna()).astype(int)`;
    return `COMPUTE ${v}_skip_flag = (${ifVar} = ${literal(scalarParam(rule.params.ifValue), "spss")}).`;
  }
  if (rule.kind === "digit_heaping") {
    if (lang === "stata") return `gen ${v}_heap_flag = inlist(mod(abs(int(${v})), 10), 0, 5) if !missing(${v})`;
    if (lang === "r") return `  mutate(${v}_heap_flag = ifelse(!is.na(${v}) & abs(trunc(${v})) %% 10 %in% c(0, 5), 1, 0))`;
    if (lang === "python") return `df['${v}_heap_flag'] = (df['${v}'].abs().fillna(0).astype(int) % 10).isin([0, 5]).astype(int)`;
    return `COMPUTE ${v}_heap_flag = 0.`;
  }
  if (rule.kind === "below_lod") {
    if (lang === "stata") return `replace ${v} = . if ${v} < ${rule.params.threshold ?? 0}`;
    if (lang === "r") return `  mutate(${v} = ifelse(${v} < ${rule.params.threshold ?? 0}, NA, ${v}))`;
    if (lang === "python") return `df.loc[df['${v}'] < ${rule.params.threshold ?? 0}, '${v}'] = np.nan`;
    return `RECODE ${v} (LOWEST THRU ${rule.params.threshold ?? 0} = SYSMIS).`;
  }
  return lang === "r" ? `  identity()` : "* règle personnalisée";
}

function literal(value: string | number | boolean | undefined, lang: CodeLang) {
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return lang === "python" ? (value ? "True" : "False") : value ? "1" : "0";
  const text = String(value ?? "");
  if (lang === "python") return `'${text}'`;
  if (lang === "r") return `"${text}"`;
  return `"${text}"`;
}

function logicExpr(
  variable: string,
  op: LogicOp,
  value: string | number | boolean | undefined,
  lang: CodeLang,
) {
  if (lang === "stata") {
    if (op === "missing") return `missing(${variable})`;
    if (op === "not_missing") return `!missing(${variable})`;
    if (op === "eq") return `${variable} == ${literal(value, lang)}`;
    if (op === "neq") return `${variable} != ${literal(value, lang)}`;
    if (op === "lt") return `${variable} < ${literal(value, lang)}`;
    if (op === "gt") return `${variable} > ${literal(value, lang)}`;
    if (op === "lte") return `${variable} <= ${literal(value, lang)}`;
    return `${variable} >= ${literal(value, lang)}`;
  }
  if (lang === "r") {
    if (op === "missing") return `is.na(${variable})`;
    if (op === "not_missing") return `!is.na(${variable})`;
    if (op === "eq") return `${variable} == ${literal(value, lang)}`;
    if (op === "neq") return `${variable} != ${literal(value, lang)}`;
    if (op === "lt") return `${variable} < ${literal(value, lang)}`;
    if (op === "gt") return `${variable} > ${literal(value, lang)}`;
    if (op === "lte") return `${variable} <= ${literal(value, lang)}`;
    return `${variable} >= ${literal(value, lang)}`;
  }
  if (lang === "python") {
    if (op === "missing") return `df['${variable}'].isna()`;
    if (op === "not_missing") return `df['${variable}'].notna()`;
    if (op === "eq") return `df['${variable}'] == ${literal(value, lang)}`;
    if (op === "neq") return `df['${variable}'] != ${literal(value, lang)}`;
    if (op === "lt") return `df['${variable}'] < ${literal(value, lang)}`;
    if (op === "gt") return `df['${variable}'] > ${literal(value, lang)}`;
    if (op === "lte") return `df['${variable}'] <= ${literal(value, lang)}`;
    return `df['${variable}'] >= ${literal(value, lang)}`;
  }
  if (op === "missing") return `MISSING(${variable})`;
  if (op === "not_missing") return `NOT MISSING(${variable})`;
  if (op === "eq") return `${variable} = ${literal(value, lang)}`;
  if (op === "neq") return `${variable} <> ${literal(value, lang)}`;
  if (op === "lt") return `${variable} < ${literal(value, lang)}`;
  if (op === "gt") return `${variable} > ${literal(value, lang)}`;
  if (op === "lte") return `${variable} <= ${literal(value, lang)}`;
  return `${variable} >= ${literal(value, lang)}`;
}

function translatePatch(patch: CellPatch, lang: CodeLang) {
  const match = literal(patch.matchValue, lang);
  const next = literal(patch.setValue, lang);
  if (lang === "stata") return `replace ${patch.setVar} = ${next} if ${patch.matchVar} == ${match}`;
  if (lang === "r") {
    return `  mutate(${patch.setVar} = ifelse(${patch.matchVar} == ${match}, ${next}, ${patch.setVar}))`;
  }
  if (lang === "python") {
    return `df.loc[df['${patch.matchVar}'] == ${match}, '${patch.setVar}'] = ${next}`;
  }
  return `IF (${patch.matchVar} = ${match}) ${patch.setVar} = ${next}.`;
}

function translateDerived(item: DerivedVariable, lang: CodeLang) {
  if (item.kind === "who_zscore") {
    const sex = item.sexVar ?? "sex";
    const age = item.ageVar ?? item.sourceVar;
    if (lang === "r") {
      return `  # HAZ/WAZ/WHZ/BMIZ/ACAZ : tables LMS OMS 2006 (igrowup). Équivalent R : anthro::zscores()
  identity()`;
    }
    if (lang === "stata") {
      return `* z-scores OMS 2006 (sex=${sex}, age=${age}). zanthro / igrowup si vous recalculez hors ${APP_NAME}.`;
    }
    if (lang === "python") {
      return `# z-scores OMS calculés dans ${APP_NAME} (sex=${sex}, age=${age}, unit=${item.ageUnit ?? "months"})`;
    }
    return `* z-scores OMS 2006 calculés dans ${APP_NAME}.`;
  }
  const v = item.name;
  const s = item.sourceVar;
  const idVar = item.idVar ?? "id";
  const orderVar = item.orderVar ?? "visit";
  const scale = item.scale ?? 1;
  const cuts = item.cuts ?? [];
  if (item.kind === "date_diff") {
    const other = item.sourceVar2 ?? "date_end";
    const divisor = item.unit === "days" ? 1 : item.unit === "months" ? 30.4375 : 365.25;
    if (lang === "stata") return `gen ${v} = (${other} - ${s}) / ${divisor}`;
    if (lang === "r") return `  mutate(${v} = as.numeric(${other} - ${s}, units = "days") / ${divisor})`;
    if (lang === "python") return `df['${v}'] = (pd.to_datetime(df['${other}']) - pd.to_datetime(df['${s}'])).dt.days / ${divisor}`;
    return `COMPUTE ${v} = (${other} - ${s}) / ${divisor}.`;
  }
  if (item.kind === "cut_bin") {
    const breaks = cuts.join(", ");
    if (lang === "stata") return `egen ${v} = cut(${s}), at(${breaks}) icodes`;
    if (lang === "r") return `  mutate(${v} = cut(${s}, breaks = c(-Inf, ${breaks}, Inf), labels = FALSE))`;
    if (lang === "python") return `df['${v}'] = pd.cut(df['${s}'], bins=[-np.inf, ${breaks}, np.inf], labels=False) + 1`;
    return `RECODE ${s} (LOWEST THRU ${cuts[0] ?? 0} = 1) INTO ${v}.`;
  }
  if (item.kind === "gain_kgd") {
    const dateVar = item.sourceVar2 || orderVar;
    const fallback = item.scale && item.scale > 0 ? item.scale : 7;
    if (lang === "stata") {
      return `sort ${idVar} ${orderVar}
bysort ${idVar}: gen ${v}_days = (${dateVar} - ${dateVar}[_n-1])
replace ${v}_days = ${fallback} if missing(${v}_days) | ${v}_days <= 0
bysort ${idVar}: gen ${v} = ((${s} - ${s}[_n-1]) * 1000 / ${s}[_n-1] / ${v}_days) if _n > 1`;
    }
    if (lang === "r") {
      return `  group_by(${idVar}) %>% arrange(${orderVar}, .by_group = TRUE) %>%
  mutate(
    .days = as.numeric(${dateVar} - dplyr::lag(${dateVar}), units = "days"),
    .days = ifelse(is.na(.days) | .days <= 0, ${fallback}, .days),
    ${v} = ((${s} - dplyr::lag(${s})) * 1000) / dplyr::lag(${s}) / .days
  ) %>%
  select(-.days) %>%
  ungroup()`;
    }
    if (lang === "python") {
      return `df = df.sort_values(['${idVar}', '${orderVar}'])
_prev = df.groupby('${idVar}')['${s}'].shift()
_days = pd.to_datetime(df['${dateVar}'], errors='coerce').groupby(df['${idVar}']).diff().dt.days
_days = _days.where((_days.notna()) & (_days > 0), ${fallback})
df['${v}'] = (df['${s}'] - _prev) * 1000 / _prev / _days`;
    }
    return `* ${v} = (${s} - lag) * 1000 / lag / jours.`;
  }
  if (item.kind === "lag_delta") {
    if (lang === "stata") {
      return `sort ${idVar} ${orderVar}\nbysort ${idVar}: gen ${v} = (${s} - ${s}[_n-1]) * ${scale} if _n > 1`;
    }
    if (lang === "r") {
      return `  group_by(${idVar}) %>% arrange(${orderVar}, .by_group = TRUE) %>%
  mutate(${v} = (${s} - dplyr::lag(${s})) * ${scale}) %>%
  ungroup()`;
    }
    if (lang === "python") {
      return `df = df.sort_values(['${idVar}', '${orderVar}'])\ndf['${v}'] = df.groupby('${idVar}')['${s}'].diff() * ${scale}`;
    }
    return `* ${v} = écart ${s} vs visite précédente.`;
  }
  if (item.kind === "lag_pct") {
    if (lang === "stata") {
      return `sort ${idVar} ${orderVar}\nbysort ${idVar}: gen ${v} = ((${s} - ${s}[_n-1]) / ${s}[_n-1]) * 100 if _n > 1`;
    }
    if (lang === "r") {
      return `  group_by(${idVar}) %>% arrange(${orderVar}, .by_group = TRUE) %>%
  mutate(${v} = ((${s} - dplyr::lag(${s})) / dplyr::lag(${s})) * 100) %>%
  ungroup()`;
    }
    if (lang === "python") {
      return `df = df.sort_values(['${idVar}', '${orderVar}'])
df['${v}'] = (df.groupby('${idVar}')['${s}'].diff() / df.groupby('${idVar}')['${s}'].shift()) * 100`;
    }
    return `* ${v} = variation % de ${s}.`;
  }
  if (item.kind === "first_by_id") {
    if (lang === "stata") return `sort ${idVar} ${orderVar}\nbysort ${idVar}: gen ${v} = ${s}[1]`;
    if (lang === "r") {
      return `  group_by(${idVar}) %>% arrange(${orderVar}, .by_group = TRUE) %>%
  mutate(${v} = dplyr::first(${s})) %>%
  ungroup()`;
    }
    if (lang === "python") {
      return `df = df.sort_values(['${idVar}', '${orderVar}'])\ndf['${v}'] = df.groupby('${idVar}')['${s}'].transform('first')`;
    }
    return `* ${v} = première valeur de ${s} par ${idVar}.`;
  }
  if (lang === "stata") return `sort ${idVar} ${orderVar}\nbysort ${idVar}: gen ${v} = ${s}[_N]`;
  if (lang === "r") {
    return `  group_by(${idVar}) %>% arrange(${orderVar}, .by_group = TRUE) %>%
  mutate(${v} = dplyr::last(${s})) %>%
  ungroup()`;
  }
  if (lang === "python") {
    return `df = df.sort_values(['${idVar}', '${orderVar}'])\ndf['${v}'] = df.groupby('${idVar}')['${s}'].transform('last')`;
  }
  return `* ${v} = dernière valeur de ${s} par ${idVar}.`;
}

export function generateScript(
  rules: CleaningRule[],
  codebook: CodebookVariable[],
  lang: CodeLang,
  derived: DerivedVariable[] = [],
  patches: CellPatch[] = [],
) {
  const active = rules.filter((rule) => rule.active);
  const labels =
    lang === "r"
      ? codebook
          .map((variable) => `  ${variable.name} = "${variable.label.replace(/"/g, "'")}"`)
          .join(",\n")
      : "";
  // Un commentaire SPSS se termine par un point (sinon il absorbe la commande suivante).
  const comment = (text: string) =>
    lang === "r" || lang === "python" ? `# ${text}` : lang === "spss" ? `* ${text}.` : `* ${text}`;
  const whoFirst = derived.filter((item) => item.kind === "who_zscore");
  const otherDerived = derived.filter((item) => item.kind !== "who_zscore");
  const body = [
    ...patches.map(
      (patch) =>
        `${comment(`Patch ${patch.matchVar}=${patch.matchValue} → ${patch.setVar}${patch.note ? ` (${patch.note})` : ""}`)}\n${translatePatch(patch, lang)}`,
    ),
    ...whoFirst.map((item) => `${comment(item.label || item.name)}\n${translateDerived(item, lang)}`),
    ...active.map((rule) => `${comment(rule.name)}\n${translateRule(rule, lang)}`),
    ...otherDerived.map((item) => `${comment(item.label || item.name)}\n${translateDerived(item, lang)}`),
  ].join(
    // R : chaque bloc est une étape de la chaîne `raw_data %>% …` ; sans `%>%` entre deux
    // étapes, le script ne s'exécute pas dès qu'il y a plus d'une règle.
    lang === "r" ? " %>%\n\n" : "\n\n",
  );

  if (lang === "r") {
    return `${header(lang)} %>%
${body || "  identity()"} %>%
  labelled::set_variable_labels(
${labels}
  )
${footer(lang)}`;
  }
  return `${header(lang)}\n${body}\n${footer(lang)}`;
}

export function generateCodebookMarkdown(codebook: CodebookVariable[]) {
  const rows = codebook
    .map(
      (variable) =>
        `| \`${variable.name}\` | ${variable.label} | ${variable.type} | ${variable.role} | ${
          variable.missingValues.length ? variable.missingValues.join(", ") : "—"
        } | ${variable.min ?? "—"} | ${variable.max ?? "—"} |`,
    )
    .join("\n");
  return `# Dictionnaire de données

| Variable | Libellé | Type | Rôle | Sentinelles | Min | Max |
| --- | --- | --- | --- | --- | --- | --- |
${rows}
`;
}
