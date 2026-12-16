"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ClipboardList, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { apiErrorMessage } from "@/components/collect/admin-api";
import { useAdminApi } from "@/components/collect/collect-api";
import { formatNumber, tr } from "@/lib/i18n";
import { formatDateTime } from "@/lib/utils";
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

export function useSurveys() {
  const adminApi = useAdminApi();
  const [surveys, setSurveys] = useState<SurveySummary[] | null>(null);
  const reload = useCallback(async () => {
    try {
      setSurveys((await adminApi<{ surveys: SurveySummary[] }>("surveys")).surveys);
    } catch (error) {
      toast.error(apiErrorMessage(error));
    }
  }, [adminApi]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);
  return [surveys, reload] as const;
}

export function SurveysCard() {
  const adminApi = useAdminApi();
  const [surveys] = useSurveys();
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
    <Card className="space-y-4 p-5">
      <h2 className="flex items-center gap-2 text-base font-bold">
        <ClipboardList className="size-5 text-cyan-600 dark:text-cyan-400" aria-hidden />
        {tr("Enquêtes", "Surveys")}
      </h2>
      <form onSubmit={create} className="flex flex-wrap items-end gap-2">
        <div className="min-w-56 flex-1">
          <Label htmlFor="new-survey">{tr("Nouvelle enquête", "New survey")}</Label>
          <Input
            id="new-survey"
            required
            placeholder={tr("ex. Enquête ménages Kasaï 2026", "e.g. Household survey 2026")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <Button type="submit" variant="accent" disabled={busy || !title.trim()}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" />}
          {tr("Créer", "Create")}
        </Button>
      </form>
      {!surveys ? (
        <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>
      ) : surveys.length === 0 ? (
        <EmptyState compact title={tr("Aucune enquête pour l'instant", "No survey yet")} description={tr("Créez-en une ci-dessus à partir d'un projet.", "Create one above from a project.")} />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {surveys.map((survey) => (
            <li key={survey.id}>
              <Link
                href={`/app/collect/${survey.id}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/60"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{survey.title}</span>
                  <span className="block text-xs text-muted-foreground">
                    {tr(`${survey.questions} question(s)`, `${survey.questions} question(s)`)} ·{" "}
                    {survey.version ? `v${survey.version}` : tr("jamais publiée", "never published")}
                    {survey.hasDraftChanges && survey.version ? tr(" · modifications non publiées", " · unpublished changes") : ""} ·{" "}
                    {tr("MAJ", "Updated")} {formatDateTime(survey.updatedAt)}
                  </span>
                </span>
                <span className="font-mono text-sm tabular-nums">
                  {formatNumber(survey.submissions)} {tr("fiche(s)", "record(s)")}
                </span>
                <Badge tone={statusTone(survey.status)}>{statusLabel(survey.status)}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
