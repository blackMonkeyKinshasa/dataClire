"use client";

import { FormEvent, useState } from "react";
import { PencilLine, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FieldHelp, HeadingWithHelp, LabelWithHelp } from "@/components/ui/field-help";
import { Input } from "@/components/ui/input";
import { HELP } from "@/lib/help/copy";
import { parseCsv } from "@/lib/engine/parse";
import { readTextFile } from "@/lib/text-encoding";
import { patchPatches } from "@/lib/store/app-store";
import { uid } from "@/lib/utils";
import type { CellPatch, DataRow, Project } from "@/types";
import { FieldSelect } from "@/components/workbench/rules/shared";
import { tr } from "@/lib/i18n";
import { CollapsibleCard } from "@/components/ui/collapsible";

function cellText(row: DataRow, aliases: string[]) {
  for (const alias of aliases) {
    const value = row[alias];
    if (value !== undefined && value !== null && String(value).trim() !== "") return String(value);
  }
  return "";
}

function patchesFromCsv(text: string): CellPatch[] {
  const { rows } = parseCsv(text);
  const patches: CellPatch[] = [];
  for (const row of rows) {
    const matchVar = cellText(row, ["match_var", "variable_cible", "if_var", "uuid_var", "id_var"]);
    const matchValue = cellText(row, ["match_value", "valeur_cible", "if_value", "uuid", "old_id"]);
    const setVar = cellText(row, ["set_var", "variable", "then_var", "target", "colonne"]);
    const setValue = cellText(row, ["set_value", "nouvelle_valeur", "then_value", "new_id", "value"]);
    const note = cellText(row, ["note", "comment", "commentaire"]);
    const matchVar2 = cellText(row, ["match_var2", "match_var_2"]);
    const matchValue2 = cellText(row, ["match_value2", "match_value_2"]);
    const expand = Number(cellText(row, ["expand", "dupliquer"]));
    if (!matchVar || !matchValue || !setVar) continue;
    patches.push({
      id: uid("patch"),
      matchVar,
      matchValue,
      ...(matchVar2 ? { matchVar2, matchValue2 } : {}),
      setVar,
      setValue,
      ...(Number.isFinite(expand) && expand >= 1 ? { expand: Math.floor(expand) } : {}),
      note: note || undefined,
    });
  }
  return patches;
}

export function PatchCard({
  project,
  onChange,
}: {
  project: Project;
  onChange: (project: Project) => void;
}) {
  const patches = project.patches ?? [];
  const vars = project.codebook.map((variable) => ({ value: variable.name, label: variable.name }));
  const [matchVar, setMatchVar] = useState(vars[0]?.value ?? "");
  const [matchValue, setMatchValue] = useState("");
  const [setVar, setSetVar] = useState(vars[0]?.value ?? "");
  const [setValue, setSetValue] = useState("");
  const [note, setNote] = useState("");

  function addPatch(event: FormEvent) {
    event.preventDefault();
    if (!matchVar || matchValue.trim() === "" || !setVar) {
      toast.error(tr("Indiquez la variable de matching, sa valeur, et la colonne à corriger.", "Give the matching variable, its value, and the column to correct."));
      return;
    }
    const item: CellPatch = {
      id: uid("patch"),
      matchVar,
      matchValue: matchValue.trim(),
      setVar,
      setValue: setValue.trim(),
      note: note.trim() || undefined,
    };
    onChange(patchPatches(project, [...patches, item]));
    setMatchValue("");
    setSetValue("");
    setNote("");
    toast.success(tr("Correction ajoutée.", "Correction added."));
  }

  async function importCsv(file: File | undefined) {
    if (!file) return;
    const text = await readTextFile(file);
    const imported = patchesFromCsv(text);
    if (!imported.length) {
      toast.error(tr("Aucune ligne lisible. Colonnes attendues : match_var, match_value, set_var, set_value, note (facultatives : match_var2, match_value2, expand).", "No readable row. Expected columns: match_var, match_value, set_var, set_value, note (optional: match_var2, match_value2, expand)."));
      return;
    }
    onChange(patchPatches(project, [...patches, ...imported]));
    toast.success(tr(`${imported.length} correction(s) importée(s).`, `${imported.length} correction(s) imported.`));
  }

  return (
    <CollapsibleCard
      storageKey="rules-patches"
      icon={PencilLine}
      name={tr("les corrections", "the corrections")}
      title={
        <HeadingWithHelp help={HELP.patches.section}>{tr("Corrections ligne par ligne", "Row-by-row corrections")}</HeadingWithHelp>
      }
    >
      <p className="mt-1 text-xs text-muted-foreground">
        {tr("Équivalent générique des milliers de", "Generic equivalent of the thousands of")}{" "}
        <span className="font-mono">replace</span>{" "}
        {tr(
          "Stata : si une clé (uuid, ID, visite) égale une valeur, alors corriger une autre colonne. Rien n'est appliqué sans votre CSV ou votre saisie.",
          "Stata lines: if a key (uuid, ID, visit) equals a value, then correct another column. Nothing is applied without your CSV or your input.",
        )}
      </p>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={addPatch}>
        <FieldSelect
          id="patch-match-var"
          label={tr("Si cette variable…", "If this variable…")}
          help={HELP.patches.matchVar}
          value={matchVar}
          onChange={setMatchVar}
          options={vars}
        />
        <div>
          <LabelWithHelp htmlFor="patch-match-value" help={HELP.patches.matchValue}>
            {tr("vaut", "equals")}
          </LabelWithHelp>
          <Input
            id="patch-match-value"
            value={matchValue}
            onChange={(e) => setMatchValue(e.target.value)}
            placeholder={tr("uuid ou ID erroné", "wrong uuid or ID")}
          />
        </div>
        <FieldSelect
          id="patch-set-var"
          label={tr("alors corriger", "then correct")}
          help={HELP.patches.setVar}
          value={setVar}
          onChange={setSetVar}
          options={vars}
        />
        <div>
          <LabelWithHelp htmlFor="patch-set-value" help={HELP.patches.setValue}>
            {tr("Nouvelle valeur", "New value")}
          </LabelWithHelp>
          <Input
            id="patch-set-value"
            value={setValue}
            onChange={(e) => setSetValue(e.target.value)}
            placeholder={tr("ID corrigé", "corrected ID")}
          />
        </div>
        <div>
          <LabelWithHelp htmlFor="patch-note" help={HELP.patches.note}>
            {tr("Note (optionnel)", "Note (optional)")}
          </LabelWithHelp>
          <Input id="patch-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="flex items-end gap-2">
          <Button tip={tr("Enregistrer cette correction ; elle s'appliquera à chaque nettoyage", "Save this correction; it will apply at every cleaning")} type="submit" className="flex-1">
            {tr("Ajouter", "Add")}
          </Button>
          <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-input px-3 text-xs">
            <Upload className="size-4" />
            CSV
            <FieldHelp text={HELP.patches.csv} label={tr("Aide import CSV corrections", "Corrections CSV import help")} />
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label={tr("Importer un CSV de corrections", "Import a corrections CSV")}
              onChange={(e) => {
                void importCsv(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </form>
      {patches.length > 0 && (
        <ul className="space-y-2">
          {patches.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-xs"
            >
              <span>
                <span className="font-mono">
                  {item.matchVar}={item.matchValue}
                  {item.matchVar2 ? ` & ${item.matchVar2}=${item.matchValue2 ?? ""}` : ""}
                </span>
                {" → "}
                <span className="font-mono font-semibold">
                  {item.expand != null
                    ? tr(`dupliquer ×${item.expand} (copie n° dans ${item.setVar})`, `duplicate ×${item.expand} (copy no. in ${item.setVar})`)
                    : `${item.setVar}=${item.setValue}`}
                </span>
                {item.note ? <span className="text-muted-foreground"> · {item.note}</span> : null}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={tr(`Supprimer le patch ${item.matchValue}`, `Delete the patch ${item.matchValue}`)}
                tip={tr("Supprimer cette correction", "Delete this correction")} onClick={() => onChange(patchPatches(project, patches.filter((row) => row.id !== item.id)))}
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
