"use client";

import { useCallback, useEffect, useState } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { CheckCircle2, Eye, Megaphone, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { apiErrorMessage } from "@/components/collect/admin-api";
import { useAdminApi } from "@/components/collect/collect-api";
import { useLiveReload } from "@/components/collect/use-live-reload";
import { reportKindLabel, reportStatusLabel, reportStatusTone } from "@/lib/collect/field-reports";
import type { SurveyFieldReport } from "@/lib/collect/types";
import { tr } from "@/lib/i18n";
import { cn, formatDateTime } from "@/lib/utils";

type Filter = "pending" | "all";

/**
 * Signalements du terrain d'une enquête (mode cloud, ADR 0022) : envoyés par les
 * enquêteurs et les superviseurs depuis leur téléphone. Le chercheur les marque vus,
 * réglés, ou les rouvre, avec une note que l'auteur voit sur son téléphone.
 */
export function ReportsPanel({ surveyId, canManage = true }: { surveyId: string; canManage?: boolean }) {
  const adminApi = useAdminApi();
  const [reports, setReports] = useState<SurveyFieldReport[] | null>(null);
  const [filter, setFilter] = useState<Filter>("pending");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(
    async (quiet: boolean) => {
      try {
        setReports((await adminApi<{ reports: SurveyFieldReport[] }>(`surveys/${surveyId}/reports`)).reports);
      } catch (error) {
        if (!quiet) toast.error(apiErrorMessage(error));
        setReports((current) => current ?? []);
      }
    },
    [adminApi, surveyId],
  );
  useLiveReload(() => load(true));
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(false);
  }, [load]);

  async function handle(report: SurveyFieldReport, status: SurveyFieldReport["status"]) {
    setBusy(report.id);
    try {
      const result = await adminApi<{ reports: SurveyFieldReport[] }>(`surveys/${surveyId}/reports`, {
        method: "POST",
        body: { id: report.id, status, note: notes[report.id] ?? "" },
      });
      setReports(result.reports);
      setNotes((current) => ({ ...current, [report.id]: "" }));
      toast.success(
        status === "resolved"
          ? tr("Signalement réglé.", "Report resolved.")
          : status === "seen"
            ? tr("Signalement marqué vu.", "Report marked seen.")
            : tr("Signalement rouvert.", "Report reopened."),
      );
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  if (!reports) return <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>;
  const pending = reports.filter((report) => report.status !== "resolved");
  const shown = filter === "pending" ? pending : reports;

  return (
    <div className="space-y-3" data-testid="reports-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DismissibleHint id="collect-reports" variant="inline">
          {tr(
            "Remarques envoyées du terrain : refus, absences, accès, sécurité, problèmes de questionnaire ou de matériel. Le superviseur de l'équipe les reçoit aussi.",
            "Remarks sent from the field: refusals, absences, access, safety, questionnaire or equipment problems. The team supervisor gets them too.",
          )}
        </DismissibleHint>
        <div role="radiogroup" aria-label={tr("Afficher", "Show")} className="flex rounded-lg border border-border p-0.5">
          {(
            [
              ["pending", tr(`À suivre (${pending.length})`, `To follow up (${pending.length})`)],
              ["all", tr(`Tous (${reports.length})`, `All (${reports.length})`)],
            ] as Array<[Filter, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={filter === value}
              onClick={() => setFilter(value)}
              className={cn("min-h-10 rounded-md px-3 text-sm font-semibold", filter === value ? "bg-cyan-500/15 text-foreground" : "text-muted-foreground")}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <Card className="px-4">
          <EmptyState
            compact
            title={filter === "pending" ? tr("Aucun signalement à suivre", "No report to follow up") : tr("Aucun signalement", "No report")}
            description={tr(
              "Les enquêteurs et superviseurs signalent depuis leur téléphone (« Faire un signalement »).",
              "Enumerators and supervisors report from their phone (“Make a report”).",
            )}
          />
        </Card>
      ) : (
        <ul className="space-y-2">
          {shown.map((report) => (
            <li key={report.id}>
              <Card className="space-y-2 p-4 text-sm" data-testid="survey-report">
                <div className="flex flex-wrap items-center gap-2">
                  <Megaphone className="size-4 text-amber-600 dark:text-amber-400" aria-hidden />
                  <span className="font-semibold">{reportKindLabel(report.kind)}</span>
                  <Badge tone={reportStatusTone(report.status)}>{reportStatusLabel(report.status)}</Badge>
                  <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(report.createdAt)}</span>
                </div>
                <p className="break-words">{report.message}</p>
                <p className="text-xs text-muted-foreground">
                  {tr("Par", "By")} {report.agentName}
                  {report.agentPseudonym ? ` (${report.agentPseudonym})` : ""}
                  {report.supervisorName ? tr(` · équipe de ${report.supervisorName}`, ` · ${report.supervisorName}'s team`) : ""}
                </p>
                {report.note && (
                  <p className="text-xs">
                    <span className="font-semibold">{tr("Note :", "Note:")}</span> {report.note}
                    {report.handledBySupervisor ? tr(` (superviseur ${report.handledBySupervisor})`, ` (supervisor ${report.handledBySupervisor})`) : ""}
                  </p>
                )}
                {canManage && (
                  <div className="flex flex-wrap items-end gap-2 pt-1">
                    <div className="min-w-48 flex-1">
                      <label htmlFor={`report-note-${report.id}`} className="text-xs font-semibold">
                        {tr("Note pour l'auteur (facultatif)", "Note for the author (optional)")}
                      </label>
                      <input
                        id={`report-note-${report.id}`}
                        className="mt-1 h-10 w-full rounded-lg border border-input bg-card px-3 text-sm pointer-coarse:h-11"
                        maxLength={1000}
                        value={notes[report.id] ?? ""}
                        onChange={(event) => setNotes((current) => ({ ...current, [report.id]: event.target.value }))}
                      />
                    </div>
                    {report.status === "open" && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-10"
                        disabled={busy === report.id}
                        onClick={() => void handle(report, "seen")}
                      >
                        <Eye className="size-4" aria-hidden />
                        {tr("Marquer vu", "Mark seen")}
                      </Button>
                    )}
                    {report.status !== "resolved" ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-10"
                        disabled={busy === report.id}
                        onClick={() => void handle(report, "resolved")}
                      >
                        <CheckCircle2 className="size-4" aria-hidden />
                        {tr("Réglé", "Resolved")}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="min-h-10"
                        disabled={busy === report.id}
                        onClick={() => void handle(report, "open")}
                      >
                        <RotateCcw className="size-4" aria-hidden />
                        {tr("Rouvrir", "Reopen")}
                      </Button>
                    )}
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
