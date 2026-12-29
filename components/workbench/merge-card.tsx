"use client";

import { useMemo, useState } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { GitMerge, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import { HeadingWithHelp } from "@/components/ui/field-help";
import { FieldSelect } from "@/components/workbench/rules/shared";
import { parseFileInWorker } from "@/lib/engine/client";
import { guessJoinKeys, previewJoin, type JoinConflict, type JoinHow, type JoinOptions } from "@/lib/engine/join";
import { checkImportFile } from "@/lib/engine/parse";
import type { ColumnarTable } from "@/lib/engine/table";
import { formatNumber, tr } from "@/lib/i18n";
import { effectiveLimits } from "@/lib/plans";
import { mergeDataset, useAppStore } from "@/lib/store/app-store";
import type { Project } from "@/types";

const INDICATOR = "_merge";

interface Loaded {
  name: string;
  table: ColumnarTable;
  totalRows: number;
}

const MERGE_HELP = () =>
  tr(
    "Ajouter les colonnes d'une autre base en retrouvant chaque ligne par une clé commune (comme « merge m:1 » dans Stata).\nExemple : la base de suivi (une ligne par visite) reçoit le sexe et la zone de santé de la base d'admission (une ligne par enfant).\nLa base ajoutée doit avoir une seule ligne par clé.",
    "Add the columns of another dataset by finding each row through a shared key (like “merge m:1” in Stata).\nExample: the follow-up dataset (one row per visit) receives sex and health zone from the admission dataset (one row per child).\nThe added dataset must have a single row per key.",
  );

export function MergeCard({ project, onChange }: { project: Project; onChange: (project: Project) => void }) {
  const plan = useAppStore((state) => state.subscription.plan);
  const [confirmDialog, confirm] = useConfirm();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [reading, setReading] = useState(false);
  const [leftKey, setLeftKey] = useState("");
  const [rightKey, setRightKey] = useState("");
  const [how, setHow] = useState<JoinHow>("left");
  const [conflict, setConflict] = useState<JoinConflict>("fill");
  const [indicator, setIndicator] = useState(true);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());

  async function readFile(file: File | undefined) {
    if (!file) return;
    const check = checkImportFile(file);
    if (!check.ok) {
      toast.error(check.error);
      return;
    }
    setReading(true);
    try {
      const parsed = await parseFileInWorker(file, effectiveLimits(plan).rows);
      if (!parsed.table.rowCount) {
        toast.error(tr("Aucune ligne de données lisible dans ce fichier.", "No readable data rows in this file."));
        return;
      }
      const keys = guessJoinKeys(project.raw.names, parsed.table.names);
      setLoaded({ name: file.name, table: parsed.table, totalRows: parsed.totalRows });
      setLeftKey(keys?.leftKey ?? project.raw.names[0] ?? "");
      setRightKey(keys?.rightKey ?? parsed.table.names[0] ?? "");
      setExcluded(new Set());
    } catch {
      toast.error(tr("Fichier illisible. Utilisez un CSV ou un Excel.", "Unreadable file. Use a CSV or Excel file."));
    } finally {
      setReading(false);
    }
  }

  const candidates = useMemo(
    () => (loaded ? loaded.table.names.filter((name) => name !== rightKey) : []),
    [loaded, rightKey],
  );
  const options: JoinOptions | null = loaded
    ? {
        leftKey,
        rightKey,
        how,
        conflict,
        columns: candidates.filter((name) => !excluded.has(name)),
        indicator: indicator && how === "left" ? INDICATOR : undefined,
      }
    : null;
  const optionsKey = JSON.stringify(options);
  const preview = useMemo(() => {
    if (!loaded || !options) return null;
    try {
      return previewJoin(project.raw, loaded.table, options);
    } catch {
      return null;
    }
    // optionsKey résume `options` (objet recréé à chaque rendu).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.raw, loaded, optionsKey]);

  async function apply() {
    if (!loaded || !options || !preview) return;
    if (!preview.matchedRows) {
      toast.error(tr("Aucune ligne ne correspond : vérifiez les deux clés.", "No row matches: check both keys."));
      return;
    }
    if (how === "inner" && preview.rowsAfter < preview.rowsBefore) {
      const removed = formatNumber(preview.rowsBefore - preview.rowsAfter);
      const accepted = await confirm({
        title: tr("Retirer les lignes sans correspondance ?", "Remove unmatched rows?"),
        body: tr(
          `${removed} ligne(s) sans correspondance dans la base liée seront retirées des données (fusion « seulement les lignes retrouvées »).`,
          `${removed} row(s) with no match in the linked dataset will be removed from the data (“matched rows only” merge).`,
        ),
        confirmLabel: tr(`Fusionner et retirer ${removed} ligne(s)`, `Merge and remove ${removed} row(s)`),
        destructive: true,
      });
      if (!accepted) return;
    }
    try {
      const { project: next } = mergeDataset(project, loaded.table, loaded.name, options);
      onChange(next);
      toast.success(
        tr(
          `Fusion faite : ${formatNumber(preview.matchedRows)} ligne(s) retrouvée(s), ${preview.added.length} colonne(s) ajoutée(s).`,
          `Merge done: ${formatNumber(preview.matchedRows)} row(s) matched, ${preview.added.length} column(s) added.`,
        ),
      );
      setLoaded(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tr("Fusion impossible.", "Merge failed."));
    }
  }

  const joins = project.joins ?? [];

  return (
    <CollapsibleCard
      storageKey="codebook-merge"
      icon={GitMerge}
      name={tr("la fusion", "merging")}
      // Pendant une fusion, la carte prend toute la largeur pour l'aperçu.
      className={cn("p-4", loaded && "lg:col-span-2")}
      bodyClassName="space-y-3"
      data-testid="merge-card"
      title={
        <HeadingWithHelp as="h4" help={MERGE_HELP()}>
          {tr("Fusionner une autre base", "Merge another dataset")}
        </HeadingWithHelp>
      }
    >
      <DismissibleHint id="merge-file" variant="inline">
        {tr(
          "Ajoute des colonnes d'un autre fichier (CSV ou Excel) en retrouvant chaque ligne par une clé : identifiant de l'enfant, code du site… Équivalent de",
          "Adds columns from another file (CSV or Excel) by finding each row through a key: child ID, site code… Equivalent of",
        )}{" "}
        <span className="font-mono">merge m:1</span> (Stata) / <span className="font-mono">left_join</span> (R).
      </DismissibleHint>

      {!loaded && (
        <label
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-input px-3 text-xs font-semibold hover:bg-muted"
          aria-busy={reading}
        >
          {reading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
          {reading ? tr("Lecture…", "Reading…") : tr("Choisir la base à ajouter", "Choose the dataset to add")}
          <input
            type="file"
            accept=".csv,.tsv,.xlsx,.xls,text/csv"
            className="sr-only"
            disabled={reading}
            aria-label={tr("Choisir la base à fusionner (CSV ou Excel)", "Choose the dataset to merge (CSV or Excel)")}
            onChange={(event) => {
              void readFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </label>
      )}

      {loaded && (
        <div className="space-y-3 rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              <span className="font-semibold">{loaded.name}</span>
              <span className="text-muted-foreground">
                {" · "}
                {tr(
                  `${formatNumber(loaded.table.rowCount)} lignes, ${loaded.table.names.length} colonnes`,
                  `${formatNumber(loaded.table.rowCount)} rows, ${loaded.table.names.length} columns`,
                )}
              </span>
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              tip={tr("Abandonner cette fusion", "Cancel this merge")}
              aria-label={tr("Abandonner cette fusion", "Cancel this merge")}
              onClick={() => setLoaded(null)}
            >
              <X className="size-4" />
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldSelect
              id="merge-left-key"
              label={tr("Clé dans vos données", "Key in your data")}
              help={tr("La colonne qui identifie la ligne dans le projet ouvert (ex. code de l'enfant).", "The column that identifies the row in the open project (e.g. child code).")}
              value={leftKey}
              onChange={setLeftKey}
              options={project.raw.names.map((name) => ({ value: name, label: name }))}
            />
            <FieldSelect
              id="merge-right-key"
              label={tr("Clé dans la base ajoutée", "Key in the added dataset")}
              help={tr("La même information dans l'autre fichier. Le nom peut être différent.", "The same information in the other file. The name may differ.")}
              value={rightKey}
              onChange={setRightKey}
              options={loaded.table.names.map((name) => ({ value: name, label: name }))}
            />
            <FieldSelect
              id="merge-how"
              label={tr("Lignes sans correspondance", "Rows without a match")}
              help={tr(
                "Garder : la ligne reste, avec des cases vides pour les nouvelles colonnes.\nRetirer : seules les lignes retrouvées restent (comme « keep if _merge == 3 »).",
                "Keep: the row stays, with empty cells in the new columns.\nRemove: only matched rows stay (like “keep if _merge == 3”).",
              )}
              value={how}
              onChange={(value) => setHow(value as JoinHow)}
              options={[
                { value: "left", label: tr("Les garder", "Keep them") },
                { value: "inner", label: tr("Les retirer", "Remove them") },
              ]}
            />
            <FieldSelect
              id="merge-conflict"
              label={tr("Colonne présente des deux côtés", "Column present on both sides")}
              help={tr(
                "Compléter : la base ajoutée remplit seulement les cases vides (« update »).\nRemplacer : sa valeur gagne quand elle en a une (« update replace »).\nGarder les deux : la colonne ajoutée prend le suffixe _2.",
                "Fill: the added dataset only fills empty cells (“update”).\nReplace: its value wins when it has one (“update replace”).\nKeep both: the added column gets the suffix _2.",
              )}
              value={conflict}
              onChange={(value) => setConflict(value as JoinConflict)}
              options={[
                { value: "fill", label: tr("Compléter les vides", "Fill empty cells") },
                { value: "replace", label: tr("Remplacer", "Replace") },
                { value: "suffix", label: tr("Garder les deux (_2)", "Keep both (_2)") },
              ]}
            />
          </div>

          <fieldset className="space-y-1">
            <legend className="text-xs font-semibold">
              {tr("Colonnes à apporter", "Columns to bring")}{" "}
              <span className="font-normal text-muted-foreground">
                ({candidates.length - candidates.filter((name) => excluded.has(name)).length}/{candidates.length})
              </span>
            </legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {candidates.map((name) => (
                <label key={name} className="inline-flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={!excluded.has(name)}
                    onChange={(event) =>
                      setExcluded((current) => {
                        const next = new Set(current);
                        if (event.target.checked) next.delete(name);
                        else next.add(name);
                        return next;
                      })
                    }
                  />
                  <span className="font-mono">{name}</span>
                  {project.raw.names.includes(name) && (
                    <span className="text-amber-600 dark:text-amber-400">{tr("(déjà là)", "(already there)")}</span>
                  )}
                </label>
              ))}
            </div>
            {how === "left" && (
              <label className="mt-1 inline-flex items-center gap-1.5 text-xs">
                <input type="checkbox" checked={indicator} onChange={(event) => setIndicator(event.target.checked)} />
                {tr("Ajouter la colonne", "Add the column")} <span className="font-mono">{INDICATOR}</span>{" "}
                {tr("(1 = non retrouvée, 3 = retrouvée)", "(1 = not matched, 3 = matched)")}
              </label>
            )}
          </fieldset>

          {preview && (
            <div className="space-y-1 rounded-lg bg-muted/60 p-3 text-xs" aria-live="polite" data-testid="merge-preview">
              <p>
                <span className="font-semibold">
                  {tr(
                    `${formatNumber(preview.matchedRows)} ligne(s) sur ${formatNumber(preview.rowsBefore)} retrouvée(s)`,
                    `${formatNumber(preview.matchedRows)} row(s) out of ${formatNumber(preview.rowsBefore)} matched`,
                  )}
                </span>
                {" · "}
                {how === "left"
                  ? tr(`${formatNumber(preview.unmatchedRows)} sans correspondance (gardées)`, `${formatNumber(preview.unmatchedRows)} without a match (kept)`)
                  : tr(`${formatNumber(preview.unmatchedRows)} sans correspondance (retirées)`, `${formatNumber(preview.unmatchedRows)} without a match (removed)`)}
                {preview.missingKeys ? tr(`, dont ${formatNumber(preview.missingKeys)} sans clé`, `, including ${formatNumber(preview.missingKeys)} with no key`) : ""}
                {" · "}
                {tr(`${formatNumber(preview.unusedKeys)} clé(s) de la base ajoutée non utilisée(s)`, `${formatNumber(preview.unusedKeys)} key(s) of the added dataset not used`)}
              </p>
              <p className="text-muted-foreground">
                {tr("Ajoutées :", "Added:")}{" "}
                <span className="font-mono">{preview.added.join(", ") || "—"}</span>
                {conflict !== "suffix" && preview.conflicts.length > 0 && (
                  <>
                    {" · "}
                    {conflict === "fill" ? tr("complétées :", "filled:") : tr("remplacées :", "replaced:")}{" "}
                    <span className="font-mono">{preview.conflicts.join(", ")}</span>
                  </>
                )}
              </p>
              {preview.duplicateKeys.length > 0 && (
                <p className="font-semibold text-amber-700 dark:text-amber-400" role="alert">
                  {tr(
                    `${formatNumber(preview.duplicateKeys.length)} clé(s) en double dans la base ajoutée (ex. ${preview.duplicateKeys.slice(0, 3).join(", ")}) : seule leur première ligne sera utilisée. Stata refuserait « merge m:1 ».`,
                    `${formatNumber(preview.duplicateKeys.length)} duplicated key(s) in the added dataset (e.g. ${preview.duplicateKeys.slice(0, 3).join(", ")}): only their first row will be used. Stata would refuse “merge m:1”.`,
                  )}
                </p>
              )}
            </div>
          )}

          <Button
            type="button"
            variant="accent"
            size="sm"
            disabled={!preview || !preview.matchedRows}
            tip={tr(
              "Ajouter ces colonnes aux données du projet (l'opération est notée dans l'historique)",
              "Add these columns to the project data (the operation is recorded in the history)",
            )}
            onClick={() => void apply()}
          >
            <GitMerge className="size-4" />
            {tr("Fusionner", "Merge")}
          </Button>
        </div>
      )}

      {joins.length > 0 && (
        <ul className="space-y-1 text-xs text-muted-foreground">
          {joins.map((join) => (
            <li key={join.id}>
              <span className="font-semibold text-foreground">{join.source}</span>
              {` · ${join.leftKey} = ${join.rightKey} · `}
              {tr(
                `${formatNumber(join.matchedRows)}/${formatNumber(join.rowsBefore)} retrouvées, +${join.added.length} colonne(s)`,
                `${formatNumber(join.matchedRows)}/${formatNumber(join.rowsBefore)} matched, +${join.added.length} column(s)`,
              )}
            </li>
          ))}
        </ul>
      )}
      {confirmDialog}
    </CollapsibleCard>
  );
}
