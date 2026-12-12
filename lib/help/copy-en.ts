/**
 * English help texts. Same shape as the French source in copy.ts (checked by TypeScript).
 * Writing rule: plain words, no unexplained jargon — what it is for, when to use it, an example.
 */
import type { Copy } from "@/lib/i18n";
import type { DerivedKind, RuleAction, RuleKind, VariableRole, VariableType } from "@/types";
import type { HELP_FR } from "@/lib/help/copy";

export const HELP_EN: Copy<typeof HELP_FR> = {
  engines: {
    researchType:
      "The kind of study you are running.\nDataClira lists the engines that suit it first. You can change it at any time: rules already added stay in place.",
    catalog:
      "An engine adds several ready-made checks at once.\nExample: the “WHO z-scores” engine computes z-scores and flags impossible values.\nClick “Add”, check the suggested columns, then confirm. You can turn each check off later, one by one.",
    search: "Type a word to find an engine or a rule you already created.\nExamples: “MUAC”, “WHO”, “blood pressure”, “duplicate”.",
    idVar:
      "The column that identifies the same child (or patient) from one visit to the next.\nExample: child_id, record number.\nOnly needed for follow-up data (several visits per person).",
    orderVar:
      "The column that gives the order of visits: visit number or date.\nUsed to compare a visit with the previous one (weight gain, for example).",
  },
  patches: {
    section:
      "Fix one specific value, row by row.\nExample: the ID “ENF-0O7” was mistyped → replace it with “ENF-007”.\nFor an error that keeps coming back, create a rule instead.",
    matchVar: "The column used to find the row to fix (often the ID).",
    matchValue: "The exact value to look for in that column. Mind upper case and leading zeros.",
    setVar: "The column to fix on that row.",
    setValue: "The correct value, which replaces the old one.",
    note: "A short reminder of why (e.g. “typing error, checked with the team”). Shown in the history.",
    csv: "To import many corrections at once: a CSV file with the columns match_var, match_value, set_var, set_value, note.\nOptional: match_var2 and match_value2 for a second condition (e.g. id AND date); expand = n to duplicate the row n times (like expand in Stata), the copy number (0, 1, 2…) going into set_var.",
  },
  derived: {
    section:
      "Create a new column computed from the others.\nExamples: WHO z-scores, SAM / MAM status, weight gain between two visits, age groups.",
    name: "The short name of the new column, without spaces or accents.\nExample: whz, weight_gain.",
    label: "The readable name shown in tables and in the report.\nExample: “Weight-for-height (z-score)”.",
    kind: "The calculation to run. Each choice is explained in the list.\nMost common in nutrition: “WHO z-scores”, then “SAM / MAM status”.",
    source: "The starting column of the calculation (a number or a date).",
    scale: "To change units. Example: 1000 to go from kg to grams. Leave 1 otherwise.",
    gainDays: "The number of days between two visits, if you have no date column.\nOften 7 days in nutrition follow-up.",
    gainDate: "The date of each measurement. More precise than a fixed number of days: prefer it.",
    cuts: "The class limits, separated by commas.\nExample: 6, 12, 24, 36, 48 for age groups in months.",
    whoSex: "The child's sex column (1/2, M/F, boy/girl… are recognised). Required.",
    whoAge: "The child's age column.",
    whoAgeUnit: "The unit of that age: days, months or years. Check it: a wrong unit makes every z-score wrong.",
    whoWeight: "Weight in kg. Needed for weight-for-age and weight-for-height.",
    whoHeight: "Height (or recumbent length) in cm. Needed for height-for-age and weight-for-height.",
    whoMuac: "Mid-upper arm circumference (MUAC). Optional: also gives the MUAC z-score.",
    formula:
      "Write the calculation as in Excel or Stata, using column names.\nExamples: weight * 1000 · if(muac < 115, \"SAM\", \"not SAM\") · discharge_date - admission_date · weight - lag(weight).\nThe functions lag, lead, first, last, rank and group_… work per child (identifier and visit chosen above).",
  },
  rule: {
    name: "A clear name to recognise the rule in the list and in the report.\nExample: “MUAC too small or too large”.",
    target: "The column to check.",
    kind: "The type of check: a range of values, a non-response code, a duplicate, a condition…\nThe fields to fill in depend on this choice.",
    action:
      "What happens when a value is a problem.\n“Flag” is the safest: the value stays, but it is marked for review.",
    sentinel:
      "Codes entered instead of a real answer, separated by commas.\nExample: -99, 999, 88. They are treated as “no value”.",
    range: "The smallest and largest possible values.\nExample: MUAC between 70 and 230 mm. Outside, the value is flagged.",
    equals: "The exact value to find.\nExample: consent = 0 (refused).",
    threshold: "The largest accepted gap between two measurements of the same child.\nExample: 0.5 cm between two height measurements.",
    panelDelta: "The largest accepted change between two visits of the same child.\nExample: a weight changing by more than 2 kg in a week.",
    skipLogic:
      "When a question must be left empty.\nExample: if “received treatment = no”, the column “type of treatment” must stay empty.",
    digits: "The final digits to watch.\nExample: 0 and 5. Too many MUAC values ending in 0 or 5 = rounded measurements.",
    lod: "The laboratory detection limit. Values below it (or written “< 0.5”) are flagged.",
  },
  codebook: {
    section:
      "The data dictionary describes each column: its readable name, its type, its limits and its non-response codes.\nEdit it, then click “Sync” to apply your changes to the data.",
    remove:
      "Removes the column from the project. After “Sync”, it also disappears from the data, the rules and the calculations that use it.",
    mapping:
      "Rename several columns at once with a file (old name → new name).\nHandy after a KoboToolbox export with very long names.",
    label: "The readable name of the column, shown in tables and in the report.\nExample: “MUAC (mm)” instead of pb_mm.",
    type: "What the column contains:\n• number (for calculations)\n• category (to count answers)\n• yes/no\n• date\n• identifier.",
    role:
      "What the column is for in the study: identifier, child measurement, profile (age, sex), outcome…\nIt sorts the column in the report. Calculations do not change.",
    minMax: "The smallest and largest possible values.\nA value outside is flagged (if the range rule is on).",
    sentinels: "The codes that mean “no answer”, separated by commas.\nExample: -99, 999, NA.",
  },
  report: {
    title: "The report title, at the top of the first page.",
    subtitle: "A short detail: place, period, survey round.",
    authors: "The names or the team, shown under the title.",
    groups:
      "Gather several columns under one heading to shorten the report.\nExample: “Child profile” for age, sex and village.",
    blocks:
      "The report is made of blocks: key figures, charts, tables, text.\nClick “+” to add one, drag them to change the order.",
  },
  onboarding: {
    researchType:
      "The kind of study you are running.\nDataClira then prepares the right checks and highlights the useful engines. Default: malnutrition in children aged 6 to 59 months.",
    name: "Your project name. It appears in the project list and on exported files.",
    discipline: "The field of the study, in a few words. Only used to sort your projects.",
    description:
      "The aim of the study in one sentence. It is reused in the report.\nExample: “MUAC screening of children aged 6–59 months, Kasongo district, March 2026”.",
    file: "Your data file: CSV or Excel, one row per child.\nUseful columns: age in months, sex, weight (kg), height (cm), MUAC (mm), oedema.\nWithout a file, an example with 16 children is loaded so you can try.",
  },
  connectors: {
    source:
      "Where your data comes from.\n• File: a downloaded CSV or Excel file.\n• KoboToolbox or ODK Central: DataClira fetches the form answers directly, with no manual export.",
    koboServer:
      "The server where your form is published. Most accounts are on the global server (kf.kobotoolbox.org). Choose “Europe” if your address starts with eu., or “Other” for your organisation's own server.",
    koboToken:
      "A secret key that lets DataClira read your answers.\nWhere to find it: in KoboToolbox, click your profile → “Account settings” → “Security” → “API key”, then copy it here.",
    odkServer: "Your ODK Central address, as in your browser.\nExample: https://central.my-organisation.org",
    odkAccount: "The account you use to sign in to ODK Central. It must be allowed to see the form submissions.",
    form: "The form whose answers you want to fetch. The number of submissions is shown next to its name.",
  },
  workbench: {
    eda: "Look at the data before fixing it: empty columns, spread of values, cross-tables.",
    data: "The full table. Cells to check are coloured; hover over them to see why.",
    codebook: "The data dictionary: readable name, type and limits of each column.",
    rules: "The checks applied to the data. You can add some, turn them off, or choose what to do with errors.",
    script: "The same cleaning written in R, Stata, Python or SPSS, to rerun it or show it to a reviewer.",
    audit: "Everything done on the project, with the date. Useful to justify your choices.",
    report: "Build the report, then export it to Word, PowerPoint, Excel, HTML or PDF.",
    export: "Download the clean table and the data dictionary.",
    import: "The original file of the project.",
  },
  eda: {
    completeness:
      "The percentage of rows where the column is filled in.\nAn empty cell is only an error if you made the column required (“Required field” rule).",
    sources: "The file used by this project. To work on another file, create a new project.",
    numeric:
      "The spread of values in a numeric column: mean, median, smallest and largest value.\nUseful to spot odd values before creating rules.",
    frequencies:
      "How many times each answer appears.\nA very rare answer may be a typo (e.g. “Femal” instead of “Female”).",
    crosstab: "Cross two columns to count the combinations.\nExample: SAM / MAM / Normal status by sex.",
  },
  guide: {
    intro:
      "The recommended steps to go from a raw file to a report. Click a step to go there. You can hide this guide and reopen it with the “Guide” button.",
  },
};

export const RULE_KIND_HELP_EN: Record<RuleKind, string> = {
  required: "Required field: flags rows where the column is empty.\nExample: MUAC must always be measured.",
  sentinel: "Non-response codes (−99, 999, 88…) replaced by “no value”.\nTo catch empty cells, choose “Required field” instead.",
  range: "A value too small or too large to be true.\nExample: age between 6 and 59 months, MUAC between 70 and 230 mm.",
  equals: "Finds a specific value.\nExample: consent = 0.",
  outlier_iqr: "Finds values very far from the others (quartile method). A good first pass.",
  outlier_z: "Finds values very far from the mean (z-score). More sensitive on a small sample.",
  duplicate: "Finds duplicated rows.\nExample: the same child_id entered twice.",
  consent: "Ethics check: consent missing or refused.",
  repeat_diff: "Compares two measurements of the same child (double measurement): too large a gap is flagged.",
  panel_delta: "Compares two visits of the same child: too strong a change is flagged.",
  logic_if: "“If… then…” condition.\nExample: if oedema = yes, then the status must be SAM.",
  who_flag: "Flags z-scores that are impossible according to WHO (e.g. WHZ below −5 or above 5).",
  cross_compare: "Compares two columns.\nExample: the discharge date must be after the admission date.",
  diff_range: "The gap between two columns must stay within a range.",
  date_order: "One date must come before another.\nExample: birth before visit.",
  date_window: "The number of days between two dates must stay within a range.\nExample: follow-up visit 5 to 9 days after the previous one.",
  skip_logic: "A question that should have been skipped still has an answer.",
  digit_heaping: "Too many measurements ending in 0 or 5: a sign of rounded values.",
  below_lod: "Value below the laboratory detection limit.",
};

export const RULE_ACTION_HELP_EN: Record<RuleAction, string> = {
  flag: "Flag: the value stays, but it is marked for review. The safest choice.",
  recode_missing: "Clear: the wrong value is replaced by “no value”.",
  drop: "Exclude: the whole row is removed from the clean table. Use with care.",
  winsorize: "Cap at the limit: a value that is too large becomes the maximum allowed value (and the same for the minimum).",
  dedupe: "Keep a single row among the duplicates.",
};

export const DERIVED_KIND_HELP_EN: Record<DerivedKind, string> = {
  lag_delta: "Difference with the same child's previous visit.\nExample: weight today − weight last week.",
  lag_pct: "Change in % compared with the previous visit.",
  gain_kgd: "Weight gain in grams per kg per day (CMAM follow-up). Needs a date or a number of days between visits.",
  first_by_id: "The value at the first visit (admission).",
  last_by_id: "The value at the last visit (discharge).",
  cut_bin: "Puts values into classes.\nExample: age in 6–11, 12–23, 24–59 months.",
  date_diff: "The number of days between two dates (length of stay, delay).",
  who_zscore:
    "Computes the WHO 2006 z-scores: height-for-age (HAZ), weight-for-age (WAZ), weight-for-height (WHZ), BMI (BMIZ) and MUAC (ACAZ).",
  cmam_status:
    "Nutritional status:\n• SAM if MUAC < 115 mm, WHZ < −3 or oedema\n• MAM if MUAC between 115 and 124 mm, or WHZ between −3 and −2\n• otherwise Normal.",
  formula: "A calculation you write yourself (like gen / egen in Stata).\nExample: if(missing(discharge_weight), 0, 1).",
};

export const VARIABLE_TYPE_HELP_EN: Record<VariableType, string> = {
  numeric: "Number: for calculations, ranges and z-scores.",
  categorical: "Category: one answer from a list (village, sex…). Used for counts.",
  text: "Free text (comments). Few checks possible.",
  date: "Date: for visit order and durations.",
  id: "Identifier: recognises each child or each questionnaire.",
  binary: "Yes / no (or 0 / 1): consent, oedema…",
};

export const VARIABLE_ROLE_LABEL_EN: Record<VariableRole, string> = {
  ID: "Identifier",
  Anthropometry: "Anthropometry",
  Demographic: "Demographics",
  Economic: "Economics",
  Socioeconomic: "Socio-economics",
  Outcome: "Outcome",
  Experimental: "Experimental",
  Ethics: "Ethics",
  Other: "Other",
};

export const VARIABLE_ROLE_HELP_EN: Record<VariableRole, string> = {
  ID: "What identifies each child: used to link visits and to fix a row.",
  Anthropometry: "The child's measurements: weight (kg), height (cm), MUAC (mm), oedema, z-scores.",
  Demographic: "The profile: age, sex, village, household…",
  Economic: "Income, spending, household assets.",
  Socioeconomic: "Education, social status, indices.",
  Outcome: "What the study wants to measure. Example: SAM / MAM status.",
  Experimental: "The group or treatment received (study arm, dose).",
  Ethics: "Consent, confidentiality.",
  Other: "Not classified yet.",
};
