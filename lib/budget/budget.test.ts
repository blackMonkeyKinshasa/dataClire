import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetSummary, expensesCsv, lineAmount, parseAmount, type BudgetLine, type Expense } from "./budget";

const line = (patch: Partial<BudgetLine>): BudgetLine => ({
  id: "l",
  survey_id: null,
  category: "other",
  label: "Ligne",
  quantity: 1,
  unit_cost: 0,
  amount: 0,
  notes: "",
  ...patch,
});
const expense = (patch: Partial<Expense>): Expense => ({
  id: "e",
  survey_id: null,
  line_id: null,
  field_agent_id: null,
  category: "other",
  label: "Dépense",
  amount: 0,
  spent_on: "2026-12-01",
  payee: null,
  reference: null,
  notes: "",
  ...patch,
});

test("prévision : quantité × coût unitaire, au centime", () => {
  assert.equal(lineAmount(240, 25000), 6_000_000);
  assert.equal(lineAmount(3, 0.1), 0.3);
});

test("récapitulatif : totaux, reste, part des salaires", () => {
  const summary = budgetSummary(
    [line({ category: "salary", amount: 1000, survey_id: "s1" }), line({ category: "transport", amount: 200 })],
    [
      expense({ category: "salary", amount: 600, survey_id: "s1", field_agent_id: "a1", spent_on: "2026-11-20" }),
      expense({ category: "salary", amount: 300, survey_id: "s1", field_agent_id: "a2" }),
      expense({ category: "transport", amount: 250.1 }),
      expense({ category: "fees", amount: 49.9 }),
    ],
    { s1: "Ménages" },
    { a1: "ENQ-K7M4", a2: "ENQ-P3QX" },
  );
  assert.equal(summary.planned, 1200);
  assert.equal(summary.spent, 1200);
  assert.equal(summary.remaining, 0);
  assert.equal(summary.used, 1);
  assert.equal(summary.salaries, 900);
  assert.equal(summary.salaryShare, 0.75);
  assert.deepEqual(summary.overruns, ["transport"]);
  assert.deepEqual(summary.unplanned, ["fees"]);
  assert.deepEqual(summary.byMonth, [
    { month: "2026-11", spent: 600 },
    { month: "2026-12", spent: 600 },
  ]);
  assert.deepEqual(summary.byAgent.map((agent) => [agent.label, agent.spent]), [["ENQ-K7M4", 600], ["ENQ-P3QX", 300]]);
  assert.equal(summary.bySurvey[0].label, "Ménages");
  assert.equal(summary.bySurvey.at(-1)!.key, "", "le commun au projet vient en dernier");
});

test("récapitulatif vide : pas de division par zéro", () => {
  const summary = budgetSummary([], []);
  assert.equal(summary.used, null);
  assert.equal(summary.salaryShare, null);
  assert.equal(summary.byCategory.length, 0);
});

test("montant saisi : virgule ou point décimal, espaces des milliers", () => {
  assert.equal(parseAmount("12 500,50"), 12500.5);
  assert.equal(parseAmount("12500.5"), 12500.5);
  assert.equal(parseAmount("1,250,000"), 1250000);
  assert.equal(parseAmount("-5"), null);
  assert.equal(parseAmount("abc"), null);
  assert.equal(parseAmount("1.234"), null);
});

test("export CSV : pseudonyme de l'agent, formules neutralisées", () => {
  const csv = expensesCsv(
    [expense({ category: "salary", label: "=HYPERLINK(\"x\")", amount: 10, field_agent_id: "a1", survey_id: "s1" })],
    "CDF",
    { s1: "Ménages" },
    { a1: "ENQ-K7M4" },
  );
  const [header, row] = csv.split("\n");
  assert.ok(header.includes("CDF"));
  assert.ok(row.includes("ENQ-K7M4"));
  assert.ok(row.includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(row.includes("10.00"));
});
