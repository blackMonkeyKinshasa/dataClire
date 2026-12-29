"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, Clock, HeartPulse, Search, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { dueOf, newCaseCode, numeric, todayIso } from "@/lib/collect/follow-up";
import { newSubmissionId, type Question } from "@/lib/collect/form";
import { formatNumber, tr } from "@/lib/i18n";
import type { AssignedForm, FieldCase } from "@/lib/collect/types";
import { cn } from "@/lib/utils";

export type PickedCase = { id: string; code: string; label: string; isNew: boolean };

const shortDate = (iso: string | null | undefined) =>
  iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";

/** Dernières valeurs suivies, lisibles : « Glycémie 1,6 · Poids 79 ». */
export function lastValuesText(form: AssignedForm, values: Record<string, unknown>): string {
  const questions = new Map<string, Question>(form.form.questions.map((question) => [question.name, question]));
  return (form.followUp?.keys ?? [])
    .filter((key) => values[key] !== undefined && values[key] !== null && values[key] !== "")
    .map((key) => {
      const question = questions.get(key);
      const number = numeric(values[key]);
      const value = number !== undefined ? formatNumber(number, { maximumFractionDigits: 2 }) : String(values[key]);
      return `${question?.label ?? key} ${value}${question?.unit ? ` ${question.unit}` : ""}`;
    })
    .join(" · ");
}

/**
 * Suivi de patients (ADR 0035) : avant une visite, l'infirmière choisit le patient (ses
 * patients et ceux sans responsable, connus du téléphone à la dernière synchronisation),
 * ou inscrit un nouveau patient, créé par la base à la réception de la fiche.
 */
export function CasePicker({
  form,
  enrolledHere,
  agentName,
  onPick,
  onBack,
}: {
  form: AssignedForm;
  /** Patients inscrits sur ce téléphone, pas encore reçus par la base. */
  enrolledHere: FieldCase[];
  agentName: string;
  onPick: (picked: PickedCase) => void;
  onBack: () => void;
}) {
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState<{ code: string; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const today = todayIso();
  const serverIds = useMemo(() => new Set((form.followUp?.cases ?? []).map((item) => item.id)), [form.followUp]);
  const all = useMemo(() => {
    const known = new Set((form.followUp?.cases ?? []).map((item) => item.code));
    return [...(form.followUp?.cases ?? []), ...enrolledHere.filter((item) => !known.has(item.code))];
  }, [form.followUp, enrolledHere]);
  const shown = useMemo(() => {
    const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const list = words.length ? all.filter((item) => words.every((word) => `${item.code} ${item.label}`.toLocaleLowerCase().includes(word))) : all;
    const due = (item: FieldCase) => dueOf({ status: "active", lastVisit: item.lastVisit }, form.followUp?.days, today);
    return list
      .map((item) => ({ item, due: due(item) }))
      .toSorted((a, b) => (b.due.days ?? -1e9) - (a.due.days ?? -1e9) || a.item.code.localeCompare(b.item.code))
      .slice(0, 200);
  }, [all, query, form.followUp?.days, today]);

  function create() {
    if (!creating) return;
    const code = creating.code.trim();
    if (!code) {
      setError(tr("Donnez un code au patient.", "Give the patient a code."));
      return;
    }
    if (all.some((item) => item.code.toLocaleLowerCase() === code.toLocaleLowerCase())) {
      setError(tr("Ce code est déjà pris : choisissez le patient dans la liste.", "This code is taken: pick the patient from the list."));
      return;
    }
    onPick({ id: newSubmissionId(), code: code.slice(0, 64), label: creating.label.trim().slice(0, 200), isNew: true });
  }

  return (
    <div className="mx-auto max-w-xl space-y-4 p-4 md:max-w-3xl md:p-6">
      <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={onBack}>
        <ArrowLeft className="size-4" aria-hidden />
        {tr("Retour", "Back")}
      </Button>
      <div>
        <h1 className="text-lg font-semibold">{tr("Quel patient ?", "Which patient?")}</h1>
        <p className="text-sm text-muted-foreground">{tr(`Visite de suivi : ${form.title}.`, `Follow-up visit: ${form.title}.`)}</p>
      </div>

      {creating ? (
        <Card className="space-y-3 p-4" data-testid="case-new">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <UserPlus className="size-4" aria-hidden />
            {tr("Nouveau patient", "New patient")}
          </h2>
          <div className="space-y-1">
            <Label htmlFor="case-code">{tr("Code du patient", "Patient code")}</Label>
            <Input
              id="case-code"
              className="h-11"
              value={creating.code}
              onChange={(event) => setCreating({ ...creating, code: event.target.value })}
              autoComplete="off"
            />
            <p className="text-xs text-muted-foreground">
              {tr("Gardez le code proposé, ou tapez le numéro de dossier de la clinique.", "Keep the suggested code, or type the clinic's file number.")}
            </p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="case-label">{tr("Nom (facultatif)", "Name (optional)")}</Label>
            <Input
              id="case-label"
              className="h-11"
              value={creating.label}
              onChange={(event) => setCreating({ ...creating, label: event.target.value })}
              autoComplete="off"
            />
          </div>
          {error && (
            <p className="flex items-center gap-1 text-sm font-semibold text-rose-700 dark:text-rose-400" role="alert">
              <AlertTriangle className="size-4" aria-hidden />
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" className="min-h-11" onClick={create}>
              <CheckCircle2 className="size-4" aria-hidden />
              {tr("Commencer la visite", "Start the visit")}
            </Button>
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => setCreating(null)}>
              {tr("Annuler", "Cancel")}
            </Button>
          </div>
        </Card>
      ) : (
        <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => setCreating({ code: newCaseCode(agentName), label: "" })}>
          <UserPlus className="size-4" aria-hidden />
          {tr("Inscrire un nouveau patient", "Enrol a new patient")}
        </Button>
      )}

      {all.length > 8 && (
        <div className="space-y-1">
          <Label htmlFor="case-search">{tr("Chercher un patient (code ou nom)", "Search a patient (code or name)")}</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input id="case-search" type="search" className="h-11 pl-9" value={query} onChange={(event) => setQuery(event.target.value)} autoComplete="off" />
          </div>
        </div>
      )}
      <Card className="p-0">
        <ul className="divide-y divide-[#c5ceda] dark:divide-border" data-testid="case-list">
          {shown.map(({ item, due }) => {
            const last = lastValuesText(form, item.lastValues);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  // Patient inscrit ici, pas encore reçu : le code repart avec la visite (la base crée le dossier si besoin).
                  onClick={() => onPick({ id: item.id, code: item.code, label: item.label, isNew: !serverIds.has(item.id) })}
                  className="flex min-h-14 w-full items-start gap-3 px-4 py-2 text-left"
                >
                  <HeartPulse className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">
                      {item.code}
                      {item.label && <span className="font-normal text-muted-foreground"> · {item.label}</span>}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {item.visits
                        ? tr(
                            `${item.visits} visite(s), dernière le ${shortDate(item.lastVisit)}`,
                            `${item.visits} visit(s), last on ${shortDate(item.lastVisit)}`,
                          )
                        : tr("Aucune visite encore", "No visit yet")}
                      {last && ` · ${last}`}
                    </span>
                  </span>
                  {due.tone === "late" && (
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400">
                      <AlertTriangle className="size-3.5" aria-hidden />
                      {tr(`En retard · ${due.days} j`, `Overdue · ${due.days} d`)}
                    </span>
                  )}
                  {due.tone === "soon" && (
                    <span className={cn("inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400")}>
                      <Clock className="size-3.5" aria-hidden />
                      {tr("Cette semaine", "This week")}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
          {!shown.length && (
            <li className="px-4 py-3 text-sm text-muted-foreground">
              {all.length
                ? tr("Aucun patient ne correspond.", "No patient matches.")
                : tr("Aucun patient sur ce téléphone pour l'instant.", "No patients on this phone yet.")}
            </li>
          )}
        </ul>
      </Card>
      {all.length > shown.length && (
        <p className="text-xs text-muted-foreground">
          {tr(
            `${shown.length} patients affichés sur ${all.length} : précisez la recherche.`,
            `${shown.length} of ${all.length} patients shown: refine the search.`,
          )}
        </p>
      )}
    </div>
  );
}
