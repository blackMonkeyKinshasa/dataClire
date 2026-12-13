"use client";

import { useMemo, useState } from "react";
import { Download, Loader2, RefreshCw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { patchCodebook, patchColumnMap } from "@/lib/store/app-store";
import { MergeCard } from "@/components/workbench/merge-card";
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
      const accepted = window.confirm(
        tr(
          "Des modifications du dictionnaire ne sont pas encore synchronisées. Continuer le mapping (elles seront perdues) ?",
          "Some dictionary changes are not synchronised yet. Continue the mapping (they will be lost)?",
        ),
      );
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
        <div>
          <HeadingWithHelp as="h3" className="text-base" help={HELP.codebook.section}>
            {tr("Dictionnaire des variables", "Variable dictionary")}
          </HeadingWithHelp>
          <p className="text-xs text-muted-foreground">
            {tr("Éditez librement : les données et le pipeline ne bougent qu’au clic sur Synchroniser.", "Edit freely: the data and the pipeline only change when you click Synchronise.")}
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
          name={tr("le renommage en lot", "bulk renaming")}
          className="p-4"
          bodyClassName="space-y-3"
          title={
            <HeadingWithHelp as="h4" help={HELP.codebook.mapping}>
              {tr("Renommer les colonnes en lot", "Rename columns in bulk")}
            </HeadingWithHelp>
          }
        >
          <p className="text-xs text-muted-foreground">
            {tr(
              "Pour remplacer d'un coup les noms longs de Kobo par des noms courts. Téléchargez le modèle, écrivez le nouveau nom dans la colonne « nouveau », puis importez-le : les colonnes sont renommées tout de suite.",
              "To replace long Kobo names with short ones in one go. Download the template, write the new name in the “nouveau” column, then import it: the columns are renamed right away.",
            )}
          </p>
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
            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-input px-3 text-xs font-semibold hover:bg-muted pointer-coarse:h-11">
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
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-background text-muted-foreground">
            <tr>
              <th className="px-4 py-3.5 font-mono">Variable</th>
              <th className="px-4 py-3.5">
                <span className="inline-flex items-center gap-1">
                  {tr("Libellé", "Label")}
                  <FieldHelp text={HELP.codebook.label} side="bottom" />
                </span>
              </th>
              <th className="px-4 py-3.5">
                <span className="inline-flex items-center gap-1">
                  Type
                  <FieldHelp
                    text={`${HELP.codebook.type} ${tr("Ex. :", "E.g.:")} ${VARIABLE_TYPE_HELP.numeric}`}
                    side="bottom"
                  />
                </span>
              </th>
              <th className="px-4 py-3.5">
                <span className="inline-flex items-center gap-1">
                  {tr("Rôle", "Role")}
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
                  {tr("Sentinelles", "Sentinel codes")}
                  <FieldHelp text={HELP.codebook.sentinels} side="bottom" />
                </span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {draft.map((variable) => (
              <tr key={variable.name} className="align-top hover:bg-muted/30">
                <td className="max-w-56 px-4 py-3 font-mono font-bold text-cyan-500">
                  <TruncatedText text={variable.name} />
                </td>
                <td className="px-4 py-3">
                  <input
                    className="h-9 w-full rounded-lg border border-input bg-background px-2"
                    value={variable.label}
                    onChange={(e) => update(variable.name, { label: e.target.value })}
                  />
                </td>
                <td className="px-4 py-3">
                  <select
                    className="h-9 rounded-lg border border-input bg-background px-2"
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
                    className="h-9 rounded-lg border border-input bg-background px-2"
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
                        className="h-9 w-16 rounded-lg border border-input bg-background px-2 font-mono"
                        value={variable.min ?? ""}
                        onChange={(e) =>
                          update(variable.name, {
                            min: e.target.value === "" ? null : Number(e.target.value),
                          })
                        }
                      />
                      <input
                        type="number"
                        className="h-9 w-16 rounded-lg border border-input bg-background px-2 font-mono"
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
                    className="h-9 w-40 rounded-lg border border-input bg-background px-2 font-mono text-amber-500"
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
