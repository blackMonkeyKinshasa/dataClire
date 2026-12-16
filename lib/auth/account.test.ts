import { test } from "node:test";
import assert from "node:assert/strict";
import { DEMO_PROJECT_ID, hasCloudAccount, isOverTrialLimit, isTrial, LOCAL_TRIAL_EMAIL } from "@/lib/auth/account";

function withAuth(enabled: boolean, run: () => void) {
  const saved = { ...process.env };
  process.env.NEXT_PUBLIC_AUTH_ENABLED = enabled ? "true" : "false";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  try {
    run();
  } finally {
    process.env = saved;
  }
}

const demo = { id: DEMO_PROJECT_ID };
const mine = { id: "proj_1" };

test("comptes activés : essai sans compte limité à un projet (démo non compté)", () => {
  withAuth(true, () => {
    for (const user of [null, { email: LOCAL_TRIAL_EMAIL }, { email: "" }]) {
      assert.equal(isTrial(user), true);
      assert.equal(isOverTrialLimit(user, [demo]), false);
      assert.equal(isOverTrialLimit(user, [demo, mine]), true);
    }
    const account = { email: "a@example.org" };
    assert.equal(hasCloudAccount(account), true);
    assert.equal(isOverTrialLimit(account, [demo, mine, { id: "proj_2" }]), false);
  });
});

test("mode local seul : aucune limite d'essai", () => {
  withAuth(false, () => {
    assert.equal(isTrial({ email: LOCAL_TRIAL_EMAIL }), false);
    assert.equal(isOverTrialLimit(null, [demo, mine, { id: "proj_2" }]), false);
  });
});
