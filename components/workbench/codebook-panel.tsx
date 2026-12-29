"use client";

import { useId, useMemo, useState } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { BookOpenText, Download, Loader2, RefreshCw, Replace, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/section-header";
import { Badge, Card } from "@/components/ui/card";
import { FieldHelp, HeadingWithHelp } from "@/components/ui/field-help";
import { generateCodebookMarkdown } from "@/lib/engine/codegen";
import { mappingTemplateCsv, parseColumnMappingFile } from "@/lib/engine/column-map";
import {
  HELP,
  VARIABLE_ROLE_HELP,
  VARIABLE_ROLE_LABEL,
  VARIABLE_TYPE_HELP,
} from "@/lib/help/copy";
import { patchCodebook, patchColumnMap, variableImpact } from "@/lib/store/app-store";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { MergeCard } from "@/components/workbench/merge-card";
import { CombineCard } from "@/components/workbench/combine-card";
import { RegroupCard } from "@/components/workbench/regroup-card";
import { TransformCard } from "@/components/workbench/transform-card";
import { cn, downloadText } from "@/lib/utils";
import type { CodebookVariable, Project, VariableRole, VariableType } from "@/types";
import { tr } from "@/lib/i18n";
import { TruncatedText } from "@/components/ui/truncated-text";
import { CollapsibleCard } from "@/components/ui/collapsible";
import { tipProps } from "@/components/ui/action-tip";

const TYPES: VariableType[] = ["numeric", "categorical", "text", "date", "id", "binary"];
const ROLES: VariableRole[] = [
  "ID",
  "Anthropometry",
  "Demographic",
  "Economic",
  "Socioeconomic",
  "Outcome",
  "Experimental",
  "Ethics",
  "Other",
];

export function CodebookPanel({
  project,
  onChange,
}: {
  project: Project;
  onChange: (project: Project) => void;
}) {
  const [draft, setDraft] = useState<CodebookVariable[]>(() => cloneCodebook(project.codebook));
  const [busy, setBusy] = useState(false);
  const [confirmDialog, confirm] = useConfirm();
  // Identifiants pour nommer chaque champ du tableau : « Libellé, poids_kg ».
  const tableId = useId();
  const colId = (column: string) => `${tableId}-col-${column}`;
  const rowId = (index: number) => `${tableId}-row-${index}`;
  const committedKey = useMemo(() => JSON.stringify(project.codebook), [project.codebook]);
  // Réinitialise le brouillon quand le dictionnaire validé (ou le projet) change,
  // pendant le rendu plutôt que dans un effet (évite un rendu supplémentaire).
  const syncKey = `${project.id}\u0000${committedKey}`;
  const [syncedKey, setSyncedKey] = useState(syncKey);
  if (syncedKey !== syncKey) {
    setSyncedKey(syncKey);
    setDraft(JSON.parse(committedKey) as CodebookVariable[]);
  }

  const dirty = useMemo(
    () => JSON.stringify(draft) !== committedKey,
    [draft, committedKey],
  );

  function update(name: string, patch: Partial<CodebookVariable>) {
    setDraft((current) =>
      current.map((variable) => (variable.name === name ? { ...variable, ...patch } : variable)),
    );
  }

  /**
   * Case « Export » : enregistrée tout de suite (rien à recalculer), sans perdre
   * les autres modifications encore en brouillon.
   */
  function setExported(target: (name: string) => boolean, keep: boolean) {
    const apply = (list: CodebookVariable[]) =>
      list.map((variable) => (target(variable.name) ? { ...variable, exported: keep ? undefined : false } : variable));
    const codebook = apply(project.codebook);
    setDraft(apply);
    setSyncedKey(`${project.id}\u0000${JSON.stringify(codebook)}`);
    onChange({ ...project, codebook });
  }

  function discardDraft() {
    setDraft(cloneCodebook(project.codebook));
    toast.message(tr("Modifications du dictionnaire annulées.", "Dictionary changes discarded."));
  }

  async function synchronize() {
    if (!dirty) {
      toast.message(tr("Aucune modification à synchroniser.", "Nothing to synchronise."));
      return;
    }
    if (busy) return;
    setBusy(true);
    toast.loading(tr("Synchronisation du dictionnaire…", "Synchronising the dictionary…"), { id: "codebook-sync" });
    // Laisse React peindre l’état loading avant le pipeline (synchrone / lourd).
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    try {
      const next = patchCodebook(project, draft);
      onChange(next);
      toast.success(tr("Dictionnaire synchronisé. Pipeline et données mises à jour.", "Dictionary synchronised. Pipeline and data updated."), {
        id: "codebook-sync",
      });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? tr(`Échec : ${error.message}`, `Failed: ${error.message}`)
          : tr("Échec de la synchronisation.", "Synchronisation failed."),
        { id: "codebook-sync" },
      );
    } finally {
      setBusy(false);
    }
  }

  async function removeVariable(name: string) {
    const impact = variableImpact(project, [name]);
    const lost = [
      impact.rules.length
        ? tr(`${impact.rules.length} règle(s) : ${impact.rules.slice(0, 3).join(", ")}${impact.rules.length > 3 ? "…" : ""}`, `${impact.rules.length} rule(s): ${impact.rules.slice(0, 3).join(", ")}${impact.rules.length > 3 ? "…" : ""}`)
        : "",
      impact.derived.length
        ? tr(`${impact.derived.length} variable(s) calculée(s) : ${impact.derived.join(", ")}`, `${impact.derived.length} computed variable(s): ${impact.derived.join(", ")}`)
        : "",
      impact.patches ? tr(`${impact.patches} correction(s)`, `${impact.patches} correction(s)`) : "",
      impact.blocks
        ? tr(`${impact.blocks} bloc(s) du rapport perdent cette variable`, `${impact.blocks} report block(s) lose this variable`)
        : "",
    ].filter(Boolean);
    const ok = await confirm({
      title: tr(`Supprimer « ${name} » ?`, `Delete “${name}”?`),
      destructive: true,
      confirmLabel: tr("Supprimer la variable", "Delete the variable"),
      body: (
        <>
          <p>
            {tr(
              "La colonne disparaît du projet : matrice, exploration, rapport et export.",
              "The column disappears from the project: grid, exploration, report and export.",
            )}
          </p>
          {lost.length ? (
            <>
              <p className="font-semibold text-foreground">{tr("Sera aussi retiré :", "Also removed:")}</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {lost.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          ) : (
            <p>{tr("Aucune règle, aucun calcul ni aucune correction ne l'utilise.", "No rule, calculation or correction uses it.")}</p>
          )}
          {dirty && (
            <p className="text-amber-600 dark:text-amber-400">
              {tr("Vos autres modifications en attente seront appliquées en même temps.", "Your other pending changes will be applied at the same time.")}
            </p>
          )}
          <p>
            {tr(
              "Votre fichier d'origine n'est pas touché : pour retrouver la colonne, il faudra le réimporter.",
              "Your original file is not touched: to get the column back, you will need to import it again.",
            )}
          </p>
        </>
      ),
    });
    if (!ok) return;
    try {
      onChange(patchCodebook(project, draft.filter((variable) => variable.name !== name)));
      toast.success(tr(`Variable « ${name} » supprimée.`, `Variable “${name}” deleted.`));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tr("Suppression impossible.", "Deletion failed."));
    }
  }

  async function importMapping(file: File | undefined) {
    if (!file) return;
    let pairs;
    try {
      pairs = await parseColumnMappingFile(file);
    } catch {
      toast.error(tr("Fichier illisible. Utilisez un CSV ou un Excel à deux colonnes.", "Unreadable file. Use a two-column CSV or Excel file."));
      return;
    }
    if (!pairs.length) {
      toast.error(tr("Aucune paire lisible. Colonnes attendues : actuel, nouveau (ou from, to).", "No readable pair. Expected columns: current, new (or from, to)."));
      return;
    }
    if (dirty) {
      const accepted = await confirm({
        title: tr("Modifications non synchronisées", "Unsynchronised changes"),
        body: tr(
          "Des modifications du dictionnaire ne sont pas encore synchronisées. Si vous appliquez le mapping maintenant, elles seront perdues.",
          "Some dictionary changes are not synchronised yet. If you apply the mapping now, they will be lost.",
        ),
        confirmLabel: tr("Appliquer et perdre les modifications", "Apply and lose the changes"),
        destructive: true,
      });
      if (!accepted) return;
    }
    const { project: next, applied, skipped } = patchColumnMap(project, pairs);
    if (!applied) {
      toast.error(
        skipped.length
          ? tr(
              `Aucune colonne renommée. Ignorées : ${skipped.slice(0, 4).join(" · ")}`,
              `No column renamed. Skipped: ${skipped.slice(0, 4).join(" · ")}`,
            )
          : tr("Aucune colonne du codebook ne correspond au fichier.", "No codebook column matches the file."),
      );
      return;
    }
    onChange(next);
    toast.success(
      tr(
        `${applied} colonne${applied > 1 ? "s" : ""} renommée${applied > 1 ? "s" : ""}${
          skipped.length ? ` · ${skipped.length} ignorée${skipped.length > 1 ? "s" : ""}` : ""
        }.`,
        `${applied} column${applied > 1 ? "s" : ""} renamed${skipped.length ? ` · ${skipped.length} skipped` : ""}.`,
      ),
    );
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between">
        <IconTile icon={BookOpenText} />
        <div className="min-w-0 flex-1 basis-64">
          <HeadingWithHelp as="h3" className="text-base" help={HELP.codebook.section}>
            {tr("Dictionnaire des variables", "Variable dictionary")}
          </HeadingWithHelp>
          <DismissibleHint id="codebook-sync" variant="inline">
            {tr("Éditez librement : les données et le pipeline ne bougent qu’au clic sur Synchroniser.", "Edit freely: the data and the pipeline only change when you click Synchronise.")}
          </DismissibleHint>
          <p className="mt-1 text-xs text-muted-foreground">
            {tr(
              `${draft.filter((variable) => variable.exported !== false).length} / ${draft.length} colonnes dans la base propre et le rapport.`,
              `${draft.filter((variable) => variable.exported !== false).length} / ${draft.length} columns in the clean dataset and the report.`,
            )}
          </p>
          {dirty ? (
            <p className="mt-2 text-xs font-semibold text-amber-500">
              {tr("Modifications en attente — synchronisez pour les appliquer au jeu nettoyé.", "Pending changes — synchronise to apply them to the cleaned data.")}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {dirty ? (
            <Button variant="ghost" size="sm" tip={tr("Abandonner les modifications du dictionnaire non encore appliquées", "Discard the dictionary changes not yet applied")} onClick={discardDraft} disabled={busy}>
              {tr("Annuler", "Cancel")}
            </Button>
          ) : null}
          <Button
            variant="accent"
            size="sm"
            tip={tr("Appliquer vos modifications du dictionnaire aux données et relancer le nettoyage", "Apply your dictionary changes to the data and re-run the cleaning")} onClick={() => void synchronize()}
            disabled={!dirty || busy}
            aria-busy={busy}
            className={cn(!dirty && "opacity-60")}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            {busy ? tr("Synchronisation…", "Synchronising…") : tr("Synchroniser", "Synchronise")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            tip={tr("Télécharger le dictionnaire des variables en Markdown (document texte)", "Download the variable dictionary as Markdown (text document)")} onClick={() => {
              downloadText(
                `${project.dataset.name}_codebook.md`,
                generateCodebookMarkdown(draft),
                "text/markdown",
              );
              toast.success(tr("Codebook exporté en Markdown.", "Codebook exported as Markdown."));
            }}
          >
            <Download className="size-4" />
            {tr("Exporter le dictionnaire", "Export the dictionary")}
          </Button>
        </div>
      </Card>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <CollapsibleCard
          storageKey="codebook-rename"
      icon={Replace}
          name={tr("le renommage en lot", "bulk renaming")}
          className="p-4"
          bodyClassName="space-y-3"
          title={
            <HeadingWithHelp as="h4" help={HELP.codebook.mapping}>
              {tr("Renommer les colonnes en lot", "Rename columns in bulk")}
            </HeadingWithHelp>
          }
        >
          <DismissibleHint id="codebook-rename" variant="inline">
            {tr(
              "Pour remplacer d'un coup les noms longs de Kobo par des noms courts. Téléchargez le modèle, écrivez le nouveau nom dans la colonne « nouveau », puis importez-le : les colonnes sont renommées tout de suite.",
              "To replace long Kobo names with short ones in one go. Download the template, write the new name in the “nouveau” column, then import it: the columns are renamed right away.",
            )}
          </DismissibleHint>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              tip={tr("Télécharger un fichier CSV listant les colonnes, à compléter avec les nouveaux noms", "Download a CSV listing the columns, to fill in with the new names")} onClick={() => {
                downloadText(
                  `${project.dataset.name}_mapping.csv`,
                  mappingTemplateCsv(draft),
                  "text/csv",
                );
                toast.success(tr("Modèle CSV téléchargé : remplissez la colonne « nouveau ».", "CSV template downloaded: fill in the “nouveau” (new) column."));
              }}
            >
              <Download className="size-4" />
              {tr("1. Télécharger le modèle", "1. Download the template")}
            </Button>
            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-input px-3 text-xs font-semibold hover:bg-muted pointer-coarse:h-11">
              <Upload className="size-4" />
              {tr("2. Importer le fichier rempli", "2. Import the filled-in file")}
              <input
                type="file"
                accept=".csv,.tsv,.xlsx,.xls,text/csv"
                className="sr-only"
                aria-label={tr("Importer un mapping de colonnes CSV ou Excel", "Import a CSV or Excel column mapping")}
                onChange={(event) => {
                  void importMapping(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </label>
          </div>
        </CollapsibleCard>
        <MergeCard project={project} onChange={onChange} />
        <CombineCard project={project} onChange={onChange} />
        <RegroupCard project={project} onChange={onChange} />
        <TransformCard project={project} onChange={onChange} />
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <caption className="sr-only">{tr("Dictionnaire des variables", "Variable dictionary")}</caption>
          <thead className="border-b border-border bg-background text-muted-foreground">
            <tr>
              <th className="px-3 py-3.5">
                <span className="flex flex-col items-start gap-1">
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    {tr("Export", "Export")}
                    <FieldHelp text={HELP.codebook.export} side="bottom" />
                  </span>
                  <span className="flex gap-1 text-[10px] font-normal">
                    <button
                      type="button"
                      className="rounded px-1 underline-offset-2 hover:underline"
                      {...tipProps(tr("Garder toutes les colonnes dans la base propre et le rapport", "Keep every column in the clean dataset and the report"))}
                      onClick={() => setExported(() => true, true)}
                    >
                      {tr("tout", "all")}
                    </button>
                    <button
                      type="button"
                      className="rounded px-1 underline-offset-2 hover:underline"
                      {...tipProps(tr("Décocher toutes les colonnes, pour ne recocher que celles à garder", "Untick every column, to tick back only those to keep"))}
                      onClick={() => setExported(() => true, false)}
                    >
                      {tr("aucune", "none")}
                    </button>
                  </span>
                </span>
              </th>
              <th scope="col" className="px-4 py-3.5 font-mono">Variable</th>
              <th scope="col" className="px-4 py-3.5">
                <span className="inline-flex items-center gap-1">
                  <span id={colId("label")}>{tr("Libellé", "Label")}</span>
                  <FieldHelp text={HELP.codebook.label} side="bottom" />
                </span>
              </th>
              <th className="px-4 py-3.5">
                <span className="inline-flex items-center gap-1">
                  <span id={colId("type")}>Type</span>
                  <FieldHelp
                    text={`${HELP.codebook.type} ${tr("Ex. :", "E.g.:")} ${VARIABLE_TYPE_HELP.numeric}`}
                    side="bottom"
                  />
                </span>
              </th>
              <th className="px-4 py-3.5">
                <span className="inline-flex items-center gap-1">
                  <span id={colId("role")}>{tr("Rôle", "Role")}</span>
                  <FieldHelp text={HELP.codebook.role} side="bottom" />
                </span>
              </th>
              <th className="px-4 py-3.5">
                <span className="inline-flex items-center gap-1">
                  Min / Max
                  <FieldHelp text={HELP.codebook.minMax} side="bottom" />
                </span>
              </th>
              <th className="px-4 py-3.5">
                <span className="inline-flex items-center gap-1">
                  <span id={colId("sentinels")}>{tr("Sentinelles", "Sentinel codes")}</span>
                  <FieldHelp text={HELP.codebook.sentinels} side="bottom" />
                </span>
              </th>
              <th className="px-4 py-3.5">
                <span className="sr-only">{tr("Supprimer", "Delete")}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {draft.map((variable, index) => (
              <tr
                key={variable.name}
                className={cn("align-top hover:bg-muted/30", variable.exported === false && "opacity-60")}
              >
                <td className="px-3 py-3 text-center">
                  <input
                    type="checkbox"
                    className="mt-2.5 size-4 accent-cyan-500"
                    aria-label={tr(`Garder ${variable.name} dans l'export et le rapport`, `Keep ${variable.name} in the export and the report`)}
                    checked={variable.exported !== false}
                    onChange={(event) => setExported((name) => name === variable.name, event.target.checked)}
                  />
                </td>
                <th
                  scope="row"
                  id={rowId(index)}
                  className="max-w-56 px-4 py-3 font-mono font-semibold text-cyan-700 dark:text-cyan-400"
                >
                  <TruncatedText text={variable.name} />
                </th>
                <td className="px-4 py-3">
                  <input
                    className="h-9 w-full rounded-lg border border-input bg-card px-2"
                    aria-labelledby={`${colId("label")} ${rowId(index)}`}
                    value={variable.label}
                    onChange={(e) => update(variable.name, { label: e.target.value })}
                  />
                </td>
                <td className="px-4 py-3">
                  <select
                    className="h-9 rounded-lg border border-input bg-card px-2"
                    aria-labelledby={`${colId("type")} ${rowId(index)}`}
                    value={variable.type}
                    onChange={(e) => update(variable.name, { type: e.target.value as VariableType })}
                  >
                    {TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-3">
                  <select
                    className="h-9 rounded-lg border border-input bg-card px-2"
                    aria-labelledby={`${colId("role")} ${rowId(index)}`}
                    value={variable.role}
                    {...tipProps(VARIABLE_ROLE_HELP[variable.role])}
                    onChange={(e) => update(variable.name, { role: e.target.value as VariableRole })}
                  >
                    {ROLES.map((role) => (
                      <option key={role} value={role} title={VARIABLE_ROLE_HELP[role]}>
                        {VARIABLE_ROLE_LABEL[role]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-3">
                  {variable.type === "numeric" ? (
                    <div className="flex gap-1">
                      <input
                        type="number"
                        className="h-9 w-16 rounded-lg border border-input bg-card px-2 font-mono"
                        aria-label={tr(`Minimum de ${variable.name}`, `Minimum of ${variable.name}`)}
                        value={variable.min ?? ""}
                        onChange={(e) =>
                          update(variable.name, {
                            min: e.target.value === "" ? null : Number(e.target.value),
                          })
                        }
                      />
                      <input
                        type="number"
                        className="h-9 w-16 rounded-lg border border-input bg-card px-2 font-mono"
                        aria-label={tr(`Maximum de ${variable.name}`, `Maximum of ${variable.name}`)}
                        value={variable.max ?? ""}
                        onChange={(e) =>
                          update(variable.name, {
                            max: e.target.value === "" ? null : Number(e.target.value),
                          })
                        }
                      />
                    </div>
                  ) : (
                    <Badge tone="slate">n/a</Badge>
                  )}
                </td>
                <td className="px-4 py-3">
                  <input
                    className="h-9 w-40 rounded-lg border border-input bg-card px-2 font-mono text-amber-700 dark:text-amber-400"
                    aria-labelledby={`${colId("sentinels")} ${rowId(index)}`}
                    value={variable.missingValues.join(", ")}
                    onChange={(e) =>
                      update(variable.name, {
                        missingValues: e.target.value
                          .split(",")
                          .map((item) => item.trim())
                          .filter(Boolean)
                          .map((item) => (Number.isNaN(Number(item)) ? item : Number(item))),
                      })
                    }
                    placeholder="-99, 999, NA"
                  />
                </td>
                <td className="px-2 py-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-700 dark:text-rose-400"
                    aria-label={tr(`Supprimer la variable ${variable.name}`, `Delete the variable ${variable.name}`)}
                    tip={HELP.codebook.remove}
                    disabled={busy}
                    onClick={() => void removeVariable(variable.name)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {dirty ? (
        <div className="sticky bottom-3 z-20 flex justify-end">
          <Card className="flex flex-wrap items-center gap-2 border-amber-500/40 bg-amber-500/10 p-3 shadow-lg">
            <p className="text-xs font-semibold text-amber-500">{tr("Modifications non appliquées", "Changes not applied")}</p>
            <Button variant="ghost" size="sm" tip={tr("Abandonner les modifications du dictionnaire non encore appliquées", "Discard the dictionary changes not yet applied")} onClick={discardDraft} disabled={busy}>
              {tr("Annuler", "Cancel")}
            </Button>
            <Button
              variant="accent"
              size="sm"
              tip={tr("Appliquer vos modifications du dictionnaire aux données et relancer le nettoyage", "Apply your dictionary changes to the data and re-run the cleaning")} onClick={() => void synchronize()}
              disabled={busy}
              aria-busy={busy}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
              {busy ? tr("Synchronisation…", "Synchronising…") : tr("Synchroniser", "Synchronise")}
            </Button>
          </Card>
        </div>
      ) : null}
      {confirmDialog}
    </div>
  );
}

function cloneCodebook(codebook: CodebookVariable[]) {
  return codebook.map((variable) => ({
    ...variable,
    missingValues: [...variable.missingValues],
    categories: variable.categories ? [...variable.categories] : undefined,
  }));
}
