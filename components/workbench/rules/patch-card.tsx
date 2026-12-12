"use client";

import { FormEvent, useState } from "react";
import { Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldHelp, HeadingWithHelp, LabelWithHelp } from "@/components/ui/field-help";
import { Input } from "@/components/ui/input";
import { HELP } from "@/lib/help/copy";
import { parseCsv } from "@/lib/engine/parse";
import { patchPatches } from "@/lib/store/app-store";
import { uid } from "@/lib/utils";
import type { CellPatch, DataRow, Project } from "@/types";
import { FieldSelect } from "@/components/workbench/rules/shared";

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
    if (!matchVar || !matchValue || !setVar) continue;
    patches.push({
      id: uid("patch"),
      matchVar,
      matchValue,
      setVar,
      setValue,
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
      toast.error("Indiquez la variable de matching, sa valeur, et la colonne à corriger.");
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
    toast.success("Correction ajoutée.");
  }

  async function importCsv(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    const imported = patchesFromCsv(text);
    if (!imported.length) {
      toast.error("Aucune ligne lisible. Colonnes attendues : match_var, match_value, set_var, set_value, note.");
      return;
    }
    onChange(patchPatches(project, [...patches, ...imported]));
    toast.success(`${imported.length} correction(s) importée(s).`);
  }

  return (
    <Card className="space-y-4 p-5">
      <div>
        <HeadingWithHelp help={HELP.patches.section}>Corrections ID / recodages ciblés</HeadingWithHelp>
        <p className="mt-1 text-xs text-muted-foreground">
          Équivalent générique des milliers de <span className="font-mono">replace</span> Stata : si
          une clé (uuid, ID, visite) égale une valeur, alors corriger une autre colonne. Rien n&apos;est
          appliqué sans votre CSV ou votre saisie.
        </p>
      </div>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={addPatch}>
        <FieldSelect
          id="patch-match-var"
          label="Si cette variable…"
          help={HELP.patches.matchVar}
          value={matchVar}
          onChange={setMatchVar}
          options={vars}
        />
        <div>
          <LabelWithHelp htmlFor="patch-match-value" help={HELP.patches.matchValue}>
            vaut
          </LabelWithHelp>
          <Input
            id="patch-match-value"
            value={matchValue}
            onChange={(e) => setMatchValue(e.target.value)}
            placeholder="uuid ou ID erroné"
          />
        </div>
        <FieldSelect
          id="patch-set-var"
          label="alors corriger"
          help={HELP.patches.setVar}
          value={setVar}
          onChange={setSetVar}
          options={vars}
        />
        <div>
          <LabelWithHelp htmlFor="patch-set-value" help={HELP.patches.setValue}>
            Nouvelle valeur
          </LabelWithHelp>
          <Input
            id="patch-set-value"
            value={setValue}
            onChange={(e) => setSetValue(e.target.value)}
            placeholder="ID corrigé"
          />
        </div>
        <div>
          <LabelWithHelp htmlFor="patch-note" help={HELP.patches.note}>
            Note (optionnel)
          </LabelWithHelp>
          <Input id="patch-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="flex items-end gap-2">
          <Button type="submit" className="flex-1">
            Ajouter
          </Button>
          <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-input px-3 text-xs">
            <Upload className="size-4" />
            CSV
            <FieldHelp text={HELP.patches.csv} label="Aide import CSV corrections" />
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label="Importer un CSV de corrections"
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
                </span>
                {" → "}
                <span className="font-mono font-bold">
                  {item.setVar}={item.setValue}
                </span>
                {item.note ? <span className="text-muted-foreground"> · {item.note}</span> : null}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Supprimer le patch ${item.matchValue}`}
                onClick={() => onChange(patchPatches(project, patches.filter((row) => row.id !== item.id)))}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
