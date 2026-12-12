"use client";

import { LabelWithHelp } from "@/components/ui/field-help";
import { Label } from "@/components/ui/input";
import { bilingual, tr } from "@/lib/i18n";
import type { LogicOp, RuleAction, RuleKind } from "@/types";

const RULE_KIND_LABEL_FR: Record<RuleKind, string> = {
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

const RULE_KIND_LABEL_EN: Record<RuleKind, string> = {
  required: "Required field (not empty)",
  sentinel: "Sentinel codes (−99, 999…) → missing",
  range: "Min–max range",
  equals: "Equal to a value",
  outlier_iqr: "IQR outlier",
  outlier_z: "Z-score outlier",
  duplicate: "Duplicates",
  consent: "Consent",
  repeat_diff: "Double measurement",
  panel_delta: "Change between visits",
  logic_if: "If… then (consistency)",
  who_flag: "WHO z-score flag",
  cross_compare: "Compare two variables",
  diff_range: "Gap between two variables",
  date_order: "Date order",
  date_window: "Visit window",
  skip_logic: "Skip logic (forbidden detail)",
  digit_heaping: "Digit preference",
  below_lod: "Below the detection limit",
};

export const RULE_KIND_LABEL = bilingual(RULE_KIND_LABEL_FR, RULE_KIND_LABEL_EN);

export const RULE_ACTION_LABEL = bilingual<Record<RuleAction, string>>(
  {
    flag: "Signaler seulement",
    recode_missing: "Recoder en NA",
    winsorize: "Plafonner",
    drop: "Exclure la ligne",
    dedupe: "Supprimer le doublon",
  },
  {
    flag: "Flag only",
    recode_missing: "Recode to NA",
    winsorize: "Cap (winsorize)",
    drop: "Exclude the row",
    dedupe: "Remove the duplicate",
  },
);

export function logicOps(): Array<{ value: LogicOp; label: string }> {
  return [
    { value: "eq", label: tr("égal à", "equal to") },
    { value: "neq", label: tr("différent de", "not equal to") },
    { value: "lt", label: tr("inférieur à", "less than") },
    { value: "gt", label: tr("supérieur à", "greater than") },
    { value: "lte", label: "≤" },
    { value: "gte", label: "≥" },
    { value: "missing", label: tr("manquant", "missing") },
    { value: "not_missing", label: tr("non manquant", "not missing") },
  ];
}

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
