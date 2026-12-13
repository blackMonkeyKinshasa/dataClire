import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as XLSX from "xlsx";
import {
  buildFieldIssues,
  fieldIssueTypes,
  fieldReportCsv,
  fieldReportXlsx,
  guessAgentColumn,
  guessDateColumn,
  guessIdColumn,
  sheetName,
  summarizeByAgent,
} from "@/lib/engine/field-report";
import { tableFromRows, tableToRows } from "@/lib/engine/table";
import { setLocale } from "@/lib/i18n";
import { createSampleProject } from "@/lib/sample-data";

function projectWithAgents() {
  setLocale("fr");
  const project = createSampleProject();
  const rows = tableToRows(project.raw).map((row, index) => ({ ...row, enqueteur: index < 8 ? "Awa" : "Jean" }));
  return { ...project, raw: tableFromRows(rows) };
}

describe("rapport des données aberrantes pour le terrain", () => {
  it("devine les colonnes enquêteur, identifiant et date", () => {
    const project = projectWithAgents();
    assert.equal(guessAgentColumn(project.raw.names), "enqueteur");
    assert.equal(guessAgentColumn(["start", "_submitted_by"]), "_submitted_by");
    assert.equal(guessAgentColumn(["superviseur", "nom_enqueteur"]), "nom_enqueteur");
    assert.equal(guessDateColumn(project.raw.names), "date_enquete");
    assert.equal(guessDateColumn(["date_naissance", "today"]), "today");
    assert.equal(guessIdColumn(project), "child_id");
  });

  it("une ligne par problème, avec la valeur saisie et quoi vérifier", () => {
    const project = projectWithAgents();
    const issues = buildFieldIssues(project, { agentVar: "enqueteur", idVar: "child_id", dateVar: "date_enquete" });
    const weight = issues.find((issue) => issue.id === "ENF-009" && issue.variable === "poids_kg");
    assert.ok(weight, "poids en grammes signalé");
    assert.equal(weight.value, "8100");
    assert.equal(weight.agent, "Jean");
    assert.equal(weight.date, "2026-03-04");
    assert.match(weight.check, /unité/);
    // L'âge 99 (code) et l'âge 72 (hors cible) partent au terrain.
    assert.ok(issues.some((issue) => issue.id === "ENF-008" && issue.variable === "age_mois"));
    // Doublon : les deux fiches.
    assert.ok(issues.filter((issue) => issue.id === "ENF-015").length >= 1);
    // Trié par enquêteur puis identifiant.
    assert.deepEqual([...new Set(issues.map((issue) => issue.agent))], ["Awa", "Jean"]);
  });

  it("une règle déjà réglée sur « Exclure » reste dans le rapport terrain", () => {
    const project = projectWithAgents();
    const consent = project.rules.find((rule) => rule.kind === "consent" || /consent/i.test(rule.name));
    assert.ok(consent);
    const dropped = { ...project, rules: project.rules.map((rule) => (rule.id === consent.id ? { ...rule, action: "drop" as const } : rule)) };
    const issues = buildFieldIssues(dropped, { agentVar: "enqueteur", idVar: "child_id" });
    assert.ok(issues.some((issue) => issue.id === "ENF-012" && issue.ruleId === consent.id));
  });

  it("filtre par type de problème", () => {
    const project = projectWithAgents();
    const types = fieldIssueTypes(project);
    assert.ok(types.length >= 3);
    const keep = new Set([types[0].rule.id]);
    const issues = buildFieldIssues(project, { agentVar: "enqueteur", ruleIds: keep });
    assert.ok(issues.length > 0);
    assert.ok(issues.every((issue) => issue.ruleId === types[0].rule.id));
  });

  it("Excel : synthèse + une feuille par enquêteur ; CSV protégé contre les formules", async () => {
    const project = projectWithAgents();
    const issues = buildFieldIssues(project, { agentVar: "enqueteur", idVar: "child_id" });
    const summary = summarizeByAgent(issues);
    assert.equal(summary.reduce((sum, item) => sum + item.issues, 0), issues.length);
    const book = XLSX.read(await fieldReportXlsx(issues, "Démo").arrayBuffer());
    assert.deepEqual(book.SheetNames, ["Synthèse", ...summary.map((item) => item.agent)]);
    const awa = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets.Awa);
    assert.equal(awa.length, summary.find((item) => item.agent === "Awa")?.issues);
    assert.ok("À vérifier" in awa[0]);

    const csv = fieldReportCsv([{ ...issues[0], value: "=HYPERLINK(\"x\")" }]);
    assert.match(csv, /'=HYPERLINK/);
  });

  it("noms de feuille valides et uniques", () => {
    const used = new Set<string>();
    assert.equal(sheetName("a/b:c", used), "a b c");
    assert.equal(sheetName("A/B:C", used), "A B C~2");
    assert.ok(sheetName("x".repeat(40), used).length <= 31);
  });
});
