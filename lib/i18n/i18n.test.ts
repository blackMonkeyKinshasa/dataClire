import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatNumber, setLocaleForTests, tr } from "@/lib/i18n";
import { HELP, RULE_KIND_HELP } from "@/lib/help/copy";
import { ENGINE_SLOTS, RULE_ENGINES } from "@/lib/engine/engines";
import { researchTypeMeta } from "@/lib/engine/research-types";
import { CONNECTOR_ERROR_FR, KOBO_SERVERS } from "@/lib/connectors/client";

describe("traduction FR / EN", () => {
  afterEach(() => setLocaleForTests("fr"));

  it("tr() renvoie le français par défaut, l'anglais une fois la langue changée", () => {
    assert.equal(tr("Nom du projet", "Project name"), "Nom du projet");
    setLocaleForTests("en");
    assert.equal(tr("Nom du projet", "Project name"), "Project name");
  });

  it("formate les nombres selon la langue", () => {
    assert.match(formatNumber(12345), /^12\s345$/);
    setLocaleForTests("en");
    assert.equal(formatNumber(12345), "12,345");
  });

  it("aide, moteurs, types de recherche et connecteurs suivent la langue", () => {
    const frCatalog = HELP.engines.catalog;
    const frEngine = RULE_ENGINES[0].name;
    setLocaleForTests("en");
    assert.notEqual(HELP.engines.catalog, frCatalog);
    assert.match(HELP.engines.catalog, /engine/i);
    assert.notEqual(RULE_ENGINES[0].name, frEngine);
    assert.ok(RULE_KIND_HELP.range.length > 0);
    assert.match(researchTypeMeta("nutrition").label, /^Child malnutrition/);
    assert.match(CONNECTOR_ERROR_FR.auth, /[Cc]redentials|refused|rejected/);
    assert.ok(KOBO_SERVERS.some((server) => /global server/.test(server.label)));
    assert.equal(ENGINE_SLOTS.who_zscore.find((slot) => slot.key === "sex")?.label, "Sex");
  });

  it("chaque texte d'aide existe dans les deux langues", () => {
    const walk = (value: unknown, path: string) => {
      if (typeof value === "string") {
        assert.ok(value.trim().length > 0, `texte vide : ${path}`);
        return;
      }
      for (const [key, child] of Object.entries(value as object)) walk(child, `${path}.${key}`);
    };
    walk(HELP, "HELP");
    setLocaleForTests("en");
    walk(HELP, "HELP");
  });
});
