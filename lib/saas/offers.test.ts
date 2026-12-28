import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PLAN_LIMITS } from "@/lib/plans";
import { formatUsd, freeMonths, monthlyPrice, offers } from "@/lib/saas/offers";

test("offres : une seule « plus populaire », prix identiques à ceux des plans", () => {
  const list = offers();
  assert.deepEqual(list.map((offer) => offer.id), ["free", "pro", "team"]);
  assert.equal(list.filter((offer) => offer.popular).length, 1);
  for (const offer of list) {
    assert.equal(offer.monthly, PLAN_LIMITS[offer.id].priceMonthly);
    assert.equal(offer.annual, PLAN_LIMITS[offer.id].priceAnnual);
  }
});

test("offres : les volumes annoncés sont ceux de plan_limits en base", () => {
  const sql = readFileSync("supabase/migrations/20261215090000_monitoring.sql", "utf8");
  for (const offer of offers()) {
    const row = sql.match(new RegExp(`\\('${offer.id}', (\\d+), (\\w+), \\d+, (\\d+), \\d+, \\d+, (\\d+)\\)`));
    assert.ok(row, offer.id);
    const text = offer.features.join("\n").replace(/[\s\u00a0\u202f]/g, "");
    assert.ok(text.includes(`${row[4]}fiches`) || text.includes(`${row[4]}defiches`), `fiches ${offer.id}`);
    assert.ok(text.includes(`${Number(row[3]) / 1024 ** 3}Go`), `stockage ${offer.id}`);
    assert.ok(row[2] === "null" ? offer.id !== "free" : text.includes(`${row[2]}projets`), `projets ${offer.id}`);
    if (offer.id === "team") assert.ok(text.includes(`${row[1]}membres`));
  }
});

test("prix : annuel ramené au mois et mois offerts", () => {
  const pro = { monthly: 29, annual: 290 };
  assert.equal(formatUsd(monthlyPrice(pro, "monthly")), "29 $");
  assert.equal(formatUsd(monthlyPrice(pro, "annual")), "24,17 $");
  assert.equal(freeMonths(pro), 2);
  assert.equal(freeMonths({ monthly: 0, annual: 0 }), 0);
});
