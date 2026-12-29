"use client";

import { useMemo, useState } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { Combine } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { HeadingWithHelp } from "@/components/ui/field-help";
import { Input, Label } from "@/components/ui/input";
import { combinePreview } from "@/lib/engine/combine";
import { HELP } from "@/lib/help/copy";
import { formatNumber, tr } from "@/lib/i18n";
import { combineProjectColumns, variableImpact } from "@/lib/store/app-store";
import type { Project } from "@/types";

/** Partie commune du début des noms : poids_kg + poids_2 → « poids ». */
function suggestName(names: string[], taken: Set<string>) {
  if (!names.length) return "";
  let prefix = names[0];
  for (const name of names.slice(1)) while (!name.startsWith(prefix)) prefix = prefix.slice(0, -1);
  const base = prefix.replace(/[_\s.-]+$/, "") || names[0];
  let candidate = taken.has(base) ? `${base}_final` : base;
  for (let n = 2; taken.has(candidate); n += 1) candidate = `${base}_final${n}`;
  return candidate;
}

/**
 * Réunir des colonnes en une (première valeur remplie), avec en option la
 * suppression des colonnes d'origine, confirmée par l'utilisateur.
 */
export function CombineCard({ project, onChange }: { project: Project; onChange: (project: Project) => void }) {
  const [order, setOrder] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [removeSources, setRemoveSources] = useState(false);
  const [filter, setFilter] = useState("");
  const [confirmDialog, confirm] = useConfirm();

  const names = useMemo(
    () => project.raw.names.filter((column) => project.codebook.some((variable) => variable.name === column)),
    [project.raw.names, project.codebook],
  );
  const selected = useMemo(() => order.filter((column) => names.includes(column)), [order, names]);
  const taken = useMemo(() => new Set([...project.raw.names, ...project.codebook.map((variable) => variable.name)]), [project]);
  const finalName = name.trim() || suggestName(selected, taken);
  const stats = useMemo(() => (selected.length >= 2 ? combinePreview(project.raw, selected) : null), [project.raw, selected]);
  const shown = filter.trim() ? names.filter((column) => column.toLowerCase().includes(filter.trim().toLowerCase())) : names;

  function toggle(column: string, on: boolean) {
    setOrder((list) => (on ? [...list.filter((item) => item !== column), column] : list.filter((item) => item !== column)));
  }

  async function run() {
    if (selected.length < 2 || !finalName) return;
    if (removeSources) {
      const impact = variableImpact(project, selected);
      const lost = [
        impact.rules.length ? tr(`${impact.rules.length} règle(s)`, `${impact.rules.length} rule(s)`) : "",
        impact.derived.length ? tr(`${impact.derived.length} variable(s) calculée(s) : ${impact.derived.join(", ")}`, `${impact.derived.length} computed variable(s): ${impact.derived.join(", ")}`) : "",
        impact.patches ? tr(`${impact.patches} correction(s)`, `${impact.patches} correction(s)`) : "",
      ].filter(Boolean);
      const ok = await confirm({
        title: tr("Supprimer les colonnes d'origine ?", "Delete the original columns?"),
        destructive: true,
        confirmLabel: tr(`Réunir et supprimer ${selected.length} colonnes`, `Combine and delete ${selected.length} columns`),
        body: (
          <>
            <p>
              {tr(
                `« ${finalName} » sera créée, puis ${selected.join(", ")} seront supprimées du projet.`,
                `“${finalName}” will be created, then ${selected.join(", ")} will be deleted from the project.`,
              )}
            </p>
            {lost.length > 0 && (
              <>
                <p className="font-semibold text-foreground">{tr("Sera aussi retiré :", "Also removed:")}</p>
                <ul className="list-disc pl-5">
                  {lost.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </>
            )}
            <p>{tr("Votre fichier d'origine n'est pas touché.", "Your original file is not touched.")}</p>
          </>
        ),
      });
      if (!ok) return;
    }
    try {
      const { project: next, stats: done } = combineProjectColumns(project, selected, finalName, removeSources);
      onChange(next);
      toast.success(
        tr(
          `Colonne « ${finalName} » créée : ${formatNumber(done.filled)} ligne(s) remplie(s)${removeSources ? `, ${selected.length} colonnes d'origine supprimées` : ""}.`,
          `Column “${finalName}” created: ${formatNumber(done.filled)} filled row(s)${removeSources ? `, ${selected.length} original columns deleted` : ""}.`,
        ),
      );
      setOrder([]);
      setName("");
      setRemoveSources(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tr("Réunion impossible.", "Could not combine."));
    }
  }

  return (
    <CollapsibleCard
      storageKey="codebook-combine"
      icon={Combine}
      name={tr("la réunion de colonnes", "column combining")}
      className="p-4"
      bodyClassName="space-y-3"
      data-testid="combine-card"
      title={
        <HeadingWithHelp as="h4" help={HELP.codebook.combine}>
          {tr("Réunir des colonnes en une", "Combine columns into one")}
        </HeadingWithHelp>
      }
    >
      <DismissibleHint id="combine-columns" variant="inline">
        {tr(
          "Exemple : le poids est dans « poids_kg » pour certains enfants et dans « poids_2 » pour d'autres. Cochez-les dans l'ordre de préférence : pour chaque ligne, la première valeur remplie est gardée.",
          "Example: weight is in “poids_kg” for some children and in “poids_2” for others. Tick them in order of preference: for each row, the first filled value is kept.",
        )}
      </DismissibleHint>
      {names.length > 10 && (
        <Input
          aria-label={tr("Filtrer les colonnes", "Filter the columns")}
          placeholder={tr("Filtrer : poids…", "Filter: weight…")}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      )}
      <ul className="max-h-48 space-y-0.5 overflow-y-auto rounded-xl border border-border p-1" aria-label={tr("Colonnes à réunir", "Columns to combine")}>
        {shown.map((column) => {
          const position = selected.indexOf(column);
          return (
            <li key={column}>
              <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-xs hover:bg-muted">
                <input
                  type="checkbox"
                  className="size-4 accent-cyan-500"
                  checked={position >= 0}
                  onChange={(event) => toggle(column, event.target.checked)}
                />
                <span className="min-w-0 flex-1 truncate font-mono">{column}</span>
                {position >= 0 && (
                  <span className="shrink-0 rounded-md bg-cyan-500/15 px-2 font-semibold text-cyan-700 dark:text-cyan-400">
                    {tr(`n° ${position + 1}`, `#${position + 1}`)}
                  </span>
                )}
              </label>
            </li>
          );
        })}
      </ul>

      <div>
        <Label htmlFor="combine-name">{tr("Nom de la nouvelle colonne", "Name of the new column")}</Label>
        <Input
          id="combine-name"
          value={name}
          placeholder={finalName || "poids"}
          onChange={(event) => setName(event.target.value)}
        />
      </div>

      {stats && (
        <div className="rounded-xl border border-border bg-background p-3 text-xs" role="status">
          <p>
            {tr(
              `${formatNumber(stats.filled)} ligne(s) auront une valeur, ${formatNumber(stats.empty)} resteront vides.`,
              `${formatNumber(stats.filled)} row(s) will have a value, ${formatNumber(stats.empty)} will stay empty.`,
            )}
          </p>
          {stats.conflicts > 0 && (
            <p className="mt-1 text-amber-700 dark:text-amber-400">
              {tr(
                `${formatNumber(stats.conflicts)} ligne(s) ont des valeurs différentes : celle de ${selected[0]} est gardée (ex. ${stats.examples
                  .slice(0, 2)
                  .map((example) => `ligne ${example.id} : ${example.values.join(" / ")}`)
                  .join(" ; ")}).`,
                `${formatNumber(stats.conflicts)} row(s) have different values: the one from ${selected[0]} is kept (e.g. ${stats.examples
                  .slice(0, 2)
                  .map((example) => `row ${example.id}: ${example.values.join(" / ")}`)
                  .join("; ")}).`,
              )}
            </p>
          )}
        </div>
      )}

      <label className="flex items-start gap-2 text-xs">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-rose-500"
          checked={removeSources}
          onChange={(event) => setRemoveSources(event.target.checked)}
        />
        <span>
          {tr("Supprimer ensuite les colonnes d'origine", "Then delete the original columns")}
          <span className="block text-muted-foreground">
            {tr("Une confirmation vous sera demandée.", "You will be asked to confirm.")}
          </span>
        </span>
      </label>

      <Button
        type="button"
        variant="accent"
        disabled={selected.length < 2 || !finalName}
        tip={tr("Créer la nouvelle colonne à partir des colonnes cochées", "Create the new column from the ticked columns")}
        onClick={() => void run()}
      >
        <Combine className="size-4" />
        {selected.length >= 2
          ? tr(`Réunir ${selected.length} colonnes en « ${finalName} »`, `Combine ${selected.length} columns into “${finalName}”`)
          : tr("Cochez au moins deux colonnes", "Tick at least two columns")}
      </Button>
      {confirmDialog}
    </CollapsibleCard>
  );
}
