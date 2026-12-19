"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldHelp } from "@/components/ui/field-help";
import { HELP } from "@/lib/help/copy";
import { nutritionPrevalence } from "@/lib/engine/report-doc";
import {
  DATASET_KPI_KINDS,
  NUTRITION_KPI_KINDS,
  blockKpis,
  kpiKindLabel,
  kpiLabel,
  kpiValue,
  newKpi,
} from "@/lib/engine/report-kpis";
import { frequencyTable } from "@/lib/engine/stats";
import { tr } from "@/lib/i18n";
import type { Project, ReportBlock, ReportKpi, ReportKpiKind } from "@/types";

type VariableStat = "mean" | "median" | "share" | "filled";

const selectClass = "h-9 min-w-0 max-w-full rounded-lg border border-input bg-background px-2 text-xs";

/**
 * Choix des chiffres du bloc « Indicateurs » : cases à cocher pour les indicateurs
 * du jeu, ajout d'indicateurs sur une variable, libellé et ordre modifiables.
 */
export function KpiPicker({
  project,
  block,
  onChange,
}: {
  project: Project;
  block: ReportBlock;
  /** `undefined` = revenir au choix par défaut. */
  onChange: (kpis: ReportKpi[] | undefined) => void;
}) {
  const kpis = blockKpis(block);
  const hasNutrition = useMemo(() => nutritionPrevalence(project) !== null, [project]);
  const [variable, setVariable] = useState(project.codebook[0]?.name ?? "");
  const current = project.codebook.find((item) => item.name === variable);
  const isNumeric = current?.type === "numeric";
  const [stat, setStat] = useState<VariableStat>(isNumeric ? "mean" : "share");
  const effectiveStat: VariableStat = !isNumeric && (stat === "mean" || stat === "median") ? "share" : stat;
  const answers = useMemo(
    () =>
      current && effectiveStat === "share"
        ? frequencyTable(project.clean.table, current.name, 40).filter((item) => item.label !== "Manquant")
        : [],
    [project.clean.table, current, effectiveStat],
  );
  const [answer, setAnswer] = useState("");
  const effectiveAnswer = answers.some((item) => item.label === answer) ? answer : (answers[0]?.label ?? "");

  const has = (kind: ReportKpiKind) => kpis.some((kpi) => kpi.kind === kind);
  // Un bloc encore « par défaut » devient une liste explicite au premier changement.
  const commit = (next: ReportKpi[]) => onChange(next);

  function toggle(kind: ReportKpiKind, checked: boolean) {
    commit(checked ? [...kpis, newKpi(kind)] : kpis.filter((kpi) => kpi.kind !== kind));
  }

  function move(index: number, delta: number) {
    const next = [...kpis];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    commit(next);
  }

  function addVariableKpi() {
    if (!current) return;
    if (effectiveStat === "share" && !effectiveAnswer) return;
    commit([...kpis, newKpi(effectiveStat, current.name, effectiveStat === "share" ? effectiveAnswer : undefined)]);
  }

  const checkbox = (kind: ReportKpiKind, disabled = false) => (
    <label
      key={kind}
      className={`flex items-center gap-2 rounded-lg px-2 py-1 text-xs ${disabled ? "opacity-50" : "hover:bg-muted"}`}
    >
      <input
        type="checkbox"
        className="size-4 accent-cyan-500"
        checked={has(kind)}
        disabled={disabled}
        onChange={(event) => toggle(kind, event.target.checked)}
      />
      <span className="min-w-0 truncate">{kpiKindLabel(kind)}</span>
    </label>
  );

  return (
    <div className="no-print mb-3 space-y-4 rounded-xl border border-cyan-500/40 bg-cyan-500/5 p-3" data-testid="kpi-picker">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1 text-xs font-semibold">
          {tr("Choisir les indicateurs", "Choose indicators")}
          <FieldHelp text={HELP.report.kpiPicker} label={tr("Aide : choisir les indicateurs", "Help: choose indicators")} />
        </p>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => onChange(undefined)}
          tip={tr("Revenir à N, P, lignes sans anomalie et règles actives", "Back to N, P, rows without issues and active rules")}
        >
          <RotateCcw className="size-3.5" />
          {tr("Par défaut", "Default")}
        </Button>
      </div>

      <fieldset>
        <legend className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {tr("Sur tout le jeu de données", "On the whole dataset")}
        </legend>
        <div className="grid gap-x-2 sm:grid-cols-2 lg:grid-cols-3">{DATASET_KPI_KINDS.map((kind) => checkbox(kind))}</div>
      </fieldset>

      <fieldset>
        <legend className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {tr("Malnutrition (OMS / CMAM)", "Malnutrition (WHO / CMAM)")}
        </legend>
        <div className="grid gap-x-2 sm:grid-cols-2">{NUTRITION_KPI_KINDS.map((kind) => checkbox(kind, !hasNutrition))}</div>
        {!hasNutrition && (
          <p className="mt-1 text-[11px] text-muted-foreground">
            {tr(
              "Disponible une fois la variable « Statut nutritionnel MAS / MAM » ajoutée (Moteur de règles → Variables de suivi).",
              "Available once the “SAM / MAM nutrition status” variable is added (Rules engine → Follow-up variables).",
            )}
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {tr("Sur une variable", "On a variable")}
        </legend>
        <div className="flex flex-wrap items-center gap-2">
          <select
            className={selectClass}
            value={variable}
            onChange={(event) => setVariable(event.target.value)}
            aria-label={tr("Variable de l'indicateur", "Indicator variable")}
          >
            {project.codebook.map((item) => (
              <option key={item.name} value={item.name}>
                {item.name}
              </option>
            ))}
          </select>
          <select
            className={selectClass}
            value={effectiveStat}
            onChange={(event) => setStat(event.target.value as VariableStat)}
            aria-label={tr("Calcul", "Calculation")}
          >
            {isNumeric && <option value="mean">{kpiKindLabel("mean")}</option>}
            {isNumeric && <option value="median">{kpiKindLabel("median")}</option>}
            <option value="share">{kpiKindLabel("share")}</option>
            <option value="filled">{kpiKindLabel("filled")}</option>
          </select>
          {effectiveStat === "share" && (
            <select
              className={selectClass}
              value={effectiveAnswer}
              onChange={(event) => setAnswer(event.target.value)}
              aria-label={tr("Réponse comptée", "Answer counted")}
            >
              {answers.map((item) => (
                <option key={item.label} value={item.label}>
                  {item.label} ({item.count})
                </option>
              ))}
            </select>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={addVariableKpi}
            disabled={!current || (effectiveStat === "share" && !effectiveAnswer)}
          >
            <Plus className="size-3.5" />
            {tr("Ajouter l'indicateur", "Add the indicator")}
          </Button>
        </div>
      </fieldset>

      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {tr(`Dans le rapport, dans l'ordre (${kpis.length})`, `In the report, in order (${kpis.length})`)}
        </p>
        {kpis.length === 0 ? (
          <p className="text-xs text-muted-foreground">{tr("Aucun indicateur.", "No indicator.")}</p>
        ) : (
          <ol className="space-y-1">
            {kpis.map((kpi, index) => (
              <li key={kpi.id} className="flex items-center gap-1">
                <Input
                  className="h-8 min-w-0 flex-1 text-xs"
                  value={kpi.label ?? ""}
                  placeholder={kpiLabel(project, { ...kpi, label: undefined })}
                  onChange={(event) =>
                    commit(kpis.map((item) => (item.id === kpi.id ? { ...item, label: event.target.value } : item)))
                  }
                  aria-label={tr(`Libellé de l'indicateur ${index + 1}`, `Label of indicator ${index + 1}`)}
                />
                <span className="w-20 shrink-0 truncate text-right text-xs font-semibold text-cyan-500">
                  {kpiValue(project, kpi)}
                </span>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                  aria-label={tr("Monter", "Move up")}
                >
                  <ArrowUp className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  disabled={index === kpis.length - 1}
                  onClick={() => move(index, 1)}
                  aria-label={tr("Descendre", "Move down")}
                >
                  <ArrowDown className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  onClick={() => commit(kpis.filter((item) => item.id !== kpi.id))}
                  aria-label={tr(`Retirer ${kpiLabel(project, kpi)}`, `Remove ${kpiLabel(project, kpi)}`)}
                >
                  <X className="size-3.5" />
                </Button>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-1 text-[11px] text-muted-foreground">
          {tr(
            "Laissez le libellé vide pour garder le nom automatique. Le même choix sert à l'écran, à l'aperçu, au PDF, au Word, au PowerPoint et à l'Excel.",
            "Leave the label empty to keep the automatic name. The same choice is used on screen, in the preview, PDF, Word, PowerPoint and Excel.",
          )}
        </p>
      </div>
    </div>
  );
}
