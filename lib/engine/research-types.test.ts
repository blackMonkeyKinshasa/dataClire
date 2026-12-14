import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RULE_ENGINES } from "@/lib/engine/engines";
import { inferCodebookFromTable } from "@/lib/engine/infer";
import {
  DEFAULT_RESEARCH_TYPE,
  projectResearchType,
  RESEARCH_TYPES,
  researchTypeMeta,
  usesChildNutritionDefaults,
} from "@/lib/engine/research-types";
import { createSampleProject } from "@/lib/sample-data";
import { editProjectDetails, setResearchType } from "@/lib/store/app-store";

describe("type de recherche", () => {
  it("type neutre pour un nouveau projet ; malnutrition pour un ancien projet sans type", () => {
    assert.equal(DEFAULT_RESEARCH_TYPE, "autre");
    assert.equal(usesChildNutritionDefaults(DEFAULT_RESEARCH_TYPE), false);
    // Projets créés avant l'enregistrement du type : ils restaient en malnutrition.
    assert.equal(projectResearchType(undefined), "nutrition");
    assert.equal(researchTypeMeta(undefined).id, "nutrition");
    assert.equal(usesChildNutritionDefaults(undefined), true);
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

  it("modifier la fiche : renomme, change le type, trace chaque changement", () => {
    const project = createSampleProject();
    const same = editProjectDetails(project, {
      name: ` ${project.name} `,
      researchType: project.researchType ?? "nutrition",
      discipline: project.discipline,
      description: project.description,
    });
    assert.equal(same, project);
    const next = editProjectDetails(project, {
      name: "Enquête Kasaï 2026",
      researchType: "enquete",
      discipline: project.discipline,
      description: project.description,
    });
    assert.equal(next.name, "Enquête Kasaï 2026");
    assert.equal(next.researchType, "enquete");
    assert.equal(next.rules, project.rules);
    assert.deepEqual(next.auditLog.slice(0, 2).map((entry) => entry.action), ["Type de recherche modifié", "Projet renommé"]);
    // Un nom vide garde l'ancien.
    assert.equal(editProjectDetails(project, { name: "  ", researchType: "nutrition", discipline: "", description: "" }).name, project.name);
  });
});
