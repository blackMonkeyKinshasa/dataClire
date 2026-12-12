"use client";

import { useMemo, useState } from "react";
import { Download, Loader2, RefreshCw, Trash2, Upload } from "lucide-react";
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
import { cn, downloadText } from "@/lib/utils";
import type { CodebookVariable, Project, VariableRole, VariableType } from "@/types";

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
    toast.message("Modifications du dictionnaire annulées.");
  }

  async function synchronize() {
    if (!dirty) {
      toast.message("Aucune modification à synchroniser.");
      return;
    }
    if (busy) return;
    setBusy(true);
    toast.loading("Synchronisation du dictionnaire…", { id: "codebook-sync" });
    // Laisse React peindre l’état loading avant le pipeline (synchrone / lourd).
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    try {
      const next = patchCodebook(project, draft);
      onChange(next);
      toast.success("Dictionnaire synchronisé. Pipeline et données mises à jour.", {
        id: "codebook-sync",
      });
    } catch (error) {
      toast.error(
        error instanceof Error ? `Échec : ${error.message}` : "Échec de la synchronisation.",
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
      toast.error("Fichier illisible. Utilisez un CSV ou un Excel à deux colonnes.");
      return;
    }
    if (!pairs.length) {
      toast.error("Aucune paire lisible. Colonnes attendues : actuel, nouveau (ou from, to).");
      return;
    }
    if (dirty) {
      const accepted = window.confirm(
        "Des modifications du dictionnaire ne sont pas encore synchronisées. Continuer le mapping (elles seront perdues) ?",
      );
      if (!accepted) return;
    }
    const { project: next, applied, skipped } = patchColumnMap(project, pairs);
    if (!applied) {
      toast.error(
        skipped.length
          ? `Aucune colonne renommée. Ignorées : ${skipped.slice(0, 4).join(" · ")}`
          : "Aucune colonne du codebook ne correspond au fichier.",
      );
      return;
    }
    onChange(next);
    toast.success(
      `${applied} colonne${applied > 1 ? "s" : ""} renommée${applied > 1 ? "s" : ""}${
        skipped.length ? ` · ${skipped.length} ignorée${skipped.length > 1 ? "s" : ""}` : ""
      }.`,
    );
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <HeadingWithHelp as="h3" className="text-base" help={HELP.codebook.section}>
            Dictionnaire des variables
          </HeadingWithHelp>
          <p className="text-xs text-muted-foreground">
            Éditez librement : les données et le pipeline ne bougent qu’au clic sur Synchroniser.
          </p>
          {dirty ? (
            <p className="mt-2 text-xs font-semibold text-amber-500">
              Modifications en attente — synchronisez pour les appliquer au jeu nettoyé.
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {dirty ? (
            <Button variant="ghost" size="sm" onClick={discardDraft} disabled={busy}>
              Annuler
            </Button>
          ) : null}
          <Button
            variant="accent"
            size="sm"
            onClick={() => void synchronize()}
            disabled={!dirty || busy}
            aria-busy={busy}
            className={cn(!dirty && "opacity-60")}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            {busy ? "Synchronisation…" : "Synchroniser"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              downloadText(
                `${project.dataset.name}_mapping.csv`,
                mappingTemplateCsv(draft),
                "text/csv",
              );
              toast.success("Modèle CSV téléchargé : remplissez la colonne « nouveau ».");
            }}
          >
            <Download className="size-4" />
            Modèle de mapping
            <FieldHelp text={HELP.codebook.mapping} label="Aide modèle mapping" />
          </Button>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-input px-3 text-xs font-semibold hover:bg-muted">
            <Upload className="size-4" />
            Importer un mapping
            <FieldHelp text={HELP.codebook.mapping} label="Aide import mapping" />
            <input
              type="file"
              accept=".csv,.tsv,.xlsx,.xls,text/csv"
              className="sr-only"
              aria-label="Importer un mapping de colonnes CSV ou Excel"
              onChange={(event) => {
                void importMapping(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </label>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              downloadText(
                `${project.dataset.name}_codebook.md`,
                generateCodebookMarkdown(draft),
                "text/markdown",
              );
              toast.success("Codebook exporté en Markdown.");
            }}
          >
            <Download className="size-4" />
            Exporter le dictionnaire
          </Button>
        </div>
      </Card>
      <Card className="space-y-2 p-4">
        <HeadingWithHelp as="h4" help={HELP.codebook.mapping}>
          Renommer les colonnes en lot
        </HeadingWithHelp>
        <p className="text-xs text-muted-foreground">
          CSV ou Excel à deux colonnes : <span className="font-mono">actuel,nouveau</span> (aliases
          acceptés : from/to, old/new, kobo/cible). Les noms cibles gardent la casse (
          <span className="font-mono">RUTF_nb</span>). Le mapping applique tout de suite le
          renommage (pipeline inclus).
        </p>
      </Card>
      <Card className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-background text-muted-foreground">
            <tr>
              <th className="px-4 py-3.5 font-mono">Variable</th>
              <th className="px-4 py-3.5">
                <span className="inline-flex items-center gap-1">
                  Libellé
                  <FieldHelp text={HELP.codebook.label} side="bottom" />
                </span>
              </th>
              <th className="px-4 py-3.5">
                <span className="inline-flex items-center gap-1">
                  Type
                  <FieldHelp
                    text={`${HELP.codebook.type} Ex. : ${VARIABLE_TYPE_HELP.numeric}`}
                    side="bottom"
                  />
                </span>
              </th>
              <th className="px-4 py-3.5">
                <span className="inline-flex items-center gap-1">
                  Rôle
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
                  Sentinelles
                  <FieldHelp text={HELP.codebook.sentinels} side="bottom" />
                </span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {draft.map((variable) => (
              <tr key={variable.name} className="align-top hover:bg-muted/30">
                <td className="px-4 py-3 font-mono font-bold text-cyan-500">{variable.name}</td>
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
                    title={VARIABLE_ROLE_HELP[variable.role]}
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
            <p className="text-xs font-semibold text-amber-500">Modifications non appliquées</p>
            <Button variant="ghost" size="sm" onClick={discardDraft} disabled={busy}>
              Annuler
            </Button>
            <Button
              variant="accent"
              size="sm"
              onClick={() => void synchronize()}
              disabled={busy}
              aria-busy={busy}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
              {busy ? "Synchronisation…" : "Synchroniser"}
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
