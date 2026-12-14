/**
 * Test de bout en bout du moteur : import → dictionnaire → règles → EDA →
 * rapport (Markdown, Word, PowerPoint, Excel) → scripts → export du tableau nettoyé.
 *
 * Deux jeux : l'exemple CSV livré (`public/samples/kobo_wave1.csv`) et un export
 * Kobo réel de 100 lignes (`tmp/kobo-sample-100.xlsx`, hors Git : sauté s'il manque).
 *
 * Avec `DATACLIRA_E2E_OUT=<dossier>`, les fichiers produits (CSV/XLSX avant-après,
 * rapports, scripts, synthèse `avant-apres.md`) sont écrits dans ce dossier.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { generateScript } from "@/lib/engine/codegen";
import { inferCodebookFromTable } from "@/lib/engine/infer";
import { matrixToTable, parseFileToTable, tableToCsvParts, tableToXlsx } from "@/lib/engine/parse";
import { qualityReportMarkdown } from "@/lib/engine/report";
import { buildReportModel, reportDocx, reportPptx, reportXlsx } from "@/lib/engine/report-export";
import {
  allIndices,
  cleanFromRows,
  cleanRowCount,
  compliantIndices,
  materializeRow,
} from "@/lib/engine/result";
import { completeness, crosstab, describeNumeric, frequencyTable, histogramBins } from "@/lib/engine/stats";
import type { ColumnarTable } from "@/lib/engine/table";
import { applyPipelineToTable, defaultRulesFromCodebook } from "@/lib/engine/wrangle";
import { SURVEY_CODEBOOK as SAMPLE_CODEBOOK, SURVEY_RULES as SAMPLE_RULES } from "@/lib/engine/fixtures/kobo-wave1";
import type { CleaningRule, CodeLang, CodebookVariable, Project } from "@/types";

const ROOT = path.resolve(__dirname, "../..");
const OUT = process.env.DATACLIRA_E2E_OUT;

function save(name: string, content: string | Uint8Array) {
  if (!OUT) return;
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, name), content);
}

async function saveBlob(name: string, blob: Blob) {
  save(name, new Uint8Array(await blob.arrayBuffer()));
}

/** Même chemin que l'import navigateur (matrice → table colonnaire), sans le flux `File` de PapaParse. */
function importCsv(file: string): ColumnarTable {
  const text = readFileSync(path.join(ROOT, file), "utf8");
  const matrix = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" }).data;
  return matrixToTable(matrix[0], matrix.slice(1));
}

function makeProject(
  name: string,
  raw: ColumnarTable,
  codebook: CodebookVariable[],
  rules: CleaningRule[],
): Project {
  const clean = cleanFromRows(applyPipelineToTable(raw, { codebook, rules }));
  return {
    id: `proj_${name}`,
    name,
    discipline: "Santé publique",
    description: "Test de bout en bout",
    createdAt: "2026-12-12T00:00:00.000Z",
    updatedAt: "2026-12-12T00:00:00.000Z",
    dataset: {
      id: `ds_${name}`,
      name,
      source: "csv",
      originalFilename: `${name}.csv`,
      rowCount: raw.rowCount,
      columnCount: codebook.length,
    },
    raw,
    clean,
    codebook,
    rules,
    derived: [],
    appliedEngines: [],
    patches: [],
    imputations: [],
    auditLog: [],
    exportHistory: [],
    outlierMethod: "iqr",
    zThreshold: 3,
    iqrK: 1.5,
  };
}

function isZip(bytes: Uint8Array) {
  return bytes[0] === 0x50 && bytes[1] === 0x4b; // « PK »
}

function fmt(value: number | null | undefined) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/** Tableau Markdown : brut → traité → conforme (lignes sans anomalie). */
function statsTable(project: Project, vars: string[]) {
  const compliant = Array.from(compliantIndices(project.clean), (index) => materializeRow(project.clean, index));
  const stages: Array<[string, Parameters<typeof describeNumeric>[0]]> = [
    ["brut", project.raw],
    ["traité", project.clean.table],
    ["conforme", compliant],
  ];
  const lines = [
    "| Variable | Étape | N valides | Manquants | Min | Max | Moyenne |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const name of vars) {
    for (const [label, source] of stages) {
      const d = describeNumeric(source, name);
      lines.push(`| \`${name}\` | ${label} | ${d.n} | ${d.missing} | ${fmt(d.min)} | ${fmt(d.max)} | ${fmt(d.mean)} |`);
    }
  }
  return lines.join("\n");
}

async function exportEverything(prefix: string, project: Project, rawCsvName?: string) {
  const columns = project.codebook.map((variable) => variable.name);

  // Tableau nettoyé : « traité » (toutes les lignes) et « conforme » (sans anomalie).
  const treatedCsv = tableToCsvParts(project.clean.table, allIndices(project.clean), columns).join("");
  const compliantCsv = tableToCsvParts(project.clean.table, compliantIndices(project.clean), columns).join("");
  const compliantXlsx = tableToXlsx(project.clean.table, compliantIndices(project.clean), columns);

  const markdown = qualityReportMarkdown(project);
  const model = buildReportModel(project);
  const docx = reportDocx(model);
  const pptx = reportPptx(model);
  const xlsxReport = reportXlsx(model);
  const scripts = Object.fromEntries(
    (["r", "stata", "python", "spss"] as CodeLang[]).map((lang) => [
      lang,
      generateScript(project.rules, project.codebook, lang, project.derived, project.patches, {
        sourceColumns: project.raw.names,
      }),
    ]),
  ) as Record<CodeLang, string>;

  if (rawCsvName) save(`${prefix}_0_brut.csv`, readFileSync(path.join(ROOT, rawCsvName)));
  save(`${prefix}_1_traite.csv`, treatedCsv);
  save(`${prefix}_2_conforme.csv`, compliantCsv);
  await saveBlob(`${prefix}_2_conforme.xlsx`, compliantXlsx);
  save(`${prefix}_rapport_audit.md`, markdown);
  await saveBlob(`${prefix}_rapport.docx`, docx);
  await saveBlob(`${prefix}_rapport.pptx`, pptx);
  await saveBlob(`${prefix}_rapport.xlsx`, xlsxReport);
  save(`${prefix}_script.R`, scripts.r);
  save(`${prefix}_script.do`, scripts.stata);
  save(`${prefix}_script.py`, scripts.python);
  save(`${prefix}_script.sps`, scripts.spss);

  return { treatedCsv, compliantCsv, compliantXlsx, markdown, model, docx, pptx, xlsxReport, scripts };
}

// ---------------------------------------------------------------------------
// Scénario 1 : jeu d'exemple CSV (6 lignes, anomalies connues)
// ---------------------------------------------------------------------------

describe("E2E · jeu d'exemple kobo_wave1.csv", async () => {
  const raw = importCsv("public/samples/kobo_wave1.csv");

  it("1. import : 6 lignes × 11 colonnes, valeurs typées", () => {
    assert.equal(raw.rowCount, 6);
    assert.equal(raw.names.length, 11);
    assert.equal(describeNumeric(raw, "age").min, -99);
    assert.equal(describeNumeric(raw, "age").max, 142);
    assert.equal(describeNumeric(raw, "income_usd").max, 99999);
  });

  it("2. dictionnaire inféré : types et rôles plausibles", () => {
    const inferred = inferCodebookFromTable(raw);
    const byName = Object.fromEntries(inferred.map((variable) => [variable.name, variable]));
    assert.equal(byName.uuid.type, "id");
    assert.equal(byName.subject_id.type, "id");
    assert.equal(byName.age.type, "numeric");
    assert.equal(byName.consent_given.type, "binary");
    assert.equal(byName.consent_given.role, "Ethics");
    assert.equal(byName.survey_date.type, "date");
  });

  it("2b. règles par défaut (sans configuration) : âge lu en mois (6–59), -99 et 142 hors plage", () => {
    const inferred = inferCodebookFromTable(raw);
    const age = inferred.find((variable) => variable.name === "age")!;
    // Focus malnutrition : un « age » sans unité est un âge en mois d'enfant de 6 à 59 mois.
    assert.equal(age.min, 6);
    assert.equal(age.max, 59);
    const rules = defaultRulesFromCodebook(inferred);
    const project = makeProject("defaut", raw, inferred, rules);
    // Refus de consentement + deux âges hors population cible (-99 : trop peu de lignes pour un code sûr).
    assert.equal(project.clean.anomalyTotal, 3);
    assert.equal(describeNumeric(project.clean.table, "age").min, -99);
  });

  // Configuration « chercheur » : celle du projet démo (sentinelles, plage, IQR, consentement, doublons).
  const project = makeProject("kobo_wave1", raw, SAMPLE_CODEBOOK, SAMPLE_RULES);

  it("3. règles : chaque anomalie connue est traitée", () => {
    const rows = Array.from({ length: project.clean.table.rowCount }, (_, index) =>
      materializeRow(project.clean, index),
    );
    const byId = Object.fromEntries(rows.map((row) => [row._id, row]));
    // -99 → NA (sentinelle)
    assert.equal(byId[2].age, null);
    assert.ok(byId[2]._flags.includes("missing:age"));
    // âge 142 hors plage + revenu 99999 outlier IQR
    assert.ok(byId[3]._flags.includes("range:age"));
    assert.ok(byId[3]._flags.includes("outlier:income_usd"));
    // refus de consentement
    assert.ok(byId[4]._flags.includes("equals:consent_given"));
    // doublon PART-1005
    assert.ok(byId[6]._flags.includes("duplicate"));
    assert.deepEqual(byId[1]._anomalies, []);
    assert.deepEqual(byId[5]._anomalies, []);
    assert.equal(project.clean.anomalyTotal, 4);
    assert.equal(cleanRowCount(project.clean), 3);
  });

  it("4. EDA : complétude, descriptives, fréquences, histogramme, tableau croisé", () => {
    const age = SAMPLE_CODEBOOK.find((variable) => variable.name === "age")!;
    // La complétude applique déjà les sentinelles du dictionnaire : -99 compte comme manquant.
    assert.equal(completeness(raw, age), 83);
    assert.equal(completeness(project.clean.table, age), 83);
    const after = describeNumeric(project.clean.table, "age");
    assert.equal(after.n, 5);
    assert.equal(after.min, 28);
    const freq = frequencyTable(project.clean.table, "country");
    assert.equal(freq[0].label, "Kenya");
    assert.equal(freq[0].count, 3);
    const bins = histogramBins(project.clean.table, "income_usd", 4);
    assert.equal(bins.reduce((sum, bin) => sum + bin.count, 0), 6);
    const cross = crosstab(project.clean.table, "gender", "treatment_group");
    assert.ok(cross);
  });

  it("5-6. rapport (MD, Word, PowerPoint, Excel), scripts et export du tableau nettoyé", async () => {
    const out = await exportEverything("demo", project, "public/samples/kobo_wave1.csv");

    // Rapport d'audit Markdown
    assert.match(out.markdown, /Observations \(N\) \| 6/);
    assert.match(out.markdown, /Lignes sans anomalie \| 3 \(50\.0%\)/);
    assert.match(out.markdown, /Anomalies détectées \| 4/);

    // Rapport bureautique : archives OOXML valides
    assert.ok(out.model.sections.length >= 5);
    for (const blob of [out.docx, out.pptx, out.xlsxReport]) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      assert.ok(bytes.length > 1000);
      assert.ok(isZip(bytes));
    }

    // Scripts : une instruction par règle active
    assert.match(out.scripts.r, /mutate\(age = ifelse\(age %in% c\(-99, 999\), NA, age\)\)/);
    assert.match(out.scripts.python, /df\["age"\] = df\["age"\]\.replace\(\[-99, 999\], np\.nan\)/);
    assert.match(out.scripts.stata, /replace age = \. if inlist\(age, -99, 999\)/);
    assert.match(out.scripts.spss, /RECODE age \(-99 999 = SYSMIS\)\./);

    // Tableau conforme : 3 lignes, sans -99 ni 142, consentement refusé et doublon exclus
    const parsed = Papa.parse<Record<string, string>>(out.compliantCsv, { header: true }).data;
    assert.equal(parsed.length, 3);
    assert.deepEqual(
      parsed.map((row) => row.subject_id),
      ["PART-1001", "PART-1002", "PART-1005"],
    );
    assert.equal(parsed[1].age, "");
    // Tableau traité : 6 lignes, l'âge -99 recodé en vide
    const treated = Papa.parse<Record<string, string>>(out.treatedCsv, { header: true }).data;
    assert.equal(treated.length, 6);
    assert.ok(!out.treatedCsv.includes(",-99,"));

    // Relecture du XLSX exporté
    const workbook = XLSX.read(new Uint8Array(await out.compliantXlsx.arrayBuffer()), { type: "array" });
    const sheet = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[workbook.SheetNames[0]]);
    assert.equal(sheet.length, 3);
    assert.equal(sheet[0].age, 34);

    save(
      "demo_avant_apres.md",
      [
        "## Jeu d'exemple `kobo_wave1.csv`",
        "",
        `Lignes : ${raw.rowCount} → ${project.clean.table.rowCount} traitées, **${cleanRowCount(project.clean)} conformes** · anomalies : ${project.clean.anomalyTotal}`,
        "",
        statsTable(project, ["age", "income_usd", "score_satisfaction"]),
      ].join("\n"),
    );
  });
});

// ---------------------------------------------------------------------------
// Scénario 2 : export Kobo réel (100 lignes, 133 colonnes, XLSX)
// ---------------------------------------------------------------------------

// Fichier réel gardé hors de Git (données de terrain) : le scénario est sauté sans lui.
const KOBO_SAMPLE = path.join(ROOT, "tmp/kobo-sample-100.xlsx");

describe("E2E · export Kobo réel kobo-sample-100.xlsx", { skip: !existsSync(KOBO_SAMPLE) && "tmp/kobo-sample-100.xlsx absent (hors Git)" }, async () => {
  const buffer = readFileSync(KOBO_SAMPLE);
  const { table: raw, totalRows } = await parseFileToTable(
    new File([buffer], "kobo-sample-100.xlsx"),
    100_000,
  );

  const AGE = "age_du_participant_en_mois";
  const WEIGHT = "poids_kg";
  const HEIGHT = "taille_cm";
  const MUAC = "périmètre_brachial_pb_mm";
  const FEVER = "pendant_combien_de_jour_l_enfant_a_t_il_fait_la_fièvre";

  it("1. import Excel : 100 lignes, colonnes normalisées", () => {
    assert.equal(totalRows, 100);
    assert.equal(raw.rowCount, 100);
    assert.ok(raw.names.length > 100);
    assert.ok(raw.names.includes(WEIGHT));
    assert.equal(describeNumeric(raw, WEIGHT).max, 9800);
    assert.equal(describeNumeric(raw, FEVER).max, 999);
  });

  const inferred = inferCodebookFromTable(raw);

  it("2. dictionnaire inféré", () => {
    const byName = Object.fromEntries(inferred.map((variable) => [variable.name, variable]));
    assert.equal(byName[WEIGHT].type, "numeric");
    assert.equal(byName[HEIGHT].type, "numeric");
    assert.equal(byName.uuid.type, "id");
    assert.ok(byName[FEVER].missingValues.includes(999), "999 détecté comme sentinelle");
  });

  // Configuration chercheur : règles par défaut + règles métier nutrition.
  const rules: CleaningRule[] = [
    ...defaultRulesFromCodebook(inferred),
    {
      id: "k-sentinel-fever",
      name: "Code 999 = non renseigné (fièvre)",
      kind: "sentinel",
      targetVar: FEVER,
      action: "recode_missing",
      params: { values: [999] },
      active: true,
    },
    {
      id: "k-range-age",
      name: "Âge 6–59 mois",
      kind: "range",
      targetVar: AGE,
      action: "flag",
      params: { min: 6, max: 59 },
      active: true,
    },
    {
      id: "k-range-weight",
      name: "Poids plausible 2–30 kg",
      kind: "range",
      targetVar: WEIGHT,
      action: "flag",
      params: { min: 2, max: 30 },
      active: true,
    },
    {
      id: "k-range-height",
      name: "Taille plausible 45–120 cm",
      kind: "range",
      targetVar: HEIGHT,
      action: "flag",
      params: { min: 45, max: 120 },
      active: true,
    },
    {
      id: "k-required-height",
      name: "Taille obligatoire",
      kind: "required",
      targetVar: HEIGHT,
      action: "flag",
      params: {},
      active: true,
    },
    {
      id: "k-dup-uuid",
      name: "Doublons de soumission",
      kind: "duplicate",
      targetVar: "uuid",
      action: "flag",
      params: { columns: ["uuid"] },
      active: true,
    },
  ];
  const project = makeProject("kobo_100", raw, inferred, rules);

  it("3. règles : poids en grammes et code 999 traités", () => {
    const after = describeNumeric(project.clean.table, FEVER);
    assert.ok((after.max ?? 0) < 999, "999 recodé en NA");
    const weightFlagged = Array.from({ length: project.clean.table.rowCount }, (_, index) =>
      materializeRow(project.clean, index),
    ).filter((row) => row._flags.includes(`range:${WEIGHT}`));
    assert.ok(weightFlagged.length >= 1);
    for (const row of weightFlagged) assert.ok((row[WEIGHT] as number) > 30);
    assert.ok(project.clean.anomalyTotal > 0);
    assert.ok(cleanRowCount(project.clean) < 100);
  });

  it("4-6. EDA, rapport et export conforme sans poids aberrant", async () => {
    const out = await exportEverything("kobo100", project);
    assert.match(out.markdown, /Observations \(N\) \| 100/);
    for (const blob of [out.docx, out.pptx, out.xlsxReport]) {
      assert.ok(isZip(new Uint8Array(await blob.arrayBuffer())));
    }
    const parsed = Papa.parse<Record<string, string>>(out.compliantCsv, { header: true }).data;
    assert.equal(parsed.length, cleanRowCount(project.clean));
    for (const row of parsed) {
      const weight = Number(row[WEIGHT]);
      assert.ok(!(weight > 30), `poids aberrant exporté : ${row[WEIGHT]}`);
      assert.notEqual(row[HEIGHT], "");
    }

    const reasons = new Map<string, number>();
    for (let index = 0; index < project.clean.table.rowCount; index += 1) {
      for (const message of materializeRow(project.clean, index)._anomalies) {
        const key = message.replace(/=.*$/, "");
        reasons.set(key, (reasons.get(key) ?? 0) + 1);
      }
    }
    save(
      "kobo100_avant_apres.md",
      [
        "## Export Kobo réel `kobo-sample-100.xlsx`",
        "",
        `Lignes : ${raw.rowCount} → ${project.clean.table.rowCount} traitées, **${cleanRowCount(project.clean)} conformes** · anomalies : ${project.clean.anomalyTotal}`,
        "",
        statsTable(project, [AGE, WEIGHT, HEIGHT, MUAC, FEVER]),
        "",
        "Lignes non conformes par motif :",
        "",
        "| Motif | Lignes |",
        "| --- | --- |",
        ...[...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([key, count]) => `| ${key} | ${count} |`),
        "",
        "« traité » = toutes les lignes après recodage ; « conforme » = lignes sans anomalie (fichier exporté).",
      ].join("\n"),
    );
  });
});
