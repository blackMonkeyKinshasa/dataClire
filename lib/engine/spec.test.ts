import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Ajv2020 from "ajv/dist/2020";
import { listFixtures, loadSchema } from "@/lib/engine/conformance";
import { ENGINE_SLOTS, RULE_ENGINES, buildEngine } from "@/lib/engine/engines";
import { defaultRulesFromCodebook } from "@/lib/engine/wrangle";
import {
  DERIVED_KINDS,
  RULE_ACTIONS,
  RULE_KINDS,
  type CodebookVariable,
  type RuleEngineId,
} from "@/types";

type JsonSchema = { $defs: Record<string, { enum?: string[] }> };

const schema = loadSchema() as JsonSchema;
const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
const validate = ajv.compile(schema);

/** Ce que voit le moteur après un rechargement : passage par JSON (±Infinity → null). */
function persisted<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function errors() {
  return ajv.errorsText(validate.errors, { separator: "\n" });
}

describe("schéma pipeline v1 ↔ types TypeScript", () => {
  it("les énumérations du schéma et du code sont identiques", () => {
    assert.deepEqual([...schema.$defs.RuleKind.enum!].sort(), [...RULE_KINDS].sort());
    assert.deepEqual([...schema.$defs.RuleAction.enum!].sort(), [...RULE_ACTIONS].sort());
    assert.deepEqual([...schema.$defs.DerivedKind.enum!].sort(), [...DERIVED_KINDS].sort());
  });

  it("chaque pipeline de fixture est valide", () => {
    for (const fixture of listFixtures()) {
      assert.ok(validate(fixture.pipeline), `${fixture.name}\n${errors()}`);
    }
  });

  it("rejette une règle aux paramètres inconnus", () => {
    const pipeline = {
      dsl_version: "1.0.0",
      codebook: [],
      rules: [
        {
          id: "r",
          name: "r",
          kind: "range",
          targetVar: "x",
          action: "flag",
          params: { min: 0, max: 1, typo: true },
          active: true,
        },
      ],
    };
    assert.equal(validate(pipeline), false);
  });

  it("les règles par défaut du codebook sont valides après sauvegarde", () => {
    const codebook: CodebookVariable[] = [
      { name: "id", label: "ID", type: "id", role: "ID", missingValues: [] },
      { name: "z", label: "Z", type: "numeric", role: "Outcome", max: 5, missingValues: [-99] },
      { name: "consent", label: "C", type: "binary", role: "Ethics", missingValues: [] },
    ];
    const pipeline = persisted({ dsl_version: "1.0.0", codebook, rules: defaultRulesFromCodebook(codebook) });
    assert.ok(validate(pipeline), errors());
  });

  it("les 13 moteurs métier produisent des règles et dérivées valides", () => {
    // Codebook synthétique : une variable par alias principal de chaque emplacement,
    // pour que chaque moteur trouve ses colonnes et génère toutes ses règles.
    const names = new Set<string>();
    for (const slots of Object.values(ENGINE_SLOTS)) {
      for (const slot of slots) if (slot.aliases[0]) names.add(slot.aliases[0]);
    }
    const codebook: CodebookVariable[] = [...names].map((name) => ({
      name,
      label: name,
      type: "numeric",
      role: "Other",
      missingValues: [],
    }));
    const ctx = { idVar: codebook[0].name, orderVar: codebook[1].name };
    let produced = 0;
    for (const engine of RULE_ENGINES) {
      const built = buildEngine(engine.id as RuleEngineId, codebook, ctx);
      produced += built.rules.length + built.derived.length;
      const pipeline = persisted({
        dsl_version: "1.0.0",
        codebook,
        rules: built.rules,
        derived: built.derived,
      });
      assert.ok(validate(pipeline), `${engine.id}\n${errors()}`);
    }
    assert.equal(RULE_ENGINES.length, 13);
    assert.ok(produced > 13, `trop peu de règles générées (${produced}) : codebook synthétique inadapté`);
  });
});
