"use client";

import { FormEvent, useDeferredValue, useMemo, useState } from "react";
import { CalendarClock, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FieldHelp, HeadingWithHelp, LabelWithHelp } from "@/components/ui/field-help";
import { Input, Textarea } from "@/components/ui/input";
import {
  checkFormula,
  evaluateFormula,
  formulaColumns,
  formulaResultType,
  parseFormula,
  usesGroupFunctions,
  type FormulaValue,
} from "@/lib/engine/formula";
import { cellOf, getColumn, type ColumnarTable } from "@/lib/engine/table";
import { DERIVED_KIND_HELP, HELP } from "@/lib/help/copy";
import { derivedKindLabel } from "@/lib/engine/panel";
import { patchDerived } from "@/lib/store/app-store";
import { uid } from "@/lib/utils";
import type { DataRow, DerivedKind, DerivedVariable, Project } from "@/types";
import type { ZscoreMethod } from "@/lib/engine/who-zscore";

function zscoreMethodOptions(): Array<{ value: ZscoreMethod; label: string }> {
  return [
    { value: "who", label: tr("OMS anthro (conseillé)", "WHO anthro (recommended)") },
    { value: "zscore06", label: tr("zscore06 (Stata, jusqu'à 61 mois)", "zscore06 (Stata, up to 61 months)") },
  ];
}
import { FieldSelect } from "@/components/workbench/rules/shared";
import { formatNumber, tr } from "@/lib/i18n";
import { TruncatedText } from "@/components/ui/truncated-text";
import { CollapsibleCard } from "@/components/ui/collapsible";
import { tipProps } from "@/components/ui/action-tip";

/** Lignes réduites aux colonnes utiles (aperçu d'une formule sur tout le tableau, sans tout matérialiser). */
function rowsFor(table: ColumnarTable, names: string[]): DataRow[] {
  const columns = [...new Set(names)]
    .map((name) => [name, getColumn(table, name)] as const)
    .filter((entry): entry is readonly [string, NonNullable<ReturnType<typeof getColumn>>] => Boolean(entry[1]));
  const rows: DataRow[] = new Array(table.rowCount);
  for (let i = 0; i < table.rowCount; i += 1) {
    const row = { _id: table.ids[i], _anomalies: [], _flags: [] } as DataRow;
    for (const [name, column] of columns) row[name] = cellOf(column, i);
    rows[i] = row;
  }
  return rows;
}

type FormulaCheck =
  | { ok: false; error: string }
  | { ok: true; grouped: boolean; values: FormulaValue[]; type: "numeric" | "text"; missing: number };

const FORMULA_EXAMPLES: Array<{ code: string; fr: string; en: string }> = [
  { code: "poids * 1000", fr: "conversion kg → g", en: "kg → g conversion" },
  { code: 'if(pb < 115 or oedemes == "oui", "MAS", "autre")', fr: "condition (cond / ifelse)", en: "condition (cond / ifelse)" },
  { code: "date_sortie - date_admission", fr: "durée en jours", en: "duration in days" },
  { code: "(poids - lag(poids)) * 1000", fr: "écart vs visite précédente", en: "change vs previous visit" },
  { code: "last(poids) - first(poids)", fr: "sortie − admission, par enfant", en: "discharge − admission, per child" },
  { code: "group_max(poids)", fr: "egen max(), par enfant", en: "egen max(), per child" },
];

export function DerivedCard({
  project,
  idVar,
  orderVar,
  onChange,
}: {
  project: Project;
  idVar: string;
  orderVar: string;
  onChange: (project: Project) => void;
}) {
  const derived = project.derived ?? [];
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<DerivedKind>("lag_delta");
  const [sourceVar, setSourceVar] = useState(project.codebook[0]?.name ?? "");
  const [sourceVar2, setSourceVar2] = useState(project.codebook[1]?.name ?? project.codebook[0]?.name ?? "");
  const [scale, setScale] = useState("1");
  const [cuts, setCuts] = useState("18, 25, 40");
  const [unit, setUnit] = useState<"years" | "months" | "days">("years");
  const [sexVar, setSexVar] = useState(project.codebook.find((v) => /sex|gender|sexe/i.test(v.name))?.name ?? "");
  const [ageUnit, setAgeUnit] = useState<"days" | "months" | "years">("months");
  const [weightVar, setWeightVar] = useState(project.codebook.find((v) => /weight|poids/i.test(v.name))?.name ?? "");
  const [heightVar, setHeightVar] = useState(project.codebook.find((v) => /height|taille/i.test(v.name))?.name ?? "");
  const [muacVar, setMuacVar] = useState(project.codebook.find((v) => /muac|pb/i.test(v.name))?.name ?? "");
  const [zscoreMethod, setZscoreMethod] = useState<ZscoreMethod>("who");
  const [expression, setExpression] = useState("");
  const deferredExpression = useDeferredValue(expression);
  const columnNames = useMemo(() => project.codebook.map((variable) => variable.name), [project.codebook]);

  const formula = useMemo<FormulaCheck | null>(() => {
    if (kind !== "formula" || !deferredExpression.trim()) return null;
    const error = checkFormula(deferredExpression, columnNames);
    if (error) return { ok: false, error };
    try {
      const node = parseFormula(deferredExpression);
      const grouped = usesGroupFunctions(node);
      const table = project.clean.table.rowCount ? project.clean.table : project.raw;
      const rows = rowsFor(table, [...formulaColumns(node), ...(grouped ? [idVar, orderVar] : [])]);
      const values = evaluateFormula(node, rows, grouped ? { idVar, orderVar } : {});
      return {
        ok: true,
        grouped,
        values,
        type: formulaResultType(values),
        missing: values.filter((value) => value === null).length,
      };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }, [kind, deferredExpression, columnNames, project.clean.table, project.raw, idVar, orderVar]);
  const varOptions = [
    { value: "", label: "(aucune)" },
    ...project.codebook.map((variable) => ({ value: variable.name, label: variable.name })),
  ];

  function addDerived(event: FormEvent) {
    event.preventDefault();
    const slug = (name.trim() || (kind === "who_zscore" ? "who_zscore" : "")).replace(/\s+/g, "_");
    if (!slug) {
      toast.error(tr("Donnez un nom à la variable calculée.", "Give the computed variable a name."));
      return;
    }
    if (kind !== "who_zscore") {
      if (project.codebook.some((variable) => variable.name === slug) || derived.some((item) => item.name === slug)) {
        toast.error(tr("Ce nom existe déjà dans le codebook.", "This name already exists in the codebook."));
        return;
      }
    }
    let formulaGrouped = false;
    let resultType: "numeric" | "text" | undefined;
    if (kind === "formula") {
      const error = checkFormula(expression, columnNames);
      if (!expression.trim() || error) {
        toast.error(error ?? tr("Écrivez la formule.", "Write the formula."));
        return;
      }
      formulaGrouped = usesGroupFunctions(parseFormula(expression));
      resultType = formula?.ok ? formula.type : "numeric";
    }
    const needsPanel = kind === "formula" ? formulaGrouped : kind !== "cut_bin" && kind !== "date_diff" && kind !== "who_zscore";
    if (needsPanel && (!idVar || !orderVar)) {
      toast.error(tr("Choisissez d'abord l'identifiant et la visite ci-dessus.", "First choose the identifier and the visit above."));
      return;
    }
    if (kind === "who_zscore" && (!sexVar || !sourceVar)) {
      toast.error(tr("Les z-scores OMS demandent le sexe et l'âge.", "WHO z-scores need sex and age."));
      return;
    }
    const item: DerivedVariable = {
      id: uid("drv"),
      name: slug,
      label:
        label.trim() ||
        (kind === "who_zscore"
          ? tr("Z-scores OMS 2006", "WHO 2006 z-scores")
          : kind === "gain_kgd"
            ? tr("Gain de poids (g/kg/jour)", "Weight gain (g/kg/day)")
            : slug),
      kind,
      sourceVar: kind === "formula" ? "" : sourceVar,
      expression: kind === "formula" ? expression.trim() : undefined,
      resultType,
      sourceVar2: kind === "date_diff" || kind === "gain_kgd" ? sourceVar2 || undefined : undefined,
      idVar: needsPanel ? idVar : undefined,
      orderVar: needsPanel ? orderVar : undefined,
      scale: kind === "lag_delta" ? Number(scale) || 1 : kind === "gain_kgd" ? Number(scale) || 7 : undefined,
      unit: kind === "date_diff" ? unit : undefined,
      cuts:
        kind === "cut_bin"
          ? cuts
              .split(",")
              .map((item) => Number(item.trim().replace(",", ".")))
              .filter((value) => Number.isFinite(value))
          : undefined,
      sexVar: kind === "who_zscore" ? sexVar : undefined,
      ageVar: kind === "who_zscore" ? sourceVar : undefined,
      ageUnit: kind === "who_zscore" ? ageUnit : undefined,
      weightVar: kind === "who_zscore" ? weightVar || undefined : undefined,
      heightVar: kind === "who_zscore" ? heightVar || undefined : undefined,
      muacVar: kind === "who_zscore" ? muacVar || undefined : undefined,
      zscoreMethod: kind === "who_zscore" && zscoreMethod === "zscore06" ? "zscore06" : undefined,
    };
    onChange(patchDerived(project, [...derived, item]));
    setName("");
    setLabel("");
    if (kind === "formula") setExpression("");
    toast.success(
      kind === "who_zscore"
        ? tr("Z-scores OMS ajoutés (haz, waz, whz, bmiz, acaz).", "WHO z-scores added (haz, waz, whz, bmiz, acaz).")
        : tr(`Variable ${slug} ajoutée.`, `Variable ${slug} added.`),
    );
  }

  return (
    <CollapsibleCard
      storageKey="rules-derived"
      icon={CalendarClock}
      name={tr("les variables de suivi", "the follow-up variables")}
      title={
        <HeadingWithHelp help={HELP.derived.section}>
              {tr("Variables de suivi (admission, sortie, lag, tranches)", "Follow-up variables (admission, discharge, lag, classes)")}
            </HeadingWithHelp>
      }
    >
      <p className="mt-1 text-xs text-muted-foreground">
        {tr("Équivalent générique de", "Generic equivalent of")} <span className="font-mono">bysort id:</span>{" "}
        {tr(
          "dans Stata : écart vs visite précédente, valeur à la 1re / dernière visite, découpage en classes.",
          "in Stata: change vs previous visit, value at first / last visit, cutting into classes.",
        )}
      </p>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={addDerived}>
        <div>
          <LabelWithHelp htmlFor="drv-name" help={HELP.derived.name}>
            {tr("Nom", "Name")}
          </LabelWithHelp>
          <Input id="drv-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="wgain_w" />
        </div>
        <div>
          <LabelWithHelp htmlFor="drv-label" help={HELP.derived.label}>
            {tr("Libellé", "Label")}
          </LabelWithHelp>
          <Input
            id="drv-label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={tr("Gain de poids (g)", "Weight gain (g)")}
          />
        </div>
        <FieldSelect
          id="drv-kind"
          label={tr("Calcul", "Calculation")}
          help={`${HELP.derived.kind} ${DERIVED_KIND_HELP[kind]}`}
          value={kind}
          onChange={(value) => {
            const next = value as DerivedKind;
            setKind(next);
            if (next === "gain_kgd") {
              setScale("7");
              setSourceVar2("");
            }
            if (next === "lag_delta") setScale("1");
          }}
          options={(
            ["lag_delta", "lag_pct", "gain_kgd", "first_by_id", "last_by_id", "cut_bin", "date_diff", "who_zscore", "formula"] as DerivedKind[]
          ).map((item) => ({ value: item, label: derivedKindLabel(item) }))}
        />
        {kind !== "formula" && (
        <FieldSelect
          id="drv-source"
          label={kind === "who_zscore" ? tr("Âge", "Age") : tr("Variable source", "Source variable")}
          help={kind === "who_zscore" ? HELP.derived.whoAge : HELP.derived.source}
          value={sourceVar}
          onChange={setSourceVar}
          options={project.codebook.map((variable) => ({
            value: variable.name,
            label: variable.name,
          }))}
        />
        )}
        {kind === "formula" && (
          <div className="space-y-2 sm:col-span-2 lg:col-span-3">
            <LabelWithHelp htmlFor="drv-formula" help={HELP.derived.formula}>
              {tr("Formule", "Formula")}
            </LabelWithHelp>
            <Textarea
              id="drv-formula"
              value={expression}
              onChange={(e) => setExpression(e.target.value)}
              rows={2}
              spellCheck={false}
              className="font-mono text-sm"
              placeholder='if(pb < 115, "MAS", "autre")'
              aria-invalid={formula ? !formula.ok : undefined}
              aria-describedby="drv-formula-status"
            />
            <div id="drv-formula-status" aria-live="polite" className="text-xs">
              {formula && !formula.ok && <p className="font-semibold text-destructive">{formula.error}</p>}
              {formula?.ok && (
                <p className="text-muted-foreground">
                  <span className="font-semibold text-foreground">{tr("Aperçu", "Preview")}</span>
                  {" · "}
                  {formula.type === "text" ? tr("texte", "text") : tr("nombre", "number")}
                  {" · "}
                  {tr(`${formatNumber(formula.missing)} manquant(s) sur ${formatNumber(formula.values.length)}`, `${formatNumber(formula.missing)} missing out of ${formatNumber(formula.values.length)}`)}
                  {formula.grouped && (!idVar || !orderVar)
                    ? tr(" · choisissez l'identifiant et la visite ci-dessus", " · choose the identifier and the visit above")
                    : formula.grouped
                      ? tr(` · par ${idVar}, trié par ${orderVar}`, ` · by ${idVar}, sorted by ${orderVar}`)
                      : ""}
                  {" · "}
                  <span className="font-mono">
                    {formula.values
                      .filter((value) => value !== null)
                      .slice(0, 6)
                      .map((value) => (typeof value === "number" ? formatNumber(value) : value))
                      .join(" ; ") || "—"}
                  </span>
                </p>
              )}
            </div>
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer font-semibold text-foreground">
                {tr("Exemples et fonctions", "Examples and functions")}
              </summary>
              <ul className="mt-2 space-y-1">
                {FORMULA_EXAMPLES.map((example) => (
                  <li key={example.code}>
                    <button
                      type="button"
                      className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-foreground hover:bg-muted/70"
                      onClick={() => setExpression(example.code)}
                      aria-label={tr(`Utiliser l'exemple ${example.code}`, `Use the example ${example.code}`)}
                    >
                      {example.code}
                    </button>{" "}
                    {tr(example.fr, example.en)}
                  </li>
                ))}
              </ul>
              <p className="mt-2">
                {tr("Opérateurs :", "Operators:")} <span className="font-mono">+ - * / ^ == != &lt; &gt; &lt;= &gt;= and or not</span>
                {" · "}
                {tr("valeur manquante :", "missing value:")} <span className="font-mono">NA</span>
                {" · "}
                {tr("nom avec espaces :", "name with spaces:")} <span className="font-mono">`poids kg`</span>
              </p>
              <p className="mt-1">
                {tr("Par ligne :", "Per row:")}{" "}
                <span className="font-mono">if(c, a, b) missing(x) coalesce(a, b) abs round(x, 2) floor ceil sqrt log exp min max todate(&quot;2024-01-01&quot;) lower upper trim</span>
              </p>
              <p className="mt-1">
                {tr("Par enfant (identifiant + visite) :", "Per child (identifier + visit):")}{" "}
                <span className="font-mono">lag(x, n) lead(x, n) first last rank() group_count() group_sum group_mean group_min group_max</span>
              </p>
              <p className="mt-1">
                {tr(
                  "Une date dans un calcul vaut un nombre de jours. Un calcul avec une valeur manquante donne une valeur manquante.",
                  "A date in a calculation counts as a number of days. A calculation with a missing value gives a missing value.",
                )}
              </p>
            </details>
          </div>
        )}
        {kind === "who_zscore" && (
          <>
            <FieldSelect
              id="drv-sex"
              label={tr("Sexe", "Sex")}
              help={HELP.derived.whoSex}
              value={sexVar}
              onChange={setSexVar}
              options={varOptions.filter((o) => o.value)}
            />
            <FieldSelect
              id="drv-age-unit"
              label={tr("Unité d'âge", "Age unit")}
              help={HELP.derived.whoAgeUnit}
              value={ageUnit}
              onChange={(value) => setAgeUnit(value as "days" | "months" | "years")}
              options={[
                { value: "days", label: tr("Jours", "Days") },
                { value: "months", label: tr("Mois", "Months") },
                { value: "years", label: tr("Années", "Years") },
              ]}
            />
            <FieldSelect
              id="drv-weight"
              label={tr("Poids (kg)", "Weight (kg)")}
              help={HELP.derived.whoWeight}
              value={weightVar}
              onChange={setWeightVar}
              options={varOptions}
            />
            <FieldSelect
              id="drv-height"
              label={tr("Taille (cm)", "Height (cm)")}
              help={HELP.derived.whoHeight}
              value={heightVar}
              onChange={setHeightVar}
              options={varOptions}
            />
            <FieldSelect
              id="drv-muac"
              label={tr("PB / MUAC", "MUAC")}
              help={HELP.derived.whoMuac}
              value={muacVar}
              onChange={setMuacVar}
              options={varOptions}
            />
            <FieldSelect
              id="drv-who-method"
              label={tr("Méthode de calcul", "Calculation method")}
              help={HELP.derived.whoMethod}
              value={zscoreMethod}
              onChange={(value) => setZscoreMethod(value as ZscoreMethod)}
              options={zscoreMethodOptions()}
            />
          </>
        )}
        {kind === "lag_delta" && (
          <div>
            <LabelWithHelp htmlFor="drv-scale" help={HELP.derived.scale}>
              {tr("Échelle (ex. 1000 pour kg → g)", "Scale (e.g. 1000 for kg → g)")}
            </LabelWithHelp>
            <Input id="drv-scale" value={scale} onChange={(e) => setScale(e.target.value)} />
          </div>
        )}
        {kind === "gain_kgd" && (
          <>
            <FieldSelect
              id="drv-gain-date"
              label={tr("Date (si la visite n'est pas une date)", "Date (if the visit is not a date)")}
              help={HELP.derived.gainDate}
              value={sourceVar2}
              onChange={setSourceVar2}
              options={varOptions}
            />
            <div>
              <LabelWithHelp htmlFor="drv-gain-days" help={HELP.derived.gainDays}>
                {tr("Jours par visite si date absente", "Days per visit if no date")}
              </LabelWithHelp>
              <Input
                id="drv-gain-days"
                value={scale}
                onChange={(e) => setScale(e.target.value)}
                placeholder="7"
              />
            </div>
          </>
        )}
        {kind === "cut_bin" && (
          <div>
            <LabelWithHelp htmlFor="drv-cuts" help={HELP.derived.cuts}>
              {tr("Seuils (virgules)", "Cut-offs (commas)")}
            </LabelWithHelp>
            <Input id="drv-cuts" value={cuts} onChange={(e) => setCuts(e.target.value)} />
          </div>
        )}
        {kind === "date_diff" && (
          <>
            <FieldSelect
              id="drv-source-2"
              label={tr("Date de fin", "End date")}
              help={tr("Date de fin de l’intervalle (ex. sortie, date de mesure 2).", "End date of the interval (e.g. discharge, date of measurement 2).")}
              value={sourceVar2}
              onChange={setSourceVar2}
              options={project.codebook.map((variable) => ({
                value: variable.name,
                label: variable.name,
              }))}
            />
            <FieldSelect
              id="drv-unit"
              label={tr("Unité", "Unit")}
              help={tr("Unité d’affichage de la durée calculée (années, mois ou jours).", "Display unit of the computed duration (years, months or days).")}
              value={unit}
              onChange={(value) => setUnit(value as "years" | "months" | "days")}
              options={[
                { value: "years", label: tr("Années", "Years") },
                { value: "months", label: tr("Mois", "Months") },
                { value: "days", label: tr("Jours", "Days") },
              ]}
            />
          </>
        )}
        <div className="flex items-end">
          <Button tip={tr("Créer la nouvelle variable calculée à partir de la formule", "Create the new computed variable from the formula")} type="submit" className="w-full">
            {tr("Ajouter la variable", "Add the variable")}
          </Button>
        </div>
      </form>
      {derived.length > 0 && (
        <ul className="space-y-2">
          {derived.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-xs"
            >
              <span className="flex min-w-0 max-w-full items-baseline gap-1">
                <TruncatedText text={item.name} className="max-w-60 shrink-0 font-mono font-semibold" />
                <span className="text-muted-foreground">
                  {" "}
                  · {derivedKindLabel(item.kind)}
                  {item.kind === "who_zscore" ? (
                    ` (${item.sexVar}, ${item.ageVar ?? item.sourceVar})`
                  ) : item.kind === "formula" ? (
                    <>
                      {" = "}
                      <span className="font-mono text-foreground">{item.expression}</span>
                    </>
                  ) : (
                    tr(` de ${item.sourceVar}`, ` from ${item.sourceVar}`)
                  )}
                </span>
              </span>
              {item.kind === "who_zscore" && (
                <label className="ml-auto inline-flex items-center gap-2 text-muted-foreground">
                  {tr("Méthode", "Method")}
                  <select
                    className="h-8 rounded-lg border border-input bg-card px-2 text-xs text-foreground"
                    aria-label={tr(`Méthode de calcul de ${item.name}`, `Calculation method of ${item.name}`)}
                    {...tipProps(HELP.derived.whoMethod)}
                    value={item.zscoreMethod ?? "who"}
                    onChange={(event) => {
                      const method = event.target.value as ZscoreMethod;
                      onChange(
                        patchDerived(
                          project,
                          derived.map((row) =>
                            row.id === item.id ? { ...row, zscoreMethod: method === "zscore06" ? "zscore06" : undefined } : row,
                          ),
                        ),
                      );
                      toast.success(
                        method === "zscore06"
                          ? tr("Z-scores recalculés comme zscore06 (Stata).", "Z-scores recomputed like zscore06 (Stata).")
                          : tr("Z-scores recalculés avec la méthode OMS anthro.", "Z-scores recomputed with the WHO anthro method."),
                      );
                    }}
                  >
                    {zscoreMethodOptions().map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <FieldHelp text={HELP.derived.whoMethod} label={tr(`Aide : méthode de ${item.name}`, `Help: method of ${item.name}`)} />
                </label>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={tr(`Supprimer ${item.name}`, `Delete ${item.name}`)}
                tip={tr("Supprimer cette variable calculée", "Delete this computed variable")} onClick={() => onChange(patchDerived(project, derived.filter((row) => row.id !== item.id)))}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </CollapsibleCard>
  );
}
