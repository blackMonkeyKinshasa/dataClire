"use client";

/**
 * Réglages d'un graphique du rapport : variables (seulement celles qui conviennent),
 * options propres au graphique, et mode d'emploi (utilisation, limites, exports).
 * Jamais imprimé ni exporté.
 */
import { useId, useState } from "react";
import { BookOpen } from "lucide-react";
import { chartGuide } from "@/lib/engine/chart-guide";
import { chartSlots, listSlot, slotOptions, type SlotSpec } from "@/lib/engine/report-advanced";
import { tr } from "@/lib/i18n";
import type { Project, ReportBlock } from "@/types";

const selectClass = "h-9 w-full min-w-0 rounded-lg border border-input bg-background px-2 text-xs";

function SlotSelect({ project, block, slot, onChange }: { project: Project; block: ReportBlock; slot: SlotSpec; onChange: (patch: Partial<ReportBlock>) => void }) {
  const id = useId();
  const options = slotOptions(project, slot.type);
  const current = block[slot.key] ?? "";
  const invalid = current !== "" && !options.some((variable) => variable.name === current);
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-[11px] font-semibold text-muted-foreground">
        {slot.label}
        {slot.optional ? <span className="font-normal"> · {tr("facultatif", "optional")}</span> : null}
      </label>
      <select id={id} className={selectClass} value={current} disabled={!options.length && !invalid && !slot.optional} onChange={(event) => onChange({ [slot.key]: event.target.value || undefined })}>
        {(slot.optional || current === "") && <option value="">{slot.optional ? tr("— aucune —", "— none —") : tr("— choisir —", "— choose —")}</option>}
        {invalid && (
          <option value={current}>
            {current} {tr("(ne convient pas)", "(not suitable)")}
          </option>
        )}
        {options.map((variable) => (
          <option key={variable.name} value={variable.name}>
            {variable.name}
            {variable.label && variable.label !== variable.name ? ` — ${variable.label}` : ""}
          </option>
        ))}
      </select>
      {!options.length && (
        <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
          {tr("Aucune variable de ce type dans le projet (identifiants exclus).", "No variable of this type in the project (identifiers excluded).")}
        </p>
      )}
    </div>
  );
}

function VariableChecklist({ project, block, onChange }: { project: Project; block: ReportBlock; onChange: (patch: Partial<ReportBlock>) => void }) {
  const spec = listSlot(block.kind)!;
  const [filter, setFilter] = useState("");
  const filterId = useId();
  const options = slotOptions(project, spec.type);
  const chosen = new Set(block.variables ?? []);
  const shown = options.filter((variable) => {
    const query = filter.trim().toLowerCase();
    return !query || variable.name.toLowerCase().includes(query) || variable.label.toLowerCase().includes(query);
  });
  const full = chosen.size >= spec.max;
  const toggle = (name: string, checked: boolean) => {
    const next = checked ? [...(block.variables ?? []), name] : (block.variables ?? []).filter((item) => item !== name);
    onChange({ variables: next });
  };
  const summary =
    block.kind === "completeness" && chosen.size === 0
      ? tr(`Toutes les variables (${options.length})`, `All variables (${options.length})`)
      : tr(`${chosen.size} variable(s) cochée(s)`, `${chosen.size} variable(s) ticked`);
  return (
    <details className="col-span-full rounded-lg border border-border bg-background px-3 py-1 text-xs" open={block.kind === "correlation" && chosen.size < 2}>
      <summary className="min-h-9 cursor-pointer py-2 font-semibold">
        {tr("Variables du graphique", "Chart variables")} · <span className="font-normal text-muted-foreground">{summary}</span>
      </summary>
      <div className="space-y-2 pb-2">
        <p className="text-muted-foreground">
          {block.kind === "completeness"
            ? tr("Aucune case cochée = toutes les variables.", "No box ticked = all variables.")
            : tr(`De ${spec.min} à ${spec.max} variables numériques (identifiants exclus).`, `From ${spec.min} to ${spec.max} numeric variables (identifiers excluded).`)}
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[10rem] flex-1">
            <label htmlFor={filterId} className="sr-only">
              {tr("Filtrer les variables", "Filter variables")}
            </label>
            <input id={filterId} type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={tr("Filtrer…", "Filter…")} className="h-9 w-full rounded-lg border border-input bg-background px-2" />
          </div>
          {block.kind === "completeness" && (
            <button type="button" className="min-h-9 rounded-lg border border-border px-2 font-semibold hover:bg-muted" onClick={() => onChange({ variables: [] })}>
              {tr("Toutes", "All")}
            </button>
          )}
          {chosen.size > 0 && (
            <button type="button" className="min-h-9 rounded-lg border border-border px-2 font-semibold hover:bg-muted" onClick={() => onChange({ variables: [] })}>
              {tr("Tout décocher", "Untick all")}
            </button>
          )}
        </div>
        <div className="grid max-h-48 gap-0.5 overflow-y-auto sm:grid-cols-2">
          {shown.map((variable) => {
            const checked = chosen.has(variable.name);
            return (
              <label key={variable.name} className="flex min-h-9 items-center gap-2 rounded px-1 hover:bg-muted">
                <input type="checkbox" className="size-4 accent-cyan-500" checked={checked} disabled={!checked && full} onChange={(event) => toggle(variable.name, event.target.checked)} />
                <span className="min-w-0 truncate font-mono" title={variable.label}>
                  {variable.name}
                </span>
              </label>
            );
          })}
        </div>
        {full && Number.isFinite(spec.max) && <p className="text-amber-700 dark:text-amber-300">{tr(`Maximum atteint (${spec.max}).`, `Maximum reached (${spec.max}).`)}</p>}
      </div>
    </details>
  );
}

function Extras({ block, onChange }: { block: ReportBlock; onChange: (patch: Partial<ReportBlock>) => void }) {
  const id = useId();
  if (block.kind === "timeline") {
    return (
      <div>
        <label htmlFor={id} className="mb-1 block text-[11px] font-semibold text-muted-foreground">
          {tr("Regrouper par", "Group by")}
        </label>
        <select id={id} className={selectClass} value={block.interval ?? ""} onChange={(event) => onChange({ interval: (event.target.value || undefined) as ReportBlock["interval"] })}>
          <option value="">{tr("Automatique", "Automatic")}</option>
          <option value="day">{tr("Jour", "Day")}</option>
          <option value="week">{tr("Semaine (lundi)", "Week (Monday)")}</option>
          <option value="month">{tr("Mois", "Month")}</option>
        </select>
      </div>
    );
  }
  if (block.kind === "pyramid") {
    return (
      <div>
        <label htmlFor={id} className="mb-1 block text-[11px] font-semibold text-muted-foreground">
          {tr("Largeur des tranches", "Band width")}
        </label>
        <input
          id={id}
          type="number"
          min={0.1}
          step="any"
          inputMode="decimal"
          className={selectClass}
          placeholder={tr("Automatique", "Automatic")}
          value={block.bandWidth ?? ""}
          onChange={(event) => {
            const value = Number(event.target.value);
            onChange({ bandWidth: event.target.value && Number.isFinite(value) && value > 0 ? value : undefined });
          }}
        />
      </div>
    );
  }
  if (block.kind === "map") {
    return (
      <div>
        <label htmlFor={id} className="mb-1 block text-[11px] font-semibold text-muted-foreground">
          {tr("Précision des points", "Point precision")}
        </label>
        <select id={id} className={selectClass} value={String(block.precision ?? 2)} onChange={(event) => onChange({ precision: Number(event.target.value) })}>
          <option value="1">{tr("1 décimale ≈ 11 km", "1 decimal ≈ 11 km")}</option>
          <option value="2">{tr("2 décimales ≈ 1 km (recommandé)", "2 decimals ≈ 1 km (recommended)")}</option>
          <option value="3">{tr("3 décimales ≈ 110 m (sensible)", "3 decimals ≈ 110 m (sensitive)")}</option>
          <option value="4">{tr("4 décimales ≈ 11 m (identifiant)", "4 decimals ≈ 11 m (identifying)")}</option>
        </select>
      </div>
    );
  }
  return null;
}

/** Mode d'emploi du graphique, replié par défaut. */
export function ChartGuideDetails({ kind }: { kind: ReportBlock["kind"] }) {
  const guide = chartGuide(kind);
  if (!guide) return null;
  return (
    <details className="no-print col-span-full rounded-lg border border-border bg-muted/30 px-3 py-1 text-xs" data-testid="chart-guide">
      <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 py-2 font-semibold text-muted-foreground hover:text-foreground">
        <BookOpen className="size-3.5" aria-hidden />
        {tr("Utilisation et limites", "Use and limits")}
      </summary>
      <dl className="space-y-2 pb-2 leading-5">
        <div>
          <dt className="font-semibold">{tr("À quoi il sert", "What it is for")}</dt>
          <dd className="text-muted-foreground">{guide.use}</dd>
        </div>
        <div>
          <dt className="font-semibold">{tr("Il faut", "It needs")}</dt>
          <dd className="text-muted-foreground">{guide.needs}</dd>
        </div>
        <div>
          <dt className="font-semibold">{tr("Limites", "Limits")}</dt>
          <dd>
            <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
              {guide.limits.map((limit) => (
                <li key={limit}>{limit}</li>
              ))}
            </ul>
          </dd>
        </div>
        <div>
          <dt className="font-semibold">{tr("Dans les exports", "In exports")}</dt>
          <dd className="text-muted-foreground">{guide.exports}</dd>
        </div>
      </dl>
    </details>
  );
}

/** Texte de la bulle « ? » du menu Graphiques. */
export function chartGuideText(kind: ReportBlock["kind"]) {
  const guide = chartGuide(kind);
  if (!guide) return "";
  return `${guide.use}\n\n${tr("Il faut", "It needs")} : ${guide.needs}\n\n${tr("Limites", "Limits")} :\n${guide.limits.map((limit) => `• ${limit}`).join("\n")}`;
}

export function ChartControls({ project, block, onChange }: { project: Project; block: ReportBlock; onChange: (patch: Partial<ReportBlock>) => void }) {
  const slots = chartSlots(block.kind);
  const list = listSlot(block.kind);
  return (
    <div className="no-print mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3" data-testid="chart-controls">
      {slots.map((slot) => (
        <SlotSelect key={slot.key} project={project} block={block} slot={slot} onChange={onChange} />
      ))}
      <Extras block={block} onChange={onChange} />
      {list && <VariableChecklist project={project} block={block} onChange={onChange} />}
      <ChartGuideDetails kind={block.kind} />
    </div>
  );
}
