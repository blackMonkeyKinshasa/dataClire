import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { suggestImputations } from "@/lib/engine/impute";
import type { CodebookVariable, DataRow } from "@/types";

function row(id: number, values: Record<string, string | number | null>): DataRow {
  return {
    _id: id,
    _flags: [],
    _anomalies: [],
    ...values,
  };
}

const codebook: CodebookVariable[] = [
  { name: "operator", label: "Opérateur", type: "categorical", role: "Economic", missingValues: [] },
  { name: "amount", label: "Montant", type: "numeric", role: "Outcome", missingValues: [] },
  { name: "fee_amount", label: "Frais", type: "numeric", role: "Economic", missingValues: [] },
  { name: "net_amount", label: "Net", type: "numeric", role: "Outcome", missingValues: [] },
  { name: "status", label: "Statut", type: "categorical", role: "Other", missingValues: [] },
];

describe("suggestImputations", () => {
  it("estime net_amount par formule amount - fee", () => {
    const rows = [
      row(1, { operator: "MTN", amount: 1000, fee_amount: 50, net_amount: null, status: "success" }),
      row(2, { operator: "MTN", amount: 2000, fee_amount: 80, net_amount: 1920, status: "success" }),
    ];
    const suggestions = suggestImputations(rows, codebook);
    const net = suggestions.find((item) => item.rowId === 1 && item.column === "net_amount");
    assert.equal(net?.value, "950");
    assert.equal(net?.source, "formula");
    assert.equal(net?.status, "pending");
  });

  it("estime un catégoriel par mode de groupe", () => {
    const rows = [
      row(1, { operator: "Orange", amount: 100, fee_amount: 5, net_amount: 95, status: "success" }),
      row(2, { operator: "Orange", amount: 120, fee_amount: 6, net_amount: 114, status: "success" }),
      row(3, { operator: "Orange", amount: 110, fee_amount: 5, net_amount: 105, status: null }),
    ];
    const suggestions = suggestImputations(rows, codebook);
    const status = suggestions.find((item) => item.rowId === 3 && item.column === "status");
    assert.equal(status?.value, "success");
    assert.equal(status?.source, "group_mode");
  });

  it("ignore les colonnes quasi vides (email)", () => {
    const withEmail: CodebookVariable[] = [
      ...codebook,
      { name: "email", label: "Email", type: "text", role: "ID", missingValues: [] },
    ];
    const rows = [
      row(1, {
        operator: "MTN",
        amount: 100,
        fee_amount: 5,
        net_amount: 95,
        status: "ok",
        email: null,
      }),
      row(2, {
        operator: "MTN",
        amount: 200,
        fee_amount: 8,
        net_amount: 192,
        status: "ok",
        email: null,
      }),
    ];
    const suggestions = suggestImputations(rows, withEmail);
    assert.equal(
      suggestions.some((item) => item.column === "email"),
      false,
    );
  });
});
