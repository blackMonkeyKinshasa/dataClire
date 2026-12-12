"use client";

import { LabelWithHelp } from "@/components/ui/field-help";
import { Label } from "@/components/ui/input";
import type { LogicOp, RuleKind } from "@/types";

export const RULE_KIND_LABEL: Record<RuleKind, string> = {
  required: "Champ obligatoire (non vide)",
  sentinel: "Codes sentinelles (−99, 999…) → manquant",
  range: "Plage min-max",
  equals: "Égal à une valeur",
  outlier_iqr: "Outlier IQR",
  outlier_z: "Outlier Z-score",
  duplicate: "Doublons",
  consent: "Consentement",
  repeat_diff: "Double mesure",
  panel_delta: "Variation entre visites",
  logic_if: "Si… alors (cohérence)",
  who_flag: "Flag z-score OMS",
  cross_compare: "Comparer deux variables",
  diff_range: "Écart entre deux variables",
  date_order: "Ordre de dates",
  date_window: "Fenêtre de visite",
  skip_logic: "Skip logic (détail interdit)",
  digit_heaping: "Préférence de chiffres",
  below_lod: "Sous la limite de détection",
};

export const LOGIC_OPS: Array<{ value: LogicOp; label: string }> = [
  { value: "eq", label: "égal à" },
  { value: "neq", label: "différent de" },
  { value: "lt", label: "inférieur à" },
  { value: "gt", label: "supérieur à" },
  { value: "lte", label: "≤" },
  { value: "gte", label: "≥" },
  { value: "missing", label: "manquant" },
  { value: "not_missing", label: "non manquant" },
];

export function parseScalar(raw: string): string | number {
  const trimmed = raw.trim();
  if (trimmed === "") return "";
  const n = Number(trimmed.replace(",", "."));
  return Number.isNaN(n) ? trimmed : n;
}

export function FieldSelect({
  id,
  label,
  value,
  onChange,
  options,
  help,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  help?: string;
}) {
  return (
    <div>
      {help ? (
        <LabelWithHelp htmlFor={id} help={help}>
          {label}
        </LabelWithHelp>
      ) : (
        <Label htmlFor={id}>{label}</Label>
      )}
      <select
        id={id}
        className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
