import { tr } from "@/lib/i18n";
import { buildEngine } from "@/lib/engine/engines";
import { inferCodebookFromTable } from "@/lib/engine/infer";
import { codebookForDerived } from "@/lib/engine/panel";
import { cleanFromRows } from "@/lib/engine/result";
import { tableFromRows, tableToRows } from "@/lib/engine/table";
import { applyPipeline, defaultRulesFromCodebook } from "@/lib/engine/wrangle";
import type { CellValue, CleaningRule, DataRow, DerivedVariable, Project, RuleEngineId } from "@/types";

/**
 * Projet démo : dépistage nutritionnel d'enfants de 6 à 59 mois (même contenu que
 * `public/samples/depistage_nutrition.csv`). Il illustre les cas typiques du terrain :
 * MAS par PB, par WHZ et par œdèmes, MAM, code « 99 » dans l'âge, PB « 999 »,
 * poids saisi en grammes, taille aberrante, enfant hors tranche d'âge, refus de
 * consentement et doublon. Un PB de 88 mm reste une vraie mesure (MAS), pas un code.
 */
const COLUMNS = [
  "child_id",
  "date_enquete",
  "village",
  "sexe",
  "age_mois",
  "poids_kg",
  "taille_cm",
  "pb_mm",
  "oedemes",
  "consentement",
] as const;

const VALUES: CellValue[][] = [
  ["ENF-001", "2026-03-02", "Kimpese", "M", 24, 11.8, 85, 148, false, 1],
  ["ENF-002", "2026-03-02", "Kimpese", "F", 18, 7.9, 76, 108, false, 1],
  ["ENF-003", "2026-03-02", "Kimpese", "M", 30, 10.2, 88, 121, false, 1],
  ["ENF-004", "2026-03-03", "Luozi", "F", 12, 7.2, 72, 129, true, 1],
  ["ENF-005", "2026-03-03", "Luozi", "M", 36, 10.4, 93, 127, false, 1],
  ["ENF-006", "2026-03-03", "Luozi", "F", 48, 14.6, 100, 152, false, 1],
  ["ENF-007", "2026-03-04", "Mbanza-Ngungu", "M", 99, 7.6, 70, 135, false, 1],
  ["ENF-008", "2026-03-04", "Mbanza-Ngungu", "F", 72, 16.5, 108, 150, false, 1],
  ["ENF-009", "2026-03-04", "Mbanza-Ngungu", "M", 15, 8100, 75, 131, false, 1],
  ["ENF-010", "2026-03-05", "Kimpese", "F", 27, 9.9, 84, 999, false, 1],
  ["ENF-011", "2026-03-05", "Kimpese", "M", 9, 6.1, 70, 88, false, 1],
  ["ENF-012", "2026-03-05", "Luozi", "F", 40, 12.0, 95, 136, false, 0],
  ["ENF-013", "2026-03-06", "Luozi", "M", 52, 16.0, 210, 158, false, 1],
  ["ENF-014", "2026-03-06", "Mbanza-Ngungu", "F", 7, 6.4, 65, 124, false, 1],
  ["ENF-015", "2026-03-06", "Mbanza-Ngungu", "M", 20, 9.4, 80, 133, false, 1],
  ["ENF-015", "2026-03-06", "Mbanza-Ngungu", "M", 20, 9.4, 80, 133, false, 1],
];

export const SAMPLE_FILENAME = "depistage_nutrition.csv";

function sampleRows(): DataRow[] {
  return VALUES.map((line, index) => {
    const row: DataRow = { _id: index + 1, _anomalies: [], _flags: [] };
    COLUMNS.forEach((name, col) => {
      row[name] = line[col];
    });
    return row;
  });
}

const duplicateRule = (): CleaningRule => ({
  id: "RULE_child_id_DUP",
  name: tr("Enfant enregistré deux fois (child_id)", "Child recorded twice (child_id)"),
  kind: "duplicate",
  targetVar: "child_id",
  action: "flag",
  params: { columns: ["child_id"] },
  active: true,
});

/** Moteurs nutrition appliqués comme à l'import (z-scores OMS, statut MAS / MAM). */
function withNutritionEngines(base: { codebook: ReturnType<typeof inferCodebookFromTable>; rules: CleaningRule[] }, rows: DataRow[]) {
  let { codebook, rules } = base;
  let derived: DerivedVariable[] = [];
  const applied: RuleEngineId[] = [];
  for (const engineId of ["who_zscore", "program_outcomes"] as RuleEngineId[]) {
    const preset = buildEngine(engineId, codebook, { idVar: "", orderVar: "" }, rows);
    const signatures = new Set(rules.map((rule) => `${rule.kind}|${rule.targetVar}|${JSON.stringify(rule.params)}`));
    const names = new Set(rules.map((rule) => rule.name));
    const added = preset.rules.filter(
      (rule) => !names.has(rule.name) && !signatures.has(`${rule.kind}|${rule.targetVar}|${JSON.stringify(rule.params)}`),
    );
    const known = new Set(derived.map((item) => item.name));
    derived = [...derived, ...preset.derived.filter((item) => !known.has(item.name))];
    rules = [...added, ...rules];
    codebook = codebookForDerived(codebook, derived);
    if (added.length || preset.derived.length) applied.unshift(engineId);
  }
  return { codebook, rules, derived, applied };
}

const SAMPLE_STAMP = "2026-03-07T10:00:00.000Z";

/** Identifiant fixe du projet de démonstration (le même dans chaque espace local). */
export const SAMPLE_PROJECT_ID = "proj_demo_nutrition";

export function createSampleProject(): Project {
  const rows = sampleRows();
  const raw = tableFromRows(rows);
  const inferred = inferCodebookFromTable(raw);
  const { codebook, rules, derived, applied } = withNutritionEngines(
    { codebook: inferred, rules: [...defaultRulesFromCodebook(inferred), duplicateRule()] },
    tableToRows(raw),
  );
  const clean = applyPipeline(rows, codebook, rules, derived);
  return {
    id: SAMPLE_PROJECT_ID,
    name: tr("Dépistage nutritionnel — enfants 6–59 mois", "Nutrition screening — children 6–59 months"),
    discipline: tr("Nutrition infantile", "Child nutrition"),
    researchType: "nutrition",
    description: tr(
      "Jeu d'exemple : dépistage PB / poids / taille dans trois villages (z-scores OMS 2006, statut MAS / MAM selon les seuils CMAM).",
      "Sample data: MUAC / weight / height screening in three villages (WHO 2006 z-scores, SAM / MAM status by CMAM cut-offs).",
    ),
    createdAt: SAMPLE_STAMP,
    updatedAt: SAMPLE_STAMP,
    dataset: {
      id: "ds_demo_nutrition",
      name: "depistage_nutrition",
      source: "sample",
      originalFilename: SAMPLE_FILENAME,
      rowCount: raw.rowCount,
      columnCount: inferred.length,
    },
    raw,
    clean: cleanFromRows(clean),
    codebook,
    rules,
    derived,
    appliedEngines: applied,
    patches: [],
    auditLog: [
      {
        id: "log_demo_import",
        timestamp: SAMPLE_STAMP,
        user: "Data_Manager",
        action: tr("Importation du dépistage (KoboToolbox)", "Screening import (KoboToolbox)"),
        details: tr(`${raw.rowCount} enfants, ${inferred.length} variables.`, `${raw.rowCount} children, ${inferred.length} variables.`),
      },
      {
        id: "log_demo_engines",
        timestamp: SAMPLE_STAMP,
        user: "Data_Manager",
        action: tr("Moteurs nutrition appliqués automatiquement", "Nutrition engines applied automatically"),
        details: tr("Z-scores OMS 2006 et statut MAS / MAM (PB, WHZ, œdèmes) préparés.", "WHO 2006 z-scores and SAM / MAM status (MUAC, WHZ, oedema) prepared."),
      },
    ],
    exportHistory: [],
    outlierMethod: "iqr",
    zThreshold: 3,
    iqrK: 1.5,
  };
}
