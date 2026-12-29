"use client";

import { useCallback, useEffect, useState } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { ClipboardList, CloudOff, Loader2, LogOut, RefreshCw, ShieldCheck, Wifi } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/section-header";
import { Badge, Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FieldMissionsPanel } from "@/components/collect/field/field-missions";
import { FieldReportsPanel, TeamActivityPanel } from "@/components/collect/field/field-reports";
import { QuotaEditor, QuotaProgress } from "@/components/collect/quota-progress";
import { cloudMyTeams, cloudSetQuota, type SupervisedSurvey } from "@/lib/collect/client/cloud";
import { teamQuotaRoom } from "@/lib/collect/quota";
import type { Session } from "@/lib/collect/client/db";
import { tr } from "@/lib/i18n";
import { cn, formatDateTime, formatNumber } from "@/lib/utils";

/** Équipe sans envoi depuis plus de 2 jours : signalée (le superviseur relance). */
const QUIET_MS = 2 * 24 * 3600 * 1000;

/**
 * Téléphone d'un superviseur de terrain (mode cloud, ADR 0019) : ses enquêtes et, dans
 * chacune, son équipe avec le nombre de fiches reçues et le dernier envoi. Il ne saisit
 * pas de fiche et ne voit ni les réponses ni les autres équipes.
 */
export function SupervisorHome({ session, online, onSignOut, header }: { session: Session; online: boolean; onSignOut: () => void; header?: React.ReactNode }) {
  const [surveys, setSurveys] = useState<SupervisedSurvey[] | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [at, setAt] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setState("loading");
    try {
      setSurveys(await cloudMyTeams());
      setAt(new Date().toISOString());
      setState("idle");
    } catch {
      setState("error");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, [refresh]);

  const now = at ? Date.parse(at) : 0;
  return (
    <div className="mx-auto max-w-xl space-y-4 p-4 md:max-w-3xl md:p-6" data-testid="supervisor-home">
      {header}
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm">
          {tr("Superviseur :", "Supervisor:")} <span className="font-semibold">{session.enumerator.name}</span>
          {session.project && <span className="text-muted-foreground"> · {session.project}</span>}
        </p>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-semibold",
            online ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400",
          )}
        >
          {online ? <Wifi className="size-4" aria-hidden /> : <CloudOff className="size-4" aria-hidden />}
          {online ? tr("En ligne", "Online") : tr("Hors ligne", "Offline")}
        </span>
      </div>

      <Card className="flex items-center gap-3 p-4">
        <IconTile icon={ShieldCheck} />
        <div className="min-w-0 flex-1 text-sm">
          <h1 className="text-base font-semibold">{tr("Mes équipes", "My teams")}</h1>
          <p className="text-xs text-muted-foreground" role="status">
            {state === "error"
              ? tr("Mise à jour impossible : vérifiez le réseau.", "Could not update: check the network.")
              : at
                ? tr(`À jour : ${formatDateTime(at)}`, `Updated: ${formatDateTime(at)}`)
                : tr("Chargement…", "Loading…")}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => void refresh()} disabled={state === "loading"}>
          {state === "loading" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RefreshCw className="size-4" aria-hidden />}
          {tr("Actualiser", "Refresh")}
        </Button>
      </Card>

      <TeamActivityPanel refreshKey={at} />

      <FieldMissionsPanel agentId={session.enumerator.id} online={online} refreshKey={at} />

      {surveys && surveys.length === 0 && (
        <EmptyState
          compact
          title={tr("Aucune équipe pour l'instant", "No team yet")}
          description={tr(
            "Le chercheur vous place sur une enquête et compose votre équipe ; elle apparaîtra ici.",
            "The researcher puts you on a survey and builds your team; it will show up here.",
          )}
        />
      )}

      {surveys?.map((survey) => {
        const total = survey.members.reduce((sum, member) => sum + member.submissions, 0);
        return (
          <Card key={survey.surveyId} className="space-y-3 p-4" role="region" aria-label={survey.title} data-testid="supervised-survey">
            <div className="flex items-start gap-3 border-b border-border pb-3">
              <IconTile icon={ClipboardList} />
              <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold">{survey.title}</h2>
              <p className="text-xs text-muted-foreground">
                {tr(
                  `${survey.members.length} enquêteur(s) · ${formatNumber(total)} fiche(s)`,
                  `${survey.members.length} enumerator(s) · ${formatNumber(total)} record(s)`,
                )}
                {survey.status === "closed" ? tr(" · enquête fermée", " · survey closed") : ""}
              </p>
              </div>
            </div>
            <QuotaProgress count={total} quota={survey.teamQuota} label={tr("Quota de l'équipe", "Team quota")} />
            {survey.members.length === 0 ? (
              <p className="text-sm text-muted-foreground">{tr("Équipe vide pour l'instant.", "Team empty for now.")}</p>
            ) : (
              <ul className="divide-y divide-border">
                {survey.members.map((member) => {
                  const quiet = survey.status === "open" && member.active && (!member.lastReceivedAt || now - Date.parse(member.lastReceivedAt) > QUIET_MS);
                  return (
                    <li key={member.id} className="flex flex-wrap items-start gap-3 py-3.5" data-testid="supervised-member">
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                          {member.name}
                          {member.pseudonym && (
                            <span className="rounded-md border border-border px-1.5 py-0.5 font-mono text-xs font-normal">{member.pseudonym}</span>
                          )}
                          {!member.active && <Badge tone="slate">{tr("Accès retiré", "Access removed")}</Badge>}
                          {quiet && (
                            <Badge tone="amber">
                              {member.lastReceivedAt ? tr("Rien depuis 2 jours", "Nothing for 2 days") : tr("Aucun envoi", "Nothing sent")}
                            </Badge>
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {member.lastReceivedAt
                            ? tr(`Dernier envoi : ${formatDateTime(member.lastReceivedAt)}`, `Last sent: ${formatDateTime(member.lastReceivedAt)}`)
                            : tr("Pas encore d'envoi", "Nothing sent yet")}
                          {member.lastSeenAt
                            ? tr(` · connecté le ${formatDateTime(member.lastSeenAt)}`, ` · signed in ${formatDateTime(member.lastSeenAt)}`)
                            : ""}
                        </p>
                      </div>
                      <p className="shrink-0 text-right">
                        <span className="block text-lg font-semibold tabular-nums">{formatNumber(member.submissions)}</span>
                        <span className="text-xs text-muted-foreground">{tr("fiche(s)", "record(s)")}</span>
                      </p>
                      <div className="basis-full space-y-2">
                        <QuotaProgress count={member.submissions} quota={member.quota} label={tr("Son quota", "Their quota")} />
                        {survey.status !== "closed" && (
                          <QuotaEditor
                            quota={member.quota}
                            label={member.name}
                            room={teamQuotaRoom(survey.teamQuota, survey.members, member.id)}
                            disabled={!online}
                            onSave={async (quota) => {
                              await cloudSetQuota(survey.surveyId, member.id, quota);
                              await refresh();
                            }}
                          />
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        );
      })}

      {surveys && surveys.length > 0 && (
        <FieldReportsPanel
          agentId={session.enumerator.id}
          online={online}
          supervisor
          surveys={surveys.filter((survey) => survey.status !== "draft").map((survey) => ({ surveyId: survey.surveyId, title: survey.title }))}
        />
      )}

      <DismissibleHint id="field-supervisor-scope" variant="inline">
        {tr(
          "Vous voyez le nombre de fiches, les signalements et les demandes de correction de votre équipe, jamais les réponses. Vous répartissez le quota de l'équipe entre vos enquêteurs ; les corrections passent par le chercheur.",
          "You see your team's record counts, reports and correction requests, never the answers. You share the team quota among your enumerators; corrections go through the researcher.",
        )}
      </DismissibleHint>
      <Button type="button" variant="ghost" size="sm" onClick={onSignOut}>
        <LogOut className="size-4" aria-hidden />
        {tr("Se déconnecter", "Sign out")}
      </Button>
    </div>
  );
}
