"use client";

import { useMemo, useState } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { ClipboardList, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible";
import { FieldHelp } from "@/components/ui/field-help";
import { FieldSelect } from "@/components/workbench/rules/shared";
import {
  buildFieldIssues,
  fieldIssueTypes,
  fieldReportCsv,
  fieldReportXlsx,
  guessAgentColumn,
  guessDateColumn,
  guessIdColumn,
  summarizeByAgent,
} from "@/lib/engine/field-report";
import { HELP } from "@/lib/help/copy";
import { formatNumber, tr } from "@/lib/i18n";
import { downloadBlob, downloadText } from "@/lib/utils";
import type { Project } from "@/types";

const NONE = "";
const SUMMARY_PREVIEW = 8;

export function FieldReportCard({
  project,
  onExported,
}: {
  project: Project;
  onExported: (format: string, filename: string, rows: number) => void;
}) {
  return (
    <CollapsibleCard
      storageKey="field-report"
      icon={ClipboardList}
      name={tr("le rapport terrain", "the field report")}
      defaultOpen={false}
      className="md:col-span-2"
      data-testid="field-report"
      title={
        <h3 className="flex items-center gap-2 text-base font-semibold">
          {tr("Données à vérifier sur le terrain", "Data to check in the field")}
          <FieldHelp text={HELP.panels.fieldReport} label={tr("Aide : rapport terrain", "Help: field report")} />
        </h3>
      }
      summary={tr("Par identifiant et par enquêteur · Excel, CSV", "By ID and by enumerator · Excel, CSV")}
    >
      <FieldReportBody project={project} onExported={onExported} />
    </CollapsibleCard>
  );
}

function FieldReportBody({ project, onExported }: { project: Project; onExported: (format: string, filename: string, rows: number) => void }) {
  const names = project.raw.names;
  const [agentVar, setAgentVar] = useState(() => guessAgentColumn(names) ?? NONE);
  const [idVar, setIdVar] = useState(() => guessIdColumn(project) ?? NONE);
  const [dateVar, setDateVar] = useState(() => guessDateColumn(names) ?? NONE);
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());

  const types = useMemo(() => fieldIssueTypes(project), [project]);
  const issues = useMemo(() => {
    const ruleIds = new Set(types.map((item) => item.rule.id).filter((id) => !excluded.has(id)));
    return buildFieldIssues(project, {
      agentVar: agentVar || undefined,
      idVar: idVar || undefined,
      dateVar: dateVar || undefined,
      ruleIds,
    });
  }, [project, types, excluded, agentVar, idVar, dateVar]);
  const summary = useMemo(() => summarizeByAgent(issues), [issues]);
  const forms = summary.reduce((sum, item) => sum + item.forms, 0);

  const columns = [{ value: NONE, label: tr("— aucune —", "— none —") }, ...names.map((name) => ({ value: name, label: name }))];
  const base = `${project.dataset.name}_a_verifier_terrain`;

  function toggle(id: string) {
    setExcluded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function download(format: "xlsx" | "csv") {
    const filename = `${base}.${format}`;
    if (format === "xlsx") downloadBlob(filename, fieldReportXlsx(issues, project.name));
    else downloadText(filename, fieldReportCsv(issues), "text/csv");
    onExported(format, filename, issues.length);
    toast.success(
      tr(`${filename} : ${formatNumber(issues.length)} problème(s), ${formatNumber(summary.length)} enquêteur(s).`, `${filename}: ${formatNumber(issues.length)} issue(s), ${formatNumber(summary.length)} enumerator(s).`),
    );
  }

  return (
    <div className="space-y-4">
      <DismissibleHint id="field-report" variant="inline">
        {tr(
          "Une ligne par problème : identifiant de la fiche, enquêteur, date, valeur saisie et quoi vérifier. Dans Excel, une feuille par enquêteur pour lui renvoyer ses fiches à corriger dans la base. Les contrôles déjà réglés sur « Exclure » ou « Mettre en manquant » y figurent aussi : la valeur reste à corriger sur le terrain.",
          "One row per issue: form ID, enumerator, date, value entered and what to check. In Excel, one sheet per enumerator so you can send back the forms to fix in the database. Checks already set to “Exclude” or “Set to missing” are included too: the value still needs fixing in the field.",
        )}
      </DismissibleHint>
      <div className="grid gap-3 sm:grid-cols-3">
        <FieldSelect id="field-agent" label={tr("Colonne enquêteur", "Enumerator column")} value={agentVar} onChange={setAgentVar} options={columns} />
        <FieldSelect id="field-id" label={tr("Colonne identifiant", "ID column")} value={idVar} onChange={setIdVar} options={columns} />
        <FieldSelect id="field-date" label={tr("Colonne date", "Date column")} value={dateVar} onChange={setDateVar} options={columns} />
      </div>
      {!agentVar && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          {tr(
            "Aucune colonne enquêteur choisie : tout sera dans une seule feuille. Kobo fournit « submitted_by » ; sinon, ajoutez une question « enquêteur » au formulaire.",
            "No enumerator column chosen: everything goes in one sheet. Kobo provides “submitted_by”; otherwise add an “enumerator” question to the form.",
          )}
        </p>
      )}

      {types.length > 0 && (
        <fieldset className="space-y-1">
          <legend className="text-sm font-semibold">{tr("Problèmes à envoyer au terrain", "Issues to send to the field")}</legend>
          <div className="grid gap-x-4 sm:grid-cols-2">
            {types.map(({ rule, count }) => (
              <label key={rule.id} className="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 shrink-0 accent-cyan-600" checked={!excluded.has(rule.id)} onChange={() => toggle(rule.id)} />
                <span className="min-w-0 truncate" title={rule.name}>
                  {rule.name}
                </span>
                <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">{formatNumber(count)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {issues.length === 0 ? (
        <p className="text-sm text-emerald-700 dark:text-emerald-400">{tr("Aucune donnée à renvoyer au terrain.", "No data to send back to the field.")}</p>
      ) : (
        <table className="w-full text-sm" data-testid="field-report-summary">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="py-1.5 font-medium">{tr("Enquêteur", "Enumerator")}</th>
              <th className="py-1.5 text-right font-medium">{tr("Fiches à revoir", "Forms to review")}</th>
              <th className="py-1.5 text-right font-medium">{tr("Problèmes", "Issues")}</th>
            </tr>
          </thead>
          <tbody>
            {summary.slice(0, SUMMARY_PREVIEW).map((item) => (
              <tr key={item.agent} className="border-b border-border/60">
                <td className="py-1.5">{item.agent || tr("(sans enquêteur)", "(no enumerator)")}</td>
                <td className="py-1.5 text-right tabular-nums">{formatNumber(item.forms)}</td>
                <td className="py-1.5 text-right tabular-nums">{formatNumber(item.issues)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td className="py-1.5">
                {tr("Total", "Total")}
                {summary.length > SUMMARY_PREVIEW &&
                  tr(` (${summary.length} enquêteurs, tous dans le fichier)`, ` (${summary.length} enumerators, all in the file)`)}
              </td>
              <td className="py-1.5 text-right tabular-nums">{formatNumber(forms)}</td>
              <td className="py-1.5 text-right tabular-nums">{formatNumber(issues.length)}</td>
            </tr>
          </tfoot>
        </table>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          variant="accent"
          disabled={!issues.length}
          onClick={() => download("xlsx")}
          tip={tr("Excel : une feuille de synthèse et une feuille par enquêteur", "Excel: a summary sheet and one sheet per enumerator")}
        >
          <Download className="size-4" />
          {tr("Excel par enquêteur", "Excel by enumerator")}
        </Button>
        <Button variant="outline" disabled={!issues.length} onClick={() => download("csv")} tip={tr("CSV : tous les problèmes dans un seul tableau", "CSV: every issue in one table")}>
          <Download className="size-4" />
          CSV
        </Button>
      </div>
    </div>
  );
}
