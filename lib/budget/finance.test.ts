import { test } from "node:test";
import assert from "node:assert/strict";
import type { BudgetLine, Expense } from "./budget";
import { addMonths, financeAnalysis, monthRange, phaseLine, portfolio, type FinanceInput, type FundingSource, type Tranche } from "./finance";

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
  spent_on: "2027-01-10",
  payee: null,
  reference: null,
  notes: "",
  ...patch,
});
const source = (patch: Partial<FundingSource>): FundingSource => ({
  id: "f1",
  name: "Fondation",
  kind: "grant",
  reference: null,
  amount: 0,
  indirect_rate: 0,
  notes: "",
  ...patch,
});
const tranche = (patch: Partial<Tranche>): Tranche => ({
  id: "t",
  funding_id: "f1",
  label: "Tranche",
  expected_on: "2027-01-15",
  amount: 0,
  received_on: null,
  received_amount: null,
  reference: null,
  notes: "",
  ...patch,
});
const settings = { currency: "USD", starts_on: "2027-01-01", ends_on: "2027-06-30", approval_threshold: null };
const input = (patch: Partial<FinanceInput>): FinanceInput => ({ settings, lines: [], expenses: [], sources: [], tranches: [], ...patch });
const codes = (a: ReturnType<typeof financeAnalysis>) => a.alerts.map((alert) => alert.code);

test("mois : suite, passage d'année", () => {
  assert.equal(addMonths("2027-11", 3), "2028-02");
  assert.deepEqual(monthRange("2027-11", "2028-01"), ["2027-11", "2027-12", "2028-01"]);
  assert.deepEqual(monthRange("2027-03", "2027-01"), []);
});

test("plan de décaissement : réparti au centime, sinon sur la période du projet", () => {
  const parts = phaseLine(line({ amount: 100, starts_on: "2027-02-10", ends_on: "2027-04-02" }), settings);
  assert.deepEqual(parts, [
    { month: "2027-02", amount: 33.34 },
    { month: "2027-03", amount: 33.33 },
    { month: "2027-04", amount: 33.33 },
  ]);
  assert.equal(phaseLine(line({ amount: 600 }), settings).length, 6);
  assert.deepEqual(phaseLine(line({ amount: 50 }), { starts_on: null, ends_on: null }), []);
});

test("engagé, payé, disponible ; les dépenses après l'arrêté sont ignorées", () => {
  const a = financeAnalysis(
    input({
      lines: [line({ amount: 1000 })],
      expenses: [
        expense({ id: "1", amount: 300, status: "paid" }),
        expense({ id: "2", amount: 200, status: "committed" }),
        expense({ id: "3", amount: 999, spent_on: "2027-05-01" }),
      ],
    }),
    { today: "2027-02-01" },
  );
  assert.equal(a.paid, 300);
  assert.equal(a.committed, 200);
  assert.equal(a.engaged, 500);
  assert.equal(a.available, 500);
  assert.equal(a.execution, 0.3);
  assert.equal(a.later, 1);
});

test("période du rapport : payé sur la période, cumul jusqu'à la fin de période", () => {
  const a = financeAnalysis(
    input({
      lines: [line({ amount: 1000, category: "transport" })],
      expenses: [
        expense({ id: "1", amount: 100, spent_on: "2027-01-10", category: "transport" }),
        expense({ id: "2", amount: 50, spent_on: "2027-03-05", category: "transport" }),
      ],
    }),
    { today: "2027-06-01", from: "2027-03-01", to: "2027-03-31" },
  );
  assert.equal(a.periodPaid, 50);
  assert.equal(a.paid, 150);
  assert.equal(a.byCategory[0].periodPaid, 50);
});

test("financement : reçu, à recevoir, retard, trésorerie, besoin non couvert", () => {
  const a = financeAnalysis(
    input({
      lines: [line({ amount: 12000 })],
      expenses: [expense({ amount: 7000, funding_id: "f1" })],
      sources: [source({ amount: 10000 })],
      tranches: [
        tranche({ id: "t1", amount: 6000, received_on: "2027-01-05", received_amount: 6000 }),
        tranche({ id: "t2", amount: 4000, expected_on: "2027-02-01" }),
      ],
    }),
    { today: "2027-03-01" },
  );
  assert.equal(a.receivedTotal, 6000);
  assert.equal(a.toReceive, 4000);
  assert.equal(a.cash, -1000);
  assert.equal(a.runwayMonths, 0, "trésorerie épuisée : autonomie nulle");
  assert.equal(a.fundingGap, 2000);
  assert.equal(a.lateTranches.length, 1);
  assert.equal(a.bySource[0].late, 4000);
  assert.equal(a.bySource[0].balance, -1000);
  assert.ok(codes(a).includes("cash_negative"));
  assert.ok(codes(a).includes("funding_gap"));
  assert.ok(codes(a).includes("late_tranche:t2"));
  assert.equal(a.alerts[0].level, "critical", "alertes critiques en premier");
});

test("trésorerie : solde réel puis projeté ; premier mois négatif", () => {
  const a = financeAnalysis(
    input({
      settings: { ...settings, ends_on: "2027-04-30" },
      lines: [line({ amount: 4000 })],
      sources: [source({ amount: 4000 })],
      tranches: [
        tranche({ id: "t1", amount: 2000, received_on: "2027-01-02", received_amount: 2000 }),
        tranche({ id: "t2", amount: 2000, expected_on: "2027-04-15" }),
      ],
      expenses: [expense({ amount: 1000, spent_on: "2027-01-20" })],
    }),
    { today: "2027-01-31" },
  );
  const [jan, feb, mar, apr] = a.cashflow;
  assert.equal(jan.balance, 1000);
  assert.equal(jan.projected, 1000, "janvier : plan du mois déjà payé");
  assert.equal(feb.balance, null);
  assert.equal(feb.projected, 0);
  assert.equal(mar.projected, -1000);
  assert.equal(apr.projected, 0, "la tranche d'avril rétablit le solde");
  assert.equal(a.firstNegative, "2027-03");
  assert.ok(codes(a).includes("cash_shortfall"));
});

test("trésorerie : un retard sur le plan est réparti sur les mois restants", () => {
  const a = financeAnalysis(
    input({
      settings: { ...settings, ends_on: "2027-04-30" },
      lines: [line({ amount: 4000 })],
      tranches: [tranche({ amount: 10000, received_on: "2027-01-01", received_amount: 10000 })],
      sources: [source({ amount: 10000 })],
    }),
    { today: "2027-02-15" },
  );
  // Plan : 1 000 / mois. Rien payé fin février : 2 000 de retard répartis sur fév., mars, avr.
  const projected = a.cashflow.map((row) => row.projected);
  assert.deepEqual(projected, [null, 9333.33, 7666.66, 5999.99]);
});

test("rythme : avance sur le calendrier, prévision à terminaison", () => {
  const a = financeAnalysis(input({ lines: [line({ amount: 6000 })], expenses: [expense({ amount: 3000, spent_on: "2027-02-10" })] }), { today: "2027-02-28" });
  assert.ok(a.elapsed! > 0.3 && a.elapsed! < 0.34);
  assert.ok(codes(a).includes("pace_ahead"));
  assert.ok(a.forecast! > 9000);
  assert.ok(codes(a).includes("forecast_overrun"));
});

test("contrôle interne : seuil d'approbation, justificatifs, sources, frais de gestion", () => {
  const a = financeAnalysis(
    input({
      settings: { ...settings, approval_threshold: 500 },
      lines: [line({ amount: 5000, category: "fees" })],
      sources: [source({ amount: 1070, indirect_rate: 7 })],
      expenses: [
        expense({ id: "big", amount: 800, category: "fees", funding_id: "f1" }),
        expense({ id: "ok", amount: 600, approved_at: "2027-01-11T00:00:00Z", approved_by: "u" }),
        expense({ id: "small", amount: 100, status: "committed", spent_on: "2026-12-01" }),
      ],
      withReceipt: new Set(["ok"]),
    }),
    { today: "2027-02-01" },
  );
  assert.deepEqual(
    a.awaitingApproval.map((e) => e.id),
    ["big"],
  );
  assert.deepEqual(
    a.withoutReceipt.map((e) => e.id),
    ["big"],
    "seuls les paiements demandent un justificatif",
  );
  assert.equal(a.bySource[0].indirectAllowed, 70);
  const all = codes(a);
  for (const code of ["approval", "receipts", "indirect:f1", "without_source", "old_commitments", "outside_period"]) assert.ok(all.includes(code), code);
});

test("catégories : dépassement, presque épuisé, sans prévision", () => {
  const a = financeAnalysis(
    input({
      lines: [line({ id: "a", category: "transport", amount: 100 }), line({ id: "b", category: "lodging", amount: 100 })],
      expenses: [expense({ category: "transport", amount: 120 }), expense({ category: "lodging", amount: 95 }), expense({ category: "training", amount: 10 })],
    }),
    { today: "2027-01-20" },
  );
  const all = codes(a);
  assert.ok(all.includes("category_overrun:transport"));
  assert.ok(all.includes("category_near:lodging"));
  assert.ok(all.includes("unplanned:training"));
  assert.ok(all.includes("budget_overrun"));
});

test("poste : engagé rattaché à sa prévision", () => {
  const a = financeAnalysis(input({ lines: [line({ id: "L", amount: 500 })], expenses: [expense({ line_id: "L", amount: 200 }), expense({ amount: 50 })] }), {
    today: "2027-02-01",
  });
  assert.equal(a.byLine[0].engaged, 200);
  assert.equal(a.byLine[0].rate, 0.4);
  assert.equal(a.unlinked, 50);
});

test("portefeuille : totaux par devise, projets en alerte critique d'abord", () => {
  const ok = financeAnalysis(input({ lines: [line({ amount: 100 })] }), { today: "2027-01-10" });
  const bad = financeAnalysis(input({ lines: [line({ amount: 100 })], expenses: [expense({ amount: 300 })] }), { today: "2027-01-10" });
  const cdf = financeAnalysis(input({ settings: { ...settings, currency: "CDF" }, lines: [line({ amount: 5 })] }), { today: "2027-01-10" });
  const result = portfolio([
    { id: "1", name: "A", analysis: ok },
    { id: "2", name: "B", analysis: bad },
    { id: "3", name: "C", analysis: cdf },
  ]);
  assert.equal(result.rows[0].name, "B");
  const usd = result.totals.find((row) => row.currency === "USD")!;
  assert.equal(usd.planned, 200);
  assert.equal(usd.projects, 2);
  assert.equal(result.totals.length, 2, "devises jamais additionnées");
});
