import { tr, withEnglish } from "@/lib/i18n";
import {
  nutritionPresets,
  numericCell,
  pick,
  resolveEngineVar,
  resolveEngineVars,
  WHO_LIMITS,
  WHO_Z_COLUMNS,
  type EngineMapping,
} from "@/lib/engine/panel";
import { plausibleRange } from "@/lib/engine/anthropometry";
import { uid } from "@/lib/utils";
import type {
  CleaningRule,
  CodebookVariable,
  CompareOp,
  DataRow,
  DerivedVariable,
  RuleEngineId,
} from "@/types";

export type { EngineMapping };

export type EngineSlot = {
  key: string;
  label: string;
  aliases: string[];
  /** Cases multi : valeur stockée en CSV dans le mapping. */
  multi?: boolean;
  required?: boolean;
};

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
    name: "Z-scores OMS 2006",
    domain: "Nutrition",
    description:
      "Calcule les z-scores de l'enfant (taille-pour-âge, poids-pour-âge, poids-pour-taille, IMC, PB) avec les tables OMS, et signale les valeurs impossibles.",
    keywords: "zscore06 lms oms who igrowup anthro haz waz whz bmiz acaz croissance",
    needsPanel: false,
  },
  {
    id: "nutrition",
    name: "Suivi de croissance",
    domain: "Nutrition",
    description:
      "Pour les enfants vus plusieurs fois : double mesure, variation de poids ou de PB entre deux visites, gain de poids par jour, valeurs à l'entrée et à la sortie.",
    keywords: "eframas oms who haz waz whz muac pb poids taille anthropometrie croissance gkg wgain",
    needsPanel: true,
  },
  {
    id: "program_outcomes",
    name: "Statut MAS / MAM et sorties CMAM",
    domain: "Nutrition",
    description:
      "Vérifie le PB, classe chaque enfant en MAS, MAM ou Normal, et contrôle la sortie du programme (guéri, décédé, abandon, transfert) et la durée de séjour.",
    keywords: "cmam sam mam issue outcome guerison deces abandon transfert oedeme muac",
    needsPanel: false,
  },
  {
    id: "rutf",
    name: "Rations ATPE / RUTF",
    domain: "Nutrition",
    description: "Sachets donnés et consommés, quantité de ration plausible, et pas de sachets notés quand l'enfant n'a pas reçu d'ATPE.",
    keywords: "rutf atpe sachet plumpynut ration leftover consomme nutrition",
    needsPanel: false,
  },
  {
    id: "adverse_events",
    name: "Événements indésirables",
    domain: "Clinique",
    description: "Si un événement indésirable est noté, sa description, sa date et sa gravité doivent être remplies, et la date doit venir après l'inclusion.",
    keywords: "ae ei eigi adverse event evenement indesirable sae gravite",
    needsPanel: false,
  },
  {
    id: "id_corrections",
    name: "Corrections ligne par ligne",
    domain: "Qualité",
    description:
      "Corrige une valeur précise (ex. un identifiant mal saisi). Vous dites quelle ligne et quelle valeur ; rien n'est inventé.",
    keywords: "eframas replace patch id uuid recode correction mapping lookup",
    needsPanel: false,
  },
  {
    id: "vitals",
    name: "Constantes vitales",
    domain: "Clinique",
    description: "Valeurs possibles pour le pouls, la tension, la température, la saturation (SpO₂), la respiration et l'IMC.",
    keywords: "vital fc hr pouls temperature spo2 saturation respiration bmi imc clinique",
    needsPanel: false,
  },
  {
    id: "blood_pressure",
    name: "Tension artérielle",
    domain: "Clinique",
    description: "La tension haute (PAS) doit être plus grande que la basse (PAD), avec un écart entre 20 et 80 mmHg.",
    keywords: "tension pas pad sbp dbp systolic diastolic pulse pressure hypertension",
    needsPanel: false,
  },
  {
    id: "clinical_dates",
    name: "Dates cliniques",
    domain: "Clinique",
    description: "Les dates doivent être dans le bon ordre : naissance avant visite, admission avant sortie. Calcule l'âge si les dates existent.",
    keywords: "date naissance deces admission sortie visite chronological order dob",
    needsPanel: false,
  },
  {
    id: "skip_logic",
    name: "Questions sautées (enquête)",
    domain: "Enquête",
    description:
      "Si une question filtre vaut « Non », la question qui suit doit rester vide (grossesse, tabac, motif d'absence, « autre, précisez »).",
    keywords: "skip logique filtre enceinte tabac motif absence other specify questionnaire kobo",
    needsPanel: false,
  },
  {
    id: "survey_likert",
    name: "Échelles de notes",
    domain: "Enquête",
    description: "Les notes d'accord ou de satisfaction doivent rester entre 1 et 5 (ou 1 et 7 si le nom de la colonne l'indique).",
    keywords: "likert score satisfaction echelle 1-5 questionnaire",
    needsPanel: false,
  },
  {
    id: "digit_heaping",
    name: "Mesures arrondies (0 et 5)",
    domain: "Qualité",
    description: "Signale les mesures qui finissent trop souvent par 0 ou 5 : signe de valeurs arrondies au lieu d'être lues précisément.",
    keywords: "benford digit heaping preference 0 5 poids age arrondi",
    needsPanel: false,
  },
  {
    id: "lab_lod",
    name: "Limite de détection labo",
    domain: "Laboratoire",
    description: "Repère les résultats notés « < seuil » ou plus petits que la limite de détection du laboratoire.",
    keywords: "lab lod loq detection creatinine hemoglobine glucose < seuil",
    needsPanel: false,
  },
];

/** Noms et descriptions en anglais (le français reste la valeur d'origine). */
const ENGINE_EN: Record<RuleEngineId, { name: string; description: string }> = {
  who_zscore: {
    name: "WHO 2006 z-scores",
    description:
      "Computes the child's z-scores (height-for-age, weight-for-age, weight-for-height, BMI, MUAC) with the WHO tables, and flags impossible values.",
  },
  nutrition: {
    name: "Growth follow-up",
    description:
      "For children seen several times: double measurement, change in weight or MUAC between two visits, daily weight gain, values at admission and discharge.",
  },
  program_outcomes: {
    name: "SAM / MAM status and CMAM outcomes",
    description:
      "Checks MUAC, classifies each child as SAM, MAM or Normal, and checks the programme outcome (cured, died, defaulted, transferred) and length of stay.",
  },
  rutf: {
    name: "RUTF rations",
    description:
      "Sachets given and eaten, plausible ration size, and no sachets recorded when the child did not receive RUTF.",
  },
  adverse_events: {
    name: "Adverse events",
    description:
      "If an adverse event is recorded, its description, date and severity must be filled in, and the date must come after enrolment.",
  },
  id_corrections: {
    name: "Row-by-row corrections",
    description: "Fixes one specific value (e.g. a mistyped ID). You say which row and which value; nothing is invented.",
  },
  vitals: {
    name: "Vital signs",
    description: "Possible values for pulse, blood pressure, temperature, oxygen saturation (SpO₂), breathing rate and BMI.",
  },
  blood_pressure: {
    name: "Blood pressure",
    description: "Systolic pressure must be higher than diastolic, with a gap between 20 and 80 mmHg.",
  },
  clinical_dates: {
    name: "Clinical dates",
    description: "Dates must be in the right order: birth before visit, admission before discharge. Computes age when dates exist.",
  },
  skip_logic: {
    name: "Skipped questions (survey)",
    description:
      "If a filter question is “No”, the follow-up question must stay empty (pregnancy, tobacco, reason for absence, “other, specify”).",
  },
  survey_likert: {
    name: "Rating scales",
    description: "Agreement or satisfaction scores must stay between 1 and 5 (or 1 and 7 if the column name says so).",
  },
  digit_heaping: {
    name: "Rounded measurements (0 and 5)",
    description: "Flags measurements that end too often in 0 or 5: a sign of rounded values instead of precise readings.",
  },
  lab_lod: {
    name: "Lab detection limit",
    description: "Finds results written “< threshold” or smaller than the laboratory detection limit.",
  },
};

const DOMAIN_EN: Record<string, string> = {
  Nutrition: "Nutrition",
  Clinique: "Clinical",
  Qualité: "Quality",
  Enquête: "Survey",
  Laboratoire: "Laboratory",
};

for (const engine of RULE_ENGINES) {
  withEnglish(engine, { ...ENGINE_EN[engine.id], domain: DOMAIN_EN[engine.domain] ?? engine.domain });
}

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

/** Emplacements de colonnes que l’utilisateur peut choisir avant d’ajouter un moteur. */
export const ENGINE_SLOTS: Record<RuleEngineId, EngineSlot[]> = {
  who_zscore: [
    { key: "sex", label: "Sexe", aliases: ["sex", "gender", "sexe", "sexid"], required: true },
    {
      key: "age",
      label: "Âge",
      aliases: ["age_days", "agedays", "age_mois", "age_months", "agemons", "en_mois", "age_du_participant", "age"],
      required: true,
    },
    { key: "weight", label: "Poids", aliases: ["weight", "poids"] },
    { key: "height", label: "Taille / longueur", aliases: ["height", "taille", "lenhei", "length"] },
    { key: "muac", label: "Périmètre brachial (PB / MUAC)", aliases: ["muac", "pb", "perimetre_brachial"] },
    { key: "oedema", label: "Œdème", aliases: ["oedema", "oedeme", "edema"] },
    {
      key: "measure",
      label: "Type de mesure (debout / couché)",
      aliases: ["measure", "typemesure", "height_type", "position"],
    },
  ],
  nutrition: [
    { key: "weight", label: "Poids", aliases: ["weight", "poids"] },
    { key: "height", label: "Taille", aliases: ["height", "taille"] },
    { key: "muac", label: "PB / MUAC", aliases: ["muac", "pb", "perimetre_brachial"] },
    { key: "weight1", label: "Poids mesure 1", aliases: ["weight1st", "poids1", "weight_1"] },
    { key: "weight2", label: "Poids mesure 2", aliases: ["weight2nd", "poids2", "weight_2"] },
    { key: "height1", label: "Taille mesure 1", aliases: ["height1st", "taille1", "height_1"] },
    { key: "height2", label: "Taille mesure 2", aliases: ["height2nd", "taille2", "height_2"] },
    { key: "muac1", label: "PB mesure 1", aliases: ["muac1st", "pb1", "muac_1"] },
    { key: "muac2", label: "PB mesure 2", aliases: ["muac2nd", "pb2", "muac_2"] },
    { key: "presence", label: "Présence", aliases: ["presence"] },
    { key: "absence", label: "Absence", aliases: ["absence"] },
    { key: "reason", label: "Motif d'absence", aliases: ["rsn_abs", "raison_abs", "absence_reason"] },
    { key: "haz", label: "HAZ déjà calculé", aliases: ["haz", "haz06"] },
    { key: "waz", label: "WAZ déjà calculé", aliases: ["waz", "waz06"] },
    { key: "whz", label: "WHZ déjà calculé", aliases: ["whz", "whz06"] },
    { key: "bmiz", label: "BMIZ déjà calculé", aliases: ["bmiz", "bmiz06"] },
  ],
  program_outcomes: [
    { key: "muac", label: "PB / MUAC", aliases: ["muac", "pb", "perimetre_brachial"] },
    { key: "oedema", label: "Œdème", aliases: ["oedema", "oedeme", "edema"] },
    {
      key: "outcome",
      label: "Issue / statut de sortie",
      aliases: ["outcome", "issue", "exit_status", "statut_sortie", "discharge_status", "type_sortie"],
    },
    { key: "deathDate", label: "Date de décès", aliases: ["date_deces", "death_date", "dod", "date_death"] },
    { key: "admit", label: "Date d'admission", aliases: ["admit", "admission", "entree", "date_adm"] },
    { key: "discharge", label: "Date de sortie", aliases: ["discharge", "sortie", "exit", "date_sortie"] },
  ],
  rutf: [
    { key: "givenYn", label: "ATPE reçu (oui/non)", aliases: ["rutf_yn", "atpe_yn", "recu_rutf", "received_rutf"] },
    { key: "sachets", label: "Nombre de sachets donnés", aliases: ["sachet", "rutf_nb", "nb_sachet", "ration", "atpe_nb"] },
    { key: "consumed", label: "Sachets consommés", aliases: ["consumed", "consomme", "sachet_conso", "rutf_conso"] },
    { key: "leftover", label: "Sachets restants", aliases: ["leftover", "reste", "sachet_reste", "rutf_reste"] },
  ],
  adverse_events: [
    { key: "ae", label: "EI survenu (oui/non)", aliases: ["ae", "ei", "adverse_event", "evt_indesir", "evenement_indesirable"] },
    { key: "desc", label: "Description EI", aliases: ["ae_desc", "ae_spec", "ei_desc", "ae_detail", "ei_preciz"] },
    { key: "date", label: "Date EI", aliases: ["ae_date", "ei_date", "date_ei", "date_ae"] },
    { key: "sev", label: "Gravité", aliases: ["ae_sev", "severity", "gravite", "ae_grade", "ei_gravite"] },
    { key: "sae", label: "EIGI / SAE", aliases: ["sae", "eigi", "serious_ae"] },
    { key: "enroll", label: "Date d'inclusion", aliases: ["enroll", "inclusion", "baseline", "j0", "date_inclusion"] },
  ],
  id_corrections: [],
  vitals: [
    { key: "hr", label: "Fréquence cardiaque", aliases: ["hr", "heart_rate", "pulse", "pouls", "fc"] },
    { key: "sbp", label: "PAS", aliases: ["sbp", "pas", "sys", "systolic"] },
    { key: "dbp", label: "PAD", aliases: ["dbp", "pad", "dia", "diastolic"] },
    { key: "temp", label: "Température", aliases: ["temp", "temperature", "t_c"] },
    { key: "spo2", label: "SpO₂", aliases: ["spo2", "sat", "saturation"] },
    { key: "rr", label: "Fréquence respiratoire", aliases: ["rr", "resp", "frequence_resp", "fr"] },
    { key: "bmi", label: "IMC", aliases: ["bmi", "imc"] },
  ],
  blood_pressure: [
    { key: "sbp", label: "PAS (systolique)", aliases: ["sbp", "pas", "sys", "systolic"], required: true },
    { key: "dbp", label: "PAD (diastolique)", aliases: ["dbp", "pad", "dia", "diastolic"], required: true },
  ],
  clinical_dates: [
    { key: "dob", label: "Date de naissance", aliases: ["dob", "birth", "naissance", "ddn", "date_naiss"] },
    { key: "death", label: "Date de décès", aliases: ["death", "deces", "dod", "date_deces"] },
    { key: "admit", label: "Admission", aliases: ["admit", "admission", "entree", "hospit"] },
    { key: "discharge", label: "Sortie", aliases: ["discharge", "sortie", "exit", "exeat"] },
    { key: "start", label: "Début", aliases: ["start", "debut", "lmp", "ddr", "onset"] },
    { key: "end", label: "Fin", aliases: ["end", "fin", "stop"] },
    { key: "visit", label: "Date de visite", aliases: ["visit_date", "date_visite", "survey_date"] },
    { key: "baseline", label: "Inclusion / baseline", aliases: ["baseline", "enroll", "randomis", "inclusion", "j0"] },
  ],
  skip_logic: [
    { key: "pregnant", label: "Grossesse (filtre)", aliases: ["pregnant", "enceinte", "grossesse"] },
    { key: "gest", label: "Âge gestationnel (détail)", aliases: ["gest", "sa", "ga_weeks", "semaines_amenorrhea"] },
    { key: "smoker", label: "Tabac (filtre)", aliases: ["smoker", "fumeur", "tabac"] },
    { key: "cigs", label: "Nb cigarettes (détail)", aliases: ["cigs", "cigarettes", "nb_cig"] },
    { key: "presence", label: "Présence", aliases: ["presence"] },
    { key: "absence", label: "Absence", aliases: ["absence"] },
    { key: "reason", label: "Motif d'absence", aliases: ["rsn_abs", "raison_abs", "absence_reason", "motif"] },
  ],
  survey_likert: [
    {
      key: "targets",
      label: "Variables d'échelle (plusieurs possibles)",
      aliases: ["likert", "score", "satisfaction"],
      multi: true,
    },
  ],
  digit_heaping: [
    {
      key: "targets",
      label: "Mesures à contrôler (plusieurs possibles)",
      aliases: ["weight", "poids", "height", "taille", "muac", "pb", "age"],
      multi: true,
    },
  ],
  lab_lod: [
    {
      key: "targets",
      label: "Variables de labo (plusieurs possibles)",
      aliases: ["creat", "hgb", "glucose", "crp"],
      multi: true,
    },
  ],
};

/** Libellés anglais des rôles de colonnes (clé = libellé français). */
const SLOT_LABEL_EN: Record<string, string> = {
  Sexe: "Sex",
  Âge: "Age",
  Poids: "Weight",
  "Taille / longueur": "Height / length",
  "Périmètre brachial (PB / MUAC)": "Mid-upper arm circumference (MUAC)",
  Œdème: "Oedema",
  "Type de mesure (debout / couché)": "Measurement type (standing / lying)",
  Taille: "Height",
  "PB / MUAC": "MUAC",
  "Poids mesure 1": "Weight, measure 1",
  "Poids mesure 2": "Weight, measure 2",
  "Taille mesure 1": "Height, measure 1",
  "Taille mesure 2": "Height, measure 2",
  "PB mesure 1": "MUAC, measure 1",
  "PB mesure 2": "MUAC, measure 2",
  Présence: "Presence",
  Absence: "Absence",
  "Motif d'absence": "Reason for absence",
  "HAZ déjà calculé": "HAZ already computed",
  "WAZ déjà calculé": "WAZ already computed",
  "WHZ déjà calculé": "WHZ already computed",
  "BMIZ déjà calculé": "BMIZ already computed",
  "Issue / statut de sortie": "Outcome / exit status",
  "Date de décès": "Date of death",
  "Date d'admission": "Admission date",
  "Date de sortie": "Discharge date",
  "ATPE reçu (oui/non)": "RUTF received (yes/no)",
  "Nombre de sachets donnés": "Number of sachets given",
  "Sachets consommés": "Sachets eaten",
  "Sachets restants": "Sachets left",
  "EI survenu (oui/non)": "Adverse event (yes/no)",
  "Description EI": "Adverse event description",
  "Date EI": "Adverse event date",
  Gravité: "Severity",
  "EIGI / SAE": "SAE",
  "Date d'inclusion": "Enrolment date",
  "Fréquence cardiaque": "Heart rate",
  PAS: "SBP",
  PAD: "DBP",
  Température: "Temperature",
  "SpO₂": "SpO₂",
  "Fréquence respiratoire": "Respiratory rate",
  IMC: "BMI",
  "PAS (systolique)": "SBP (systolic)",
  "PAD (diastolique)": "DBP (diastolic)",
  "Date de naissance": "Date of birth",
  Admission: "Admission",
  Sortie: "Discharge",
  Début: "Start",
  Fin: "End",
  "Date de visite": "Visit date",
  "Inclusion / baseline": "Enrolment / baseline",
  "Grossesse (filtre)": "Pregnancy (filter)",
  "Âge gestationnel (détail)": "Gestational age (detail)",
  "Tabac (filtre)": "Smoking (filter)",
  "Nb cigarettes (détail)": "Number of cigarettes (detail)",
  "Variables d'échelle (plusieurs possibles)": "Scale variables (several allowed)",
  "Mesures à contrôler (plusieurs possibles)": "Measurements to check (several allowed)",
  "Variables de labo (plusieurs possibles)": "Lab variables (several allowed)",
};

for (const slots of Object.values(ENGINE_SLOTS)) {
  for (const slot of slots) {
    const en = SLOT_LABEL_EN[slot.label];
    if (en) withEnglish(slot, { label: en });
  }
}

export function guessEngineMapping(
  id: RuleEngineId,
  codebook: CodebookVariable[],
  rows: DataRow[] = [],
): EngineMapping {
  const mapping: EngineMapping = {};
  for (const slot of ENGINE_SLOTS[id] ?? []) {
    if (slot.multi) {
      if (id === "survey_likert") {
        mapping[slot.key] = codebook
          .filter((variable) => /likert|score|satisfaction|echelle|scale/i.test(`${variable.name} ${variable.label}`))
          .filter((variable) => variable.type === "numeric")
          .map((variable) => variable.name)
          .join(",");
      } else if (id === "digit_heaping") {
        mapping[slot.key] = [...new Set(slot.aliases.map((alias) => pick(codebook, [alias])).filter(Boolean))].join(
          ",",
        );
      } else if (id === "lab_lod") {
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
        mapping[slot.key] = [...new Set([...labNames, ...fromValues])].join(",");
      }
    } else {
      mapping[slot.key] = resolveEngineVar(codebook, undefined, slot.key, slot.aliases) ?? "";
    }
  }
  return mapping;
}

export function buildEngine(
  id: RuleEngineId,
  codebook: CodebookVariable[],
  ctx: { idVar: string; orderVar: string },
  rows: DataRow[] = [],
  mapping?: EngineMapping,
): { rules: CleaningRule[]; derived: DerivedVariable[]; allowEmpty?: boolean } {
  if (id === "who_zscore") return whoZscoreEngine(codebook, rows, mapping);
  if (id === "nutrition") return nutritionPresets(codebook, ctx.idVar, ctx.orderVar, mapping);
  if (id === "program_outcomes") return programOutcomeEngine(codebook, mapping);
  if (id === "rutf") return rutfEngine(codebook, mapping);
  if (id === "adverse_events") return adverseEventEngine(codebook, mapping);
  if (id === "id_corrections") return { rules: [], derived: [], allowEmpty: true };
  if (id === "vitals") return { rules: vitalsRules(codebook, mapping), derived: [] };
  if (id === "blood_pressure") return { rules: bloodPressureRules(codebook, mapping), derived: [] };
  if (id === "clinical_dates") return clinicalDates(codebook, mapping);
  if (id === "skip_logic") return { rules: skipLogicRules(codebook, mapping), derived: [] };
  if (id === "survey_likert") return { rules: likertRules(codebook, mapping), derived: [] };
  if (id === "digit_heaping") return { rules: digitRules(codebook, mapping), derived: [] };
  return { rules: labLodRules(codebook, rows, mapping), derived: [] };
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
  // Mois d'abord : « age_du_participant_en_mois » contient aussi « age_d ».
  if (/month|mois|agem/i.test(name)) return "months";
  if (/day|jour|agedays|age_d(?![a-z])/i.test(name)) return "days";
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

function whoZscoreEngine(codebook: CodebookVariable[], rows: DataRow[], mapping?: EngineMapping) {
  const sex = resolveEngineVar(codebook, mapping, "sex", ["sex", "gender", "sexe", "sexid"]);
  const age = resolveEngineVar(codebook, mapping, "age", [
    "age_days",
    "agedays",
    "age_mois",
    "age_months",
    "agemons",
    "en_mois",
    "age_du_participant",
    "age",
  ]);
  const weight = resolveEngineVar(codebook, mapping, "weight", ["weight", "poids"]);
  const height = resolveEngineVar(codebook, mapping, "height", ["height", "taille", "lenhei", "length"]);
  const muac = resolveEngineVar(codebook, mapping, "muac", ["muac", "pb", "perimetre_brachial"]);
  const oedema = resolveEngineVar(codebook, mapping, "oedema", ["oedema", "oedeme", "edema"]);
  const measure = resolveEngineVar(codebook, mapping, "measure", ["measure", "typemesure", "height_type", "position"]);
  if (!sex || !age || (!weight && !height && !muac)) return { rules: [] as CleaningRule[], derived: [] as DerivedVariable[] };

  const derived: DerivedVariable[] = [
    {
      id: uid("drv"),
      name: "who_zscore",
      label: tr("Z-scores OMS 2006 (HAZ, WAZ, WHZ, BMIZ, ACAZ)", "WHO 2006 z-scores (HAZ, WAZ, WHZ, BMIZ, ACAZ)"),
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
      name: tr(`Flag OMS ${limits.label} hors [${limits.min} ; ${limits.max}]`, `WHO flag ${limits.label} outside [${limits.min}; ${limits.max}]`),
      kind: "who_flag" as const,
      targetVar: column.name,
      action: "flag" as const,
      params: { index: column.name },
      active: true,
    };
  });
  if (weight && height) derived.push(cmamStatusDerived(codebook, muac, oedema, "whz"));
  else if (muac || oedema) derived.push(cmamStatusDerived(codebook, muac, oedema, undefined));
  return { rules, derived };
}

/** Unité du PB d'après le dictionnaire (libellé « (cm) » / « (mm) », ou bornes). */
function muacUnitOf(codebook: CodebookVariable[], muac: string | undefined): "mm" | "cm" {
  const meta = codebook.find((variable) => variable.name === muac);
  if (!meta) return "mm";
  if (/\(cm\)\s*$/i.test(meta.label)) return "cm";
  if (/\(mm\)\s*$/i.test(meta.label)) return "mm";
  return (meta.max ?? 200) > 40 ? "mm" : "cm";
}

/** Variable dérivée « statut_nutri » : MAS / MAM / Normal selon PB, WHZ et œdèmes. */
function cmamStatusDerived(
  codebook: CodebookVariable[],
  muac: string | undefined,
  oedema: string | undefined,
  whz: string | undefined,
): DerivedVariable {
  return {
    id: uid("drv"),
    name: "statut_nutri",
    label: tr("Statut nutritionnel (MAS / MAM / Normal, OMS-CMAM)", "Nutrition status (SAM / MAM / Normal, WHO-CMAM)"),
    kind: "cmam_status",
    sourceVar: muac ?? whz ?? oedema ?? "",
    muacVar: muac,
    muacUnit: muacUnitOf(codebook, muac),
    whzVar: whz,
    oedemaVar: oedema,
  };
}

function programOutcomeEngine(codebook: CodebookVariable[], mapping?: EngineMapping) {
  const muac = resolveEngineVar(codebook, mapping, "muac", ["muac", "pb", "perimetre_brachial"]);
  const oedema = resolveEngineVar(codebook, mapping, "oedema", ["oedema", "oedeme", "edema"]);
  const outcome = resolveEngineVar(codebook, mapping, "outcome", [
    "outcome",
    "issue",
    "exit_status",
    "statut_sortie",
    "discharge_status",
    "type_sortie",
  ]);
  const deathDate = resolveEngineVar(codebook, mapping, "deathDate", [
    "date_deces",
    "death_date",
    "dod",
    "date_death",
  ]);
  const admit = resolveEngineVar(codebook, mapping, "admit", ["admit", "admission", "entree", "date_adm"]);
  const discharge = resolveEngineVar(codebook, mapping, "discharge", [
    "discharge",
    "sortie",
    "exit",
    "date_sortie",
  ]);
  const unit = muacUnitOf(codebook, muac);
  const bounds = plausibleRange("muac", unit);
  const whz = pick(codebook, ["whz", "whz06", "wfhz"]);
  const rules: CleaningRule[] = [];
  const derived: DerivedVariable[] = [];

  if (muac) {
    const min = bounds?.min ?? (unit === "mm" ? 70 : 7);
    const max = bounds?.max ?? (unit === "mm" ? 230 : 23);
    rules.push(rangeRule(`PB / MUAC implausible [${min} ; ${max}] ${unit} (${muac})`, muac, min, max));
  }
  if (muac || oedema || whz) derived.push(cmamStatusDerived(codebook, muac, oedema, whz));
  if (oedema) {
    rules.push({
      id: uid("RULE"),
      name: tr("Œdème renseigné sans valeur 0/1", "Oedema filled in without a 0/1 value"),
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
        name: tr(`Issue « ${value} » mais date de décès renseignée`, `Outcome “${value}” but a date of death is filled in`),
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
      name: tr("Sortie antérieure à l'admission", "Discharge before admission"),
      kind: "date_order",
      targetVar: discharge,
      action: "flag",
      params: { variable2: admit, op: "gte", offsetDays: 0 },
      active: true,
    });
    rules.push({
      id: uid("RULE"),
      name: tr("Durée de séjour hors [0 ; 180] jours", "Length of stay outside [0; 180] days"),
      kind: "date_window",
      targetVar: discharge,
      action: "flag",
      params: { variable2: admit, minDays: 0, maxDays: 180 },
      active: true,
    });
  }
  return { rules, derived };
}

function rutfEngine(codebook: CodebookVariable[], mapping?: EngineMapping) {
  const givenYn = resolveEngineVar(codebook, mapping, "givenYn", [
    "rutf_yn",
    "atpe_yn",
    "recu_rutf",
    "received_rutf",
  ]);
  const sachets = resolveEngineVar(codebook, mapping, "sachets", [
    "sachet",
    "rutf_nb",
    "nb_sachet",
    "ration",
    "atpe_nb",
  ]);
  const consumed = resolveEngineVar(codebook, mapping, "consumed", [
    "consumed",
    "consomme",
    "sachet_conso",
    "rutf_conso",
  ]);
  const leftover = resolveEngineVar(codebook, mapping, "leftover", [
    "leftover",
    "reste",
    "sachet_reste",
    "rutf_reste",
  ]);
  const rules: CleaningRule[] = [];
  if (givenYn && sachets) rules.push(skipRule(tr("Pas d'ATPE mais nombre de sachets renseigné", "No RUTF but number of sachets filled in"), givenYn, sachets));
  if (sachets) rules.push(rangeRule(tr("Nombre de sachets ATPE hors [0 ; 150]", "Number of RUTF sachets outside [0; 150]"), sachets, 0, 150));
  if (sachets && consumed) {
    rules.push({
      id: uid("RULE"),
      name: tr("Sachets consommés supérieurs aux sachets donnés", "Sachets eaten exceed sachets given"),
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
      name: tr("Sachets restants supérieurs aux sachets donnés", "Sachets left exceed sachets given"),
      kind: "cross_compare",
      targetVar: sachets,
      action: "flag",
      params: { variable2: leftover, op: "gte" },
      active: true,
    });
  }
  return { rules, derived: [] as DerivedVariable[] };
}

function adverseEventEngine(codebook: CodebookVariable[], mapping?: EngineMapping) {
  const ae = resolveEngineVar(codebook, mapping, "ae", [
    "ae",
    "ei",
    "adverse_event",
    "evt_indesir",
    "evenement_indesirable",
  ]);
  const desc = resolveEngineVar(codebook, mapping, "desc", [
    "ae_desc",
    "ae_spec",
    "ei_desc",
    "ae_detail",
    "ei_preciz",
  ]);
  const date = resolveEngineVar(codebook, mapping, "date", ["ae_date", "ei_date", "date_ei", "date_ae"]);
  const sev = resolveEngineVar(codebook, mapping, "sev", [
    "ae_sev",
    "severity",
    "gravite",
    "ae_grade",
    "ei_gravite",
  ]);
  const sae = resolveEngineVar(codebook, mapping, "sae", ["sae", "eigi", "serious_ae"]);
  const enroll = resolveEngineVar(codebook, mapping, "enroll", [
    "enroll",
    "inclusion",
    "baseline",
    "j0",
    "date_inclusion",
  ]);
  const rules: CleaningRule[] = [];
  if (ae && desc) rules.push(skipRule(tr("Pas d'EI mais description renseignée", "No adverse event but a description is filled in"), ae, desc));
  if (ae && date) rules.push(skipRule(tr("Pas d'EI mais date renseignée", "No adverse event but a date is filled in"), ae, date));
  if (ae && sev) rules.push(skipRule(tr("Pas d'EI mais gravité renseignée", "No adverse event but a severity is filled in"), ae, sev));
  if (ae && sae) rules.push(skipRule(tr("Pas d'EI mais EIGI renseigné", "No adverse event but SAE is filled in"), ae, sae));
  if (sev) rules.push(rangeRule(tr("Gravité d'EI hors [1 ; 5]", "Adverse event severity outside [1; 5]"), sev, 1, 5));
  if (date && enroll) {
    rules.push({
      id: uid("RULE"),
      name: tr("Date d'EI antérieure à l'inclusion", "Adverse event date before enrolment"),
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

function vitalsRules(codebook: CodebookVariable[], mapping?: EngineMapping) {
  const specs: Array<{ key: string; aliases: string[]; min: number; max: number; label: string }> = [
    { key: "hr", aliases: ["hr", "heart_rate", "pulse", "pouls", "fc"], min: 30, max: 220, label: tr("Fréquence cardiaque", "Heart rate") },
    { key: "sbp", aliases: ["sbp", "pas", "sys", "systolic"], min: 70, max: 250, label: "PAS" },
    { key: "dbp", aliases: ["dbp", "pad", "dia", "diastolic"], min: 40, max: 150, label: "PAD" },
    { key: "temp", aliases: ["temp", "temperature", "t_c"], min: 34, max: 42, label: tr("Température (°C)", "Temperature (°C)") },
    { key: "spo2", aliases: ["spo2", "sat", "saturation"], min: 50, max: 100, label: "SpO₂" },
    { key: "rr", aliases: ["rr", "resp", "frequence_resp", "fr"], min: 5, max: 60, label: tr("Fréquence respiratoire", "Respiratory rate") },
    { key: "bmi", aliases: ["bmi", "imc"], min: 10, max: 80, label: "IMC" },
  ];
  const rules: CleaningRule[] = [];
  for (const spec of specs) {
    const variable = resolveEngineVar(codebook, mapping, spec.key, spec.aliases);
    if (!variable) continue;
    rules.push(rangeRule(`${spec.label} hors [${spec.min} ; ${spec.max}]`, variable, spec.min, spec.max));
  }
  return rules;
}

function bloodPressureRules(codebook: CodebookVariable[], mapping?: EngineMapping): CleaningRule[] {
  const sbp = resolveEngineVar(codebook, mapping, "sbp", ["sbp", "pas", "sys", "systolic"]);
  const dbp = resolveEngineVar(codebook, mapping, "dbp", ["dbp", "pad", "dia", "diastolic"]);
  if (!sbp || !dbp) return [];
  const rules: CleaningRule[] = [
    {
      id: uid("RULE"),
      name: tr("PAS doit être supérieure à PAD", "SBP must be higher than DBP"),
      kind: "cross_compare",
      targetVar: sbp,
      action: "flag",
      params: { variable2: dbp, op: "gt" },
      active: true,
    },
    {
      id: uid("RULE"),
      name: tr("Pression pulsée hors [20 ; 80] mmHg", "Pulse pressure outside [20; 80] mmHg"),
      kind: "diff_range",
      targetVar: sbp,
      action: "flag",
      params: { variable2: dbp, min: 20, max: 80 },
      active: true,
    },
  ];
  return rules;
}

function clinicalDates(codebook: CodebookVariable[], mapping?: EngineMapping) {
  const dob = resolveEngineVar(codebook, mapping, "dob", ["dob", "birth", "naissance", "ddn", "date_naiss"]);
  const death = resolveEngineVar(codebook, mapping, "death", ["death", "deces", "dod", "date_deces"]);
  const admit = resolveEngineVar(codebook, mapping, "admit", ["admit", "admission", "entree", "hospit"]);
  const discharge = resolveEngineVar(codebook, mapping, "discharge", ["discharge", "sortie", "exit", "exeat"]);
  const start = resolveEngineVar(codebook, mapping, "start", ["start", "debut", "lmp", "ddr", "onset"]);
  const end = resolveEngineVar(codebook, mapping, "end", ["end", "fin", "stop"]);
  const visit = resolveEngineVar(codebook, mapping, "visit", ["visit_date", "date_visite", "survey_date"]);
  const baseline = resolveEngineVar(codebook, mapping, "baseline", [
    "baseline",
    "enroll",
    "randomis",
    "inclusion",
    "j0",
  ]);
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

  if (dob && visit) order(tr("Date de visite antérieure à la naissance", "Visit date before birth"), visit, dob);
  if (dob && admit) order(tr("Admission antérieure à la naissance", "Admission before birth"), admit, dob);
  if (dob && death) order(tr("Décès antérieur à la naissance", "Death before birth"), death, dob);
  if (admit && discharge) order(tr("Sortie antérieure à l'admission", "Discharge before admission"), discharge, admit);
  if (start && end) order(tr("Date de fin antérieure au début", "End date before start"), end, start);
  if (baseline && visit) order(tr("Visite antérieure à l'inclusion", "Visit before enrolment"), visit, baseline);
  if (dob && (visit || admit || death)) {
    derived.push({
      id: uid("drv"),
      name: "age_from_dates",
      label: tr("Âge (années) dérivé des dates", "Age (years) derived from dates"),
      kind: "date_diff",
      sourceVar: dob,
      sourceVar2: visit ?? admit ?? death,
      unit: "years",
    });
  }
  return { rules, derived };
}

function skipLogicRules(codebook: CodebookVariable[], mapping?: EngineMapping) {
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

  const pregnant = resolveEngineVar(codebook, mapping, "pregnant", ["pregnant", "enceinte", "grossesse"]);
  const gest = resolveEngineVar(codebook, mapping, "gest", [
    "gest",
    "sa",
    "ga_weeks",
    "semaines_amenorrhea",
  ]);
  if (pregnant && gest) skip(tr("Grossesse = Non mais âge gestationnel renseigné", "Pregnancy = No but gestational age filled in"), pregnant, gest);

  const smoker = resolveEngineVar(codebook, mapping, "smoker", ["smoker", "fumeur", "tabac"]);
  const cigs = resolveEngineVar(codebook, mapping, "cigs", ["cigs", "cigarettes", "nb_cig"]);
  if (smoker && cigs) skip(tr("Non-fumeur mais nombre de cigarettes renseigné", "Non-smoker but number of cigarettes filled in"), smoker, cigs);

  const presence = resolveEngineVar(codebook, mapping, "presence", ["presence"]);
  const absence = resolveEngineVar(codebook, mapping, "absence", ["absence"]);
  const reason = resolveEngineVar(codebook, mapping, "reason", [
    "rsn_abs",
    "raison_abs",
    "absence_reason",
    "motif",
  ]);
  if (presence && reason) skip(tr("Présent mais motif d'absence renseigné", "Present but reason for absence filled in"), presence, reason, 1);
  else if (absence && reason) skip(tr("Non absent mais motif d'absence renseigné", "Not absent but reason for absence filled in"), absence, reason, 0);

  for (const variable of codebook) {
    if (!/(_other|_specify|_preciz|_precisez|_autre)$/i.test(variable.name)) continue;
    const stem = variable.name.replace(/(_other|_specify|_preciz|_precisez|_autre)$/i, "");
    const parent = codebook.find(
      (item) =>
        item.name.toLowerCase() === stem.toLowerCase() ||
        item.name.toLowerCase() === `${stem.toLowerCase()}_yn`,
    );
    if (!parent) continue;
    skip(
      tr(`« ${parent.name} » n'est pas « autre » mais ${variable.name} est rempli`, `“${parent.name}” is not “other” but ${variable.name} is filled in`),
      parent.name,
      variable.name,
      "other",
    );
  }

  return rules;
}

function likertRules(codebook: CodebookVariable[], mapping?: EngineMapping) {
  const fallback = codebook
    .filter((variable) => /likert|score|satisfaction|echelle|scale/i.test(`${variable.name} ${variable.label}`))
    .filter((variable) => variable.type === "numeric")
    .map((variable) => variable.name);
  return resolveEngineVars(codebook, mapping, "targets", fallback).map((name) => {
    const variable = codebook.find((item) => item.name === name);
    const seven = /7|1-7|1–7/.test(`${variable?.name ?? name} ${variable?.label ?? ""}`);
    const max = seven ? 7 : 5;
    return rangeRule(tr(`Échelle ${name} hors [1 ; ${max}]`, `Scale ${name} outside [1; ${max}]`), name, 1, max);
  });
}

function digitRules(codebook: CodebookVariable[], mapping?: EngineMapping) {
  const fallback = ["weight", "poids", "height", "taille", "muac", "pb", "age"]
    .map((alias) => pick(codebook, [alias]))
    .filter((name): name is string => Boolean(name));
  return [...new Set(resolveEngineVars(codebook, mapping, "targets", fallback))].map((target) => ({
    id: uid("RULE"),
    name: tr(`Dernier chiffre 0 ou 5 sur ${target} (heaping)`, `Last digit 0 or 5 on ${target} (heaping)`),
    kind: "digit_heaping" as const,
    targetVar: target,
    action: "flag" as const,
    params: { digits: [0, 5] },
    active: true,
  }));
}

function labLodRules(codebook: CodebookVariable[], rows: DataRow[], mapping?: EngineMapping) {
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
  const fallback = [...new Set([...labNames, ...fromValues])];
  return resolveEngineVars(codebook, mapping, "targets", fallback).map((target) => ({
    id: uid("RULE"),
    name: tr(`Valeur sous la limite de détection (${target})`, `Value below the detection limit (${target})`),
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
const COMPARE_EN: Record<string, string> = {
  "supérieur à": "greater than",
  "inférieur à": "less than",
  "égal à": "equal to",
  "différent de": "not equal to",
};
for (const op of COMPARE_OPS) if (COMPARE_EN[op.label]) withEnglish(op, { label: COMPARE_EN[op.label] });
