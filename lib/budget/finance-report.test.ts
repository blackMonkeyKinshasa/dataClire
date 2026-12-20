import { test } from "node:test";
import assert from "node:assert/strict";
import type { BudgetLine, Expense } from "./budget";
import { financeAnalysis, type FundingSource, type Tranche } from "./finance";
import { FINANCE_REPORTS, financeReportModel, portfolioReportModel } from "./finance-report";
import { reportDocx, reportXlsx } from "@/lib/engine/report-export";
import { reportPrintHtml } from "@/lib/engine/report-print";

const lines: BudgetLine[] = [
  {
    id: "L1",
    survey_id: null,
    category: "salary",
    label: "Enquêteurs",
    quantity: 10,
    unit_cost: 600,
    amount: 6000,
    notes: "",
    funding_id: "F",
    starts_on: "2027-02-01",
    ends_on: "2027-04-30",
  },
  { id: "L2", survey_id: null, category: "transport", label: "Carburant", quantity: 1, unit_cost: 1000, amount: 1000, notes: "" },
];
const expenses: Expense[] = [
  {
    id: "E1",
    survey_id: "S",
    line_id: "L1",
    field_agent_id: "A",
    category: "salary",
    label: "Paie février",
    amount: 2000,
    spent_on: "2027-02-28",
    payee: "Jean",
    reference: "PV-1",
    notes: "",
    funding_id: "F",
    status: "paid",
  },
  {
    id: "E2",
    survey_id: null,
    line_id: null,
    field_agent_id: null,
    category: "transport",
    label: "Carburant <mars>",
    amount: 300,
    spent_on: "2027-03-02",
    payee: null,
    reference: null,
    notes: "",
    status: "committed",
  },
];
const sources: FundingSource[] = [{ id: "F", name: "Fondation Santé", kind: "grant", reference: "CONV-1", amount: 10000, indirect_rate: 7, notes: "" }];
const tranches: Tranche[] = [
  {
    id: "T1",
    funding_id: "F",
    label: "Tranche 1",
    expected_on: "2027-01-15",
    amount: 6000,
    received_on: "2027-01-20",
    received_amount: 6000,
    reference: null,
    notes: "",
  },
  {
    id: "T2",
    funding_id: "F",
    label: "Tranche 2",
    expected_on: "2027-04-15",
    amount: 4000,
    received_on: null,
    received_amount: null,
    reference: null,
    notes: "",
  },
];
const settings = { currency: "USD", starts_on: "2027-01-01", ends_on: "2027-06-30", approval_threshold: 1000 };
const analysis = financeAnalysis(
  { settings, lines, expenses, sources, tranches, withReceipt: new Set(["E1"]) },
  { today: "2027-03-15", from: "2027-03-01", to: "2027-03-31" },
);
const ctx = {
  orgName: "Labo",
  projectName: "Enquête SMART",
  author: "Bob",
  analysis,
  sources,
  tranches,
  expenses,
  surveys: { S: "Ménages" },
  agents: { A: "ENQ-7K2P" },
  receipts: { E1: 1 },
  sourceId: "F",
  generatedOn: "2027-04-02",
};

test("chaque rapport produit des sections, un Word, un Excel et une page imprimable", () => {
  for (const kind of FINANCE_REPORTS) {
    const model = financeReportModel({ ...ctx, kind });
    assert.ok(model.sections.length > 0, kind);
    assert.match(model.subtitle, /USD/);
    assert.ok(reportDocx(model).size > 1000, `${kind} docx`);
    assert.ok(reportXlsx(model).size > 1000, `${kind} xlsx`);
    const html = reportPrintHtml(model);
    assert.match(html, /document de gestion interne/);
    assert.ok(!html.includes("<mars>"), "texte échappé");
  }
});

test("rapport complet : synthèse, alertes, contrôle interne et visa", () => {
  const model = financeReportModel({ ...ctx, kind: "management" });
  const ids = model.sections.map((section) => section.id);
  assert.deepEqual(ids, ["summary", "alerts", "indicators", "categories", "lines", "funding", "cashflow", "control", "signatures"]);
  const control = model.sections.find((section) => section.id === "control")!;
  assert.equal(control.table!.rows[0][1], "1", "la paie de 2 000 > seuil attend son approbation");
  const categories = model.sections.find((section) => section.id === "categories")!;
  assert.equal(categories.table!.headers.length, 7, "colonne « payé période » quand une période est choisie");
});

test("rapport au bailleur : seulement ce qui est imputé à la source", () => {
  const model = financeReportModel({ ...ctx, kind: "donor" });
  assert.match(model.title, /Fondation Santé/);
  const journal = model.sections.find((section) => section.id === "journal")!;
  assert.equal(journal.table, undefined, "aucune dépense de la source en mars");
  const all = financeReportModel({
    ...ctx,
    kind: "donor",
    analysis: financeAnalysis({ settings, lines, expenses, sources, tranches }, { today: "2027-03-15" }),
  });
  const rows = all.sections.find((section) => section.id === "journal")!.table!.rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0][4], "ENQ-7K2P", "agent désigné par son pseudonyme");
});

test("portefeuille", () => {
  const model = portfolioReportModel({
    orgName: "Labo",
    author: "Bob",
    generatedOn: "2027-04-02",
    asOf: "2027-03-31",
    projects: [{ id: "p", name: "Enquête SMART", analysis }],
  });
  assert.equal(model.sections[1].table!.rows[0][0], "Enquête SMART");
  assert.ok(reportXlsx(model).size > 1000);
});
