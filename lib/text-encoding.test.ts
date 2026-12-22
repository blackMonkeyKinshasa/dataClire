import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeText, detectEncoding } from "./text-encoding";

// « Libellé;Catégorie\nÂge du chef d’ménage;Santé » tel qu'Excel l'enregistre en Windows-1252.
const cp1252 = Uint8Array.from([
  ...Buffer.from("Libell", "latin1"),
  0xe9,
  ...Buffer.from(";Cat", "latin1"),
  0xe9,
  ...Buffer.from("gorie\n", "latin1"),
  0xc2,
  ...Buffer.from("ge du chef d", "latin1"),
  0x92,
  ...Buffer.from("m", "latin1"),
  0xe9,
  ...Buffer.from("nage;Sant", "latin1"),
  0xe9,
]);
const expected = "Libellé;Catégorie\nÂge du chef d’ménage;Santé";

test("Windows-1252 (CSV d'Excel en français) : accents et apostrophe typographique gardés", () => {
  assert.equal(detectEncoding(cp1252), "windows-1252");
  assert.equal(decodeText(cp1252), expected);
});

test("UTF-8, avec ou sans marque d'ordre", () => {
  const utf8 = new TextEncoder().encode(expected);
  assert.equal(detectEncoding(utf8), "utf-8");
  assert.equal(decodeText(utf8), expected);
  const bom = Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8]);
  assert.equal(decodeText(bom), expected);
});

test("UTF-16 (« Texte Unicode » d'Excel)", () => {
  const le = Uint8Array.from([0xff, 0xfe, ...Buffer.from(expected, "utf16le")]);
  assert.equal(detectEncoding(le), "utf-16le");
  assert.equal(decodeText(le), expected);
});

test("extrait d'un gros fichier coupé au milieu d'un caractère : toujours UTF-8", () => {
  const utf8 = new TextEncoder().encode("Santé");
  assert.equal(detectEncoding(utf8.slice(0, utf8.length - 1), false), "utf-8");
});
