import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { blockKpis, kpiLabel, kpiRows, kpiValue, newKpi } from "@/lib/engine/report-kpis";
import { projectForExport } from "@/lib/engine/dataset-export";
import { buildReportModel } from "@/lib/engine/report-export";
import { createSampleProject } from "@/lib/sample-data";
import { setLocale } from "@/lib/i18n";
import type { ReportBlock } from "@/types";

setLocale("fr");
const project = createSampleProject();
const numeric = project.codebook.find((variable) => variable.type === "numeric")!.name;

describe("bloc Indicateurs au choix", () => {
  it("par défaut : N, P, lignes sans anomalie, règles actives", () => {
    const block: ReportBlock = { id: "b", kind: "kpis" };
    assert.deepEqual(
      blockKpis(block).map((kpi) => kpi.kind),
      ["n", "p", "clean", "rules"],
    );
    assert.equal(kpiRows(project, block)[0][1], String(project.clean.table.rowCount));
  });

  it("prévalences, moyenne, part d'une réponse, libellé personnalisé, ordre gardé", () => {
    const block: ReportBlock = {
      id: "b",
      kind: "kpis",
      kpis: [
        newKpi("gam"),
        { ...newKpi("mean", numeric), label: "Poids moyen" },
        newKpi("share", "sexe", "F"),
        newKpi("mean", "colonne_inconnue"),
      ],
    };
    const rows = kpiRows(project, block);
    assert.equal(rows[0][1], "37,5 %");
    assert.equal(rows[1][0], "Poids moyen");
    assert.match(rows[1][1], /^\d/);
    assert.match(rows[2][0], /= « F » \(%\)$/);
    assert.match(rows[2][1], / %$/);
    // variable absente : « — », jamais d'erreur
    assert.equal(rows[3][1], "—");
    assert.equal(kpiLabel(project, newKpi("p")), "Variables (P)");
  });

  it("exports : le tableau suit le choix ; une colonne décochée retire son indicateur", () => {
    const block: ReportBlock = { id: "kpi_block", kind: "kpis", kpis: [newKpi("n"), newKpi("mean", numeric)] };
    const withReport = { ...project, report: { title: "T", subtitle: "", authors: "", groups: [], featuredVars: [], blocks: [block] } };
    const section = buildReportModel(withReport).sections[0];
    assert.equal(section.table?.rows.length, 2);
    assert.equal(section.table?.rows[0][1], kpiValue(project, block.kpis![0]));

    const hidden = {
      ...withReport,
      codebook: withReport.codebook.map((variable) => (variable.name === numeric ? { ...variable, exported: false } : variable)),
    };
    const exported = buildReportModel(projectForExport(hidden)).sections[0];
    assert.equal(exported.table?.rows.length, 1);
  });
});
