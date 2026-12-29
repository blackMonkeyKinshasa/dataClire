"use client";

import { useEffect, useId, useState } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { Check, Flag, Loader2, RotateCcw, UserRoundCog, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { apiErrorMessage } from "@/components/collect/admin-api";
import { useAdminApi } from "@/components/collect/collect-api";
import { answerText, type Question } from "@/lib/collect/form";
import { effectiveAnswers } from "@/lib/collect/queries";
import type { EnumeratorInfo, Submission, SubmissionQuery } from "@/lib/collect/types";
import { tr } from "@/lib/i18n";
import { formatDateTime } from "@/lib/utils";

const fieldClass =
  "box-border block w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Enquêteurs actifs du projet (vide si l'utilisateur ne gère pas l'équipe de terrain). */
export function useActiveEnumerators(enabled: boolean) {
  const adminApi = useAdminApi();
  const [list, setList] = useState<EnumeratorInfo[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    adminApi<{ enumerators: EnumeratorInfo[] }>("enumerators")
      .then((result) => alive && setList(result.enumerators.filter((item) => item.active)))
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, [adminApi, enabled]);
  return list;
}

export function queryStatusBadge(status: SubmissionQuery["status"]) {
  switch (status) {
    case "open":
      return <Badge tone="amber">{tr("Correction demandée", "Correction requested")}</Badge>;
    case "answered":
      return <Badge tone="indigo">{tr("Corrigée, à valider", "Corrected, to validate")}</Badge>;
    case "accepted":
      return <Badge tone="emerald">{tr("Correction validée", "Correction validated")}</Badge>;
    default:
      return <Badge tone="slate">{tr("Annulée", "Cancelled")}</Badge>;
  }
}

function AgentSelect({
  id,
  value,
  onChange,
  enumerators,
  originalId,
  names,
  allowDefault,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  enumerators: EnumeratorInfo[];
  originalId: string | null;
  names: Record<string, string>;
  allowDefault: boolean;
}) {
  return (
    <select id={id} className={fieldClass} value={value} onChange={(event) => onChange(event.target.value)}>
      {allowDefault && (
        <option value="">
          {originalId ? tr(`Celui qui a saisi la fiche (${names[originalId] ?? "?"})`, `Whoever entered it (${names[originalId] ?? "?"})`) : tr("Choisir…", "Choose…")}
        </option>
      )}
      {enumerators
        .filter((item) => !allowDefault || item.id !== originalId)
        .map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
    </select>
  );
}

/** Signaler des valeurs douteuses d'une fiche et choisir qui doit la corriger. */
export function FlagSubmissionModal({
  submission,
  queries,
  questions,
  names,
  enumerators,
  onClose,
  onDone,
}: {
  submission: Submission;
  queries: SubmissionQuery[];
  questions: Question[];
  names: Record<string, string>;
  enumerators: EnumeratorInfo[];
  onClose: () => void;
  onDone: () => void;
}) {
  const adminApi = useAdminApi();
  const titleId = useId();
  const answers = effectiveAnswers(submission.answers, queries);
  const hasOriginal = !!submission.enumeratorId && !submission.enumeratorId.startsWith("_");
  const [fields, setFields] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [agent, setAgent] = useState(hasOriginal ? "" : (enumerators[0]?.id ?? ""));
  const [busy, setBusy] = useState(false);
  const flaggable = questions.filter((question) => question.type !== "note");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await adminApi("queries", { body: { submissionId: submission.id, fields, message, agentId: agent || null } });
      toast.success(tr("Demande de correction envoyée à l'enquêteur.", "Correction request sent to the enumerator."));
      onDone();
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal labelledBy={titleId} onDismiss={onClose}>
      <Card className="flex max-h-[min(calc(100dvh-2rem),760px)] w-[min(calc(100vw-2rem),560px)] flex-col overflow-hidden shadow-2xl">
        <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 py-4">
            <div className="min-w-0">
              <h1 id={titleId} className="font-semibold">
                {tr("Signaler des valeurs douteuses", "Flag suspicious values")}
              </h1>
              <p className="mt-1 text-xs text-muted-foreground">
                {tr("Fiche reçue le", "Record received on")} {formatDateTime(submission.receivedAt)} · {names[submission.enumeratorId] ?? submission.enumeratorId}
              </p>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label={tr("Fermer", "Close")}>
              <X className="size-4" />
            </Button>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <fieldset className="space-y-1.5">
              <legend className="mb-1.5 text-sm font-semibold">{tr("Questions à revoir", "Questions to review")}</legend>
              {flaggable.map((question) => (
                <label key={question.name} className="flex min-h-10 items-center gap-3 rounded-lg border border-border px-3 py-1.5 text-sm has-checked:border-amber-500/60 has-checked:bg-amber-500/5">
                  <input
                    type="checkbox"
                    className="size-4 accent-amber-600"
                    checked={fields.includes(question.name)}
                    onChange={(event) =>
                      setFields((current) => (event.target.checked ? [...current, question.name] : current.filter((name) => name !== question.name)))
                    }
                  />
                  <span className="min-w-0 flex-1 truncate">{question.label || question.name}</span>
                  <span className="max-w-40 truncate font-mono text-xs text-muted-foreground">{answerText(answers[question.name], question) || "—"}</span>
                </label>
              ))}
            </fieldset>
            <div className="space-y-1.5">
              <label htmlFor={`${titleId}-message`} className="text-sm font-semibold">
                {tr("Message pour l'enquêteur", "Message for the enumerator")}
              </label>
              <textarea
                id={`${titleId}-message`}
                required
                maxLength={1000}
                rows={3}
                className={`${fieldClass} resize-y`}
                placeholder={tr("Ex. : 240 mois paraît impossible, vérifier l'âge avec la mère.", "E.g. 240 months looks impossible, check the age with the mother.")}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${titleId}-agent`} className="text-sm font-semibold">
                {tr("Qui doit corriger", "Who should correct")}
              </label>
              {enumerators.length || hasOriginal ? (
                <AgentSelect
                  id={`${titleId}-agent`}
                  value={agent}
                  onChange={setAgent}
                  enumerators={enumerators}
                  originalId={hasOriginal ? submission.enumeratorId : null}
                  names={names}
                  allowDefault={hasOriginal}
                />
              ) : (
                <p className="text-sm text-muted-foreground">{tr("Aucun enquêteur actif dans ce projet.", "No active enumerator in this project.")}</p>
              )}
              <DismissibleHint id="collect-query-reassign" variant="inline">
                {tr(
                  "Si l'enquêteur de la fiche est indisponible, confiez la correction à un autre : il reçoit la fiche et votre message sur son téléphone.",
                  "If the record's enumerator is unavailable, give the correction to someone else: they get the record and your message on their phone.",
                )}
              </DismissibleHint>
            </div>
          </div>
          <div className="flex shrink-0 justify-end gap-2 border-t border-border px-5 py-3">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tr("Annuler", "Cancel")}
            </Button>
            <Button type="submit" variant="accent" disabled={busy || !fields.length || !message.trim() || (!hasOriginal && !agent)}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Flag className="size-4" />}
              {tr("Envoyer la demande", "Send the request")}
            </Button>
          </div>
        </form>
      </Card>
    </Modal>
  );
}

/** Suivi des demandes : valider, redemander, confier à un autre enquêteur, annuler. */
export function QueriesCard({
  queries,
  submissions,
  questions,
  names,
  enumerators,
  onChanged,
}: {
  queries: SubmissionQuery[];
  submissions: Submission[];
  questions: Question[];
  names: Record<string, string>;
  enumerators: EnumeratorInfo[];
  onChanged: () => void;
}) {
  const adminApi = useAdminApi();
  const [busy, setBusy] = useState<string | null>(null);
  const [reopen, setReopen] = useState<{ id: string; message: string; agent: string } | null>(null);
  const [reassign, setReassign] = useState<{ id: string; agent: string } | null>(null);
  const active = queries.filter((query) => query.status === "open" || query.status === "answered");
  const accepted = queries.filter((query) => query.status === "accepted").length;
  const byId = new Map(submissions.map((item) => [item.id, item]));
  const byName = new Map(questions.map((question) => [question.name, question]));
  const allQueries = (submissionId: string) => queries.filter((query) => query.submissionId === submissionId);

  async function act(id: string, action: string, extra: { agentId?: string | null; message?: string | null } = {}) {
    setBusy(id);
    try {
      await adminApi(`queries/${id}`, { body: { action, ...extra } });
      const done: Record<string, string> = {
        accept: tr("Correction validée.", "Correction validated."),
        reopen: tr("Demande renvoyée à l'enquêteur.", "Request sent back to the enumerator."),
        reassign: tr("Demande confiée à un autre enquêteur.", "Request given to another enumerator."),
        cancel: tr("Demande annulée.", "Request cancelled."),
      };
      toast.success(done[action] ?? tr("Enregistré.", "Saved."));
      setReopen(null);
      setReassign(null);
      onChanged();
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  if (!active.length && !accepted) return null;
  return (
    <Card className="space-y-3 p-4" data-testid="queries-card">
      <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
        <Flag className="size-4 text-amber-600" aria-hidden />
        {tr("Demandes de correction", "Correction requests")}
        <span className="text-xs font-normal text-muted-foreground">
          {tr(`${active.length} en cours · ${accepted} validée(s)`, `${active.length} in progress · ${accepted} validated`)}
        </span>
      </h3>
      {active.length > 0 && (
        <ul className="space-y-2">
          {active.map((query) => {
            const submission = byId.get(query.submissionId);
            const before = submission ? effectiveAnswers(submission.answers, allQueries(query.submissionId)) : {};
            return (
              <li key={query.id} className="space-y-2 rounded-lg border border-border p-3 text-sm" data-testid="query-item">
                <div className="flex flex-wrap items-center gap-2">
                  {queryStatusBadge(query.status)}
                  <span className="text-xs text-muted-foreground">
                    {submission ? `${tr("Fiche du", "Record of")} ${formatDateTime(submission.receivedAt)} · ${names[submission.enumeratorId] ?? submission.enumeratorId}` : query.submissionId}
                  </span>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {tr("Chez", "With")} <span className="font-semibold text-foreground">{query.agentId ? (names[query.agentId] ?? "?") : "—"}</span>
                  </span>
                </div>
                <p className="whitespace-pre-wrap">{query.message}</p>
                <ul className="flex flex-wrap gap-1.5 text-xs">
                  {query.fields.map((name) => {
                    const question = byName.get(name);
                    const corrected = name in query.corrections;
                    return (
                      <li key={name} className="rounded-md border border-border bg-muted/40 px-2 py-1 font-mono">
                        {question?.label || name} :{" "}
                        <span className={corrected ? "line-through opacity-70" : ""}>{answerText(before[name], question) || "—"}</span>
                        {corrected && <span className="font-semibold text-emerald-700 dark:text-emerald-400"> → {answerText(query.corrections[name], question) || "—"}</span>}
                      </li>
                    );
                  })}
                </ul>
                {query.status === "answered" && query.responseNote && (
                  <p className="rounded-md bg-muted/50 px-2.5 py-1.5 text-xs">
                    <span className="font-semibold">{tr("Note de l'enquêteur :", "Enumerator's note:")}</span> {query.responseNote}
                  </p>
                )}

                {reopen?.id === query.id ? (
                  <div className="space-y-2 rounded-md border border-border p-2.5">
                    <label htmlFor={`reopen-${query.id}`} className="text-xs font-semibold">
                      {tr("Nouveau message", "New message")}
                    </label>
                    <textarea id={`reopen-${query.id}`} rows={2} maxLength={1000} className={`${fieldClass} resize-y`} value={reopen.message} onChange={(event) => setReopen({ ...reopen, message: event.target.value })} />
                    {enumerators.length > 0 && (
                      <AgentSelect id={`reopen-agent-${query.id}`} value={reopen.agent} onChange={(agent) => setReopen({ ...reopen, agent })} enumerators={enumerators} originalId={query.agentId} names={names} allowDefault />
                    )}
                    <div className="flex justify-end gap-2">
                      <Button type="button" size="sm" variant="ghost" onClick={() => setReopen(null)}>
                        {tr("Annuler", "Cancel")}
                      </Button>
                      <Button type="button" size="sm" variant="outline" disabled={busy === query.id || !reopen.message.trim()} onClick={() => void act(query.id, "reopen", { message: reopen.message, agentId: reopen.agent || null })}>
                        {tr("Renvoyer", "Send back")}
                      </Button>
                    </div>
                  </div>
                ) : reassign?.id === query.id ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2.5">
                    <label htmlFor={`reassign-${query.id}`} className="text-xs font-semibold">
                      {tr("Confier à", "Give to")}
                    </label>
                    <div className="min-w-40 flex-1">
                      <AgentSelect id={`reassign-${query.id}`} value={reassign.agent} onChange={(agent) => setReassign({ ...reassign, agent })} enumerators={enumerators.filter((item) => item.id !== query.agentId)} originalId={null} names={names} allowDefault={false} />
                    </div>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setReassign(null)}>
                      {tr("Annuler", "Cancel")}
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={busy === query.id || !reassign.agent} onClick={() => void act(query.id, "reassign", { agentId: reassign.agent })}>
                      {tr("Confier", "Give")}
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {query.status === "answered" && (
                      <>
                        <Button type="button" size="sm" variant="accent" disabled={busy === query.id} onClick={() => void act(query.id, "accept")}>
                          <Check className="size-4" />
                          {tr("Valider la correction", "Validate the correction")}
                        </Button>
                        <Button type="button" size="sm" variant="outline" disabled={busy === query.id} onClick={() => setReopen({ id: query.id, message: "", agent: "" })}>
                          <RotateCcw className="size-4" />
                          {tr("Redemander", "Ask again")}
                        </Button>
                      </>
                    )}
                    {query.status === "open" && enumerators.some((item) => item.id !== query.agentId) && (
                      <Button type="button" size="sm" variant="outline" disabled={busy === query.id} onClick={() => setReassign({ id: query.id, agent: enumerators.find((item) => item.id !== query.agentId)?.id ?? "" })}>
                        <UserRoundCog className="size-4" />
                        {tr("Confier à un autre enquêteur", "Give to another enumerator")}
                      </Button>
                    )}
                    <Button type="button" size="sm" variant="ghost" className="text-muted-foreground" disabled={busy === query.id} onClick={() => void act(query.id, "cancel")}>
                      <X className="size-4" />
                      {tr("Annuler la demande", "Cancel the request")}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
