"use client";

import { useMemo, useState } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { Calculator, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible";
import { HeadingWithHelp } from "@/components/ui/field-help";
import { Input, Label } from "@/components/ui/input";
import { FieldSelect } from "@/components/workbench/rules/shared";
import {
  TRANSFORM_PRESETS,
  describeTransform,
  newTransform,
  previewTransform,
  suggestUnitFixes,
} from "@/lib/engine/transform";
import { HELP } from "@/lib/help/copy";
import { formatNumber, tr } from "@/lib/i18n";
import { setTransforms } from "@/lib/store/app-store";
import type { ColumnTransform, Project, TransformOp } from "@/types";

type Condition = "all" | "gt" | "lt";

const selectClass = "h-10 w-full min-w-0 rounded-lg border border-input bg-card px-2 text-sm";

/**
 * Transformer une colonne entière depuis l'application : conversion d'unités
 * (grammes → kg…), multiplier, diviser, ajouter, arrondir — sur toutes les valeurs
 * ou seulement au-dessus / en dessous d'un seuil. Les données d'origine ne changent
 * pas : la transformation est une étape du nettoyage, annulable et reprise dans les scripts.
 */
export function TransformCard({ project, onChange }: { project: Project; onChange: (project: Project) => void }) {
  const numerics = useMemo(
    () => project.codebook.filter((variable) => variable.type === "numeric").map((variable) => ({ value: variable.name, label: variable.name })),
    [project.codebook],
  );
  const transforms = useMemo(() => project.transforms ?? [], [project.transforms]);
  const [variable, setVariable] = useState(numerics[0]?.value ?? "");
  const [preset, setPreset] = useState(TRANSFORM_PRESETS[0].id);
  const [customOp, setCustomOp] = useState<TransformOp>("divide");
  const [customValue, setCustomValue] = useState("");
  const [condition, setCondition] = useState<Condition>("all");
  const [threshold, setThreshold] = useState("");

  const current = numerics.some((item) => item.value === variable) ? variable : (numerics[0]?.value ?? "");
  const chosen = TRANSFORM_PRESETS.find((item) => item.id === preset);
  const amount = chosen ? chosen.value : Number(customValue.replace(",", "."));
  const limit = Number(threshold.replace(",", "."));
  const valid =
    !!current &&
    Number.isFinite(amount) &&
    (chosen || customValue.trim() !== "") &&
    !(!chosen && customOp === "divide" && amount === 0) &&
    (condition === "all" || (threshold.trim() !== "" && Number.isFinite(limit)));

  const draft: ColumnTransform | null = valid
    ? {
        id: "draft",
        variable: current,
        op: chosen ? chosen.op : customOp,
        value: amount,
        ...(condition === "all" ? {} : { when: { op: condition, value: limit } }),
        ...(chosen ? { note: chosen.label().replace(/\s*\(.*\)$/, "") } : {}),
      }
    : null;
  const preview = draft ? previewTransform(project.raw, draft, transforms) : null;
  const suggestions = useMemo(
    () =>
      suggestUnitFixes(project.raw, project.codebook).filter(
        (item) => !transforms.some((existing) => existing.variable === item.transform.variable && existing.op === item.transform.op),
      ),
    [project.raw, project.codebook, transforms],
  );

  function add(input: Omit<ColumnTransform, "id">, count: number) {
    const transform = newTransform(input);
    onChange(setTransforms(project, [...transforms, transform], describeTransform(transform)));
    toast.success(
      tr(
        `${formatNumber(count)} valeur(s) de ${transform.variable} transformée(s). Le nettoyage est relancé.`,
        `${formatNumber(count)} value(s) of ${transform.variable} transformed. Cleaning is re-run.`,
      ),
    );
  }

  function remove(transform: ColumnTransform) {
    onChange(
      setTransforms(
        project,
        transforms.filter((item) => item.id !== transform.id),
        tr(`Annulée : ${describeTransform(transform)}`, `Undone: ${describeTransform(transform)}`),
      ),
    );
  }

  return (
    <CollapsibleCard
      storageKey="codebook-transform"
      icon={Calculator}
      name={tr("la transformation de colonnes", "column transforms")}
      className="p-4"
      bodyClassName="space-y-3"
      data-testid="transform-card"
      title={
        <HeadingWithHelp as="h4" help={HELP.codebook.transform}>
          {tr("Transformer une colonne (unités, calcul)", "Transform a column (units, calculation)")}
        </HeadingWithHelp>
      }
    >
      <DismissibleHint id="transform-column" variant="inline">
        {tr(
          "Change toutes les valeurs d'une colonne d'un coup, par exemple des poids saisis en grammes remis en kg. Votre fichier d'origine ne change pas, et c'est annulable.",
          "Changes every value of a column at once, e.g. weights entered in grams put back in kg. Your original file does not change, and it can be undone.",
        )}
      </DismissibleHint>

      {suggestions.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/5 p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold">
            <Sparkles className="size-3.5 text-cyan-500" aria-hidden />
            {tr("Unités suspectes détectées", "Suspicious units detected")}
          </p>
          <ul className="space-y-1.5">
            {suggestions.map((item) => (
              <li key={item.transform.variable} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="min-w-0">
                  <span className="font-mono font-semibold">{item.transform.variable}</span> :{" "}
                  {formatNumber(item.count)} {item.reason}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  tip={describeTransform({ id: "s", ...item.transform })}
                  onClick={() => add(item.transform, item.count)}
                >
                  {tr(`Corriger (${item.transform.note})`, `Fix (${item.transform.note})`)}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!numerics.length ? (
        <p className="text-xs text-muted-foreground">{tr("Aucune variable numérique dans ce projet.", "No numeric variable in this project.")}</p>
      ) : (
        <>
          <FieldSelect id="transform-variable" label={tr("Colonne", "Column")} value={current} onChange={setVariable} options={numerics} />

          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <Label htmlFor="transform-preset">{tr("Opération", "Operation")}</Label>
              <select id="transform-preset" className={selectClass} value={preset} onChange={(event) => setPreset(event.target.value)}>
                {TRANSFORM_PRESETS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label()}
                  </option>
                ))}
                <option value="custom">{tr("Autre calcul…", "Other calculation…")}</option>
              </select>
            </div>
            {preset === "custom" && (
              <div className="flex gap-2">
                <div className="w-28 shrink-0">
                  <Label htmlFor="transform-op">{tr("Calcul", "Calculation")}</Label>
                  <select
                    id="transform-op"
                    className={selectClass}
                    value={customOp}
                    onChange={(event) => setCustomOp(event.target.value as TransformOp)}
                  >
                    <option value="divide">{tr("÷ diviser", "÷ divide")}</option>
                    <option value="multiply">{tr("× multiplier", "× multiply")}</option>
                    <option value="add">{tr("+ ajouter", "+ add")}</option>
                    <option value="round">{tr("arrondir", "round")}</option>
                  </select>
                </div>
                <div className="min-w-0 flex-1">
                  <Label htmlFor="transform-value">
                    {customOp === "round" ? tr("Décimales", "Decimals") : tr("Par / de", "By")}
                  </Label>
                  <Input
                    id="transform-value"
                    inputMode="decimal"
                    value={customValue}
                    placeholder={customOp === "round" ? "1" : customOp === "add" ? "-1" : "1000"}
                    onChange={(event) => setCustomValue(event.target.value)}
                  />
                </div>
              </div>
            )}
          </div>

          <fieldset className="space-y-1">
            <legend className="text-xs font-semibold">{tr("Sur quelles valeurs ?", "On which values?")}</legend>
            <label className="flex items-center gap-2 text-xs">
              <input type="radio" name="transform-when" className="accent-cyan-500" checked={condition === "all"} onChange={() => setCondition("all")} />
              {tr("Toutes les valeurs", "Every value")}
            </label>
            {(["gt", "lt"] as const).map((op) => (
              <label key={op} className="flex flex-wrap items-center gap-2 text-xs">
                <input type="radio" name="transform-when" className="accent-cyan-500" checked={condition === op} onChange={() => setCondition(op)} />
                {op === "gt"
                  ? tr("Seulement les valeurs au-dessus de", "Only values above")
                  : tr("Seulement les valeurs en dessous de", "Only values below")}
                {condition === op && (
                  <Input
                    className="h-8 w-24"
                    inputMode="decimal"
                    value={threshold}
                    placeholder={op === "gt" ? "100" : "3"}
                    aria-label={tr("Seuil", "Threshold")}
                    onChange={(event) => setThreshold(event.target.value)}
                  />
                )}
              </label>
            ))}
            <p className="text-[11px] text-muted-foreground">
              {tr(
                "Exemple : seuls les poids au-dessus de 100 sont en grammes ; ceux déjà en kg ne bougent pas.",
                "Example: only weights above 100 are in grams; those already in kg stay as they are.",
              )}
            </p>
          </fieldset>

          <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs" role="status">
            {!draft || !preview
              ? tr("Choisissez la colonne, l'opération et, si besoin, le seuil.", "Choose the column, the operation and, if needed, the threshold.")
              : preview.changed === 0
                ? tr("Aucune valeur ne serait changée.", "No value would change.")
                : tr(
                    `${formatNumber(preview.changed)} valeur(s) sur ${formatNumber(preview.numeric)} seront changées. Ex. : ${preview.examples.map((item) => `${formatNumber(item.before)} → ${formatNumber(item.after)}`).join(" · ")}`,
                    `${formatNumber(preview.changed)} value(s) out of ${formatNumber(preview.numeric)} will change. E.g.: ${preview.examples.map((item) => `${formatNumber(item.before)} → ${formatNumber(item.after)}`).join(" · ")}`,
                  )}
          </p>

          <Button
            type="button"
            variant="accent"
            disabled={!draft || !preview?.changed}
            tip={tr("Appliquer à toutes les lignes concernées et relancer le nettoyage (z-scores et contrôles recalculés)", "Apply to every matching row and re-run cleaning (z-scores and checks recomputed)")}
            onClick={() => {
              if (!draft || !preview) return;
              const { id: _id, ...input } = draft;
              void _id;
              add(input, preview.changed);
            }}
          >
            <Calculator className="size-4" />
            {preview?.changed
              ? tr(`Transformer ${formatNumber(preview.changed)} valeur(s)`, `Transform ${formatNumber(preview.changed)} value(s)`)
              : tr("Transformer", "Transform")}
          </Button>
        </>
      )}

      {transforms.length > 0 && (
        <div className="space-y-1 border-t border-border pt-3">
          <p className="text-xs font-semibold">{tr("Transformations actives (dans l'ordre)", "Active transforms (in order)")}</p>
          <ul className="space-y-1">
            {transforms.map((transform) => (
              <li key={transform.id} className="flex items-center justify-between gap-2 rounded-lg border border-border py-0.5 pr-0.5 pl-2.5 text-[11px]">
                <span className="min-w-0 truncate font-mono">{describeTransform(transform)}</span>
                <button
                  type="button"
                  className="flex size-6 shrink-0 items-center justify-center rounded-md hover:bg-muted pointer-coarse:size-9"
                  aria-label={tr(`Annuler : ${describeTransform(transform)}`, `Undo: ${describeTransform(transform)}`)}
                  onClick={() => remove(transform)}
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </CollapsibleCard>
  );
}
