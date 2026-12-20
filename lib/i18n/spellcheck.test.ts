import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { wantsSpellcheck, type FieldTraits } from "@/lib/i18n/spellcheck";

const field = (traits: Partial<FieldTraits> = {}): FieldTraits => ({
  tag: "input",
  type: "text",
  autocomplete: "",
  inputMode: "",
  className: "",
  readOnly: false,
  explicit: false,
  ...traits,
});

describe("correcteur orthographique", () => {
  it("texte rédigé : zones de texte et champs texte", () => {
    assert.equal(wantsSpellcheck(field({ tag: "textarea", type: "textarea" })), true);
    assert.equal(wantsSpellcheck(field()), true);
    assert.equal(wantsSpellcheck(field({ type: "" })), true);
    assert.equal(wantsSpellcheck(field({ type: "search" })), true);
  });

  it("champs techniques : jamais", () => {
    for (const type of ["email", "password", "number", "url", "tel", "date", "checkbox"]) assert.equal(wantsSpellcheck(field({ type })), false, type);
    assert.equal(wantsSpellcheck(field({ autocomplete: "one-time-code" })), false);
    assert.equal(wantsSpellcheck(field({ autocomplete: "section-x email" })), false);
    assert.equal(wantsSpellcheck(field({ inputMode: "decimal" })), false);
    assert.equal(wantsSpellcheck(field({ className: "h-9 font-mono" })), false);
    assert.equal(wantsSpellcheck(field({ readOnly: true })), false);
    assert.equal(wantsSpellcheck(field({ placeholder: "https://" })), false);
    assert.equal(wantsSpellcheck(field({ placeholder: "wgain_w" })), false);
    assert.equal(wantsSpellcheck(field({ placeholder: "Ex. : moto-taxi vers le village 4" })), true);
  });

  it("un choix posé à la main l'emporte", () => {
    assert.equal(wantsSpellcheck(field({ explicit: true })), false);
  });
});
