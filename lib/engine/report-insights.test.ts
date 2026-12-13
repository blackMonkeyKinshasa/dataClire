import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildReportModel } from "@/lib/engine/report-export";
import { blockInsights, crosstabInsights, frequencyInsights, histogramInsights, subjectNoun } from "@/lib/engine/report-insights";
import { setLocale } from "@/lib/i18n";
import { createSampleProject } from "@/lib/sample-data";

describe("lecture automatique des graphiques", () => {
  it("sexe : part des filles et des garçons, en enfants pour la nutrition", () => {
    setLocale("fr");
    const project = createSampleProject();
    const [first] = frequencyInsights(project, "sexe");
    assert.equal(first, "Sur 16 enfants, 44 % sont de sexe féminin (7) et 56 % de sexe masculin (9).");
  });

  it("s'adapte au type de projet", () => {
    setLocale("fr");
    const project = { ...createSampleProject(), researchType: "clinique" as const };
    assert.match(frequencyInsights(project, "sexe")[0], /^Sur 16 patients/);
    assert.equal(subjectNoun("laboratoire"), "échantillons");
    assert.equal(subjectNoun("enquete", 1), "personne enquêtée");
    // Seuils OMS seulement pour la malnutrition infantile.
    assert.ok(!histogramInsights(project, "pb_mm").some((line) => /MAS/.test(line)));
    assert.ok(histogramInsights(createSampleProject(), "pb_mm").some((line) => /PB < 115 mm \(MAS par PB, n = 2\)/.test(line)));
  });

  it("statut MAS / MAM : prévalences et MAG", () => {
    setLocale("fr");
    const lines = frequencyInsights(createSampleProject(), "statut_nutri");
    assert.match(lines[0], /25 % sont en malnutrition aiguë sévère \(MAS, 4\)/);
    assert.match(lines[1], /MAG = MAS \+ MAM\) : 38 %/);
  });

  it("valeurs extrêmes signalées (poids en grammes)", () => {
    setLocale("fr");
    assert.ok(histogramInsights(createSampleProject(), "poids_kg").some((line) => line.startsWith("Attention : des valeurs extrêmes")));
    assert.ok(!histogramInsights(createSampleProject(), "pb_mm").some((line) => line.startsWith("Attention")));
  });

  it("tableau croisé : écart entre groupes, prudence si petits effectifs", () => {
    setLocale("fr");
    const lines = crosstabInsights(createSampleProject(), "village", "sexe");
    assert.match(lines[1], /de 33 % \(Mbanza-Ngungu, n = 6\) à 60 % \(Luozi, n = 5\)/);
    assert.match(lines[2], /prudence/);
  });

  it("anglais, désactivation par bloc et export", () => {
    setLocale("en");
    const project = createSampleProject();
    assert.equal(frequencyInsights(project, "sexe")[0], "Of 16 children, 44% are female (7) and 56% male (9).");
    const block = { id: "b", kind: "frequencies" as const, variable: "sexe" };
    assert.equal(blockInsights(project, { ...block, insights: false }).length, 0);
    const model = buildReportModel({ ...project, report: { title: "R", subtitle: "", authors: "", groups: [], featuredVars: [], blocks: [block] } });
    assert.ok(model.sections.some((section) => section.paragraphs.some((line) => line.startsWith("Of 16 children"))));
    setLocale("fr");
  });
});
