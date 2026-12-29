"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ChevronDown, DatabaseZap, Flag, Gauge, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { Badge, Card } from "@/components/ui/card";
import { apiErrorMessage } from "@/components/collect/admin-api";
import { useAdminApi } from "@/components/collect/collect-api";
import { FlagSubmissionModal, QueriesCard, queryStatusBadge, useActiveEnumerators } from "@/components/collect/queries-card";
import { LiveBadge } from "@/components/collect/surveys-card";
import { EmptyState } from "@/components/ui/empty-state";
import { activeQuery, correctedFields, effectiveAnswers, queriesBySubmission, withCorrections } from "@/lib/collect/queries";
import { answerText, isMediaType } from "@/lib/collect/form";
import { expectedCount, IMPORT_PAGE, recordsPath, type RecordFilter, type RecordsPage, type SurveySummary } from "@/lib/collect/large";
import { serverIssueLabel } from "@/lib/collect/server-issues";
import { formCodebook, mergedQuestions, submissionsTable } from "@/lib/collect/to-project";
import type { Submission, SubmissionQuery, Survey } from "@/lib/collect/types";
import { formatNumber, tr } from "@/lib/i18n";
import { useAppStore } from "@/lib/store/app-store";
import { cn, formatDateTime } from "@/lib/utils";

/** Au-delà, l'import dans le navigateur est refusé : filtrer par enquêteur ou par statut. */
export const IMPORT_MAX = 200_000;

export interface LargeData {
  summary: SurveySummary;
  survey: Survey;
  queries?: SubmissionQuery[];
  enumerators: Record<string, string>;
  pseudonyms?: Record<string, string>;
  supervisorOf?: Record<string, string>;
}

const selectClass = "h-10 w-full min-w-0 rounded-lg border border-input bg-card px-2 text-sm pointer-coarse:h-11";

/**
 * « Données reçues » d'une très grosse enquête (ADR 0031) : chiffres tirés de la synthèse
 * de la base, fiches lues par pages de 50, filtres appliqués par la base. Rien n'est
 * téléchargé en entier : l'écran reste rapide à 20 millions de fiches.
 */
export function LargeSubmissions({ surveyId, data, onReload }: { surveyId: string; data: LargeData; onReload: () => Promise<void> }) {
  const adminApi = useAdminApi();
  const router = useRouter();
  const createProject = useAppStore((state) => state.createProject);
  const ids = useId();
  const [filter, setFilter] = useState<RecordFilter>({});
  const [rows, setRows] = useState<Submission[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [next, setNext] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [importing, setImporting] = useState<{ done: number; total: number } | null>(null);
  const [flagging, setFlagging] = useState<Submission | null>(null);
  const cancelImport = useRef(false);

  const { summary, survey } = data;
  const questions = useMemo(() => mergedQuestions(survey.versions), [survey]);
  const queriesOn = data.queries !== undefined;
  const enumerators = useActiveEnumerators(queriesOn);
  const queryMap = useMemo(() => queriesBySubmission(data.queries ?? []), [data.queries]);
  const allNames = useMemo(() => ({ ...data.enumerators, ...names }), [data.enumerators, names]);
  // Zone ou échantillon (ADR 0032) : le total exact n'est pas dans la synthèse ; l'import
  // s'arrête alors de lui-même à IMPORT_MAX.
  const approximate = Boolean(filter.zone || filter.sample);
  const expected = approximate ? 0 : expectedCount(summary, filter);
  const [zoneInput, setZoneInput] = useState("");

  const loadFirst = useCallback(async () => {
    setLoading(true);
    try {
      const page = await adminApi<RecordsPage & { enumerators: Record<string, string> }>(recordsPath(surveyId, filter));
      setRows(page.submissions);
      setNext(page.next);
      setNames((current) => ({ ...current, ...page.enumerators }));
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [adminApi, surveyId, filter]);

  // Première page, et de nouveau à chaque changement de filtre ou de synthèse (nouvelles fiches).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadFirst();
  }, [loadFirst, summary.total, summary.review]);

  async function loadMore() {
    if (next === undefined) return;
    setLoading(true);
    try {
      const page = await adminApi<RecordsPage & { enumerators: Record<string, string> }>(recordsPath(surveyId, filter, next));
      setRows((current) => [...current, ...page.submissions]);
      setNext(page.next);
      setNames((current) => ({ ...current, ...page.enumerators }));
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  async function refresh() {
    setRefreshing(true);
    try {
      await onReload();
    } finally {
      setRefreshing(false);
    }
  }

  async function importIntoProject() {
    if (!approximate && expected > IMPORT_MAX) {
      toast.error(
        tr(
          `${formatNumber(expected)} fiches : trop pour le navigateur (${formatNumber(IMPORT_MAX)} au plus). Choisissez un enquêteur ou un statut.`,
          `${formatNumber(expected)} records: too many for the browser (${formatNumber(IMPORT_MAX)} at most). Pick an enumerator or a status.`,
        ),
      );
      return;
    }
    cancelImport.current = false;
    setImporting({ done: 0, total: expected });
    const collected: Submission[] = [];
    try {
      let before: number | undefined;
      do {
        const page = await adminApi<RecordsPage>(recordsPath(surveyId, filter, before, IMPORT_PAGE));
        collected.push(...page.submissions);
        before = page.next;
        setImporting({ done: collected.length, total: Math.max(expected, collected.length) });
      } while (before !== undefined && !cancelImport.current && collected.length < IMPORT_MAX);
      if (before !== undefined && collected.length >= IMPORT_MAX && !cancelImport.current) {
        toast.warning(
          tr(
            `Import limité aux ${formatNumber(IMPORT_MAX)} fiches les plus récentes : choisissez une zone plus petite ou un échantillon.`,
            `Import limited to the ${formatNumber(IMPORT_MAX)} most recent records: choose a smaller area or a sample.`,
          ),
        );
      }
      if (cancelImport.current) {
        toast.info(tr("Import annulé.", "Import cancelled."));
        return;
      }
      // Ordre de réception, comme l'import d'une petite enquête.
      collected.reverse();
      const table = submissionsTable(questions, withCorrections(collected, data.queries ?? []), data.pseudonyms ?? {}, data.supervisorOf);
      const result = createProject({
        name: survey.title,
        discipline: tr("Collecte terrain", "Field collection"),
        description: survey.description || tr(`Fiches de l'enquête « ${survey.title} ».`, `Records of the “${survey.title}” survey.`),
        table,
        codebook: formCodebook(questions, Boolean(data.supervisorOf), collected.some((item) => item.caseCode)),
        trustedCodebook: true,
        source: "collect",
        filename: `${survey.title}.collect`,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(tr(`${formatNumber(table.rowCount)} fiche(s) importées dans un nouveau projet.`, `${formatNumber(table.rowCount)} record(s) imported into a new project.`));
      // Import de toute l'enquête (sans filtre, sans coupure) : plus rien « à importer » jusqu'ici.
      if (before === undefined && !filter.agent && !filter.status && !approximate && collected.length) {
        await adminApi(`surveys/${surveyId}/imported`, { body: { submissionId: collected.at(-1)!.id } }).catch(() =>
          toast.warning(tr("Import réussi, mais le compteur « pas encore importées » n'a pas pu être mis à jour.", "Import done, but the “not yet imported” counter could not be updated.")),
        );
      }
      router.push(`/app/projects/${result.project.id}`);
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setImporting(null);
    }
  }

  const agentOptions = summary.byAgent;

  return (
    <div className="space-y-4" data-testid="large-submissions">
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <p className="text-sm">
          <span className="font-mono text-lg font-semibold tabular-nums" data-testid="submission-count">
            {formatNumber(summary.total)}
          </span>{" "}
          {tr("fiche(s) reçue(s)", "record(s) received")}
          {summary.review > 0 && (
            <span className="ml-2 inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
              <AlertTriangle className="size-3.5" aria-hidden />
              {tr(`dont ${formatNumber(summary.review)} à vérifier`, `including ${formatNumber(summary.review)} to review`)}
            </span>
          )}
          {summary.revised > 0 && (
            <span className="ml-2 text-muted-foreground">
              · {tr(`${formatNumber(summary.revised)} corrigée(s)`, `${formatNumber(summary.revised)} corrected`)}
            </span>
          )}
        </p>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <LiveBadge />
          <Button type="button" variant="outline" size="sm" onClick={() => void refresh()} disabled={refreshing}>
            <RefreshCw className={refreshing ? "size-4 animate-spin" : "size-4"} />
            {tr("Actualiser", "Refresh")}
          </Button>
        </span>
        <DismissibleHint id="grande-enquete" icon={Gauge} variant="inline">
          {tr(
            "Grande enquête : les chiffres viennent de la synthèse tenue par la base, et les fiches s'affichent par pages de 50. Filtrez pour retrouver une fiche ou importer une partie des données.",
            "Large survey: figures come from the summary kept by the database, and records show 50 at a time. Filter to find a record or import part of the data.",
          )}
        </DismissibleHint>
      </Card>

      {queriesOn && (
        <QueriesCard queries={data.queries ?? []} submissions={rows} questions={questions} names={allNames} enumerators={enumerators} onChanged={() => void onReload()} />
      )}
      {flagging && (
        <FlagSubmissionModal
          submission={flagging}
          queries={queryMap.get(flagging.id) ?? []}
          questions={questions}
          names={allNames}
          enumerators={enumerators}
          onClose={() => setFlagging(null)}
          onDone={() => {
            setFlagging(null);
            void onReload();
          }}
        />
      )}

      {agentOptions.length > 0 && (
        <Card className="max-h-96 overflow-auto">
          <table className="w-full text-left text-xs">
            <caption className="px-4 pt-3 text-left text-xs text-muted-foreground">
              {summary.agents > agentOptions.length
                ? tr(
                    `Les ${formatNumber(agentOptions.length)} plus actifs, sur ${formatNumber(summary.agents)} personnes de terrain`,
                    `The ${formatNumber(agentOptions.length)} most active, out of ${formatNumber(summary.agents)} field staff`,
                  )
                : tr("Fiches par enquêteur", "Records per enumerator")}
            </caption>
            <thead className="sticky top-0 border-b border-border bg-card text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5">{tr("Enquêteur", "Enumerator")}</th>
                <th className="px-4 py-2.5 text-right">{tr("Reçues", "Received")}</th>
                <th className="px-4 py-2.5 text-right">{tr("À vérifier", "To review")}</th>
                <th className="px-4 py-2.5">{tr("Dernier envoi", "Last upload")}</th>
              </tr>
            </thead>
            <tbody>
              {agentOptions.map((row) => (
                <tr key={row.enumeratorId} className="border-b border-border/60 last:border-0">
                  <td className="px-4 py-2 font-semibold">{allNames[row.enumeratorId] ?? row.enumeratorId}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">{formatNumber(row.received)}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">{formatNumber(row.review)}</td>
                  <td className="px-4 py-2">{row.lastReceivedAt ? formatDateTime(row.lastReceivedAt) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Card className="space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto] lg:items-end">
          <div className="space-y-1">
            <label className="block text-xs font-medium" htmlFor={`${ids}-agent`}>
              {tr("Enquêteur", "Enumerator")}
            </label>
            <select
              id={`${ids}-agent`}
              className={selectClass}
              value={filter.agent ?? ""}
              onChange={(event) => setFilter((current) => ({ ...current, agent: event.target.value || undefined }))}
            >
              <option value="">{tr("Tous", "All")}</option>
              {agentOptions.map((row) => (
                <option key={row.enumeratorId} value={row.enumeratorId}>
                  {allNames[row.enumeratorId] ?? row.enumeratorId} ({formatNumber(row.received)})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium" htmlFor={`${ids}-status`}>
              {tr("Fiches", "Records")}
            </label>
            <select
              id={`${ids}-status`}
              className={selectClass}
              value={filter.status ?? ""}
              onChange={(event) => setFilter((current) => ({ ...current, status: (event.target.value || undefined) as RecordFilter["status"] }))}
            >
              <option value="">{tr("Toutes", "All")}</option>
              <option value="review">{tr("À vérifier", "To review")}</option>
              <option value="revised">{tr("Corrigées et renvoyées", "Corrected and resent")}</option>
            </select>
          </div>
          <form
            className="space-y-1"
            onSubmit={(event) => {
              event.preventDefault();
              const zone = zoneInput.trim().replace(/^\/+|\/+$/g, "");
              setFilter((current) => ({ ...current, zone: zone || undefined }));
            }}
          >
            <label className="block text-xs font-medium" htmlFor={`${ids}-zone`}>
              {tr("Zone (codes)", "Area (codes)")}
            </label>
            <input
              id={`${ids}-zone`}
              className={selectClass}
              value={zoneInput}
              placeholder={tr("ex. KN/LIM", "e.g. KN/LIM")}
              pattern="[A-Za-z0-9.\-]+(/[A-Za-z0-9.\-]+)*"
              title={tr("Codes des niveaux séparés par « / », ex. KN/LIM", "Level codes separated by “/”, e.g. KN/LIM")}
              onChange={(event) => setZoneInput(event.target.value)}
              onBlur={(event) => event.currentTarget.form?.requestSubmit()}
              autoComplete="off"
            />
          </form>
          <div className="space-y-1">
            <label className="block text-xs font-medium" htmlFor={`${ids}-sample`}>
              {tr("Échantillon", "Sample")}
            </label>
            <select
              id={`${ids}-sample`}
              className={selectClass}
              value={filter.sample ?? ""}
              onChange={(event) => setFilter((current) => ({ ...current, sample: Number(event.target.value) || undefined }))}
            >
              <option value="">{tr("Toutes les fiches", "All records")}</option>
              <option value="1">1 %</option>
              <option value="5">5 %</option>
              <option value="10">10 %</option>
              <option value="25">25 %</option>
            </select>
          </div>
          {importing ? (
            <Button type="button" variant="outline" className="min-h-11" onClick={() => (cancelImport.current = true)}>
              <Loader2 className="size-4 animate-spin" />
              {approximate
                ? tr(`Lecture : ${formatNumber(importing.done)} · Annuler`, `Reading: ${formatNumber(importing.done)} · Cancel`)
                : tr(`Lecture : ${formatNumber(importing.done)} / ${formatNumber(importing.total)} · Annuler`, `Reading: ${formatNumber(importing.done)} / ${formatNumber(importing.total)} · Cancel`)}
            </Button>
          ) : (
            <Button
              type="button"
              variant="accent"
              className="min-h-11"
              onClick={() => void importIntoProject()}
              disabled={!approximate && !expected}
              tip={tr("Créer un projet Moko avec les fiches de ce filtre et le dictionnaire du questionnaire", "Create a Moko project with the records of this filter and the questionnaire dictionary")}
            >
              <DatabaseZap className="size-4" />
              {approximate
                ? tr("Importer cette sélection", "Import this selection")
                : tr(`Importer ${formatNumber(expected)} fiche(s)`, `Import ${formatNumber(expected)} record(s)`)}
            </Button>
          )}
        </div>
        {!approximate && expected > IMPORT_MAX && (
          <p className="flex items-start gap-1.5 text-xs text-amber-800 dark:text-amber-300" role="status">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {tr(
              `Trop de fiches pour un import dans le navigateur (${formatNumber(IMPORT_MAX)} au plus) : choisissez un enquêteur ou un statut.`,
              `Too many records for an import in the browser (${formatNumber(IMPORT_MAX)} at most): pick an enumerator or a status.`,
            )}
          </p>
        )}
      </Card>

      {rows.length > 0 ? (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs" data-testid="records-table">
            <caption className="px-4 pt-3 text-left text-xs text-muted-foreground">
              {approximate
                ? tr(`${formatNumber(rows.length)} fiche(s) affichée(s), plus récentes d'abord`, `${formatNumber(rows.length)} record(s) shown, newest first`)
                : tr(`${formatNumber(rows.length)} fiche(s) affichée(s) sur ${formatNumber(expected)}, plus récentes d'abord`, `${formatNumber(rows.length)} record(s) shown of ${formatNumber(expected)}, newest first`)}
            </caption>
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="px-3 py-2">{tr("Reçue", "Received")}</th>
                <th className="px-3 py-2">{tr("Enquêteur", "Enumerator")}</th>
                <th className="px-3 py-2">v</th>
                {queriesOn && <th className="px-3 py-2">{tr("Contrôle", "Check")}</th>}
                {questions.map((question) => (
                  <th key={question.name} className="px-3 py-2 font-mono">
                    {question.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((submission) => {
                const own = queryMap.get(submission.id);
                const current = activeQuery(own);
                const answers = own ? effectiveAnswers(submission.answers, own) : submission.answers;
                const corrected = correctedFields(own);
                return (
                  <tr key={submission.id} className="border-b border-border/60 align-top last:border-0">
                    <td className="whitespace-nowrap px-3 py-2">
                      {formatDateTime(submission.receivedAt)}
                      {submission.status === "review" && (
                        <Badge tone="amber" className="ml-1" title={(submission.issues ?? []).map(serverIssueLabel).join(" · ")}>
                          {tr("à vérifier", "to review")}
                        </Badge>
                      )}
                      {(submission.revision ?? 1) > 1 && (
                        <Badge tone="cyan" className="ml-1">
                          {tr(`corrigée · v${submission.revision}`, `corrected · v${submission.revision}`)}
                        </Badge>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">{allNames[submission.enumeratorId] ?? submission.enumeratorId}</td>
                    <td className="px-3 py-2 font-mono">{submission.version}</td>
                    {queriesOn && (
                      <td className="whitespace-nowrap px-3 py-1.5">
                        {current ? (
                          queryStatusBadge(current.status)
                        ) : (
                          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setFlagging(submission)} aria-label={`${tr("Signaler la fiche du", "Flag the record of")} ${formatDateTime(submission.receivedAt)}`}>
                            <Flag className="size-3.5" />
                            {tr("Signaler", "Flag")}
                          </Button>
                        )}
                      </td>
                    )}
                    {questions.map((question) => {
                      const text = answerText(answers[question.name], isMediaType(question.type) ? question : undefined);
                      const flagged = current?.fields.includes(question.name);
                      const fixed = corrected.has(question.name);
                      return (
                        <td
                          key={question.name}
                          className={cn("max-w-48 truncate px-3 py-2", flagged && "bg-amber-500/10 font-semibold text-amber-800 dark:text-amber-300", fixed && !flagged && "text-emerald-700 dark:text-emerald-400")}
                          title={text}
                        >
                          {text}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {next !== undefined && (
            <div className="border-t border-border p-3 text-center">
              <Button type="button" variant="outline" className="min-h-11" onClick={() => void loadMore()} disabled={loading}>
                {loading ? <Loader2 className="size-4 animate-spin" /> : <ChevronDown className="size-4" />}
                {tr("50 fiches de plus", "50 more records")}
              </Button>
            </div>
          )}
        </Card>
      ) : loading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> {tr("Chargement…", "Loading…")}
        </p>
      ) : (
        <EmptyState compact title={tr("Aucune fiche pour ce filtre", "No record for this filter")} description={tr("Changez d'enquêteur ou de statut.", "Change the enumerator or the status.")} />
      )}
    </div>
  );
}
