"use client";

import { useId, useMemo, useState } from "react";
import { Download, Flag, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { CollapsibleCard } from "@/components/ui/collapsible";
import type { Question } from "@/lib/collect/form";
import { issuesCsv, qualityReport, type QualityIssue } from "@/lib/collect/quality";
import type { Submission, SurveyVersion } from "@/lib/collect/types";
import { formatNumber, tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const ISSUES_PAGE = 50;
const QUESTIONS_SHOWN = 8;
/** Au-delà, une question est signalée comme souvent vide. */
const EMPTY_ALERT = 0.05;

function percent(rate: number) {
  return `${(rate * 100).toLocaleString(undefined, { maximumFractionDigits: rate < 0.1 ? 1 : 0 })} %`;
}

function duration(seconds: number | null) {
  if (seconds === null) return "—";
  return seconds >= 60 ? tr(`${Math.round(seconds / 60)} min`, `${Math.round(seconds / 60)} min`) : `${Math.round(seconds)} s`;
}

function Tile({ label, value, hint, alert }: { label: string; value: string; hint: string; alert?: boolean }) {
  return (
    <div className={cn("rounded-xl border p-3", alert ? "border-amber-500/50 bg-amber-500/5" : "border-border")}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-mono text-xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

/**
 * Contrôle qualité automatique de toutes les fiches reçues : cases vides par
 * question, valeurs hors bornes et aberrantes, fiches trop rapides, par enquêteur.
 * Recalculé à chaque fiche reçue ; rien à relire ligne par ligne.
 */
export function QualityCard({
  versions,
  questions,
  submissions,
  names,
  onFlag,
}: {
  versions: SurveyVersion[];
  questions: Question[];
  /** Fiches avec les corrections validées appliquées. */
  submissions: Submission[];
  names: Record<string, string>;
  /** Demander une correction (mode cloud) ; absent : pas de bouton. */
  onFlag?: (submissionId: string) => void;
}) {
  const ids = useId();
  const report = useMemo(() => qualityReport(versions, questions, submissions), [versions, questions, submissions]);
  const [allQuestions, setAllQuestions] = useState(false);
  const [issueQuestion, setIssueQuestion] = useState("");
  const [shownIssues, setShownIssues] = useState(ISSUES_PAGE);
  const labels = useMemo(() => new Map(questions.map((question) => [question.name, question.label])), [questions]);

  if (!report.total) return null;

  const emptiest = report.questions.filter((question) => question.asked > 0).toSorted((a, b) => b.emptyRate - a.emptyRate || Number(b.required) - Number(a.required));
  const alerted = emptiest.filter((question) => question.emptyRate > EMPTY_ALERT);
  const questionsShown = allQuestions ? emptiest : emptiest.slice(0, QUESTIONS_SHOWN);
  const issues = issueQuestion ? report.issues.filter((issue) => issue.question === issueQuestion) : report.issues;
  const withIssues = report.questions.filter((question) => question.outOfRange + question.outliers > 0);
  const completeRate = report.complete / report.total;

  function download() {
    const url = URL.createObjectURL(new Blob(["﻿", issuesCsv(report, names)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "anomalies-collecte.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function issueText(issue: QualityIssue) {
    return issue.kind === "range"
      ? tr(`hors bornes (attendu ${issue.limit})`, `out of bounds (expected ${issue.limit})`)
      : tr(`valeur aberrante (habituel ${issue.limit})`, `outlier (usual ${issue.limit})`);
  }

  return (
    <CollapsibleCard
      storageKey="collect-quality"
      name={tr("le contrôle qualité", "the quality check")}
      data-testid="quality-card"
      title={
        <span className="flex items-center gap-2">
          <ShieldAlert className="size-4 text-amber-600 dark:text-amber-400" aria-hidden />
          {tr("Contrôle qualité automatique", "Automatic quality check")}
        </span>
      }
      summary={
        <span className="text-xs text-muted-foreground">
          {tr(`${formatNumber(report.issueCount)} valeur(s) à vérifier · ${alerted.length} question(s) souvent vide(s)`, `${formatNumber(report.issueCount)} value(s) to check · ${alerted.length} often-empty question(s)`)}
        </span>
      }
      bodyClassName="space-y-5"
    >
      <p className="text-sm text-muted-foreground">
        {tr(
          `Calculé sur les ${formatNumber(report.total)} fiches, à chaque arrivée : inutile de les relire une par une. Une question cachée par une condition ne compte pas comme vide.`,
          `Computed on all ${formatNumber(report.total)} records, on every arrival: no need to read them one by one. A question hidden by a condition doesn't count as empty.`,
        )}
      </p>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label={tr("Fiches complètes", "Complete records")} value={percent(completeRate)} hint={tr(`${formatNumber(report.complete)} sans case vide`, `${formatNumber(report.complete)} with no empty answer`)} alert={completeRate < 0.9} />
        <Tile label={tr("Questions souvent vides", "Often-empty questions")} value={String(alerted.length)} hint={tr(`plus de ${percent(EMPTY_ALERT)} de cases vides`, `over ${percent(EMPTY_ALERT)} empty`)} alert={alerted.length > 0} />
        <Tile label={tr("Valeurs à vérifier", "Values to check")} value={formatNumber(report.issueCount)} hint={tr("hors bornes ou aberrantes", "out of bounds or outliers")} alert={report.issueCount > 0} />
        <Tile
          label={tr("Fiches trop rapides", "Too-fast records")}
          value={formatNumber(report.fastSubmissions.length)}
          hint={report.medianSeconds === null ? tr("à partir de 10 fiches", "from 10 records") : tr(`durée médiane ${duration(report.medianSeconds)}, seuil ${duration(report.fastThresholdSeconds)}`, `median ${duration(report.medianSeconds)}, threshold ${duration(report.fastThresholdSeconds)}`)}
          alert={report.fastSubmissions.length > 0}
        />
      </div>

      <section aria-labelledby={`${ids}-empty`}>
        <h3 id={`${ids}-empty`} className="mb-2 text-sm font-semibold">
          {tr("Cases vides, par question", "Empty answers, per question")}
        </h3>
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="px-3 py-2">{tr("Question", "Question")}</th>
                <th className="px-3 py-2 text-right">{tr("Posée", "Asked")}</th>
                <th className="px-3 py-2 text-right">{tr("Vides", "Empty")}</th>
                <th className="w-40 px-3 py-2">{tr("Part vide", "Empty share")}</th>
              </tr>
            </thead>
            <tbody>
              {questionsShown.map((question) => (
                <tr key={question.name} className="border-b border-border/60 last:border-0">
                  <td className="px-3 py-1.5">
                    <span className="font-medium">{question.label}</span> <code className="text-muted-foreground">{question.name}</code>
                    {question.required && (
                      <Badge tone="indigo" className="ml-1">
                        {tr("obligatoire", "required")}
                      </Badge>
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono tabular-nums">{formatNumber(question.asked)}</td>
                  <td className="px-3 py-1.5 text-right font-mono tabular-nums">{formatNumber(question.empty)}</td>
                  <td className="px-3 py-1.5">
                    <span className="flex items-center gap-2">
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <span
                          className={cn("block h-full rounded-full", question.emptyRate > EMPTY_ALERT ? "bg-amber-500" : "bg-emerald-500")}
                          style={{ width: `${Math.min(100, Math.max(question.empty ? 2 : 0, question.emptyRate * 100))}%` }}
                        />
                      </span>
                      <span className={cn("w-12 text-right font-mono tabular-nums", question.emptyRate > EMPTY_ALERT && "font-semibold text-amber-700 dark:text-amber-400")}>{percent(question.emptyRate)}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {emptiest.length > QUESTIONS_SHOWN && (
          <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={() => setAllQuestions(!allQuestions)}>
            {allQuestions ? tr("Moins de questions", "Fewer questions") : tr(`Voir les ${emptiest.length} questions`, `Show all ${emptiest.length} questions`)}
          </Button>
        )}
      </section>

      <section aria-labelledby={`${ids}-issues`}>
        <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
          <h3 id={`${ids}-issues`} className="text-sm font-semibold">
            {tr("Valeurs à vérifier", "Values to check")}
          </h3>
          {report.issueCount > 0 && (
            <div className="flex flex-wrap items-end gap-2">
              {withIssues.length > 1 && (
                <label className="text-xs">
                  <span className="sr-only">{tr("Filtrer par question", "Filter by question")}</span>
                  <select
                    className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
                    value={issueQuestion}
                    onChange={(event) => {
                      setIssueQuestion(event.target.value);
                      setShownIssues(ISSUES_PAGE);
                    }}
                  >
                    <option value="">{tr("Toutes les questions", "All questions")}</option>
                    {withIssues.map((question) => (
                      <option key={question.name} value={question.name}>
                        {question.label} ({question.outOfRange + question.outliers})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <Button type="button" variant="outline" size="sm" onClick={download} tip={tr("Toutes les valeurs à vérifier dans un fichier CSV (Excel), pour les répartir entre superviseurs", "All values to check in a CSV file (Excel), to share among supervisors")}>
                <Download className="size-4" />
                {tr("Exporter la liste", "Export the list")}
              </Button>
            </div>
          )}
        </div>
        {report.issueCount === 0 ? (
          <p className="text-sm text-emerald-700 dark:text-emerald-400">{tr("Aucune valeur hors bornes ni aberrante.", "No out-of-bounds or outlier value.")}</p>
        ) : (
          <>
            <ul className="divide-y divide-border rounded-xl border border-border text-sm" aria-label={tr("Valeurs à vérifier", "Values to check")}>
              {issues.slice(0, shownIssues).map((issue) => (
                <li key={`${issue.submissionId}-${issue.question}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="min-w-0">
                    <span className="font-medium">{labels.get(issue.question) ?? issue.question}</span>{" "}
                    <span className={cn("font-mono font-semibold", issue.kind === "range" ? "text-rose-700 dark:text-rose-400" : "text-amber-700 dark:text-amber-400")}>{issue.value}</span>
                    <span className="block text-xs text-muted-foreground">
                      {issueText(issue)} · {names[issue.enumeratorId] ?? issue.enumeratorId} · {tr("fiche", "record")} <code>{issue.submissionId.slice(0, 8)}</code>
                    </span>
                  </span>
                  {onFlag && (
                    <Button type="button" variant="outline" size="sm" onClick={() => onFlag(issue.submissionId)}>
                      <Flag className="size-3.5" />
                      {tr("Demander une correction", "Request a correction")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {issues.length > shownIssues && (
              <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={() => setShownIssues(shownIssues + ISSUES_PAGE)}>
                {tr(`Voir ${Math.min(ISSUES_PAGE, issues.length - shownIssues)} de plus (${formatNumber(issues.length - shownIssues)} restantes)`, `Show ${Math.min(ISSUES_PAGE, issues.length - shownIssues)} more (${formatNumber(issues.length - shownIssues)} left)`)}
              </Button>
            )}
            {report.issueCount > report.issues.length && (
              <p className="mt-1 text-xs text-muted-foreground">
                {tr(`Les ${formatNumber(report.issues.length)} premières sont listées ici et dans l'export.`, `The first ${formatNumber(report.issues.length)} are listed here and in the export.`)}
              </p>
            )}
          </>
        )}
      </section>

      {report.enumerators.length > 1 && (
        <section aria-labelledby={`${ids}-enum`}>
          <h3 id={`${ids}-enum`} className="mb-2 text-sm font-semibold">
            {tr("Par enquêteur (à revoir en premier en haut)", "Per enumerator (to review first at the top)")}
          </h3>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">{tr("Enquêteur", "Enumerator")}</th>
                  <th className="px-3 py-2 text-right">{tr("Fiches", "Records")}</th>
                  <th className="px-3 py-2 text-right">{tr("Cases vides", "Empty answers")}</th>
                  <th className="px-3 py-2 text-right">{tr("Valeurs à vérifier", "Values to check")}</th>
                  <th className="px-3 py-2 text-right">{tr("Trop rapides", "Too fast")}</th>
                </tr>
              </thead>
              <tbody>
                {report.enumerators.map((row) => (
                  <tr key={row.id} className="border-b border-border/60 last:border-0">
                    <td className="px-3 py-1.5 font-semibold">{names[row.id] ?? row.id}</td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">{formatNumber(row.submissions)}</td>
                    <td className={cn("px-3 py-1.5 text-right font-mono tabular-nums", row.emptyRate > EMPTY_ALERT && "font-semibold text-amber-700 dark:text-amber-400")}>{percent(row.emptyRate)}</td>
                    <td className={cn("px-3 py-1.5 text-right font-mono tabular-nums", row.issues > 0 && "font-semibold text-amber-700 dark:text-amber-400")}>{formatNumber(row.issues)}</td>
                    <td className={cn("px-3 py-1.5 text-right font-mono tabular-nums", row.fast > 0 && "font-semibold text-amber-700 dark:text-amber-400")}>{formatNumber(row.fast)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </CollapsibleCard>
  );
}
