import { test } from "node:test";
import assert from "node:assert/strict";
import { COUNTRY_CODES, countryName, countryOptions, toCountryCode } from "@/lib/countries";

test("liste : codes ISO uniques, noms traduits et triés", () => {
  assert.equal(new Set(COUNTRY_CODES).size, COUNTRY_CODES.length);
  assert.ok(COUNTRY_CODES.length > 240);
  assert.equal(countryName("CD", "fr"), "Congo-Kinshasa");
  assert.equal(countryName("CD", "en"), "Congo - Kinshasa");
  const fr = countryOptions("fr").map((option) => option.name);
  assert.deepEqual(fr, fr.toSorted(new Intl.Collator("fr").compare));
});

test("anciennes saisies libres reprises en code", () => {
  assert.equal(toCountryCode("France"), "FR");
  assert.equal(toCountryCode("  sénégal "), "SN");
  assert.equal(toCountryCode("RDC"), "CD");
  assert.equal(toCountryCode("République démocratique du Congo"), "CD");
  assert.equal(toCountryCode("Germany"), "DE");
  assert.equal(toCountryCode("cd"), "CD");
  assert.equal(toCountryCode("Atlantide"), "");
  assert.equal(toCountryCode(undefined), "");
});
