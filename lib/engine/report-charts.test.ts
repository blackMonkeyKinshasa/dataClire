import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chartXml, textBars, type ChartSpec } from "@/lib/engine/office-chart";
import { qualityReportMarkdown } from "@/lib/engine/report";
import { buildReportModel, reportDocx, reportPptx, reportXlsx } from "@/lib/engine/report-export";
import { reportPrintHtml } from "@/lib/engine/report-print";
import { histogramBins } from "@/lib/engine/stats";
import { createSampleProject } from "@/lib/sample-data";

/** Les noms de fichiers d'une archive ZIP sont stockés en clair dans ses en-têtes. */
async function zipNames(blob: Blob) {
  return Buffer.from(await blob.arrayBuffer()).toString("latin1");
}

describe("graphiques des rapports", () => {
  const project = createSampleProject();
  const model = buildReportModel(project);

  it("le modèle de rapport porte des graphiques (fréquences, croisé, histogramme, complétude)", () => {
    const withChart = model.sections.filter((section) => section.chart);
    assert.ok(withChart.length >= 4, `graphiques : ${withChart.length}`);
    for (const section of withChart) {
      const chart = section.chart!;
      assert.ok(chart.categories.length > 0);
      for (const serie of chart.series) assert.equal(serie.values.length, chart.categories.length);
    }
  });

  it("Word et PowerPoint embarquent des graphiques natifs avec leurs données", async () => {
    const docx = await zipNames(reportDocx(model));
    assert.ok(docx.includes("word/charts/chart1.xml"));
    assert.ok(docx.includes("word/embeddings/Microsoft_Excel_Worksheet1.xlsx"));
    const pptx = await zipNames(reportPptx(model));
    assert.ok(pptx.includes("ppt/charts/chart1.xml"));
    assert.ok(pptx.includes("ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx"));
  });

  it("PowerPoint : les tableaux sont de vrais tableaux (a:tbl), complets, sans texte « | »", async () => {
    // Archive sans compression (office-zip) : le XML des diapositives se lit en clair.
    const all = Buffer.from(await reportPptx(model).arrayBuffer()).toString("utf8");
    const slides = all.split("<p:sld ").slice(1);
    assert.ok(slides.some((slide) => slide.includes("<a:tbl>")));
    assert.ok(!slides.some((slide) => slide.includes("  |  ")));
    // Toutes les lignes du dictionnaire sont présentes (aucune coupure à 8–12 lignes).
    for (const variable of project.codebook) assert.ok(all.includes(`<a:t>${variable.name}</a:t>`), variable.name);
  });

  it("le XML de graphique en pourcentage reste bien formé (guillemets échappés)", () => {
    const spec: ChartSpec = {
      direction: "bar",
      title: "Complétude",
      categories: ["a", "b"],
      series: [{ name: "%", values: [100, 75] }],
      percent: true,
    };
    const xml = chartXml(spec);
    assert.ok(!/formatCode="0"/.test(xml), "guillemet non échappé dans formatCode");
    assert.match(xml, /formatCode="0&quot; %&quot;"/);
    // Barres horizontales : l'axe des valeurs croise en bas (catégories inversées).
    assert.match(xml, /<c:crosses val="max"\/>/);
  });

  it("le rapport Markdown dessine les graphiques en barres de texte", () => {
    const markdown = qualityReportMarkdown(project);
    assert.match(markdown, /## Graphiques/);
    assert.match(markdown, /█/);
    const bars = textBars({ direction: "bar", title: "t", categories: ["A", "B"], series: [{ name: "n", values: [4, 2] }] });
    const lines = bars.split("\n").filter((line) => line.includes("█"));
    assert.equal(lines.length, 2);
    assert.ok(lines[0].split("█").length > lines[1].split("█").length);
  });

  it("l'histogramme utilise des classes rondes", () => {
    const bins = histogramBins(project.clean.table, "pb_mm");
    assert.equal(bins[0].label, "80–90");
    assert.equal(bins.at(-1)!.label, "150–160");
    assert.equal(bins.reduce((sum, bin) => sum + bin.count, 0), 15);
  });
});

describe("rapports Excel et PDF", () => {
  const project = createSampleProject();
  const model = buildReportModel(project);

  it("Excel : vrais nombres, tableaux mis en forme et graphiques liés aux cellules", async () => {
    const text = Buffer.from(await reportXlsx(model).arrayBuffer()).toString("utf8");
    assert.ok(text.includes("xl/styles.xml"));
    assert.ok(text.includes("xl/charts/chart1.xml"));
    assert.ok(text.includes("xl/drawings/drawing1.xml"));
    // « Normal | 10 » : la modalité en texte, l'effectif en nombre.
    assert.match(text, /<t xml:space="preserve">Normal<\/t><\/is><\/c><c r="B\d+" s="4"><v>10<\/v><\/c>/);
    // Le graphique des fréquences lit la feuille du tableau, pas une copie.
    assert.match(text, /<c:f>'Fréquences — statut_nutri'!\$A\$\d+:\$A\$\d+<\/c:f>/);
    // Pourcentages : nombres au format « 0 % ».
    assert.match(text, /s="5"><v>100<\/v>/);
  });

  it("PDF / HTML : titres, tableaux et graphiques SVG, sur fond blanc", () => {
    const html = reportPrintHtml(model);
    assert.match(html, /^<!DOCTYPE html>/);
    assert.ok(html.includes("@page { size: A4"));
    const tables = html.match(/<table>/g)?.length ?? 0;
    const charts = html.match(/<svg /g)?.length ?? 0;
    assert.ok(tables >= 5, `tableaux : ${tables}`);
    assert.equal(charts, model.sections.filter((section) => section.chart).length);
    for (const section of model.sections) assert.ok(html.includes(`<h2>${section.title.replace(/&/g, "&amp;")}</h2>`), section.title);
    for (const variable of project.codebook) assert.ok(html.includes(`<td>${variable.name}</td>`), variable.name);
  });
});
