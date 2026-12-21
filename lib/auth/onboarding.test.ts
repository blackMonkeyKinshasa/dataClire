import { test } from "node:test";
import assert from "node:assert/strict";
import { needsOnboarding, onboardingUrl, safeNext } from "@/lib/auth/onboarding";

test("redirection interne seulement", () => {
  assert.equal(safeNext("/app/projects/1"), "/app/projects/1");
  assert.equal(safeNext("https://evil.example"), "/app");
  assert.equal(safeNext("//evil.example"), "/app");
  // Le navigateur retire tabulations et retours à la ligne, et lit « \\ » comme « / ».
  assert.equal(safeNext("/\t/evil.example/x"), "/app");
  assert.equal(safeNext("/\n/evil.example"), "/app");
  assert.equal(safeNext("/\\evil.example"), "/app");
  assert.equal(safeNext("/app/projects/1?tab=rules#x"), "/app/projects/1?tab=rules#x");
  assert.equal(safeNext("/\\evil.example"), "/app");
  assert.equal(safeNext(null), "/app");
  assert.equal(onboardingUrl("/app/collect"), "/bienvenue?next=%2Fapp%2Fcollect");
});

function reader(result: { data: { onboarded_at: string | null } | null; error: unknown }) {
  return {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => result }) }) }),
  } as unknown as Parameters<typeof needsOnboarding>[0];
}

test("fiche à compléter : absente ou sans date ; erreur de lecture : on laisse passer", async () => {
  assert.equal(await needsOnboarding(reader({ data: null, error: null }), "u"), true);
  assert.equal(await needsOnboarding(reader({ data: { onboarded_at: null }, error: null }), "u"), true);
  assert.equal(await needsOnboarding(reader({ data: { onboarded_at: "2026-12-16T10:00:00Z" }, error: null }), "u"), false);
  assert.equal(await needsOnboarding(reader({ data: null, error: new Error("réseau") }), "u"), false);
});
