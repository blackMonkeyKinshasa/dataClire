import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { faqEntries, searchFaq } from "@/lib/help/faq";
import { setLocale } from "@/lib/i18n";

describe("FAQ « Comment faire… »", () => {
  it("recherche sans accents, tous les mots requis, FR et EN complets", () => {
    setLocale("fr");
    const fr = faqEntries();
    assert.equal(new Set(fr.map((entry) => entry.id)).size, fr.length);
    assert.ok(searchFaq(fr, "fusionner").some((entry) => entry.id === "merge-base"));
    assert.ok(searchFaq(fr, "reunir colonnes").some((entry) => entry.id === "combine"));
    assert.deepEqual(searchFaq(fr, "zscore06").map((entry) => entry.id), ["zscore06"]);
    assert.ok(searchFaq(fr, "INDICATEURS").some((entry) => entry.id === "kpis"));
    assert.equal(searchFaq(fr, "xyzzy").length, 0);
    assert.ok(searchFaq(fr, "critere exclusion").some((entry) => entry.id === "exclusion"));
    assert.ok(searchFaq(fr, "hors plage OMS").some((entry) => entry.id === "who-flags"));
    setLocale("en");
    const en = faqEntries();
    assert.equal(en.length, fr.length);
    assert.ok(en.every((entry) => entry.q && entry.steps.length));
    assert.notEqual(en[0].q, fr[0].q);
    setLocale("fr");
  });
});
