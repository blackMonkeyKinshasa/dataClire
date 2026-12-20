import { test } from "node:test";
import assert from "node:assert/strict";
import { publicationUrl, shareTargets } from "./social";

test("adresse de partage : origine de la page, identifiant encodé", () => {
  assert.equal(publicationUrl("https://dataclera.vercel.app", "abc"), "https://dataclera.vercel.app/publications/abc");
  assert.equal(publicationUrl("https://dataclera.vercel.app", "../admin"), "https://dataclera.vercel.app/publications/..%2Fadmin");
});

test("réseaux : adresse et titre encodés, rien d'autre", () => {
  const url = "https://dataclera.vercel.app/publications/abc";
  const targets = shareTargets(url, "Malnutrition & eau : 2026");
  assert.deepEqual(
    targets.map((target) => target.id),
    ["whatsapp", "linkedin", "x", "facebook", "telegram", "email"],
  );
  for (const target of targets) {
    assert.ok(target.href.includes(encodeURIComponent(url)), target.id);
    assert.ok(!target.href.includes("Malnutrition & eau"), `${target.id} : titre encodé`);
  }
  assert.ok(targets.find((target) => target.id === "email")?.href.startsWith("mailto:?subject="));
});
