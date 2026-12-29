"use client";

import { useMemo, useState } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { Merge, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible";
import { HeadingWithHelp } from "@/components/ui/field-help";
import { Input, Label } from "@/components/ui/input";
import { FieldSelect } from "@/components/workbench/rules/shared";
import { addRegroup, distinctValues, regroupPatchesOf, suggestGroups } from "@/lib/engine/recode";
import { HELP } from "@/lib/help/copy";
import { formatNumber, tr } from "@/lib/i18n";
import { patchPatches } from "@/lib/store/app-store";
import type { Project } from "@/types";

/** Au-delà, la liste propose un filtre. */
const FILTER_FROM = 12;

/**
 * Regrouper des réponses : « Feminin », « F », « femme » → « Féminin ».
 * Chaque réponse regroupée devient une correction (annulable, reprise dans les scripts).
 */
export function RegroupCard({ project, onChange }: { project: Project; onChange: (project: Project) => void }) {
  const candidates = useMemo(() => {
    const text = project.codebook.filter((variable) => ["categorical", "binary", "text"].includes(variable.type));
    return (text.length ? text : project.codebook).map((variable) => ({ value: variable.name, label: variable.name }));
  }, [project.codebook]);
  const [variable, setVariable] = useState(candidates[0]?.value ?? "");
  const [checked, setChecked] = useState<string[]>([]);
  const [target, setTarget] = useState("");
  const [filter, setFilter] = useState("");

  const current = candidates.some((item) => item.value === variable) ? variable : (candidates[0]?.value ?? "");
  const values = useMemo(() => (current ? distinctValues(project.raw, current) : []), [project.raw, current]);
  const suggestions = useMemo(() => suggestGroups(values), [values]);
  const patches = useMemo(() => project.patches ?? [], [project.patches]);
  const existing = useMemo(() => regroupPatchesOf(patches, current), [patches, current]);
  const mappedTo = useMemo(() => new Map(existing.map((patch) => [String(patch.matchValue), patch.setValue])), [existing]);
  const shown = filter.trim()
    ? values.filter((item) => item.value.toLowerCase().includes(filter.trim().toLowerCase()))
    : values;
  // Réponse finale proposée : la plus fréquente des réponses cochées.
  const finalAnswer = target.trim() || values.find((item) => checked.includes(item.value))?.value || "";

  function chooseVariable(name: string) {
    setVariable(name);
    setChecked([]);
    setTarget("");
    setFilter("");
  }

  function apply(members: string[], to: string) {
    const answer = to.trim();
    if (!current || !answer || !members.length) return;
    onChange(patchPatches(project, addRegroup(patches, current, members, answer)));
    const moved = members.filter((value) => value !== answer).length;
    toast.success(
      tr(
        `${moved} réponse(s) regroupée(s) en « ${answer} » dans ${current}.`,
        `${moved} answer(s) regrouped into “${answer}” in ${current}.`,
      ),
    );
    setChecked([]);
    setTarget("");
  }

  function undo(value: string) {
    onChange(
      patchPatches(
        project,
        patches.filter((patch) => !(existing.includes(patch) && String(patch.matchValue) === value)),
      ),
    );
  }

  return (
    <CollapsibleCard
      storageKey="codebook-regroup"
      icon={Merge}
      name={tr("le regroupement des réponses", "answer regrouping")}
      className="p-4"
      bodyClassName="space-y-3"
      data-testid="regroup-card"
      title={
        <HeadingWithHelp as="h4" help={HELP.codebook.regroup}>
          {tr("Regrouper des réponses", "Regroup answers")}
        </HeadingWithHelp>
      }
    >
      <DismissibleHint id="regroup-answers" variant="inline">
        {tr(
          "Plusieurs façons d'écrire la même réponse (« Feminin », « F », « femme ») deviennent une seule réponse (« Féminin »), sur toutes les lignes d'un coup.",
          "Several ways of writing the same answer (“Feminin”, “F”, “femme”) become a single answer (“Féminin”), on every row at once.",
        )}
      </DismissibleHint>
      {!candidates.length ? (
        <p className="text-xs text-muted-foreground">{tr("Aucune variable dans ce projet.", "No variable in this project.")}</p>
      ) : (
        <>
          <FieldSelect
            id="regroup-variable"
            label={tr("Variable", "Variable")}
            value={current}
            onChange={chooseVariable}
            options={candidates}
          />

          {suggestions.length > 0 && (
            <div className="space-y-2 rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold">
                <Sparkles className="size-4 text-cyan-500" aria-hidden />
                {tr("Même réponse écrite autrement (accents, majuscules, espaces) :", "Same answer written differently (accents, capitals, spaces):")}
              </p>
              {suggestions.map((group) => (
                <div key={group.target} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="min-w-0">
                    {group.members.map((member) => `« ${member} »`).join(", ")} → <strong>« {group.target} »</strong>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    tip={tr(`Tout écrire « ${group.target} »`, `Write everything as “${group.target}”`)}
                    onClick={() => apply(group.members, group.target)}
                  >
                    {tr("Regrouper", "Regroup")}
                  </Button>
                </div>
              ))}
            </div>
          )}

          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold">
              {tr(`Réponses de ${current} (${values.length}) — cochez celles à réunir`, `Answers of ${current} (${values.length}) — tick those to merge`)}
            </legend>
            {values.length > FILTER_FROM && (
              <Input
                aria-label={tr("Filtrer les réponses", "Filter the answers")}
                placeholder={tr("Filtrer : fem…", "Filter: fem…")}
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
            )}
            <ul className="max-h-56 space-y-0.5 overflow-y-auto rounded-xl border border-border p-1">
              {shown.map((item) => {
                const id = `regroup-${item.value}`;
                return (
                  <li key={item.value}>
                    <label htmlFor={id} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-xs hover:bg-muted">
                      <input
                        id={id}
                        type="checkbox"
                        className="size-4 accent-cyan-500"
                        checked={checked.includes(item.value)}
                        onChange={(event) =>
                          setChecked((list) =>
                            event.target.checked ? [...list, item.value] : list.filter((value) => value !== item.value),
                          )
                        }
                      />
                      <span className="min-w-0 flex-1 truncate font-mono">{item.value}</span>
                      {mappedTo.has(item.value) && (
                        <span className="shrink-0 text-cyan-700 dark:text-cyan-400">→ {mappedTo.get(item.value)}</span>
                      )}
                      <span className="shrink-0 tabular-nums text-muted-foreground">{formatNumber(item.count)}</span>
                    </label>
                  </li>
                );
              })}
              {!shown.length && (
                <li className="px-2 py-3 text-xs text-muted-foreground">{tr("Aucune réponse.", "No answer.")}</li>
              )}
            </ul>
          </fieldset>

          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-40 flex-1">
              <Label htmlFor="regroup-target">{tr("Réponse finale", "Final answer")}</Label>
              <Input
                id="regroup-target"
                value={target}
                placeholder={finalAnswer || tr("ex. Féminin", "e.g. Féminin")}
                onChange={(event) => setTarget(event.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="accent"
              disabled={!checked.length || !finalAnswer}
              tip={tr("Écrire la réponse finale à la place des réponses cochées, sur toutes les lignes", "Write the final answer instead of the ticked answers, on every row")}
              onClick={() => apply(checked, finalAnswer)}
            >
              <Merge className="size-4" />
              {checked.length
                ? tr(`Regrouper ${checked.length} réponse(s) en « ${finalAnswer} »`, `Regroup ${checked.length} answer(s) into “${finalAnswer}”`)
                : tr("Regrouper", "Regroup")}
            </Button>
          </div>

          {existing.length > 0 && (
            <div className="space-y-1 border-t border-border pt-3">
              <p className="text-xs font-semibold">
                {tr(`Regroupements actifs sur ${current}`, `Active regroupings on ${current}`)}
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {existing.map((patch) => (
                  <li
                    key={patch.id}
                    className="flex items-center gap-1 rounded-md border border-border py-0.5 pr-0.5 pl-2.5 text-[11px]"
                  >
                    « {patch.matchValue} » → « {patch.setValue} »
                    <button
                      type="button"
                      className="flex size-6 items-center justify-center rounded-md hover:bg-muted pointer-coarse:size-9"
                      aria-label={tr(`Annuler le regroupement de « ${patch.matchValue} »`, `Undo the regrouping of “${patch.matchValue}”`)}
                      onClick={() => undo(String(patch.matchValue))}
                    >
                      <X className="size-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </CollapsibleCard>
  );
}
