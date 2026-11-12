"use client";

import { Download, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { FieldHelp, HeadingWithHelp } from "@/components/ui/field-help";
import { generateCodebookMarkdown } from "@/lib/engine/codegen";
import { mappingTemplateCsv, parseColumnMappingFile } from "@/lib/engine/column-map";
import { HELP, VARIABLE_ROLE_HELP, VARIABLE_TYPE_HELP } from "@/lib/help/copy";
import { patchCodebook, patchColumnMap } from "@/lib/store/app-store";
import { downloadText } from "@/lib/utils";
import type { CodebookVariable, Project, VariableRole, VariableType } from "@/types";

const TYPES: VariableType[] = ["numeric", "categorical", "text", "date", "id", "binary"];
const ROLES: VariableRole[] = [
  "ID",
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
  function update(name: string, patch: Partial<CodebookVariable>) {
    const codebook = project.codebook.map((variable) =>
      variable.name === name ? { ...variable, ...patch } : variable,
    );
    onChange(patchCodebook(project, codebook));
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
            Types, rôles, plages de validité et sentinelles. Chaque modification relance le pipeline.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              downloadText(
                `${project.dataset.name}_mapping.csv`,
                mappingTemplateCsv(project.codebook),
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
              downloadText(`${project.dataset.name}_codebook.md`, generateCodebookMarkdown(project.codebook), "text/markdown");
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
          <span className="font-mono">RUTF_nb</span>). Le pipeline, les règles et le rapport sont
          mis à jour.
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
                  <FieldHelp
                    text={`${HELP.codebook.role} Ex. : ${VARIABLE_ROLE_HELP.Outcome}`}
                    side="bottom"
                  />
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
            {project.codebook.map((variable) => (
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
                    onChange={(e) => update(variable.name, { role: e.target.value as VariableRole })}
                  >
                    {ROLES.map((role) => (
                      <option key={role} value={role}>
                        {role}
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
                          update(variable.name, { min: e.target.value === "" ? null : Number(e.target.value) })
                        }
                      />
                      <input
                        type="number"
                        className="h-9 w-16 rounded-lg border border-input bg-background px-2 font-mono"
                        value={variable.max ?? ""}
                        onChange={(e) =>
                          update(variable.name, { max: e.target.value === "" ? null : Number(e.target.value) })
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
    </div>
  );
}
