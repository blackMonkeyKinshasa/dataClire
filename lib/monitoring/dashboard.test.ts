import { test } from "node:test";
import assert from "node:assert/strict";
import { agentFlags, daysSince, delta, errorBudget, quota, share, splitPeriod, stickiness, total, type Agent } from "./dashboard";
import { roleGuides } from "./roles";

test("splitPeriod : période courante et précédente, dans l'ordre des jours", () => {
  const series = Array.from({ length: 14 }, (_, i) => ({ day: `2026-12-${String(i + 1).padStart(2, "0")}`, n: i }));
  const { current, previous } = splitPeriod([...series].reverse(), 7);
  assert.equal(current.length, 7);
  assert.equal(current[0].day, "2026-12-08");
  assert.equal(previous.at(-1)?.day, "2026-12-07");
  assert.equal(total(current, "n"), 7 + 8 + 9 + 10 + 11 + 12 + 13);
});

test("delta : hausse, baisse, stable, période précédente vide", () => {
  assert.deepEqual(delta(120, 100), { pct: 20, direction: "up" });
  assert.deepEqual(delta(50, 100), { pct: -50, direction: "down" });
  assert.deepEqual(delta(100.4, 100), { pct: 0, direction: "flat" });
  assert.deepEqual(delta(5, 0), { pct: null, direction: "up" });
  assert.deepEqual(delta(0, 0), { pct: null, direction: "flat" });
});

test("quota : seuils et projection de fin de mois", () => {
  assert.equal(quota(10, null).state, "none");
  assert.equal(quota(50, 100).state, "ok");
  assert.equal(quota(85, 100).state, "warning");
  assert.equal(quota(100, 100).state, "critical");
  // 40 % utilisés au tiers du mois : projection 120 % → attention.
  const projected = quota(40, 100, 1 / 3);
  assert.equal(projected.state, "warning");
  assert.ok(Math.abs((projected.projected ?? 0) - 1.2) < 1e-9);
  // Tout début de mois : pas de projection (trop instable).
  assert.equal(quota(5, 100, 0.02).projected, null);
});

test("share et adhérence", () => {
  assert.equal(share(1, 3), 33.3);
  assert.equal(share(1, 0), null);
  assert.equal(stickiness(5, 20), 25);
});

const base: Agent = {
  id: "a", name: "Zoé", role: "enumerator", project: "P", revoked: false,
  last_seen_at: null, last_submission_at: new Date().toISOString(),
  submissions: 20, active_days: 4, per_day: 5, review: 0, median_minutes: 10, too_short: 0, open_queries: 0, answer_hours: null,
};

test("agentFlags : signaux de qualité et d'activité", () => {
  assert.deepEqual(agentFlags(base), []);
  assert.deepEqual(agentFlags({ ...base, too_short: 3 }), ["too_short"]);
  assert.deepEqual(agentFlags({ ...base, review: 5 }), ["review"]);
  const old = new Date(Date.now() - 5 * 86_400_000).toISOString();
  assert.deepEqual(agentFlags({ ...base, last_submission_at: old }), ["silent"]);
  assert.deepEqual(agentFlags({ ...base, answer_hours: 72, open_queries: 6 }), ["slow_answers", "open_queries"]);
  // Trop peu de fiches pour juger une proportion ; agent révoqué : rien.
  assert.deepEqual(agentFlags({ ...base, submissions: 3, too_short: 2 }), []);
  assert.deepEqual(agentFlags({ ...base, revoked: true, too_short: 10 }), []);
});

test("errorBudget : objectif 99,5 %", () => {
  assert.equal(errorBudget(100), 1);
  assert.equal(errorBudget(99.75), 0.5);
  assert.equal(errorBudget(99.5), 0);
  assert.equal(errorBudget(99), -1);
  assert.equal(errorBudget(null), null);
});

test("daysSince : date seule ou horodatage", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  assert.equal(daysSince("2026-12-18", now), 2);
  assert.equal(daysSince("2026-12-20T11:00:00Z", now), 0);
  assert.equal(daysSince(null, now), null);
});

test("rôles : chaque rôle dit ce qu'il mesure, pourquoi, et ce qu'il peut faire", () => {
  const roles = roleGuides();
  assert.equal(roles.length, 10);
  for (const role of roles) {
    assert.ok(role.measures.length > 0 && role.actions.length > 0 && role.never.length > 0, role.key);
    for (const m of role.measures) assert.ok(m.what && m.why, role.key);
  }
  for (const key of ["superadmin", "support", "observer"]) {
    assert.ok(roles.find((r) => r.key === key)?.never.some((text) => /recherche|research/i.test(text)), `${key} : pas de données de recherche`);
  }
});
