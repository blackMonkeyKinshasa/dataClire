/**
 * English help texts. Same shape as the French source in copy.ts (checked by TypeScript).
 * Writing rule: plain words, no unexplained jargon — what it is for, when to use it, an example.
 */
import type { Copy } from "@/lib/i18n";
import type { DerivedKind, ReportBlockKind, RuleAction, RuleEngineId, RuleKind, VariableRole, VariableType } from "@/types";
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
    whoMethod:
      "How to compute the z-scores.\n• WHO anthro (recommended): the method of the WHO software. Height-for-age and weight-for-age stop at 60 months.\n• zscore06 (Stata): gives the same numbers as the Stata command zscore06, useful to compare with an older analysis. It goes up to 61 months.\nWhere zscore06 writes 99 (cannot be computed), DataClira leaves the cell empty so that means are not distorted.",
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
    transform:
      "Changes every value of a column: grams → kg, metres → cm, years → months, or a calculation (÷, ×, +, round). Limit it to values above or below a threshold (e.g. only weights > 100 are in grams). Applied before corrections, z-scores and checks; can be undone and is included in the scripts.",
    regroup:
      "Merge several ways of writing the same answer into one.\nExample: “Feminin”, “F” and “femme” become “Féminin”.\nTick the answers, write the final answer, then click “Regroup”. Each answer can be undone, and the regrouping is carried into the Stata, R, Python and SPSS scripts.",
    combine:
      "Merge two (or more) columns into one: for each row, the first filled value is kept.\nExample: weight is in “poids_kg” for some children and in “poids_2” for others → a single “poids” column.\nAt the end you can delete the original columns (you are asked to confirm).",
    export:
      "Ticked: the column is part of the clean dataset (CSV / Excel export) and can appear in the report.\nUnticked: it stays in the project and is still used by rules and calculations, but it is neither exported nor shown in the report.",
    section:
      "The data dictionary describes each column: its readable name, its type, its limits and its non-response codes.\nEdit it, then click “Sync” to apply your changes to the data.",
    remove:
      "Delete this variable from the project. A window first tells you what will be removed with it (rules, calculations, corrections); nothing happens without your confirmation.",
    mapping:
      "Rename several columns at once with a file (old name → new name).\nHandy after a KoboToolbox export with very long names.\nThe file (CSV or Excel) has two columns: “actuel” and “nouveau” (from/to or old/new also work). The new name keeps its capital letters.",
    label: "The readable name of the column, shown in tables and in the report.\nExample: “MUAC (mm)” instead of pb_mm.",
    type: "What the column contains:\n• number (for calculations)\n• category (to count answers)\n• yes/no\n• date\n• identifier.",
    role:
      "What the column is for in the study: identifier, child measurement, profile (age, sex), outcome…\nIt sorts the column in the report. Calculations do not change.",
    minMax: "The smallest and largest possible values.\nA value outside is flagged (if the range rule is on).",
    sentinels: "The codes that mean “no answer”, separated by commas.\nExample: -99, 999, NA.",
  },
  report: {
    kpiPicker:
      "Choose the figures of the block: tick dataset ones (N, rows without issues, SAM / MAM / GAM…) or add a mean, a median or the % of an answer for a variable. Rename and reorder them; the exported report follows this choice.",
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
      "The kind of study you are running.\nDataClira then prepares the right checks and highlights the useful engines. Default: “Other kind of data” (general checks); pick your field for suited checks.",
    name: "Your project name. It appears in the project list and on exported files.",
    discipline: "The field of the study, in a few words. Only used to sort your projects.",
    description:
      "The aim of the study in one sentence. It is reused in the report.\nExample: “Household vaccination coverage survey, Kasongo district, March 2026”.",
    file: "Your data file: CSV or Excel, one row per child.\nUseful columns: age in months, sex, weight (kg), height (cm), MUAC (mm), oedema.\nWithout a file, the project is created empty. To try things out, pick the “Sample data” source.",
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
    numeric:
      "The distribution of the values of a numeric column, as bars.\n• Mean: the average value\n• Median: half of the children are below, half above\n• Standard deviation: the larger it is, the more spread out the values\n• Box (Q1 · Q3): half of the children have a value between these two numbers.\nAn isolated bar, far from the others, often signals a data-entry error.",
    frequencies:
      "How many times each answer appears.\nA very rare answer may be a typo (e.g. “Femal” instead of “Female”).",
    crosstab: "Cross two columns to count the combinations.\nExample: SAM / MAM / Normal status by sex.",
  },
  kpi: {
    rows:
      "The number of rows (children or visits) in the clean table.\nIf “Exclude” rules removed rows, their number is shown below.",
    variables: "The number of columns described in the dictionary, including computed columns (z-scores, status…).",
    completeness:
      "On average, the share of filled cells in each column.\n• 95% or more: good\n• 80 to 95%: to watch\n• below 80%: many empty cells.\nA column that is empty by design (e.g. “specify” when the answer is “no”) lowers this number without being an error.",
    clean:
      "The share of rows where no active rule flags a problem.\nThis is not a final quality grade: a flagged row can be right. Open the Data grid to see why.",
    anomalies:
      "The number of values flagged by the active rules (ranges, codes, duplicates, impossible z-scores…).\nCheck each one: correct the value, or keep it if it is true.",
  },
  panels: {
    importTitle:
      "Create a project from your data.\n1. Choose where the data come from (file, KoboToolbox or ODK).\n2. Give a name and the type of study.\n3. Click “Create and open the workbench”: DataClira guesses the dictionary and adds the basic checks.\nYour file is never changed: all the work is done on a copy.",
    importIssues:
      "Problems found in the file as imported: out-of-range values, non-response codes, duplicates…\nColoured cells in the table are the ones to check. Hover over them to read why.",
    pendingEstimates:
      "Values suggested by DataClira to replace empty or wrong cells (imputation).\nNothing is written until you accept. Decline if you are not sure.",
    script:
      "The cleaning done in DataClira, written as R, Stata, Python or SPSS code.\nWhat for: redo exactly the same work in another program, or show it to a reviewer.\nHow: pick the language, download the script and the data_raw.csv file, then run the script in the same folder.",
    audit:
      "The log of everything done on the project: import, rules added or turned off, corrections, merges, exports, with the date.\nIt cannot be erased: it is the proof of your method (useful for a thesis, an ethics committee or a funder).\nClick an entry to see what it changed; “Undo this change” puts the items back as they were (the undo itself is recorded).",
    exportQuality:
      "A last check before downloading: how many rows, how many problems are still open.\nOpen problems do not block the download, but check them first in the Data grid.",
    exportFile:
      "Download the clean table.\n• Treated CSV: the cleaned table, to open in Excel, Stata, R…\n• Dictionary: the description of each column.\nThe original raw file stays unchanged.",
    sources:
      "The file this project comes from, and its size.\nTo work on another file, create a new project. To add columns from another file, use “Merge another dataset” in the Dictionary.",
    fieldReport:
      "List of the forms to fix, for enumerators and supervisors.\n• One row per issue: ID, enumerator, date, value entered, what to check.\n• Excel: a summary sheet and one sheet per enumerator, with a “Fixed” column to fill in.\n• Pick the issues to send: an exclusion criterion (e.g. age outside 6–59 months) is not always an error to fix.\nThe file holds no children's names, only the chosen ID.",
    sync:
      "For a project created from KoboToolbox or ODK Central: fetches the form's new responses without losing anything.\n• Kept: dictionary, rules, Data grid corrections (tied to the submission ID), transforms, report.\n• The token can stay on this computer, encrypted (AES-256). It is never put in the project or in exports.\n• Automatic: every 5 to 60 minutes, while the project is open in this browser.",
    reportWriter:
      "Build the final report from blocks: key figures, charts, tables and text.\nAdd a block with “+”, drag it to change the order, write your interpretation in the paragraphs, then export to Word, PowerPoint, Excel, HTML or PDF.",
  },
  matrix: {
    treatType:
      "Pick an issue type, then: “Exclude these rows” for an exclusion criterion (consent refused, age outside 6–59 months, identifier not found); “Set to missing” for an implausible value (z-score outside the WHO range, implausible height): the value is emptied and the child stays. The choice applies to the whole rule, can be changed in the Rules engine and is written into the scripts. To fix a typing error, click the cell instead.",
  },
  ruleList: {
    item:
      "A rule checks one column at every cleaning.\nThe name says what it checks; “Target” is the column checked.",
    action:
      "What the rule does when a value is a problem:\n• Flag only: the value stays, it is marked (the safest)\n• Recode to NA: the value is emptied\n• Cap (winsorize): replaced by the allowed minimum or maximum\n• Exclude the row: the whole row is removed from the clean table\n• Remove the duplicate: only one row is kept among duplicates.",
    active:
      "Ticked: the rule is applied.\nUnticked: the rule is set aside without being deleted. Useful to see what a rule changes.",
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

export const ENGINE_HELP_EN: Record<RuleEngineId, string> = {
  who_zscore:
    "What for: know whether a child is wasted, short for age or underweight, by comparing with the WHO reference children.\nWhat it needs: sex, age, weight (kg), height (cm); MUAC and oedema if you have them.\nWhat it adds: the columns haz (height-for-age), waz (weight-for-age), whz (weight-for-height), bmiz, acaz, the SAM / MAM status, and checks that flag impossible z-scores (e.g. WHZ < −5).\nHow to read: a z-score below −2 = moderate, below −3 = severe.",
  nutrition:
    "What for: follow a child seen several times (CMAM programme, cohort).\nWhat it needs: the child's identifier and the visit (or date), chosen at the top of the catalogue.\nWhat it adds: checks of double measurements (weight, height, MUAC measured twice), change between two visits, weight gain in g/kg/day, values at admission and discharge.",
  program_outcomes:
    "What for: classify each child and check the end of their treatment.\nWhat it adds: the status SAM (MUAC < 115 mm, WHZ < −3 or oedema), MAM (MUAC 115–124 mm or WHZ between −3 and −2) or Normal, and discharge checks: discharge before admission, stay longer than 180 days, outcome “cured” with a date of death…",
  rutf:
    "What for: check the therapeutic food sachets (RUTF / Plumpy'Nut).\nWhat it adds: plausible number of sachets (0 to 150), sachets eaten never above sachets given, no sachets recorded when the child received no RUTF.",
  adverse_events:
    "What for: clinical trials. If an adverse event (illness, reaction…) is recorded, everything must be filled in: description, date, severity. The date must come after inclusion.",
  id_corrections:
    "What for: correct one value on one row, for example a mistyped identifier.\nNothing is guessed: you say which row (by its value in a column) and which new value. You can also import a list of corrections as CSV.",
  vitals:
    "What for: spot impossible vital signs (pulse, blood pressure, temperature, SpO₂ saturation, breathing, BMI).\nA value outside the limits is flagged, not deleted.",
  blood_pressure:
    "What for: check blood pressure. The upper (systolic) value must be higher than the lower (diastolic) one, with a normal gap of 20 to 80 mmHg.",
  clinical_dates:
    "What for: check the order of dates (birth before visit, admission before discharge) and compute age from the dates when possible.",
  skip_logic:
    "What for: in a questionnaire, when a filter question is answered “No”, the following questions must stay empty.\nExample: “Received a treatment? = No” → “Which treatment?” must be empty. An answer there is flagged.",
  survey_likert:
    "What for: check agreement or satisfaction scores. They must stay between 1 and 5 (or 1 and 7 if the column name says so).",
  digit_heaping:
    "What for: spot rounded measurements. If too many MUAC or height values end in 0 or 5, the enumerator probably rounded instead of reading the exact value.\nUse it to judge the quality of field work.",
  lab_lod:
    "What for: laboratory results. Spots results written “< threshold” or below the detection limit, which are not real numbers.",
};

export const REPORT_BLOCK_HELP_EN: Record<ReportBlockKind, string> = {
  heading: "A title to separate the parts of the report (e.g. “Results”).",
  text: "A paragraph you write: context, method, interpretation of the figures.",
  kpis: "The key figures, your choice: N, columns, rows without problems, SAM / MAM / GAM, or a mean or a % on any variable (“Choose indicators” button). Put it at the start of the report.",
  completeness: "For each column, the share of filled cells. Shows the reader the quality of data collection.",
  histogram:
    "The distribution of a measurement (age, MUAC, WHZ…) as bars. Useful to see whether values look normal or whether many children are below a cut-off.",
  frequencies: "How many children per answer, as a count and %. Example: SAM / MAM / Normal status, village, sex.",
  crosstab:
    "Crosses two columns. Example: nutrition status by sex or by village. Shows where malnutrition is highest.",
  stacked: "The share of each answer within each group, each bar being 100%. Example: SAM / MAM / normal by village.",
  boxplot: "Compares a measurement across groups: median, quartiles and isolated values. Example: weight by trial arm.",
  means: "The mean of a measurement per group with its 95% confidence interval. Example: blood sugar by treatment.",
  scatter: "The link between two measurements, with the trend line and r coefficient. Example: height and weight.",
  timeline: "The number of records per day, week or month, and optionally the mean of a measurement. Example: collection progress.",
  pyramid: "The age and sex breakdown of the sample.",
  map: "Records placed by their GPS coordinates, rounded to protect households.",
  zscore: "The distribution of a z-score (WHZ, HAZ, WAZ) compared with the WHO reference curve.",
  survival: "The share of subjects still free of the event over follow-up (Kaplan-Meier). For clinical trials and cohorts.",
  correlation: "Correlation coefficients between several measurements, as a heat map.",
  codebook: "The list of columns with their readable name and type. Serves as an appendix to the report.",
  rules: "The list of checks applied to the data. Proves to the reader that the data were cleaned, and how.",
};
