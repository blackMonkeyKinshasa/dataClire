import { test } from "node:test";
import assert from "node:assert/strict";
import { safePagePath, ticketProblems, ticketStats } from "./tickets";

test("page d'origine : chemin seul, sans domaine ni paramètres", () => {
  assert.equal(safePagePath("https://dataclera.vercel.app/app/collect?survey=abc#x"), "/app/collect");
  assert.equal(safePagePath("/app/organisation"), "/app/organisation");
  assert.equal(safePagePath(""), null);
  assert.equal(safePagePath(null), null);
});

test("formulaire : titre et description bornés comme dans la base", () => {
  assert.equal(ticketProblems({ title: "Bug", body: "x" }).length, 0);
  assert.equal(ticketProblems({ title: "ab", body: "x" }).length, 1);
  assert.equal(ticketProblems({ title: "Titre", body: "   " }).length, 1);
  assert.equal(ticketProblems({ title: "x".repeat(161), body: "y".repeat(5001) }).length, 2);
});

test("file de l'équipe : ouverts, en attente de l'équipe, délai médian", () => {
  const at = (h: number) => new Date(Date.UTC(2026, 11, 1) + h * 3_600_000).toISOString();
  const stats = ticketStats([
    { status: "open", awaiting_staff: true, kind: "bug", created_at: at(0), resolved_at: null },
    { status: "in_progress", awaiting_staff: false, kind: "chart", created_at: at(0), resolved_at: null },
    { status: "resolved", awaiting_staff: false, kind: "chart", created_at: at(0), resolved_at: at(2) },
    { status: "closed", awaiting_staff: false, kind: "feature", created_at: at(0), resolved_at: at(6) },
  ]);
  assert.equal(stats.open, 2);
  assert.equal(stats.awaitingStaff, 1);
  assert.equal(stats.resolved, 2);
  assert.equal(stats.medianHours, 4);
  assert.equal(stats.byKind.chart, 2);
});
