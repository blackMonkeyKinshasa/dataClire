import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PLAN_LIMITS } from "@/lib/plans";
import { formatUsd, offers } from "@/lib/saas/offers";

test("offres : une seule « plus populaire », prix identiques à ceux des plans", () => {
  const list = offers();
  assert.deepEqual(list.map((offer) => offer.id), ["free", "pro", "team"]);
  assert.equal(list.filter((offer) => offer.popular).length, 1);
  for (const offer of list) {
    assert.equal(offer.price, PLAN_LIMITS[offer.id].price);
  }
});

test("offres : les volumes annoncés sont ceux de plan_limits en base", () => {
  const base = readFileSync("supabase/migrations/20261215090000_monitoring.sql", "utf8");
  const update = readFileSync("supabase/migrations/20270110090000_plan_volumes.sql", "utf8");
  for (const offer of offers()) {
    const changed = update.match(
      new RegExp(`max_members = (\\d+), max_projects = (\\d+), storage_bytes = (\\d+), submissions_month = (\\d+)\\s+where plan = '${offer.id}'`),
    );
    const row = changed ?? base.match(new RegExp(`\\('${offer.id}', (\\d+), (\\w+), \\d+, (\\d+), \\d+, \\d+, (\\d+)\\)`));
    assert.ok(row, offer.id);
    const [, members, projects, bytes, records] = row;
    const text = offer.features.join("\n").replace(/[\s\u00a0\u202f]/g, "");
    const megabytes = Number(bytes) / 1024 ** 2;
    const has = (pattern: string) => assert.match(text, new RegExp(`(^|[^\\d])${pattern}`), `${offer.id} : ${pattern}`);
    has(`${members}personne`);
    has(projects === "null" ? "Projetsillimités" : `${projects}projet`);
    has(megabytes < 1024 ? `${megabytes}Mo` : `${megabytes / 1024}Go`);
    has(`${records}(de)?fiches`);
  }
});

test("prix : milliers séparés", () => {
  assert.equal(formatUsd(390), "390 $");
  assert.equal(formatUsd(1990), "1\u202f990 $");
});
