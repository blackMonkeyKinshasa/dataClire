import { nutritionPresets, numericCell, pick, WHO_LIMITS, WHO_Z_COLUMNS } from "@/lib/engine/panel";
import { uid } from "@/lib/utils";
import type {
  CleaningRule,
  CodebookVariable,
  CompareOp,
  DataRow,
  DerivedVariable,
  RuleEngineId,
} from "@/types";

export interface RuleEngineMeta {
  id: RuleEngineId;
  name: string;
  domain: string;
  description: string;
  keywords: string;
  needsPanel: boolean;
}

export const RULE_ENGINES: RuleEngineMeta[] = [
  {
    id: "who_zscore",
    name: "Z-scores OMS 2006 (LMS)",
    domain: "Nutrition",
    description:
      "Calcule HAZ, WAZ, WHZ, BMIZ et ACAZ avec les tables jour par jour de l'igrowup OMS, puis applique les flags |z| hors plage.",
    keywords: "zscore06 lms oms who igrowup anthro haz waz whz bmiz acaz croissance",
    needsPanel: false,
  },
  {
    id: "nutrition",
    name: "Nutrition / croissance OMS",
    domain: "Nutrition",
    description:
      "Double mesure, variations de poids / PB / taille, gain g/kg/jour, flags z-scores déjà calculés, valeurs à l'admission et à la sortie.",
    keywords: "eframas oms who haz waz whz muac pb poids taille anthropometrie croissance gkg wgain",
    needsPanel: true,
  },
  {
    id: "program_outcomes",
    name: "Issues de programme (CMAM / SAM)",
    domain: "Nutrition",
    description:
      "Plages MUAC, catégories SAM/MAM, cohérence issue (guérison, décès, abandon, transfert) et durée de séjour.",
    keywords: "cmam sam mam issue outcome guerison deces abandon transfert oedeme muac",
    needsPanel: false,
  },
  {
    id: "rutf",
    name: "Rations ATPE / RUTF",
    domain: "Nutrition",
    description: "Sachets donnés vs consommés, skip logic si pas d'ATPE, plage de ration.",
    keywords: "rutf atpe sachet plumpynut ration leftover consomme nutrition",
    needsPanel: false,
  },
  {
    id: "adverse_events",
    name: "Événements indésirables",
    domain: "Clinique",
    description: "Skip logic EI / description / date / gravité, et date d'EI après l'inclusion.",
    keywords: "ae ei eigi adverse event evenement indesirable sae gravite",
    needsPanel: false,
  },
  {
    id: "id_corrections",
    name: "Corrections ID / recodages ciblés",
    domain: "Qualité",
    description:
      "Patches ligne par ligne (si uuid / ID = x alors remplacer la variable y). Importez un CSV, rien n'est inventé.",
    keywords: "eframas replace patch id uuid recode correction mapping lookup",
    needsPanel: false,
  },
  {
    id: "vitals",
    name: "Constantes vitales",
    domain: "Clinique",
    description: "Plages de plausibilité pour pouls, tensions, température, SpO₂, fréquence respiratoire, IMC.",
    keywords: "vital fc hr pouls temperature spo2 saturation respiration bmi imc clinique",
    needsPanel: false,
  },
  {
    id: "blood_pressure",
    name: "Tension artérielle PAS / PAD",
    domain: "Clinique",
    description: "PAS > PAD et pression pulsée entre 20 et 80 mmHg.",
    keywords: "tension pas pad sbp dbp systolic diastolic pulse pressure hypertension",
    needsPanel: false,
  },
  {
    id: "clinical_dates",
    name: "Dates cliniques",
    domain: "Clinique",
    description: "Naissance ≤ visite / admission ≤ sortie / début ≤ fin, et âge calculé si les dates existent.",
    keywords: "date naissance deces admission sortie visite chronological order dob",
    needsPanel: false,
  },
  {
    id: "skip_logic",
    name: "Skip logic d'enquête",
    domain: "Enquête",
    description:
      "Si la question filtre vaut Non, la question de détail doit rester vide (grossesse, tabac, motif d'absence, « autre, précisez »).",
    keywords: "skip logique filtre enceinte tabac motif absence other specify questionnaire kobo",
    needsPanel: false,
  },
  {
    id: "survey_likert",
    name: "Échelles Likert / scores",
    domain: "Enquête",
    description: "Les scores d'attitude ou de satisfaction doivent rester dans 1–5 (ou 1–7 si le nom l'indique).",
    keywords: "likert score satisfaction echelle 1-5 questionnaire",
    needsPanel: false,
  },
  {
    id: "digit_heaping",
    name: "Préférence de chiffres (0 et 5)",
    domain: "Qualité",
    description: "Signale les mesures dont le dernier chiffre est 0 ou 5 (heaping fréquent en anthropométrie).",
    keywords: "benford digit heaping preference 0 5 poids age arrondi",
    needsPanel: false,
  },
  {
    id: "lab_lod",
    name: "Limite de détection labo",
    domain: "Laboratoire",
    description: "Repère les valeurs « < seuil » ou inférieures à la limite de détection.",
    keywords: "lab lod loq detection creatinine hemoglobine glucose < seuil",
    needsPanel: false,
  },
];

export function searchEngines(query: string) {
  const needle = normalizeSearch(query);
  if (!needle) return RULE_ENGINES;
  return RULE_ENGINES.filter((engine) =>
    normalizeSearch(`${engine.name} ${engine.domain} ${engine.description} ${engine.keywords} ${engine.id}`).includes(
      needle,
    ),
  );
}

export function engineById(id: RuleEngineId) {
  return RULE_ENGINES.find((engine) => engine.id === id);
}

export function buildEngine(
  id: RuleEngineId,
  codebook: CodebookVariable[],
  ctx: { idVar: string; orderVar: string },
  rows: DataRow[] = [],
): { rules: CleaningRule[]; derived: DerivedVariable[]; allowEmpty?: boolean } {
  if (id === "who_zscore") return whoZscoreEngine(codebook, rows);
  if (id === "nutrition") return nutritionPresets(codebook, ctx.idVar, ctx.orderVar);
  if (id === "program_outcomes") return programOutcomeEngine(codebook);
  if (id === "rutf") return rutfEngine(codebook);
  if (id === "adverse_events") return adverseEventEngine(codebook);
  if (id === "id_corrections") return { rules: [], derived: [], allowEmpty: true };
  if (id === "vitals") return { rules: vitalsRules(codebook), derived: [] };
  if (id === "blood_pressure") return { rules: bloodPressureRules(codebook), derived: [] };
  if (id === "clinical_dates") return clinicalDates(codebook);
  if (id === "skip_logic") return { rules: skipLogicRules(codebook), derived: [] };
  if (id === "survey_likert") return { rules: likertRules(codebook), derived: [] };
  if (id === "digit_heaping") return { rules: digitRules(codebook), derived: [] };
  return { rules: labLodRules(codebook, rows), derived: [] };
}

function skipRule(name: string, trigger: string, dependent: string, value: string | number = 0): CleaningRule {
  return {
    id: uid("RULE"),
    name,
    kind: "skip_logic",
    targetVar: dependent,
    action: "flag",
    params: { ifVar: trigger, ifOp: "eq", ifValue: value },
    active: true,
  };
}

function guessAgeUnit(name: string, rows: DataRow[]): "days" | "months" | "years" {
  if (/day|jour|agedays|age_d/i.test(name)) return "days";
  if (/month|mois|agem/i.test(name)) return "months";
  if (/year|annee|age_y|agey/i.test(name)) return "years";
  const values = rows
    .slice(0, 400)
    .map((row) => numericCell(row[name]))
    .filter((value): value is number => value !== null);
  const max = values.length ? Math.max(...values) : 0;
  if (max <= 60) return "months";
  if (max <= 1826) return "days";
  return "years";
}

function whoZscoreEngine(codebook: CodebookVariable[], rows: DataRow[]) {
  const sex = pick(codebook, ["sex", "gender", "sexe", "sexid"]);
  const age = pick(codebook, [
    "age_days",
    "agedays",
    "age_mois",
    "age_months",
    "agemons",
    "en_mois",
    "age_du_participant",
    "age",
  ]);
  const weight = pick(codebook, ["weight", "poids"]);
  const height = pick(codebook, ["height", "taille", "lenhei", "length"]);
  const muac = pick(codebook, ["muac", "pb", "perimetre_brachial"]);
  const oedema = pick(codebook, ["oedema", "oedeme", "edema"]);
  const measure = pick(codebook, ["measure", "typemesure", "height_type"]);
  if (!sex || !age || (!weight && !height && !muac)) return { rules: [] as CleaningRule[], derived: [] as DerivedVariable[] };

  const derived: DerivedVariable[] = [
    {
      id: uid("drv"),
      name: "who_zscore",
      label: "Z-scores OMS 2006 (HAZ, WAZ, WHZ, BMIZ, ACAZ)",
      kind: "who_zscore",
      sourceVar: age,
      sexVar: sex,
      ageVar: age,
      ageUnit: guessAgeUnit(age, rows),
      weightVar: weight,
      heightVar: height,
      muacVar: muac,
      measureVar: measure,
      oedemaVar: oedema,
    },
  ];
  const rules: CleaningRule[] = WHO_Z_COLUMNS.map((column) => {
    const limits = WHO_LIMITS[column.name];
    return {
      id: uid("RULE"),
      name: `Flag OMS ${limits.label} hors [${limits.min} ; ${limits.max}]`,
      kind: "who_flag" as const,
      targetVar: column.name,
      action: "flag" as const,
      params: { index: column.name },
      active: true,
    };
  });
  return { rules, derived };
}

function programOutcomeEngine(codebook: CodebookVariable[]) {
  const muac = pick(codebook, ["muac", "pb", "perimetre_brachial"]);
  const oedema = pick(codebook, ["oedema", "oedeme", "edema"]);
  const outcome = pick(codebook, ["outcome", "issue", "exit_status", "statut_sortie", "discharge_status", "type_sortie"]);
  const deathDate = pick(codebook, ["date_deces", "death_date", "dod", "date_death"]);
  const admit = pick(codebook, ["admit", "admission", "entree", "date_adm"]);
  const discharge = pick(codebook, ["discharge", "sortie", "exit", "date_sortie"]);
  const muacMeta = codebook.find((variable) => variable.name === muac);
  const mm = (muacMeta?.max ?? 200) > 40;
  const rules: CleaningRule[] = [];
  const derived: DerivedVariable[] = [];

  if (muac) {
    rules.push(rangeRule(`MUAC hors plage plausible`, muac, mm ? 80 : 8, mm ? 250 : 25));
    derived.push({
      id: uid("drv"),
      name: "muac_cat",
      label: "Catégorie MUAC (1 SAM, 2 MAM, 3 normal)",
      kind: "cut_bin",
      sourceVar: muac,
      cuts: mm ? [115, 125] : [11.5, 12.5],
    });
  }
  if (oedema) {
    rules.push({
      id: uid("RULE"),
      name: "Œdème renseigné sans valeur 0/1",
      kind: "range",
      targetVar: oedema,
      action: "flag",
      params: { min: 0, max: 1 },
      active: true,
    });
  }
  if (outcome && deathDate) {
    for (const value of ["recovered", "guerison", "cured", "defaulted", "abandon", "transferred", "transfert"]) {
      rules.push({
        id: uid("RULE"),
        name: `Issue « ${value} » mais date de décès renseignée`,
        kind: "logic_if",
        targetVar: outcome,
        action: "flag",
        params: { ifOp: "eq", ifValue: value, thenVar: deathDate, thenOp: "not_missing" },
        active: true,
      });
    }
  }
  if (admit && discharge) {
    rules.push({
      id: uid("RULE"),
      name: "Sortie antérieure à l'admission",
      kind: "date_order",
      targetVar: discharge,
      action: "flag",
      params: { variable2: admit, op: "gte", offsetDays: 0 },
      active: true,
    });
    rules.push({
      id: uid("RULE"),
      name: "Durée de séjour hors [0 ; 180] jours",
      kind: "date_window",
      targetVar: discharge,
      action: "flag",
      params: { variable2: admit, minDays: 0, maxDays: 180 },
      active: true,
    });
  }
  return { rules, derived };
}

function rutfEngine(codebook: CodebookVariable[]) {
  const givenYn = pick(codebook, ["rutf_yn", "atpe_yn", "recu_rutf", "received_rutf"]);
  const sachets = pick(codebook, ["sachet", "rutf_nb", "nb_sachet", "ration", "atpe_nb"]);
  const consumed = pick(codebook, ["consumed", "consomme", "sachet_conso", "rutf_conso"]);
  const leftover = pick(codebook, ["leftover", "reste", "sachet_reste", "rutf_reste"]);
  const rules: CleaningRule[] = [];
  if (givenYn && sachets) rules.push(skipRule("Pas d'ATPE mais nombre de sachets renseigné", givenYn, sachets));
  if (sachets) rules.push(rangeRule("Nombre de sachets ATPE hors [0 ; 150]", sachets, 0, 150));
  if (sachets && consumed) {
    rules.push({
      id: uid("RULE"),
      name: "Sachets consommés supérieurs aux sachets donnés",
      kind: "cross_compare",
      targetVar: sachets,
      action: "flag",
      params: { variable2: consumed, op: "gte" },
      active: true,
    });
  }
  if (sachets && leftover) {
    rules.push({
      id: uid("RULE"),
      name: "Sachets restants supérieurs aux sachets donnés",
      kind: "cross_compare",
      targetVar: sachets,
      action: "flag",
      params: { variable2: leftover, op: "gte" },
      active: true,
    });
  }
  return { rules, derived: [] as DerivedVariable[] };
}

function adverseEventEngine(codebook: CodebookVariable[]) {
  const ae = pick(codebook, ["ae", "ei", "adverse_event", "evt_indesir", "evenement_indesirable"]);
  const desc = pick(codebook, ["ae_desc", "ae_spec", "ei_desc", "ae_detail", "ei_preciz"]);
  const date = pick(codebook, ["ae_date", "ei_date", "date_ei", "date_ae"]);
  const sev = pick(codebook, ["ae_sev", "severity", "gravite", "ae_grade", "ei_gravite"]);
  const sae = pick(codebook, ["sae", "eigi", "serious_ae"]);
  const enroll = pick(codebook, ["enroll", "inclusion", "baseline", "j0", "date_inclusion"]);
  const rules: CleaningRule[] = [];
  if (ae && desc) rules.push(skipRule("Pas d'EI mais description renseignée", ae, desc));
  if (ae && date) rules.push(skipRule("Pas d'EI mais date renseignée", ae, date));
  if (ae && sev) rules.push(skipRule("Pas d'EI mais gravité renseignée", ae, sev));
  if (ae && sae) rules.push(skipRule("Pas d'EI mais EIGI renseigné", ae, sae));
  if (sev) rules.push(rangeRule("Gravité d'EI hors [1 ; 5]", sev, 1, 5));
  if (date && enroll) {
    rules.push({
      id: uid("RULE"),
      name: "Date d'EI antérieure à l'inclusion",
      kind: "date_order",
      targetVar: date,
      action: "flag",
      params: { variable2: enroll, op: "gte", offsetDays: 0 },
      active: true,
    });
  }
  return { rules, derived: [] as DerivedVariable[] };
}

function rangeRule(name: string, target: string, min: number, max: number): CleaningRule {
  return {
    id: uid("RULE"),
    name,
    kind: "range",
    targetVar: target,
    action: "flag",
    params: { min, max },
    active: true,
  };
}

function vitalsRules(codebook: CodebookVariable[]) {
  const specs: Array<{ aliases: string[]; min: number; max: number; label: string }> = [
    { aliases: ["hr", "heart_rate", "pulse", "pouls", "fc"], min: 30, max: 220, label: "Fréquence cardiaque" },
    { aliases: ["sbp", "pas", "sys", "systolic"], min: 70, max: 250, label: "PAS" },
    { aliases: ["dbp", "pad", "dia", "diastolic"], min: 40, max: 150, label: "PAD" },
    { aliases: ["temp", "temperature", "t_c"], min: 34, max: 42, label: "Température (°C)" },
    { aliases: ["spo2", "sat", "saturation"], min: 50, max: 100, label: "SpO₂" },
    { aliases: ["rr", "resp", "frequence_resp", "fr"], min: 5, max: 60, label: "Fréquence respiratoire" },
    { aliases: ["bmi", "imc"], min: 10, max: 80, label: "IMC" },
  ];
  const rules: CleaningRule[] = [];
  for (const spec of specs) {
    const variable = pick(codebook, spec.aliases);
    if (!variable) continue;
    rules.push(rangeRule(`${spec.label} hors [${spec.min} ; ${spec.max}]`, variable, spec.min, spec.max));
  }
  return rules;
}

function bloodPressureRules(codebook: CodebookVariable[]): CleaningRule[] {
  const sbp = pick(codebook, ["sbp", "pas", "sys", "systolic"]);
  const dbp = pick(codebook, ["dbp", "pad", "dia", "diastolic"]);
  if (!sbp || !dbp) return [];
  const rules: CleaningRule[] = [
    {
      id: uid("RULE"),
      name: "PAS doit être supérieure à PAD",
      kind: "cross_compare",
      targetVar: sbp,
      action: "flag",
      params: { variable2: dbp, op: "gt" },
      active: true,
    },
    {
      id: uid("RULE"),
      name: "Pression pulsée hors [20 ; 80] mmHg",
      kind: "diff_range",
      targetVar: sbp,
      action: "flag",
      params: { variable2: dbp, min: 20, max: 80 },
      active: true,
    },
  ];
  return rules;
}

function clinicalDates(codebook: CodebookVariable[]) {
  const dob = pick(codebook, ["dob", "birth", "naissance", "ddn", "date_naiss"]);
  const death = pick(codebook, ["death", "deces", "dod", "date_deces"]);
  const admit = pick(codebook, ["admit", "admission", "entree", "hospit"]);
  const discharge = pick(codebook, ["discharge", "sortie", "exit", "exeat"]);
  const start = pick(codebook, ["start", "debut", "lmp", "ddr", "onset"]);
  const end = pick(codebook, ["end", "fin", "stop"]);
  const visit = pick(codebook, ["visit_date", "date_visite", "survey_date"]);
  const baseline = pick(codebook, ["baseline", "enroll", "randomis", "inclusion", "j0"]);
  const rules: CleaningRule[] = [];
  const derived: DerivedVariable[] = [];

  function order(name: string, later: string, earlier: string) {
    rules.push({
      id: uid("RULE"),
      name,
      kind: "date_order",
      targetVar: later,
      action: "flag",
      params: { variable2: earlier, op: "gte", offsetDays: 0 },
      active: true,
    });
  }

  if (dob && visit) order("Date de visite antérieure à la naissance", visit, dob);
  if (dob && admit) order("Admission antérieure à la naissance", admit, dob);
  if (dob && death) order("Décès antérieur à la naissance", death, dob);
  if (admit && discharge) order("Sortie antérieure à l'admission", discharge, admit);
  if (start && end) order("Date de fin antérieure au début", end, start);
  if (baseline && visit) order("Visite antérieure à l'inclusion", visit, baseline);
  if (dob && (visit || admit || death)) {
    derived.push({
      id: uid("drv"),
      name: "age_from_dates",
      label: "Âge (années) dérivé des dates",
      kind: "date_diff",
      sourceVar: dob,
      sourceVar2: visit ?? admit ?? death,
      unit: "years",
    });
  }
  return { rules, derived };
}

function skipLogicRules(codebook: CodebookVariable[]) {
  const rules: CleaningRule[] = [];

  function skip(name: string, trigger: string, dependent: string, value: string | number = 0) {
    rules.push({
      id: uid("RULE"),
      name,
      kind: "skip_logic",
      targetVar: dependent,
      action: "flag",
      params: { ifVar: trigger, ifOp: "eq", ifValue: value },
      active: true,
    });
  }

  const pregnant = pick(codebook, ["pregnant", "enceinte", "grossesse"]);
  const gest = pick(codebook, ["gest", "sa", "ga_weeks", "semaines_amenorrhea"]);
  if (pregnant && gest) skip("Grossesse = Non mais âge gestationnel renseigné", pregnant, gest);

  const smoker = pick(codebook, ["smoker", "fumeur", "tabac"]);
  const cigs = pick(codebook, ["cigs", "cigarettes", "nb_cig"]);
  if (smoker && cigs) skip("Non-fumeur mais nombre de cigarettes renseigné", smoker, cigs);

  const presence = pick(codebook, ["presence"]);
  const absence = pick(codebook, ["absence"]);
  const reason = pick(codebook, ["rsn_abs", "raison_abs", "absence_reason", "motif"]);
  if (presence && reason) skip("Présent mais motif d'absence renseigné", presence, reason, 1);
  else if (absence && reason) skip("Non absent mais motif d'absence renseigné", absence, reason, 0);

  for (const variable of codebook) {
    if (!/(_other|_specify|_preciz|_precisez|_autre)$/i.test(variable.name)) continue;
    const stem = variable.name.replace(/(_other|_specify|_preciz|_precisez|_autre)$/i, "");
    const parent = codebook.find(
      (item) => item.name.toLowerCase() === stem.toLowerCase() || item.name.toLowerCase() === `${stem.toLowerCase()}_yn`,
    );
    if (!parent) continue;
    skip(`« ${parent.name} » n'est pas « autre » mais ${variable.name} est rempli`, parent.name, variable.name, "other");
  }

  return rules;
}

function likertRules(codebook: CodebookVariable[]) {
  return codebook
    .filter((variable) => /likert|score|satisfaction|echelle|scale/i.test(`${variable.name} ${variable.label}`))
    .filter((variable) => variable.type === "numeric")
    .map((variable) => {
      const seven = /7|1-7|1–7/.test(`${variable.name} ${variable.label}`);
      const max = seven ? 7 : 5;
      return rangeRule(`Échelle ${variable.name} hors [1 ; ${max}]`, variable.name, 1, max);
    });
}

function digitRules(codebook: CodebookVariable[]) {
  const names = ["weight", "poids", "height", "taille", "muac", "pb", "age"].flatMap((alias) => {
    const found = pick(codebook, [alias]);
    return found ? [found] : [];
  });
  return [...new Set(names)].map((target) => ({
    id: uid("RULE"),
    name: `Dernier chiffre 0 ou 5 sur ${target} (heaping)`,
    kind: "digit_heaping" as const,
    targetVar: target,
    action: "flag" as const,
    params: { digits: [0, 5] },
    active: true,
  }));
}

function labLodRules(codebook: CodebookVariable[], rows: DataRow[]) {
  const labNames = codebook
    .filter((variable) =>
      /creat|hgb|hb|glucose|crp|alt|ast|urea|wbc|plt|lod|lab|hemog|chol|trigly/i.test(
        `${variable.name} ${variable.label}`,
      ),
    )
    .map((variable) => variable.name);
  const fromValues = new Set<string>();
  for (const row of rows.slice(0, 200)) {
    for (const variable of codebook) {
      const value = row[variable.name];
      if (typeof value === "string" && /^\s*[<≤]/.test(value)) fromValues.add(variable.name);
    }
  }
  const targets = [...new Set([...labNames, ...fromValues])];
  return targets.map((target) => ({
    id: uid("RULE"),
    name: `Valeur sous la limite de détection (${target})`,
    kind: "below_lod" as const,
    targetVar: target,
    action: "flag" as const,
    params: { threshold: 0 },
    active: true,
  }));
}

export function normalizeSearch(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export const COMPARE_OPS: Array<{ value: CompareOp; label: string }> = [
  { value: "gt", label: "supérieur à" },
  { value: "gte", label: "≥" },
  { value: "lt", label: "inférieur à" },
  { value: "lte", label: "≤" },
  { value: "eq", label: "égal à" },
  { value: "neq", label: "différent de" },
];
