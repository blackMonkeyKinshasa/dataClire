import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { tableFromRows } from "@/lib/engine/table";
import { buildReportModel } from "@/lib/engine/report-export";
import {
  ADVANCED_KINDS,
  computeChart,
  defaultSlots,
  eventOf,
  parseDay,
  pearson,
  slotOptions,
  tCritical,
} from "@/lib/engine/report-advanced";
import { chartGuide } from "@/lib/engine/chart-guide";
import { createSampleProject } from "@/lib/sample-data";
import type { CellValue, CodebookVariable, DataRow, Project, ReportBlock, VariableType } from "@/types";

function variable(name: string, type: VariableType, role: CodebookVariable["role"] = "Other"): CodebookVariable {
  return { name, label: name, type, role, missingValues: [] };
}

/** Projet minimal : codebook et table propre construits à la main. */
function projectWith(codebook: CodebookVariable[], rows: Array<Record<string, CellValue>>): Project {
  const base = createSampleProject();
  const table = tableFromRows(rows.map((row, index) => ({ _id: index + 1, _anomalies: [], _flags: [], ...row }) as DataRow));
  return { ...base, codebook, clean: { ...base.clean, table } };
}

const block = (kind: ReportBlock["kind"], patch: Partial<ReportBlock> = {}): ReportBlock => ({ id: "b", kind, ...patch });
const errors = (result: ReturnType<typeof computeChart>) => result.issues.filter((issue) => issue.level === "error");

describe("graphiques avancés : garde-fous", () => {
  const project = createSampleProject();

  it("n'offre jamais un identifiant, et filtre par type", () => {
    assert.ok(!slotOptions(project, "numeric").some((item) => item.name === "child_id"));
    assert.ok(slotOptions(project, "factor").every((item) => item.type === "categorical" || item.type === "binary"));
    assert.deepEqual(slotOptions(project, "date").map((item) => item.name), ["date_enquete"]);
  });

  it("refuse un identifiant, un mauvais type, une variable absente, deux fois la même", () => {
    assert.match(errors(computeChart(project, block("boxplot", { variable: "child_id" })))[0].text, /identifiant/);
    assert.match(errors(computeChart(project, block("boxplot", { variable: "village" })))[0].text, /numérique/);
    assert.match(errors(computeChart(project, block("boxplot", { variable: "disparue" })))[0].text, /n'existe plus/);
    assert.match(errors(computeChart(project, block("scatter", { variable: "whz", variable2: "whz" })))[0].text, /même variable/);
    assert.match(errors(computeChart(project, block("means", { variable: "whz" })))[0].text, /Choisissez/);
  });

  it("chaque graphique avancé a un mode d'emploi et des choix par défaut valides sur le projet d'exemple", () => {
    for (const kind of ADVANCED_KINDS) {
      const guide = chartGuide(kind);
      assert.ok(guide && guide.use && guide.limits.length >= 2, kind);
      const result = computeChart(project, block(kind, defaultSlots(project, kind)));
      // Le jeu d'exemple n'a ni GPS ni suivi : erreur lisible, jamais d'exception.
      if (kind === "map" || kind === "survival") {
        assert.ok(errors(result).length > 0, kind);
        continue;
      }
      if (kind === "zscore" || kind === "pyramid") continue; // 16 enfants : sous les seuils, testé plus bas
      assert.equal(errors(result).length, 0, `${kind} : ${errors(result).map((issue) => issue.text).join(" / ")}`);
      assert.ok(result.data && result.table, kind);
    }
  });
});

describe("graphiques avancés : calculs", () => {
  it("boîte à moustaches : quartiles, moustaches et points isolés", () => {
    const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 100];
    const project = projectWith([variable("x", "numeric")], values.map((x) => ({ x })));
    const result = computeChart(project, block("boxplot", { variable: "x" }));
    assert.equal(result.data?.kind, "boxplot");
    if (result.data?.kind !== "boxplot") return;
    const [group] = result.data.groups;
    assert.equal(group.median, 5.5);
    assert.equal(group.q1, 3.25);
    assert.equal(group.q3, 7.75);
    assert.equal(group.high, 9);
    assert.deepEqual(group.outliers, [100]);
  });

  it("moyennes : IC de Student, groupes d'une valeur exclus", () => {
    const rows = [
      ...[10, 12, 14].map((y) => ({ y, g: "A" })),
      ...[20, 22, 24, 26].map((y) => ({ y, g: "B" })),
      { y: 5, g: "C" },
    ];
    const project = projectWith([variable("y", "numeric"), variable("g", "categorical")], rows);
    const result = computeChart(project, block("means", { variable: "y", variable2: "g" }));
    assert.equal(result.data?.kind, "means");
    if (result.data?.kind !== "means") return;
    const a = result.data.groups.find((group) => group.group === "A")!;
    assert.equal(a.mean, 12);
    assert.ok(Math.abs(a.high - a.mean - 4.303 * (2 / Math.sqrt(3))) < 1e-9);
    assert.ok(!result.data.groups.some((group) => group.group === "C"));
    assert.ok(result.issues.some((issue) => /une seule valeur/.test(issue.text)));
  });

  it("corrélation de Pearson et droite", () => {
    const fit = pearson([1, 2, 3, 4], [2, 4, 6, 8])!;
    assert.equal(fit.r, 1);
    assert.equal(fit.slope, 2);
    assert.equal(fit.intercept, 0);
    assert.equal(pearson([1, 1, 1], [1, 2, 3]), null);
    assert.equal(tCritical(1), 12.706);
    assert.equal(tCritical(500), 1.96);
  });

  it("courbe dans le temps : dates lues, périodes vides comblées, dates illisibles signalées", () => {
    assert.equal(parseDay("2026-03-14"), Date.UTC(2026, 2, 14));
    assert.equal(parseDay("14/03/2026"), Date.UTC(2026, 2, 14));
    assert.equal(parseDay("31/02/2026"), null);
    const rows = ["2026-03-01", "2026-03-01", "2026-03-04", "pas une date"].map((d) => ({ d }));
    const project = projectWith([variable("d", "date")], rows);
    const result = computeChart(project, block("timeline", { variable: "d" }));
    assert.equal(result.data?.kind, "timeline");
    if (result.data?.kind !== "timeline") return;
    assert.equal(result.data.interval, "day");
    assert.deepEqual(result.data.periods.map((period) => period.count), [2, 0, 0, 1]);
    assert.ok(result.issues.some((issue) => /illisible/.test(issue.text)));
  });

  it("barres empilées : chaque barre fait 100 %", () => {
    const rows = [
      { v: "A", s: "MAS" },
      { v: "A", s: "Normal" },
      { v: "A", s: "Normal" },
      { v: "B", s: "MAS" },
    ];
    const project = projectWith([variable("v", "categorical"), variable("s", "categorical")], rows);
    const result = computeChart(project, block("stacked", { variable: "v", variable2: "s" }));
    if (result.data?.kind !== "stacked") return assert.fail("stacked");
    for (const bar of result.data.bars) {
      const total = Object.values(bar.shares).reduce((sum, value) => sum + value, 0);
      assert.ok(Math.abs(total - 100) < 1e-9);
    }
    assert.ok(result.issues.some((issue) => /Moins de 20/.test(issue.text)));
  });

  it("pyramide : exige exactement 2 modalités", () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ age: i, sexe: ["F", "M", "X"][i % 3] }));
    const three = projectWith([variable("age", "numeric"), variable("sexe", "categorical")], rows);
    assert.match(errors(computeChart(three, block("pyramid", { variable: "age", variable2: "sexe" })))[0].text, /exactement 2/);
    const two = projectWith([variable("age", "numeric"), variable("sexe", "categorical")], rows.map((row, i) => ({ ...row, sexe: i % 2 ? "M" : "F" })));
    const result = computeChart(two, block("pyramid", { variable: "age", variable2: "sexe", bandWidth: 10 }));
    if (result.data?.kind !== "pyramid") return assert.fail("pyramid");
    assert.equal(result.data.bands.length, 3);
    assert.equal(result.data.bands.reduce((sum, band) => sum + band.left + band.right, 0), 30);
  });

  it("carte : arrondi protecteur par défaut, (0 ; 0) et hors limites ignorés, alerte si trop précis", () => {
    const rows = [
      { lat: -4.32178, lon: 15.31245 },
      { lat: -4.32211, lon: 15.31301 },
      { lat: 0, lon: 0 },
      { lat: 120, lon: 15 },
    ];
    const project = projectWith([variable("lat", "numeric"), variable("lon", "numeric")], rows);
    const result = computeChart(project, block("map", { variable: "lat", variable2: "lon" }));
    if (result.data?.kind !== "map") return assert.fail("map");
    assert.equal(result.data.precision, 2);
    assert.deepEqual(result.data.points, [{ lat: -4.32, lon: 15.31, n: 2, group: undefined }]);
    assert.ok(result.issues.some((issue) => /\(0 ; 0\)/.test(issue.text)));
    assert.ok(result.issues.some((issue) => /hors limites/.test(issue.text)));
    const precise = computeChart(project, block("map", { variable: "lat", variable2: "lon", precision: 4 }));
    assert.ok(precise.issues.some((issue) => /ménage/.test(issue.text)));
  });

  it("z-scores : flags OMS exclus, variable qui n'en est pas un refusée", () => {
    const zs = Array.from({ length: 60 }, (_, i) => ({ z: ((i % 13) - 6) / 3 }));
    const project = projectWith([variable("z", "numeric")], [...zs, { z: 7 }]);
    const result = computeChart(project, block("zscore", { variable: "z" }));
    if (result.data?.kind !== "zscore") return assert.fail(errors(result).map((issue) => issue.text).join());
    assert.equal(result.data.n, 60);
    assert.ok(result.issues.some((issue) => /\[−5 ; 5\]/.test(issue.text)));
    const weights = projectWith([variable("poids", "numeric")], Array.from({ length: 40 }, (_, i) => ({ poids: 8 + i / 4 })));
    assert.match(errors(computeChart(weights, block("zscore", { variable: "poids" })))[0].text, /ne ressemble pas/);
  });

  it("Kaplan-Meier : survie et médiane, événements reconnus", () => {
    assert.equal(eventOf("Oui"), 1);
    assert.equal(eventOf("décédé"), 1);
    assert.equal(eventOf(0), 0);
    assert.equal(eventOf("peut-être"), null);
    const rows = [
      { t: 1, e: 1 },
      { t: 2, e: 0 },
      { t: 3, e: 1 },
      { t: 4, e: 1 },
      { t: 5, e: 0 },
    ];
    const project = projectWith([variable("t", "numeric"), variable("e", "binary")], rows);
    const result = computeChart(project, block("survival", { variable: "t", variable2: "e" }));
    if (result.data?.kind !== "survival") return assert.fail("survival");
    const [curve] = result.data.curves;
    // S(1) = 4/5 ; S(3) = 0,8 × 2/3 ; S(4) = S(3) × 1/2
    assert.ok(Math.abs(curve.steps[1].s - 0.8) < 1e-9);
    assert.ok(Math.abs(curve.steps[2].s - 0.8 * (2 / 3)) < 1e-9);
    assert.equal(curve.median, 4);
    const none = projectWith([variable("t", "numeric"), variable("e", "binary")], rows.map((row) => ({ ...row, e: 0 })));
    assert.match(errors(computeChart(none, block("survival", { variable: "t", variable2: "e" })))[0].text, /Aucun événement/);
  });

  it("matrice de corrélations : 2 variables au moins, « — » sous 10 paires", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ a: i, b: i * 2, c: i < 5 ? i : null }));
    const project = projectWith([variable("a", "numeric"), variable("b", "numeric"), variable("c", "numeric"), variable("id", "id", "ID")], rows);
    assert.ok(errors(computeChart(project, block("correlation", { variables: ["a"] }))).length);
    const result = computeChart(project, block("correlation", { variables: ["a", "b", "c", "id"] }));
    if (result.data?.kind !== "correlation") return assert.fail("correlation");
    assert.deepEqual(result.data.names, ["a", "b", "c"]);
    assert.equal(result.data.matrix[0][1].r, 1);
    assert.equal(result.data.matrix[0][2].r, null);
    assert.ok(result.issues.some((issue) => /Ignorée/.test(issue.text)));
  });

  it("100 000 lignes : calcul rapide et dessin plafonné", () => {
    const rows = Array.from({ length: 100_000 }, (_, i) => ({ x: i % 97, y: (i % 97) * 2 + (i % 5) }));
    const project = projectWith([variable("x", "numeric"), variable("y", "numeric")], rows);
    const start = performance.now();
    const result = computeChart(project, block("scatter", { variable: "x", variable2: "y" }));
    const elapsed = performance.now() - start;
    if (result.data?.kind !== "scatter") return assert.fail("scatter");
    assert.ok(result.data.points.length <= 3000);
    assert.equal(result.data.fit?.n, 100_000);
    assert.ok(elapsed < 1500, `${elapsed} ms`);
  });

  it("les exports reprennent tableau et phrases des nouveaux graphiques", () => {
    const base = createSampleProject();
    const project: Project = {
      ...base,
      report: {
        title: "t",
        subtitle: "",
        authors: "",
        groups: [],
        featuredVars: [],
        blocks: [
          { id: "box", kind: "boxplot", variable: "whz", variable2: "sexe" },
          { id: "comp", kind: "completeness", variables: ["whz", "pb_mm"] },
        ],
      },
    };
    const model = buildReportModel(project);
    const box = model.sections.find((section) => section.id === "box")!;
    assert.match(box.title, /Boîte à moustaches — whz × sexe/);
    assert.ok(box.table && box.table.rows.length >= 1);
    assert.ok(box.paragraphs.some((line) => /médiane/.test(line)));
    const comp = model.sections.find((section) => section.id === "comp")!;
    assert.deepEqual(comp.table?.rows.map((row) => row[0]).toSorted(), ["pb_mm", "whz"]);
  });
});
