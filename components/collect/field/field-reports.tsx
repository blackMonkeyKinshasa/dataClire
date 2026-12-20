"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { CheckCircle2, ClipboardCheck, Eye, Loader2, Megaphone, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import {
  cloudHandleReport,
  cloudMyReports,
  cloudSendReport,
  cloudTeamActivity,
  FIELD_REPORT_KINDS,
  type FieldReport,
  type FieldReportKind,
  type TeamActivity,
  type TeamQuery,
} from "@/lib/collect/client/cloud";
import {
  flushReports,
  pendingReports,
  queueReport,
  reportKindLabel,
  reportStatusLabel,
  reportStatusTone,
  type PendingReport,
} from "@/lib/collect/field-reports";
import { newSubmissionId } from "@/lib/collect/form";
import { tr } from "@/lib/i18n";
import { formatDateTime } from "@/lib/utils";

const fieldClass =
  "box-border block w-full min-w-0 rounded-lg border border-input bg-card px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Téléphone de l'enquêteur (mode cloud, ADR 0022) : signaler une situation au
 * superviseur pendant l'enquête (refus, absence, accès, sécurité…) et voir la suite donnée.
 */
export function FieldReportsPanel({
  agentId,
  online,
  surveys,
  supervisor = false,
}: {
  agentId: string;
  online: boolean;
  surveys: Array<{ surveyId: string; title: string }>;
  /** Superviseur : son signalement part aux chercheurs. */
  supervisor?: boolean;
}) {
  const id = useId();
  const [writing, setWriting] = useState(false);
  const [surveyId, setSurveyId] = useState("");
  const [kind, setKind] = useState<FieldReportKind>("refusal");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<PendingReport[]>([]);
  const [sent, setSent] = useState<FieldReport[]>([]);
  const [busy, setBusy] = useState(false);

  const flush = useCallback(async () => {
    const result = await flushReports(agentId, (item) => cloudSendReport(item));
    setPending(pendingReports(agentId));
    if (result.rejected.length) {
      toast.error(
        tr(
          `${result.rejected.length} signalement(s) refusé(s) : l'enquête ne vous est plus attribuée.`,
          `${result.rejected.length} report(s) refused: the survey is no longer assigned to you.`,
        ),
      );
    }
    if (!result.offline) {
      try {
        setSent(await cloudMyReports());
      } catch {
        // Réseau perdu entre-temps : la liste reste celle d'avant.
      }
    }
    return result;
  }, [agentId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPending(pendingReports(agentId));
    if (online) void flush();
  }, [agentId, online, flush]);

  const chosen = surveyId || surveys[0]?.surveyId || "";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const survey = surveys.find((item) => item.surveyId === chosen);
    if (!survey || !message.trim()) return;
    setBusy(true);
    queueReport(agentId, {
      clientId: newSubmissionId(),
      surveyId: survey.surveyId,
      surveyTitle: survey.title,
      kind,
      message: message.trim(),
      createdAt: new Date().toISOString(),
    });
    setPending(pendingReports(agentId));
    setMessage("");
    setWriting(false);
    const result = online ? await flush() : { sent: 0, offline: true };
    setBusy(false);
    if (result.sent) {
      toast.success(
        supervisor
          ? tr("Signalement envoyé aux chercheurs.", "Report sent to the researchers.")
          : tr("Signalement envoyé au superviseur.", "Report sent to the supervisor."),
      );
    } else if (result.offline) {
      toast.info(tr("Pas de réseau : le signalement partira dès le retour du réseau.", "No network: the report will be sent when the network is back."));
    }
  }

  return (
    <Card className="space-y-3 p-4" data-testid="field-reports">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-amber-500/12 text-amber-700 dark:text-amber-300" aria-hidden>
          <Megaphone className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {supervisor ? tr("Signaler aux chercheurs", "Report to the researchers") : tr("Signaler au superviseur", "Report to the supervisor")}
          </p>
          <p className="text-xs text-muted-foreground">
            {tr(
              "Refus, absence, accès impossible, problème de questionnaire ou de matériel : prévenez sans attendre.",
              "Refusal, absence, no access, questionnaire or equipment problem: let them know right away.",
            )}
          </p>
        </div>
      </div>

      {!writing ? (
        <Button type="button" variant="outline" className="h-12 w-full text-base" disabled={!surveys.length} onClick={() => setWriting(true)}>
          <Megaphone className="size-5" aria-hidden />
          {tr("Faire un signalement", "Make a report")}
        </Button>
      ) : (
        <form className="space-y-3" onSubmit={(event) => void submit(event)} aria-label={tr("Nouveau signalement", "New report")}>
          {surveys.length > 1 && (
            <div className="space-y-1">
              <label htmlFor={`${id}-survey`} className="text-sm font-semibold">
                {tr("Enquête", "Survey")}
              </label>
              <select id={`${id}-survey`} className={`${fieldClass} h-12`} value={chosen} onChange={(event) => setSurveyId(event.target.value)}>
                {surveys.map((survey) => (
                  <option key={survey.surveyId} value={survey.surveyId}>
                    {survey.title}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="space-y-1">
            <label htmlFor={`${id}-kind`} className="text-sm font-semibold">
              {tr("Situation", "Situation")}
            </label>
            <select id={`${id}-kind`} className={`${fieldClass} h-12`} value={kind} onChange={(event) => setKind(event.target.value as FieldReportKind)}>
              {FIELD_REPORT_KINDS.map((item) => (
                <option key={item} value={item}>
                  {reportKindLabel(item)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-message`} className="text-sm font-semibold">
              {tr("Ce qui se passe", "What is happening")}
            </label>
            <textarea
              id={`${id}-message`}
              required
              maxLength={1000}
              className={`${fieldClass} min-h-24 py-2`}
              placeholder={tr("Ex. : ménage 12, refus du chef de ménage", "E.g. household 12, the head refused")}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
            />
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" className="h-12 flex-1" onClick={() => setWriting(false)}>
              {tr("Annuler", "Cancel")}
            </Button>
            <Button type="submit" variant="accent" className="h-12 flex-1" disabled={busy || !message.trim()}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
              {tr("Envoyer le signalement", "Send the report")}
            </Button>
          </div>
        </form>
      )}

      {pending.length > 0 && (
        <p className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-800 dark:text-amber-300" role="status">
          {tr(`${pending.length} signalement(s) en attente de réseau`, `${pending.length} report(s) waiting for the network`)}
        </p>
      )}

      {sent.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border" aria-label={tr("Mes signalements", "My reports")}>
          {sent.map((report) => (
            <li key={report.id} className="space-y-1 px-3 py-2.5 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{reportKindLabel(report.kind)}</span>
                <Badge tone={reportStatusTone(report.status)}>{reportStatusLabel(report.status)}</Badge>
              </p>
              <p className="break-words">{report.message}</p>
              {report.note && (
                <p className="text-xs">
                  <span className="font-semibold">{tr("Réponse :", "Answer:")}</span> {report.note}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {report.surveyTitle} · {formatDateTime(report.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function queryStatus(status: TeamQuery["status"]): { label: string; tone: "amber" | "cyan" | "emerald" | "slate" } {
  switch (status) {
    case "answered":
      return { label: tr("Corrigée, à valider", "Corrected, to review"), tone: "cyan" };
    case "accepted":
      return { label: tr("Validée", "Accepted"), tone: "emerald" };
    case "cancelled":
      return { label: tr("Annulée", "Cancelled"), tone: "slate" };
    default:
      return { label: tr("À corriger", "To correct"), tone: "amber" };
  }
}

/**
 * Téléphone du superviseur (ADR 0022) : signalements de ses enquêteurs et demandes de
 * correction faites sur les fiches de son équipe. Jamais les réponses.
 */
export function TeamActivityPanel({ refreshKey }: { refreshKey: string | null }) {
  const [activity, setActivity] = useState<TeamActivity | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setActivity(await cloudTeamActivity());
    } catch {
      // Hors réseau : on garde la dernière liste.
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, refreshKey]);

  async function handle(report: FieldReport, status: "seen" | "resolved") {
    setBusy(report.id);
    try {
      await cloudHandleReport(report.id, status, notes[report.id] ?? "");
      toast.success(status === "resolved" ? tr("Signalement réglé.", "Report resolved.") : tr("Signalement marqué vu.", "Report marked seen."));
      await load();
    } catch {
      toast.error(tr("Impossible pour l'instant : vérifiez le réseau.", "Not possible right now: check the network."));
    } finally {
      setBusy(null);
    }
  }

  if (!activity) return null;
  const open = activity.reports.filter((item) => item.status === "open").length + activity.queries.filter((item) => item.status === "open").length;

  return (
    <Card
      className="space-y-4 p-4"
      role="region"
      aria-label={tr("Signalements et corrections de l'équipe", "Team reports and corrections")}
      data-testid="team-activity"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-amber-500/12 text-amber-700 dark:text-amber-300" aria-hidden>
          <Megaphone className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{tr("Signalements et corrections de l'équipe", "Team reports and corrections")}</h2>
          <p className="text-xs text-muted-foreground">
            {open ? tr(`${open} à suivre`, `${open} to follow up`) : tr("Rien en attente pour votre équipe.", "Nothing pending for your team.")}
          </p>
        </div>
      </div>

      {activity.reports.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">{tr("Signalements du terrain", "Field reports")}</h3>
          <ul className="space-y-2">
            {activity.reports.map((report) => (
              <li key={report.id} className="space-y-2 rounded-lg border border-border bg-background/60 p-3 text-sm" data-testid="team-report">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{reportKindLabel(report.kind)}</span>
                  <Badge tone={reportStatusTone(report.status)}>{reportStatusLabel(report.status)}</Badge>
                </p>
                <p className="break-words">{report.message}</p>
                <p className="text-xs text-muted-foreground">
                  {report.agentName}
                  {report.agentPseudonym ? ` (${report.agentPseudonym})` : ""} · {report.surveyTitle} · {formatDateTime(report.createdAt)}
                </p>
                {report.note && (
                  <p className="text-xs">
                    <span className="font-semibold">{tr("Note :", "Note:")}</span> {report.note}
                  </p>
                )}
                {report.status !== "resolved" && (
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold" htmlFor={`note-${report.id}`}>
                      {tr("Réponse à l'enquêteur (facultatif)", "Answer to the enumerator (optional)")}
                    </label>
                    <input
                      id={`note-${report.id}`}
                      className={`${fieldClass} h-11 text-sm`}
                      maxLength={1000}
                      value={notes[report.id] ?? ""}
                      onChange={(event) => setNotes((current) => ({ ...current, [report.id]: event.target.value }))}
                    />
                    <div className="flex gap-2">
                      {report.status === "open" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="min-h-11 flex-1"
                          disabled={busy === report.id}
                          onClick={() => void handle(report, "seen")}
                        >
                          <Eye className="size-4" aria-hidden />
                          {tr("Marquer vu", "Mark seen")}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-11 flex-1"
                        disabled={busy === report.id}
                        onClick={() => void handle(report, "resolved")}
                      >
                        <CheckCircle2 className="size-4" aria-hidden />
                        {tr("Réglé", "Resolved")}
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {activity.queries.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">{tr("Corrections demandées par les chercheurs", "Corrections requested by researchers")}</h3>
          <ul className="space-y-2">
            {activity.queries.map((query) => {
              const status = queryStatus(query.status);
              return (
                <li key={query.id} className="space-y-1 rounded-lg border border-border bg-background/60 p-3 text-sm" data-testid="team-query">
                  <p className="flex flex-wrap items-center gap-2">
                    <ClipboardCheck className="size-4 text-muted-foreground" aria-hidden />
                    <span className="font-semibold">{query.agentName ?? tr("Enquêteur", "Enumerator")}</span>
                    <Badge tone={status.tone}>{status.label}</Badge>
                  </p>
                  <p className="break-words">{query.message}</p>
                  <p className="text-xs text-muted-foreground">
                    {tr("Questions :", "Questions:")} {query.questions.join(", ")} · {query.surveyTitle} · {formatDateTime(query.createdAt)}
                  </p>
                  {query.note && (
                    <p className="text-xs">
                      <span className="font-semibold">{tr("Note de l'enquêteur :", "Enumerator's note:")}</span> {query.note}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </Card>
  );
}
