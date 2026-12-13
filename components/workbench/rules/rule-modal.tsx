"use client";

import { FormEvent, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LabelWithHelp } from "@/components/ui/field-help";
import { Input, Label } from "@/components/ui/input";
import { HELP, RULE_ACTION_HELP, RULE_KIND_HELP } from "@/lib/help/copy";
import { COMPARE_OPS } from "@/lib/engine/engines";
import { uid } from "@/lib/utils";
import type { CleaningRule, CompareOp, LogicOp, Project, RuleAction, RuleKind } from "@/types";
import { RULE_KIND_LABEL, logicOps, parseScalar, FieldSelect } from "@/components/workbench/rules/shared";
import { tr } from "@/lib/i18n";
import { tipProps } from "@/components/ui/action-tip";

export function RuleModal({
  project,
  idVar,
  orderVar,
  onClose,
  onSave,
}: {
  project: Project;
  idVar: string;
  orderVar: string;
  onClose: () => void;
  onSave: (rule: CleaningRule) => void;
}) {
  const [name, setName] = useState("");
  const [targetVar, setTargetVar] = useState(project.codebook[0]?.name ?? "");
  const [kind, setKind] = useState<RuleKind>("required");
  const [action, setAction] = useState<RuleAction>("flag");
  const [values, setValues] = useState("-99, 999");
  const [min, setMin] = useState("0");
  const [max, setMax] = useState("120");
  const [equals, setEquals] = useState("0");
  const [variable2, setVariable2] = useState(project.codebook[1]?.name ?? project.codebook[0]?.name ?? "");
  const [threshold, setThreshold] = useState("0.2");
  const [panelId, setPanelId] = useState(idVar);
  const [panelOrder, setPanelOrder] = useState(orderVar);
  const [minDelta, setMinDelta] = useState("-500");
  const [maxDelta, setMaxDelta] = useState("700");
  const [scale, setScale] = useState("1");
  const [mode, setMode] = useState<"abs" | "percent">("abs");
  const [ifOp, setIfOp] = useState<LogicOp>("eq");
  const [ifValue, setIfValue] = useState("0");
  const [thenVar, setThenVar] = useState(project.codebook[1]?.name ?? "");
  const [thenOp, setThenOp] = useState<LogicOp>("missing");
  const [thenValue, setThenValue] = useState("");
  const [whoIndex, setWhoIndex] = useState<"haz" | "waz" | "whz" | "bmiz" | "acaz">("whz");
  const [compareOp, setCompareOp] = useState<CompareOp>("gt");
  const [offsetDays, setOffsetDays] = useState("0");
  const [minDays, setMinDays] = useState("0");
  const [maxDays, setMaxDays] = useState("14");
  const [ifVar, setIfVar] = useState(project.codebook[0]?.name ?? "");
  const [digits, setDigits] = useState("0, 5");
  const [lodThreshold, setLodThreshold] = useState("0.01");

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const params: CleaningRule["params"] = {};
    if (kind === "sentinel") {
      params.values = values.split(",").map((item) => parseScalar(item));
    }
    if (kind === "range") {
      params.min = Number(min);
      params.max = Number(max);
    }
    if (kind === "equals" || kind === "consent") params.equals = parseScalar(equals);
    if (kind === "duplicate") params.columns = [targetVar];
    if (kind === "repeat_diff") {
      params.variable2 = variable2;
      params.threshold = Number(threshold);
    }
    if (kind === "panel_delta") {
      params.idVar = panelId;
      params.orderVar = panelOrder;
      params.minDelta = Number(minDelta);
      params.maxDelta = Number(maxDelta);
      params.scale = Number(scale) || 1;
      params.mode = mode;
    }
    if (kind === "logic_if") {
      params.ifOp = ifOp;
      params.ifValue = parseScalar(ifValue);
      params.thenVar = thenVar;
      params.thenOp = thenOp;
      params.thenValue = parseScalar(thenValue);
    }
    if (kind === "who_flag") params.index = whoIndex;
    if (kind === "cross_compare") {
      params.variable2 = variable2;
      params.op = compareOp;
    }
    if (kind === "diff_range") {
      params.variable2 = variable2;
      params.min = Number(min);
      params.max = Number(max);
    }
    if (kind === "date_order") {
      params.variable2 = variable2;
      params.op = compareOp;
      params.offsetDays = Number(offsetDays) || 0;
    }
    if (kind === "date_window") {
      params.variable2 = variable2;
      params.minDays = Number(minDays);
      params.maxDays = Number(maxDays);
    }
    if (kind === "skip_logic") {
      params.ifVar = ifVar;
      params.ifOp = ifOp;
      params.ifValue = parseScalar(ifValue);
    }
    if (kind === "digit_heaping") {
      params.digits = digits
        .split(",")
        .map((item) => Number(item.trim()))
        .filter((value) => Number.isFinite(value));
    }
    if (kind === "below_lod") params.threshold = Number(lodThreshold);
    onSave({
      id: uid("RULE"),
      name,
      kind,
      targetVar,
      action,
      params,
      active: true,
    });
  }

  const vars = project.codebook.map((variable) => ({ value: variable.name, label: variable.name }));

  const modal = (
    <div
      className="fixed inset-0 z-100 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rule-modal-title"
    >
      <Card className="flex max-h-[min(90vh,720px)] w-full max-w-lg flex-col overflow-hidden shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-4">
          <h3 id="rule-modal-title" className="font-bold">
            {tr("Ajouter une règle", "Add a rule")}
          </h3>
          <button
            type="button"
            {...tipProps(tr("Fermer", "Close"))} onClick={onClose}
            aria-label={tr("Fermer", "Close")}
            className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-5" />
          </button>
        </div>
        <form className="space-y-4 overflow-y-auto p-6" onSubmit={onSubmit}>
          <div>
            <LabelWithHelp htmlFor="rule-name" help={HELP.rule.name}>
              {tr("Nom", "Name")}
            </LabelWithHelp>
            <Input id="rule-name" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FieldSelect
              id="target"
              label="Variable"
              help={HELP.rule.target}
              value={targetVar}
              onChange={setTargetVar}
              options={vars}
            />
            <FieldSelect
              id="kind"
              label={tr("Type de règle", "Rule type")}
              help={`${HELP.rule.kind} ${RULE_KIND_HELP[kind]}`}
              value={kind}
              onChange={(value) => {
                const next = value as RuleKind;
                setKind(next);
                if (next === "required") setAction("flag");
                if (next === "sentinel") setAction("recode_missing");
              }}
              options={(Object.keys(RULE_KIND_LABEL) as RuleKind[]).map((item) => ({
                value: item,
                label: RULE_KIND_LABEL[item],
              }))}
            />
          </div>
          {kind === "required" ? (
            <p className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 px-3 py-2 text-xs text-muted-foreground">
              {tr("Signale les lignes où la variable est vide (null / NA). Ce n’est pas une sentinelle : les codes −99 / 999 se règlent avec « Codes sentinelles ».", "Flags rows where the variable is empty (null / NA). This is not a sentinel code: −99 / 999 codes are handled with “Sentinel codes”.")}
            </p>
          ) : null}
          <div>
            <LabelWithHelp htmlFor="action" help={`${HELP.rule.action} ${RULE_ACTION_HELP[action]}`}>
              Action
            </LabelWithHelp>
            <select
              id="action"
              className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
              value={action}
              onChange={(e) => setAction(e.target.value as RuleAction)}
            >
              <option value="flag">{tr("Signaler (flag)", "Flag")}</option>
              {kind !== "required" ? (
                <option value="recode_missing">{tr("Recoder en manquant", "Recode to missing")}</option>
              ) : null}
              <option value="drop">{tr("Exclure la ligne", "Exclude the row")}</option>
              {kind !== "required" ? (
                <>
                  <option value="winsorize">{tr("Winsoriser", "Winsorize")}</option>
                  <option value="dedupe">{tr("Dédupliquer", "Remove duplicates")}</option>
                </>
              ) : null}
            </select>
          </div>
          {kind === "sentinel" && (
            <div>
              <LabelWithHelp htmlFor="values" help={HELP.rule.sentinel}>
                {tr("Valeurs sentinelles", "Sentinel values")}
              </LabelWithHelp>
              <Input id="values" value={values} onChange={(e) => setValues(e.target.value)} />
            </div>
          )}
          {kind === "range" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <LabelWithHelp htmlFor="min" help={HELP.rule.range}>
                  Min
                </LabelWithHelp>
                <Input id="min" value={min} onChange={(e) => setMin(e.target.value)} />
              </div>
              <div>
                <LabelWithHelp htmlFor="max" help={HELP.rule.range}>
                  Max
                </LabelWithHelp>
                <Input id="max" value={max} onChange={(e) => setMax(e.target.value)} />
              </div>
            </div>
          )}
          {(kind === "equals" || kind === "consent") && (
            <div>
              <LabelWithHelp htmlFor="equals" help={HELP.rule.equals}>
                {tr("Valeur cible", "Target value")}
              </LabelWithHelp>
              <Input id="equals" value={equals} onChange={(e) => setEquals(e.target.value)} />
            </div>
          )}
          {kind === "repeat_diff" && (
            <div className="grid grid-cols-2 gap-3">
              <FieldSelect
                id="variable2"
                label={tr("Seconde mesure", "Second measurement")}
                help={tr("Deuxième colonne du même item (retest / double saisie).", "Second column of the same item (retest / double entry).")}
                value={variable2}
                onChange={setVariable2}
                options={vars}
              />
              <div>
                <LabelWithHelp htmlFor="threshold" help={HELP.rule.threshold}>
                  {tr("Écart max toléré", "Maximum allowed gap")}
                </LabelWithHelp>
                <Input id="threshold" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
              </div>
            </div>
          )}
          {kind === "panel_delta" && (
            <div className="grid grid-cols-2 gap-3">
              <FieldSelect
                id="panel-id-rule"
                label={tr("Identifiant", "Identifier")}
                help={HELP.engines.idVar}
                value={panelId}
                onChange={setPanelId}
                options={vars}
              />
              <FieldSelect
                id="panel-order-rule"
                label={tr("Visite / date", "Visit / date")}
                help={HELP.engines.orderVar}
                value={panelOrder}
                onChange={setPanelOrder}
                options={vars}
              />
              <div>
                <LabelWithHelp htmlFor="min-delta" help={HELP.rule.panelDelta}>
                  Delta min
                </LabelWithHelp>
                <Input id="min-delta" value={minDelta} onChange={(e) => setMinDelta(e.target.value)} />
              </div>
              <div>
                <LabelWithHelp htmlFor="max-delta" help={HELP.rule.panelDelta}>
                  Delta max
                </LabelWithHelp>
                <Input id="max-delta" value={maxDelta} onChange={(e) => setMaxDelta(e.target.value)} />
              </div>
              <div>
                <LabelWithHelp htmlFor="scale" help={HELP.derived.scale}>
                  {tr("Échelle", "Scale")}
                </LabelWithHelp>
                <Input id="scale" value={scale} onChange={(e) => setScale(e.target.value)} />
              </div>
              <FieldSelect
                id="mode"
                label="Mode"
                help={tr("Absolu = différence brute ; % = variation relative entre deux visites.", "Absolute = raw difference; % = relative change between two visits.")}
                value={mode}
                onChange={(value) => setMode(value as "abs" | "percent")}
                options={[
                  { value: "abs", label: tr("Écart absolu", "Absolute gap") },
                  { value: "percent", label: tr("Variation %", "Change %") },
                ]}
              />
            </div>
          )}
          {kind === "logic_if" && (
            <div className="grid grid-cols-2 gap-3">
              <FieldSelect
                id="if-op"
                label={tr("Si la variable…", "If the variable…")}
                value={ifOp}
                onChange={(value) => setIfOp(value as LogicOp)}
                options={logicOps()}
              />
              {ifOp !== "missing" && ifOp !== "not_missing" && (
                <div>
                  <Label htmlFor="if-value">{tr("Valeur", "Value")}</Label>
                  <Input id="if-value" value={ifValue} onChange={(e) => setIfValue(e.target.value)} />
                </div>
              )}
              <FieldSelect id="then-var" label={tr("Alors, la variable…", "Then the variable…")} value={thenVar} onChange={setThenVar} options={vars} />
              <FieldSelect
                id="then-op"
                label={tr("doit être", "must be")}
                value={thenOp}
                onChange={(value) => setThenOp(value as LogicOp)}
                options={logicOps()}
              />
              {thenOp !== "missing" && thenOp !== "not_missing" && (
                <div className="col-span-2">
                  <Label htmlFor="then-value">{tr("Valeur", "Value")}</Label>
                  <Input id="then-value" value={thenValue} onChange={(e) => setThenValue(e.target.value)} />
                </div>
              )}
            </div>
          )}
          {kind === "who_flag" && (
            <FieldSelect
              id="who-index"
              label={tr("Indice OMS (colonne déjà calculée)", "WHO index (column already computed)")}
              value={whoIndex}
              onChange={(value) => setWhoIndex(value as "haz" | "waz" | "whz" | "bmiz" | "acaz")}
              options={[
                { value: "haz", label: tr("HAZ hors [-6 ; 6]", "HAZ outside [-6; 6]") },
                { value: "waz", label: tr("WAZ hors [-6 ; 5]", "WAZ outside [-6; 5]") },
                { value: "whz", label: tr("WHZ hors [-5 ; 5]", "WHZ outside [-5; 5]") },
                { value: "bmiz", label: tr("BMIZ hors [-5 ; 5]", "BMIZ outside [-5; 5]") },
                { value: "acaz", label: tr("ACAZ hors [-5 ; 5]", "ACAZ outside [-5; 5]") },
              ]}
            />
          )}
          {(kind === "cross_compare" || kind === "diff_range" || kind === "date_order" || kind === "date_window") && (
            <FieldSelect
              id="variable2-generic"
              label={kind.startsWith("date") ? tr("Date de référence", "Reference date") : tr("Seconde variable", "Second variable")}
              value={variable2}
              onChange={setVariable2}
              options={vars}
            />
          )}
          {kind === "cross_compare" && (
            <FieldSelect
              id="compare-op"
              label={tr("La cible doit être", "The target must be")}
              value={compareOp}
              onChange={(value) => setCompareOp(value as CompareOp)}
              options={COMPARE_OPS}
            />
          )}
          {kind === "diff_range" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="diff-min">{tr("Écart min", "Min gap")}</Label>
                <Input id="diff-min" value={min} onChange={(e) => setMin(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="diff-max">{tr("Écart max", "Max gap")}</Label>
                <Input id="diff-max" value={max} onChange={(e) => setMax(e.target.value)} />
              </div>
            </div>
          )}
          {kind === "date_order" && (
            <div className="grid grid-cols-2 gap-3">
              <FieldSelect
                id="date-op"
                label={tr("Ordre attendu", "Expected order")}
                value={compareOp}
                onChange={(value) => setCompareOp(value as CompareOp)}
                options={COMPARE_OPS}
              />
              <div>
                <Label htmlFor="offset-days">{tr("Décalage (jours)", "Offset (days)")}</Label>
                <Input id="offset-days" value={offsetDays} onChange={(e) => setOffsetDays(e.target.value)} />
              </div>
            </div>
          )}
          {kind === "date_window" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="min-days">{tr("Jours min", "Min days")}</Label>
                <Input id="min-days" value={minDays} onChange={(e) => setMinDays(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="max-days">{tr("Jours max", "Max days")}</Label>
                <Input id="max-days" value={maxDays} onChange={(e) => setMaxDays(e.target.value)} />
              </div>
            </div>
          )}
          {kind === "skip_logic" && (
            <div className="grid grid-cols-2 gap-3">
              <FieldSelect id="if-var" label={tr("Si cette question…", "If this question…")} value={ifVar} onChange={setIfVar} options={vars} />
              <FieldSelect
                id="skip-if-op"
                label={tr("vaut", "equals")}
                value={ifOp}
                onChange={(value) => setIfOp(value as LogicOp)}
                options={logicOps()}
              />
              {ifOp !== "missing" && ifOp !== "not_missing" && (
                <div className="col-span-2">
                  <LabelWithHelp htmlFor="skip-if-value" help={HELP.rule.skipLogic}>
                    {tr("Valeur filtre (le détail doit alors être vide)", "Filter value (the detail must then be empty)")}
                  </LabelWithHelp>
                  <Input id="skip-if-value" value={ifValue} onChange={(e) => setIfValue(e.target.value)} />
                </div>
              )}
            </div>
          )}
          {kind === "digit_heaping" && (
            <div>
              <LabelWithHelp htmlFor="digits" help={HELP.rule.digits}>
                {tr("Chiffres à signaler", "Digits to flag")}
              </LabelWithHelp>
              <Input id="digits" value={digits} onChange={(e) => setDigits(e.target.value)} />
            </div>
          )}
          {kind === "below_lod" && (
            <div>
              <LabelWithHelp htmlFor="lod" help={HELP.rule.lod}>
                {tr("Seuil de détection", "Detection limit")}
              </LabelWithHelp>
              <Input id="lod" value={lodThreshold} onChange={(e) => setLodThreshold(e.target.value)} />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" tip={tr("Fermer sans créer la règle", "Close without creating the rule")} variant="ghost" onClick={onClose}>
              {tr("Annuler", "Cancel")}
            </Button>
            <Button tip={tr("Ajouter cette règle au projet ; elle sera vérifiée sur toutes les lignes", "Add this rule to the project; it will be checked on every row")} type="submit">{tr("Enregistrer", "Save")}</Button>
          </div>
        </form>
      </Card>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(modal, document.body);
}
