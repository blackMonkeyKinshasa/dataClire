import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RULE_ENGINES } from "@/lib/engine/engines";
import { inferCodebookFromTable } from "@/lib/engine/infer";
import {
  DEFAULT_RESEARCH_TYPE,
  RESEARCH_TYPES,
  researchTypeMeta,
  usesChildNutritionDefaults,
} from "@/lib/engine/research-types";
import { createSampleProject } from "@/lib/sample-data";
import { setResearchType } from "@/lib/store/app-store";

describe("type de recherche", () => {
  it("malnutrition par défaut, en tête de liste", () => {
    assert.equal(DEFAULT_RESEARCH_TYPE, "nutrition");
    assert.equal(RESEARCH_TYPES[0].id, "nutrition");
    assert.equal(researchTypeMeta(undefined).id, "nutrition");
  });

  it("chaque type recommande des moteurs qui existent, au moins un", () => {
    const known = new Set(RULE_ENGINES.map((engine) => engine.id));
    for (const type of RESEARCH_TYPES) {
      assert.ok(type.recommended.length > 0, type.id);
      for (const id of type.recommended) assert.ok(known.has(id), `${type.id} → ${id}`);
    }
    // Tout moteur du catalogue est recommandé pour au moins un type.
    const recommended = new Set(RESEARCH_TYPES.flatMap((type) => type.recommended));
    for (const engine of RULE_ENGINES) assert.ok(recommended.has(engine.id), engine.id);
  });

  it("hors nutrition : pas de plages enfant 6–59 mois dans le dictionnaire", () => {
    const { raw } = createSampleProject();
    const child = inferCodebookFromTable(raw);
    const adult = inferCodebookFromTable(raw, { childRanges: usesChildNutritionDefaults("clinique") });
    const age = (codebook: typeof child) => codebook.find((variable) => variable.name === "age_mois")!;
    assert.equal(age(child).min, 6);
    assert.equal(age(child).max, 59);
    assert.equal(age(adult).min, null);
    assert.equal(age(adult).max, null);
    // Les rôles (anthropométrie…) restent reconnus.
    assert.equal(
      adult.find((variable) => variable.name === "pb_mm")!.role,
      child.find((variable) => variable.name === "pb_mm")!.role,
    );
  });

  it("changer de type garde règles et dictionnaire, et trace le changement", () => {
    const project = createSampleProject();
    const next = setResearchType(project, "enquete");
    assert.equal(next.researchType, "enquete");
    assert.equal(next.rules, project.rules);
    assert.equal(next.codebook, project.codebook);
    assert.equal(next.auditLog[0].action, "Type de recherche modifié");
  });
});
