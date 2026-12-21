import { test } from "node:test";
import assert from "node:assert/strict";
import { expectedCount, parseRecordsQuery, recordsPath, toSummary } from "@/lib/collect/large";

test("chemin et lecture d'une page de fiches : aller-retour, bornes", () => {
  const path = recordsPath("s1", { agent: "a1", status: "review" }, 120, 50);
  assert.equal(path, "surveys/s1/records?agent=a1&status=review&before=120&limit=50");
  assert.deepEqual(parseRecordsQuery(path.split("?")[1]), { filter: { agent: "a1", status: "review" }, before: 120, limit: 50 });
  assert.deepEqual(parseRecordsQuery("status=bidon&before=-4&limit=999999"), { filter: {}, limit: 1000 });
  assert.deepEqual(parseRecordsQuery(""), { filter: {}, limit: 50 });
});

test("synthèse : sources sans enquêteur nommées, nombres convertis", () => {
  const summary = toSummary(
    {
      total: 7,
      review: 2,
      revised: 1,
      agents: 1,
      by_agent: [
        { agent_id: "a1", source: "agent", received: 5, review: 2, revised: 1, last_received_at: "2026-12-21T10:00:00Z" },
        { agent_id: null, source: "public", received: 2, review: 0, revised: 0, last_received_at: null },
      ],
      by_day: [{ day: "2026-12-21", received: 7, review: 2 }],
    },
    "_member",
    "_public",
  );
  assert.equal(summary.byAgent[1].enumeratorId, "_public");
  assert.equal(summary.byAgent[0].lastReceivedAt, "2026-12-21T10:00:00Z");
  assert.equal(expectedCount(summary, {}), 7);
  assert.equal(expectedCount(summary, { status: "review" }), 2);
  assert.equal(expectedCount(summary, { agent: "a1", status: "revised" }), 1);
  assert.equal(expectedCount(summary, { agent: "_public" }), 2);
  assert.deepEqual(toSummary(null, "_m", "_p"), { total: 0, review: 0, revised: 0, agents: 0, byAgent: [], byDay: [] });
});

test("filtres zone et échantillon : bornés", () => {
  const path = recordsPath("s", { zone: "KN/LIM", sample: 5 });
  assert.equal(path, "surveys/s/records?zone=KN%2FLIM&sample=5&limit=50");
  assert.deepEqual(parseRecordsQuery(path.split("?")[1]).filter, { zone: "KN/LIM", sample: 5 });
  assert.deepEqual(parseRecordsQuery("zone=KN,x&sample=100").filter, {});
  assert.deepEqual(parseRecordsQuery("zone=a%2F%2Fb&sample=0").filter, {});
});
