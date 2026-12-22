"use client";

import { useId, useMemo, useState } from "react";
import { ClipboardPaste, FileUp, ListPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/input";
import { appendChoices, choicesFromColumn, parseChoiceText, sheetColumns, type ParsedChoices } from "@/lib/collect/choice-import";
import type { Choice } from "@/lib/collect/form";
import { tr } from "@/lib/i18n";
import { readTextFile } from "@/lib/text-encoding";
import { cn } from "@/lib/utils";

/** Lignes lues dans un tableau : assez pour les réponses rares d'une enquête précédente. */
const SHEET_MAX_ROWS = 200_000;
const PREVIEW = 12;

type Source = "paste" | "file";
interface LoadedFile {
  name: string;
  /** Fichier texte ou Markdown : lu comme une liste. */
  text?: string;
  sheets?: { name: string; rows: unknown[][] }[];
}

/**
 * Réponses d'une question à choix reprises d'une liste existante (texte collé, .txt, .md,
 * colonne d'un CSV ou d'un Excel d'une enquête précédente), avec aperçu avant l'import.
 */
export function ChoiceImportPanel({ current, onApply, onClose }: { current: Choice[]; onApply: (choices: Choice[]) => void; onClose: () => void }) {
  const id = useId();
  const hasChoices = current.some((choice) => choice.label.trim());
  const [source, setSource] = useState<Source>("paste");
  const [text, setText] = useState("");
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [hasHeader, setHasHeader] = useState(true);
  const [labelColumn, setLabelColumn] = useState(0);
  const [codeColumn, setCodeColumn] = useState(-1);
  const [mode, setMode] = useState<"replace" | "append">(hasChoices ? "append" : "replace");

  const rows = useMemo(() => {
    const sheet = file?.sheets?.[sheetIndex];
    if (!sheet) return null;
    const width = Math.max(0, ...sheet.rows.slice(0, 200).map((row) => row.length));
    // Sans en-tête : une ligne de titres neutre devant, pour garder la première valeur.
    return hasHeader ? sheet.rows : [Array.from({ length: width }, (_, index) => `${tr("Colonne", "Column")} ${index + 1}`), ...sheet.rows];
  }, [file, sheetIndex, hasHeader]);
  const columns = useMemo(() => (rows ? sheetColumns(rows) : []), [rows]);

  const parsed: ParsedChoices | null = useMemo(() => {
    if (source === "paste") return text.trim() ? parseChoiceText(text) : null;
    if (file?.text !== undefined) return parseChoiceText(file.text);
    if (!rows || !columns.length) return null;
    // Une seule colonne : chaque cellule se lit comme une ligne de liste (« 1=Oui » garde son code).
    if (columns.length === 1)
      return parseChoiceText(
        rows
          .slice(1)
          .map((row) => String(row[columns[0].index] ?? ""))
          .join("\n"),
      );
    return choicesFromColumn(rows, labelColumn, codeColumn >= 0 ? codeColumn : undefined);
  }, [source, text, file, rows, columns, labelColumn, codeColumn]);

  const result = useMemo(() => {
    if (!parsed) return null;
    return mode === "append" ? appendChoices(current, parsed.choices) : parsed;
  }, [parsed, mode, current]);
  const added = parsed?.choices.length ?? 0;

  async function load(picked: File | undefined) {
    if (!picked) return;
    setBusy(true);
    try {
      const name = picked.name.toLowerCase();
      if (/\.(txt|md|markdown|text)$/.test(name) || picked.type.startsWith("text/plain") || picked.type === "text/markdown") {
        setFile({ name: picked.name, text: await readTextFile(picked) });
      } else {
        const { readSheets } = await import("@/lib/collect/import-questions");
        const sheets = (await readSheets(picked, SHEET_MAX_ROWS)).filter((sheet) => sheet.rows.length);
        if (!sheets.length) throw new Error(tr("Fichier vide.", "Empty file."));
        const first = sheetColumns(sheets[0].rows);
        setFile({ name: picked.name, sheets });
        setSheetIndex(0);
        setHasHeader(first.length > 1);
        // Colonne proposée : celle dont le titre ressemble à un libellé, sinon la plus variée sous 500 valeurs.
        const guess =
          first.find((column) => /libell|label|r[ée]ponse|modalit|choix|cat[ée]gor/i.test(column.name)) ??
          [...first].filter((column) => column.distinct <= 500).sort((a, b) => b.distinct - a.distinct)[0] ??
          first[0];
        setLabelColumn(guess?.index ?? 0);
        setCodeColumn(first.find((column) => column !== guess && /^(code|valeur|value|name)$/i.test(column.name))?.index ?? -1);
      }
    } catch (error) {
      setFile(null);
      toast.error(error instanceof Error ? error.message : tr("Fichier illisible.", "Unreadable file."));
    } finally {
      setBusy(false);
    }
  }

  function apply() {
    if (!result?.choices.length) return;
    onApply(result.choices);
    toast.success(tr(`${added} réponse(s) importée(s).`, `${added} choice(s) imported.`));
    onClose();
  }

  const select = "h-10 w-full rounded-lg border border-input bg-card px-3 text-sm";
  return (
    <div className="space-y-3 rounded-lg border border-cyan-600/40 bg-cyan-500/5 p-3" data-testid="choice-import">
      <div role="radiogroup" aria-label={tr("Source des réponses", "Source of the choices")} className="flex flex-wrap gap-2">
        {(
          [
            ["paste", ClipboardPaste, tr("Coller une liste", "Paste a list")],
            ["file", FileUp, tr("Depuis un fichier", "From a file")],
          ] as const
        ).map(([value, Icon, label]) => (
          <label
            key={value}
            className={cn(
              "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm",
              source === value ? "border-cyan-600 bg-cyan-500/15 font-semibold" : "border-input bg-card",
            )}
          >
            <input type="radio" className="sr-only" name={`${id}-source`} checked={source === value} onChange={() => setSource(value)} />
            <Icon className="size-4" aria-hidden />
            {label}
          </label>
        ))}
      </div>

      {source === "paste" ? (
        <div>
          <Label htmlFor={`${id}-text`}>{tr("Réponses à importer", "Choices to import")}</Label>
          <Textarea
            id={`${id}-text`}
            rows={6}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={tr("Une réponse par ligne, ou « Oui;Non;Ne sait pas », ou « 1=Oui »…", "One choice per line, or “Yes;No;Don't know”, or “1=Yes”…")}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            {tr(
              "Listes Markdown (- , 1.), tableaux, « code=texte », « code;texte » et « code : texte » sont reconnus.",
              "Markdown lists (- , 1.), tables, “code=text”, “code;text” and “code: text” are recognised.",
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <Label htmlFor={`${id}-file`}>{tr("Fichier TXT, Markdown, CSV ou Excel", "TXT, Markdown, CSV or Excel file")}</Label>
            <input
              id={`${id}-file`}
              type="file"
              accept=".txt,.md,.markdown,.csv,.tsv,.xlsx,.xls,.ods,text/plain,text/markdown,text/csv"
              disabled={busy}
              className="block w-full rounded-lg border border-input bg-background text-sm file:mr-3 file:min-h-10 file:border-0 file:bg-cyan-600 file:px-4 file:font-medium file:text-white"
              onChange={(event) => void load(event.target.files?.[0])}
            />
          </div>
          {file?.sheets && (
            <div className="grid gap-3 sm:grid-cols-2">
              {file.sheets.length > 1 && (
                <div className="sm:col-span-2">
                  <Label htmlFor={`${id}-sheet`}>{tr("Feuille", "Sheet")}</Label>
                  <select id={`${id}-sheet`} className={select} value={sheetIndex} onChange={(event) => setSheetIndex(Number(event.target.value))}>
                    {file.sheets.map((sheet, index) => (
                      <option key={sheet.name} value={index}>
                        {sheet.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" className="size-4 accent-cyan-600" checked={hasHeader} onChange={(event) => setHasHeader(event.target.checked)} />
                {tr("La première ligne contient les titres des colonnes", "The first row holds the column titles")}
              </label>
              {columns.length > 1 && (
                <>
                  <div>
                    <Label htmlFor={`${id}-label-col`}>{tr("Colonne des réponses", "Choices column")}</Label>
                    <select id={`${id}-label-col`} className={select} value={labelColumn} onChange={(event) => setLabelColumn(Number(event.target.value))}>
                      {columns.map((column) => (
                        <option key={column.index} value={column.index}>
                          {tr(`${column.name} (${column.distinct} valeurs)`, `${column.name} (${column.distinct} values)`)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label htmlFor={`${id}-code-col`}>{tr("Colonne des codes (facultatif)", "Codes column (optional)")}</Label>
                    <select id={`${id}-code-col`} className={select} value={codeColumn} onChange={(event) => setCodeColumn(Number(event.target.value))}>
                      <option value={-1}>{tr("Aucune : numéroter 1, 2, 3…", "None: number 1, 2, 3…")}</option>
                      {columns
                        .filter((column) => column.index !== labelColumn)
                        .map((column) => (
                          <option key={column.index} value={column.index}>
                            {column.name}
                          </option>
                        ))}
                    </select>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {parsed && (
        <div className="space-y-2" aria-live="polite">
          <p className="text-sm font-semibold" data-testid="choice-import-count">
            {added ? tr(`${added} réponse(s) trouvée(s)`, `${added} choice(s) found`) : tr("Aucune réponse reconnue", "No choice recognised")}
            {parsed.skipped > 0 && (
              <span className="font-normal text-muted-foreground">
                {tr(` · ${parsed.skipped} ligne(s) ignorée(s) (doublons ou vides)`, ` · ${parsed.skipped} line(s) skipped (duplicates or empty)`)}
              </span>
            )}
          </p>
          {added > 0 && (
            <ol
              className="max-h-48 space-y-0.5 overflow-y-auto rounded-md border border-border bg-card p-2 text-sm"
              aria-label={tr("Aperçu des réponses", "Choices preview")}
            >
              {parsed.choices.slice(0, PREVIEW).map((choice) => (
                <li key={choice.value} className="flex gap-2">
                  <span className="w-14 shrink-0 font-mono text-muted-foreground">{choice.value}</span>
                  <span className="min-w-0 break-words">{choice.label}</span>
                </li>
              ))}
              {added > PREVIEW && <li className="text-muted-foreground">{tr(`… et ${added - PREVIEW} autre(s)`, `… and ${added - PREVIEW} more`)}</li>}
            </ol>
          )}
        </div>
      )}

      {hasChoices && (
        <div role="radiogroup" aria-label={tr("Réponses déjà saisies", "Choices already entered")} className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" className="size-4 accent-cyan-600" name={`${id}-mode`} checked={mode === "append"} onChange={() => setMode("append")} />
            {tr("Ajouter à la suite", "Add after the current ones")}
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" className="size-4 accent-cyan-600" name={`${id}-mode`} checked={mode === "replace"} onChange={() => setMode("replace")} />
            {tr("Remplacer les réponses actuelles", "Replace the current choices")}
          </label>
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          {tr("Annuler", "Cancel")}
        </Button>
        <Button type="button" disabled={!added || busy} onClick={apply}>
          <ListPlus className="size-4" />
          {added ? tr(`Importer ${added} réponse(s)`, `Import ${added} choice(s)`) : tr("Importer", "Import")}
        </Button>
      </div>
    </div>
  );
}
