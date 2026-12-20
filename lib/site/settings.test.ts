import { test } from "node:test";
import assert from "node:assert/strict";
import { safeFooterHref, telHref } from "./settings";

test("liens du pied de page : https:// ou chemin du site seulement", () => {
  assert.equal(safeFooterHref("https://blog.example.org"), "https://blog.example.org");
  assert.equal(safeFooterHref(" /app/faq "), "/app/faq");
  assert.equal(safeFooterHref("http://example.org"), null);
  assert.equal(safeFooterHref("javascript:alert(1)"), null);
  assert.equal(safeFooterHref("//evil.example"), null);
  assert.equal(safeFooterHref("pas une adresse"), null);
});

test("téléphone : lien tel: sans espaces ni ponctuation", () => {
  assert.equal(telHref("+243 81 000-0000"), "tel:+243810000000");
});
