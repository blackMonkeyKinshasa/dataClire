import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { assertConforms, listFixtures, runFixture } from "@/lib/engine/conformance";

describe("conformité du pipeline (packages/pipeline-spec/fixtures)", () => {
  const fixtures = listFixtures();

  it("au moins un cas par type de règle et de dérivée", () => {
    const kinds = new Set<string>();
    for (const fixture of fixtures) {
      fixture.pipeline.rules.forEach((rule) => kinds.add(`rule:${rule.kind}`));
      (fixture.pipeline.derived ?? []).forEach((item) => kinds.add(`derived:${item.kind}`));
    }
    // 19 types de règles + 8 dérivées
    assert.equal(kinds.size, 27, [...kinds].sort().join(", "));
  });

  for (const fixture of fixtures) {
    it(fixture.name, () => {
      assert.ok(
        existsSync(fixture.expectedPath),
        `${fixture.name} : expected.json manquant (npm run conformance:update)`,
      );
      const expected = JSON.parse(readFileSync(fixture.expectedPath, "utf8")) as unknown;
      assertConforms(runFixture(fixture), expected);
    });
  }
});
