"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, DatabaseZap, Flag, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { apiErrorMessage } from "@/components/collect/admin-api";
import { useAdminApi, useCollectMode } from "@/components/collect/collect-api";
import { FlagSubmissionModal, QueriesCard, queryStatusBadge, useActiveEnumerators } from "@/components/collect/queries-card";
import { activeQuery, correctedFields, effectiveAnswers, queriesBySubmission, withCorrections } from "@/lib/collect/queries";
import { answerText, isMediaType, mediaAnswers } from "@/lib/collect/form";
import { MediaCell, useMediaUrls, type MediaRef } from "@/components/collect/media-cell";
import { useLiveReload } from "@/components/collect/use-live-reload";
import { LiveBadge } from "@/components/collect/surveys-card";
import { QualityCard } from "@/components/collect/quality-card";
import { formCodebook, mergedQuestions, submissionsTable } from "@/lib/collect/to-project";
import type { Submission, SubmissionQuery, Survey } from "@/lib/collect/types";
import { formatNumber, tr } from "@/lib/i18n";
import { serverIssueLabel } from "@/lib/collect/server-issues";
import { useAppStore } from "@/lib/store/app-store";
import { cn, formatDateTime } from "@/lib/utils";
import { EmptyState } from "@/components/ui/empty-state";
import { LargeSubmissions, type LargeData } from "@/components/collect/large-submissions";
import { LARGE_SURVEY, type SurveySummary } from "@/lib/collect/large";

interface Data {
  survey: Survey;
  submissions: Submission[];
  enumerators: Record<string, string>;
  /** Pseudonymes repris dans les données importées (ADR 0017) ; absent : ancien serveur. */
  pseudonyms?: Record<string, string>;
  /** Pseudonyme du superviseur de chaque enquêteur (équipes, mode cloud). */
  supervisorOf?: Record<string, string>;
  /** Demandes de correction (mode cloud) ; absent : fonction indisponible. */
  queries?: SubmissionQuery[];
}

const PREVIEW_ROWS = 50;

/** Fiches reçues : suivi par enquêteur, aperçu, et import dans un projet Moko. */
export function SubmissionsPanel({ surveyId }: { surveyId: string }) {
  const adminApi = useAdminApi();
  const [data, setData] = useState<Data | null>(null);
  // Grande enquête (mode cloud, ADR 0031) : synthèse et pages, jamais tout en mémoire.
  const [large, setLarge] = useState<LargeData | null>(null);
  const [loading, setLoading] = useState(false);
  const createProject = useAppStore((state) => state.createProject);
  const router = useRouter();

  const mode = useCollectMode();
  const [flagging, setFlagging] = useState<Submission | null>(null);
  const count = useRef<number | null>(null);
  const answeredCount = useRef<number | null>(null);
  const fetchData = useCallback(
    async (quiet: boolean) => {
      if (!quiet) setLoading(true);
      try {
        if (mode === "cloud") {
          const head = await adminApi<{ summary: SurveySummary | null } & Partial<LargeData>>(`surveys/${surveyId}/summary`);
          if (head.summary && head.summary.total > LARGE_SURVEY) {
            const added = count.current === null ? 0 : head.summary.total - count.current;
            if (quiet && added > 0) toast.info(tr(`${formatNumber(added)} nouvelle(s) fiche(s) reçue(s).`, `${formatNumber(added)} new record(s) received.`));
            count.current = head.summary.total;
            setLarge(head as LargeData);
            setData(null);
            return;
          }
          setLarge(null);
        }
        const next = await adminApi<Data>(`surveys/${surveyId}/submissions`);
        const added = count.current === null ? 0 : next.submissions.length - count.current;
        if (quiet && added > 0) toast.info(tr(`${added} nouvelle(s) fiche(s) reçue(s).`, `${added} new record(s) received.`));
        count.current = next.submissions.length;
        const answered = (next.queries ?? []).filter((query) => query.status === "answered").length;
        if (quiet && answeredCount.current !== null && answered > answeredCount.current) {
          toast.info(tr("Une correction est arrivée : à valider.", "A correction came in: to validate."));
        }
        answeredCount.current = answered;
        setData(next);
      } catch (error) {
        if (!quiet) toast.error(apiErrorMessage(error));
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [adminApi, surveyId, mode],
  );
  const load = useCallback(() => fetchData(false), [fetchData]);
  // Fiches qui arrivent pendant que la page est ouverte : ajoutées sans recharger.
  useLiveReload(() => fetchData(true));

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const questions = useMemo(() => (data ? mergedQuestions(data.survey.versions) : []), [data]);
  const queriesOn = mode === "cloud" && data?.queries !== undefined;
  const enumerators = useActiveEnumerators(queriesOn);
  const queryMap = useMemo(() => queriesBySubmission(data?.queries ?? []), [data]);
  const corrected = useMemo(() => (data ? withCorrections(data.submissions, data.queries ?? []) : []), [data]);
  const byEnumerator = useMemo(() => {
    const counts = new Map<string, { name: string; ok: number; review: number; last: string }>();
    for (const submission of data?.submissions ?? []) {
      const entry = counts.get(submission.enumeratorId) ?? {
        name: data?.enumerators[submission.enumeratorId] ?? submission.enumeratorId,
        ok: 0,
        review: 0,
        last: "",
      };
      if (submission.status === "ok") entry.ok += 1;
      else entry.review += 1;
      if (submission.receivedAt > entry.last) entry.last = submission.receivedAt;
      counts.set(submission.enumeratorId, entry);
    }
    return Array.from(counts.values()).sort((a, b) => b.ok + b.review - (a.ok + a.review));
  }, [data]);

  // Fichiers joints des fiches affichées (ADR 0034) : adresses demandées en une fois.
  const mediaRefs = useMemo<MediaRef[]>(
    () =>
      (data?.submissions.slice(-PREVIEW_ROWS) ?? []).flatMap((submission) =>
        mediaAnswers(questions, submission.answers).map((item) => ({ submissionId: submission.id, fileName: item.fileName })),
      ),
    [data, questions],
  );
  const mediaUrls = useMediaUrls(mode, surveyId, mediaRefs);

  async function importIntoProject() {
    if (!data || !data.submissions.length) return;
    // Corrections validées appliquées ; les fiches reçues, elles, ne changent pas.
    // Colonne _enumerator : le pseudonyme, jamais le nom (anonymisation des enquêteurs).
    const table = submissionsTable(questions, withCorrections(data.submissions, data.queries ?? []), data.pseudonyms ?? {}, data.supervisorOf);
    const result = createProject({
      name: data.survey.title,
      discipline: tr("Collecte terrain", "Field collection"),
      description: data.survey.description || tr(`Fiches de l'enquête « ${data.survey.title} ».`, `Records of the “${data.survey.title}” survey.`),
      table,
      codebook: formCodebook(questions, Boolean(data.supervisorOf), data.submissions.some((item) => item.caseCode)),
      trustedCodebook: true,
      source: "collect",
      filename: `${data.survey.title}.collect`,
    });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(tr(`${formatNumber(table.rowCount)} fiche(s) importées dans un nouveau projet.`, `${formatNumber(table.rowCount)} record(s) imported into a new project.`));
    // Tableau de bord : ces fiches ne sont plus « à importer » (rangées par ordre de réception).
    if (mode === "cloud") {
      await adminApi(`surveys/${surveyId}/imported`, { body: { submissionId: data.submissions.at(-1)!.id } }).catch(() =>
        toast.warning(tr("Import réussi, mais le compteur « pas encore importées » n'a pas pu être mis à jour.", "Import done, but the “not yet imported” counter could not be updated.")),
      );
    }
    router.push(`/app/projects/${result.project.id}`);
  }

  if (large) {
    return <LargeSubmissions surveyId={surveyId} data={large} onReload={() => fetchData(true)} />;
  }

  if (!data) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> {tr("Chargement…", "Loading…")}
      </p>
    );
  }

  const review = data.submissions.filter((item) => item.status === "review").length;
  const preview = data.submissions.slice(-PREVIEW_ROWS).reverse();

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <p className="text-sm">
          <span className="font-mono text-lg font-semibold tabular-nums" data-testid="submission-count">
            {formatNumber(data.submissions.length)}
          </span>{" "}
          {tr("fiche(s) reçue(s)", "record(s) received")}
          {review > 0 && (
            <span className="ml-2 inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
              <AlertTriangle className="size-3.5" aria-hidden />
              {tr(`dont ${review} à vérifier`, `including ${review} to review`)}
            </span>
          )}
        </p>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <LiveBadge />
          <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? "size-4 animate-spin" : "size-4"} />
            {tr("Actualiser", "Refresh")}
          </Button>
          <Button type="button" variant="accent" size="sm" onClick={() => void importIntoProject()} disabled={!data.submissions.length} tip={tr("Créer un projet Moko avec ces fiches et le dictionnaire du questionnaire, pour les nettoyer et faire le rapport", "Create a Moko project with these records and the questionnaire dictionary, to clean them and build the report")}>
            <DatabaseZap className="size-4" />
            {tr("Importer dans un projet", "Import into a project")}
          </Button>
        </span>
      </Card>

      <QualityCard
        versions={data.survey.versions}
        questions={questions}
        submissions={corrected}
        names={data.enumerators}
        onFlag={
          queriesOn
            ? (id) => {
                const submission = data.submissions.find((item) => item.id === id);
                if (submission) setFlagging(submission);
              }
            : undefined
        }
      />

      {queriesOn && (
        <QueriesCard
          queries={data.queries ?? []}
          submissions={data.submissions}
          questions={questions}
          names={data.enumerators}
          enumerators={enumerators}
          onChanged={() => void fetchData(true)}
        />
      )}
      {flagging && (
        <FlagSubmissionModal
          submission={flagging}
          queries={queryMap.get(flagging.id) ?? []}
          questions={questions}
          names={data.enumerators}
          enumerators={enumerators}
          onClose={() => setFlagging(null)}
          onDone={() => {
            setFlagging(null);
            void fetchData(true);
          }}
        />
      )}

      {byEnumerator.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">{tr("Fiches par enquêteur", "Records per enumerator")}</caption>
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5">{tr("Enquêteur", "Enumerator")}</th>
                <th className="px-4 py-2.5 text-right">{tr("Conformes", "Valid")}</th>
                <th className="px-4 py-2.5 text-right">{tr("À vérifier", "To review")}</th>
                <th className="px-4 py-2.5">{tr("Dernier envoi", "Last upload")}</th>
              </tr>
            </thead>
            <tbody>
              {byEnumerator.map((row) => (
                <tr key={row.name} className="border-b border-border/60 last:border-0">
                  <td className="px-4 py-2 font-semibold">{row.name}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">{row.ok}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">{row.review}</td>
                  <td className="px-4 py-2">{formatDateTime(row.last)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {preview.length > 0 ? (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <caption className="px-4 pt-3 text-left text-xs text-muted-foreground">
              {tr(`Les ${preview.length} dernières fiches`, `The last ${preview.length} records`)}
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
              {preview.map((submission) => {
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
                      <Badge
                        tone="cyan"
                        className="ml-1"
                        title={submission.revisedAt ? tr(`Corrigée le ${formatDateTime(submission.revisedAt)} ; versions précédentes conservées`, `Corrected on ${formatDateTime(submission.revisedAt)}; earlier versions kept`) : undefined}
                      >
                        {tr(`corrigée · v${submission.revision}`, `corrected · v${submission.revision}`)}
                      </Badge>
                    )}
                    {submission.issues?.some((item) => item.question === "_quota") && (
                      <span className="mt-0.5 block text-[11px] text-amber-800 dark:text-amber-300">
                        {submission.issues.filter((item) => item.question === "_quota").map(serverIssueLabel).join(" · ")}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{data.enumerators[submission.enumeratorId] ?? submission.enumeratorId}</td>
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
                    if (isMediaType(question.type))
                      return (
                        <td key={question.name} className="px-3 py-1.5">
                          <MediaCell
                            mode={mode}
                            surveyId={surveyId}
                            question={question}
                            submissionId={submission.id}
                            value={submission.answers[question.name]}
                            url={mediaUrls.get(`${submission.id}/${String(submission.answers[question.name])}`)}
                          />
                        </td>
                      );
                    const text = answerText(answers[question.name]);
                    const flagged = current?.fields.includes(question.name);
                    const fixed = corrected.has(question.name);
                    return (
                      <td
                        key={question.name}
                        className={cn("max-w-48 truncate px-3 py-2", flagged && "bg-amber-500/10 font-semibold text-amber-800 dark:text-amber-300", fixed && !flagged && "text-emerald-700 dark:text-emerald-400")}
                        title={fixed ? `${text} (${tr("corrigé, avant", "corrected, was")} : ${answerText(submission.answers[question.name]) || "—"})` : text}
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
        </Card>
      ) : (
        <EmptyState
          compact
          title={tr("Aucune fiche reçue pour l'instant", "No record received yet")}
          description={tr("Elles apparaissent ici dès que les téléphones se synchronisent.", "They show up here as soon as phones sync.")}
        />
      )}
    </div>
  );
}
