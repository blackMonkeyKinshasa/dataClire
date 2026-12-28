import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetSummary, costLabel, expensesCsv, expensesWithoutReceipt, formatBytes, lineAmount, lineQuantity, parseAmount, quantityLabel, receiptProblem, type BudgetLine, type Expense, type Receipt } from "./budget";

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
  assert.equal(lineAmount(lineQuantity(12, 20), 15), 3600);
  assert.equal(lineQuantity(3, null), 3);
  assert.equal(quantityLabel({ quantity: 240, units: 12, duration: 20, duration_unit: "day" }), "12 × 20 jours");
  assert.equal(quantityLabel({ quantity: 3, units: 3, duration: 1, duration_unit: "month" }), "3 × 1 mois");
  assert.equal(quantityLabel({ quantity: 5 }), "5");
  assert.equal(quantityLabel({ category: "person", quantity: 240, units: 12, duration: 20, duration_unit: "day" }), "12 personnes × 20 jours");
  assert.equal(quantityLabel({ category: "litre", quantity: 1 }), "1 litre");
  assert.equal(quantityLabel({ category: "salary", quantity: 6, units: 2, duration: 3, duration_unit: "piece" }), "2 × 3 pièces");
  assert.equal(costLabel("person", "day"), "Coût par jour");
  assert.equal(costLabel("lump_sum", null), "Coût par forfait");
  assert.equal(costLabel("salary", null), "Coût unitaire");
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
    { e: 2 },
  );
  const [header, row] = csv.split("\n");
  assert.ok(header.includes("Justificatifs joints"));
  assert.ok(row.includes(";2;"));
  assert.ok(header.includes("CDF"));
  assert.ok(row.includes("ENQ-K7M4"));
  assert.ok(row.includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(row.includes("10.00"));
});

test("pièces justificatives : formats, taille, nombre", () => {
  assert.equal(receiptProblem({ type: "application/pdf", size: 52_000 }), null);
  assert.equal(receiptProblem({ type: "image/jpeg", size: 2_000_000 }, 9), null);
  assert.match(receiptProblem({ type: "image/svg+xml", size: 10 }) ?? "", /Format refusé/);
  assert.match(receiptProblem({ type: "application/pdf", size: 11 * 1024 * 1024 }) ?? "", /10 Mo/);
  assert.match(receiptProblem({ type: "application/pdf", size: 0 }) ?? "", /vide/);
  assert.match(receiptProblem({ type: "image/png", size: 10 }, 10) ?? "", /Dix pièces/);
  assert.equal(formatBytes(512), "512 o");
  assert.equal(formatBytes(52_000), "51 Ko");
  assert.equal(formatBytes(2_621_440), "2,5 Mo");
  const receipt = (expense_id: string): Receipt => ({ id: "r", expense_id, storage_path: "p", file_name: "f", mime_type: "application/pdf", size_bytes: 1, created_at: "" });
  const list = [expense({ amount: 1 }), { ...expense({ amount: 2 }), id: "e2" }];
  assert.deepEqual(expensesWithoutReceipt(list, [receipt("e")]).map((item) => item.id), ["e2"]);
});
