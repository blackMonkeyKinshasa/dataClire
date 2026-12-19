import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { accessLink, cleanAccessCode, codeFromHash, codeFromScan } from "@/lib/collect/access-link";

describe("code d'accès par QR code", () => {
  it("normalise un code saisi ou lu", () => {
    assert.equal(cleanAccessCode("k7q2m9xa3fht"), "K7Q2-M9XA-3FHT");
    assert.equal(cleanAccessCode(" K7Q2-M9XA-3FHT "), "K7Q2-M9XA-3FHT");
    assert.equal(cleanAccessCode("K7Q2-M9XA-3FH"), null);
    assert.equal(cleanAccessCode("K7Q2-M9XA-3FH0"), null, "0 n'est pas dans l'alphabet");
  });

  it("lien de l'application : code dans le fragment, relu à l'identique", () => {
    const link = accessLink("https://dataclira.example/", "K7Q2-M9XA-3FHT");
    assert.equal(link, "https://dataclira.example/collect#code=K7Q2-M9XA-3FHT");
    assert.equal(codeFromScan(link), "K7Q2-M9XA-3FHT");
    assert.equal(codeFromHash(new URL(link).hash), "K7Q2-M9XA-3FHT");
  });

  it("accepte le code seul, refuse le reste", () => {
    assert.equal(codeFromScan("K7Q2M9XA3FHT"), "K7Q2-M9XA-3FHT");
    assert.equal(codeFromScan("https://dataclira.example/collect"), null);
    assert.equal(codeFromScan("https://dataclira.example/autre#code=K7Q2-M9XA-3FHT"), null);
    assert.equal(codeFromScan("javascript:alert(1)//collect#code=K7Q2-M9XA-3FHT"), null);
    assert.equal(codeFromScan("WIFI:S:reseau;T:WPA;P:secret;;"), null);
    assert.equal(codeFromHash("#autre=1"), null);
  });
});
