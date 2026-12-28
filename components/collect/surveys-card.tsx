"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ClipboardList, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { CollapsibleCard } from "@/components/ui/collapsible";
import { Input, Label } from "@/components/ui/input";
import { apiErrorMessage } from "@/components/collect/admin-api";
import { useAdminApi } from "@/components/collect/collect-api";
import { useLiveReload } from "@/components/collect/use-live-reload";
import { formatNumber, tr } from "@/lib/i18n";
import { cn, formatDateTime } from "@/lib/utils";
import type { Survey, SurveyStatus } from "@/lib/collect/types";
import { EmptyState } from "@/components/ui/empty-state";

export interface SurveySummary {
  id: string;
  title: string;
  description: string;
  status: SurveyStatus;
  version: number;
  questions: number;
  submissions: number;
  updatedAt: string;
  hasDraftChanges: boolean;
}

export function statusLabel(status: SurveyStatus) {
  return status === "open"
    ? tr("En collecte", "Collecting")
    : status === "closed"
      ? tr("Fermée", "Closed")
      : tr("Brouillon", "Draft");
}

export function statusTone(status: SurveyStatus) {
  return status === "open" ? "emerald" : status === "closed" ? "slate" : "amber";
}

/** Nouvelles fiches depuis la lecture précédente (par enquête), pour prévenir le chercheur. */
export function newSubmissions(before: SurveySummary[] | null, after: SurveySummary[]) {
  if (!before) return [];
  const previous = new Map(before.map((survey) => [survey.id, survey.submissions]));
  return after
    .map((survey) => ({ title: survey.title, count: survey.submissions - (previous.get(survey.id) ?? 0) }))
    .filter((item) => item.count > 0);
}

/**
 * Liste des enquêtes. `live` : relue toutes les quelques secondes (fiches qui arrivent,
 * changements faits ailleurs) et annonce les nouvelles fiches.
 */
export function useSurveys({ live = false }: { live?: boolean } = {}) {
  const adminApi = useAdminApi();
  const [surveys, setSurveys] = useState<SurveySummary[] | null>(null);
  const current = useRef<SurveySummary[] | null>(null);
  const load = useCallback(
    async (quiet: boolean) => {
      try {
        const next = (await adminApi<{ surveys: SurveySummary[] }>("surveys")).surveys;
        if (quiet) {
          for (const item of newSubmissions(current.current, next)) {
            toast.info(tr(`${item.count} nouvelle(s) fiche(s) : ${item.title}`, `${item.count} new record(s): ${item.title}`));
          }
        }
        current.current = next;
        setSurveys(next);
      } catch (error) {
        // En relecture automatique, une coupure passagère ne mérite pas d'alerte.
        if (!quiet) toast.error(apiErrorMessage(error));
      }
    },
    [adminApi],
  );
  const reload = useCallback(() => load(false), [load]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);
  useLiveReload(() => load(true), live);
  return [surveys, reload] as const;
}

export function SurveysCard() {
  const adminApi = useAdminApi();
  const [surveys] = useSurveys({ live: true });
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const { survey } = await adminApi<{ survey: Survey }>("surveys", { body: { title } });
      router.push(`/app/collect/${survey.id}`);
    } catch (error) {
      toast.error(apiErrorMessage(error));
      setBusy(false);
    }
  }

  return (
    <CollapsibleCard
      storageKey="collect:surveys"
      name={tr("les enquêtes", "the surveys")}
      icon={ClipboardList}
      title={
        <h2 className="text-base font-semibold">
          {tr("Enquêtes", "Surveys")}
        </h2>
      }
      summary={
        <span className="inline-flex items-center gap-3">
          {surveys ? tr(`${surveys.length} enquête${surveys.length > 1 ? "s" : ""}`, `${surveys.length} survey${surveys.length === 1 ? "" : "s"}`) : null}
          <LiveBadge />
        </span>
      }
    >
      <form onSubmit={create} className="rounded-lg bg-muted/50 p-3">
        <Label htmlFor="new-survey">{tr("Nouvelle enquête", "New survey")}</Label>
        <div className="flex flex-wrap gap-2">
          <Input
            id="new-survey"
            required
            className="h-11 min-w-56 flex-1"
            placeholder={tr("ex. Enquête ménages Kasaï 2026", "e.g. Household survey 2026")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Button type="submit" className="max-sm:w-full" variant={title.trim() ? "accent" : "outline"} disabled={busy || !title.trim()}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />}
            {tr("Créer", "Create")}
          </Button>
        </div>
      </form>
      {!surveys ? (
        <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>
      ) : surveys.length === 0 ? (
        <EmptyState compact title={tr("Aucune enquête pour l'instant", "No survey yet")} description={tr("Créez-en une ci-dessus à partir d'un projet.", "Create one above from a project.")} />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
          {surveys.map((survey) => (
            <li key={survey.id}>
              {/* Toute la ligne est un seul lien ; « Ouvrir » montre qu'elle s'ouvre. */}
              <Link
                href={`/app/collect/${survey.id}`}
                className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-3 px-4 py-4 transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:grid-cols-[minmax(0,1fr)_auto_auto]"
              >
                <span className="min-w-0 max-sm:col-span-2">
                  <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="min-w-0 truncate text-base font-semibold">{survey.title}</span>
                    <Badge tone={statusTone(survey.status)} className="gap-1.5">
                      <span className="size-1.5 rounded-full bg-current" aria-hidden />
                      {statusLabel(survey.status)}
                    </Badge>
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {tr(`${survey.questions} question${survey.questions > 1 ? "s" : ""}`, `${survey.questions} question${survey.questions === 1 ? "" : "s"}`)} ·{" "}
                    {survey.version ? `v${survey.version}` : tr("jamais publiée", "never published")}
                    {survey.hasDraftChanges && survey.version ? tr(" · modifications non publiées", " · unpublished changes") : ""} ·{" "}
                    {tr("modifiée le", "updated")} {formatDateTime(survey.updatedAt)}
                  </span>
                </span>
                <span className="flex items-baseline gap-1.5 sm:flex-col sm:items-end sm:gap-0">
                  <span className="text-xl font-semibold tabular-nums">{formatNumber(survey.submissions)}</span>{" "}
                  <span className="text-xs text-muted-foreground">
                    {tr(survey.submissions > 1 ? "fiches reçues" : "fiche reçue", survey.submissions === 1 ? "record received" : "records received")}
                  </span>
                </span>
                <span className={cn(buttonVariants({ variant: "outline", size: "sm" }), "group-hover:border-cyan-600 group-hover:text-cyan-700 dark:group-hover:border-cyan-400 dark:group-hover:text-cyan-400")}>
                  {tr("Ouvrir", "Open")}
                  <ArrowRight className="motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" aria-hidden />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </CollapsibleCard>
  );
}

/** Indique que l'écran se met à jour seul (fiches reçues, changements faits ailleurs). */
export function LiveBadge() {
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
      title={tr("Mise à jour automatique, sans recharger la page", "Updates automatically, no reload needed")}
    >
      <span className="size-2 rounded-full bg-emerald-500 motion-safe:animate-pulse" aria-hidden />
      {tr("En direct", "Live")}
    </span>
  );
}
