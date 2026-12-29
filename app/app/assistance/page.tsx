"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import Link from "next/link";
import { BarChart3, Bug, CircleHelp, LifeBuoy, Lightbulb, MessagesSquare, UserCog, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/section-header";
import { Card } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusPill, fmt } from "@/components/monitoring/ui";
import { TicketThread } from "@/components/support/ticket-thread";
import { loadCloudContext, type CloudOrg } from "@/lib/cloud/projects";
import {
  TICKET_KINDS,
  closeMyTicket,
  createTicket,
  kindHint,
  kindLabel,
  myTickets,
  safePagePath,
  statusLabel,
  statusTone,
  supportError,
  ticketProblems,
  type Ticket,
  type TicketKind,
} from "@/lib/support/tickets";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const KIND_ICON: Record<TicketKind, LucideIcon> = {
  bug: Bug,
  feature: Lightbulb,
  chart: BarChart3,
  question: CircleHelp,
  account: UserCog,
  other: MessagesSquare,
};

/** Assistance (ADR 0017) : signaler un problème, demander une fonctionnalité ou un graphique, suivre ses demandes. */
export default function AssistancePage() {
  const [state, setState] = useState<"loading" | "signed-out" | "ready">("loading");
  const [orgs, setOrgs] = useState<CloudOrg[]>([]);
  const [tickets, setTickets] = useState<Ticket[] | null>(null);

  const refresh = useCallback(async () => setTickets(await myTickets()), []);

  useEffect(() => {
    loadCloudContext()
      .catch(() => null)
      .then(async (context) => {
        if (!context) return setState("signed-out");
        setOrgs(context.orgs.filter((org) => org.kind === "team"));
        setState("ready");
        await refresh();
      });
  }, [refresh]);

  if (state === "loading") return <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>;
  if (state === "signed-out") {
    return (
      <Card className="mx-auto max-w-xl space-y-3 p-6">
        <SectionHeader icon={LifeBuoy} title={<h1 className="text-xl font-semibold">{tr("Assistance", "Support")}</h1>} />
        <p className="text-sm text-muted-foreground">
          {tr(
            "Connectez-vous avec votre compte pour signaler un problème, demander une fonctionnalité ou un graphique, et suivre la réponse de l'équipe Moko.",
            "Sign in with your account to report a problem, request a feature or a chart, and follow the Moko team's answer.",
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/login" className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">
            {tr("Se connecter", "Sign in")}
          </Link>
          <Link href="/app/faq" className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-sm font-semibold">
            {tr("Lire la FAQ", "Read the FAQ")}
          </Link>
        </div>
      </Card>
    );
  }

  const open = (tickets ?? []).filter((ticket) => ticket.status !== "closed");
  const closed = (tickets ?? []).filter((ticket) => ticket.status === "closed");

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold">{tr("Assistance", "Support")}</h1>
        <DismissibleHint id="assistance-intro" variant="inline" className="mt-1">
          {tr(
            "Un problème, une idée, un graphique qui vous manque : écrivez à l'équipe Moko. Vous suivez la réponse ici.",
            "A problem, an idea, a missing chart: write to the Moko team. You follow the answer here.",
          )}
        </DismissibleHint>
      </header>

      <NewTicketForm orgs={orgs} onCreated={refresh} />

      <section aria-labelledby="my-tickets" className="space-y-3">
        <h2 id="my-tickets" className="text-lg font-semibold">{tr("Mes demandes", "My requests")}</h2>
        {tickets === null ? (
          <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>
        ) : tickets.length === 0 ? (
          <EmptyState compact title={tr("Aucune demande pour l'instant", "No request yet")} description={tr("Vos demandes et les réponses de l'équipe apparaîtront ici.", "Your requests and the team's answers will appear here.")} />
        ) : (
          <ul className="space-y-2">
            {[...open, ...closed].map((ticket) => (
              <TicketItem key={ticket.id} ticket={ticket} onChanged={refresh} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function NewTicketForm({ orgs, onCreated }: { orgs: CloudOrg[]; onCreated: () => Promise<void> }) {
  const id = useId();
  const [kind, setKind] = useState<TicketKind>("bug");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [org, setOrg] = useState("");
  const [page, setPage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    // Lien « Demander un graphique » (?type=chart) et page d'origine (?from=/chemin).
    const params = new URLSearchParams(window.location.search);
    const type = params.get("type");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (type && (TICKET_KINDS as string[]).includes(type)) setKind(type as TicketKind);
    const referrer = document.referrer && new URL(document.referrer).origin === window.location.origin ? document.referrer : null;
    setPage(safePagePath(params.get("from") ?? referrer));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problems = ticketProblems({ title, body });
    if (problems.length) {
      toast.error(problems[0]);
      return;
    }
    setPending(true);
    const { data, error } = await createTicket({ kind, title, body, org: org || null, page });
    setPending(false);
    if (error) {
      toast.error(supportError(error));
      return;
    }
    toast.success(tr("Demande envoyée à l'équipe Moko.", "Request sent to the Moko team."));
    void data;
    setTitle("");
    setBody("");
    await onCreated();
  }

  return (
    <form onSubmit={submit} aria-labelledby={`${id}-title`} className="space-y-4 rounded-xl border border-border bg-card p-4 md:p-5">
      <h2 id={`${id}-title`} className="text-lg font-semibold">{tr("Nouvelle demande", "New request")}</h2>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">{tr("Type de demande", "Request type")}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {TICKET_KINDS.map((item) => {
            const Icon = KIND_ICON[item];
            return (
              <label
                key={item}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                  kind === item ? "border-cyan-600 bg-cyan-500/10 font-semibold" : "border-border hover:bg-muted",
                )}
              >
                <input type="radio" name={`${id}-kind`} value={item} checked={kind === item} onChange={() => setKind(item)} className="sr-only" />
                <Icon className="size-4 shrink-0" aria-hidden />
                {kindLabel(item)}
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-subject`}>{tr("Titre", "Title")}</Label>
        <Input id={`${id}-subject`} required minLength={3} maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-body`}>{tr("Description", "Description")}</Label>
        <Textarea id={`${id}-body`} required rows={5} maxLength={5000} aria-describedby={`${id}-hint`} value={body} onChange={(event) => setBody(event.target.value)} />
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {kindHint(kind)} {tr("Ne joignez jamais de données de répondants.", "Never include respondent data.")}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        {orgs.length ? (
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-org`}>{tr("Organisation concernée (facultatif)", "Organisation concerned (optional)")}</Label>
            <select id={`${id}-org`} value={org} onChange={(event) => setOrg(event.target.value)} className="h-11 max-w-xs rounded-lg border border-input bg-card px-3 text-sm">
              <option value="">{tr("Aucune", "None")}</option>
              {orgs.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </div>
        ) : null}
        {page ? <p className="text-xs text-muted-foreground">{tr(`Page d'origine jointe : ${page}`, `Origin page attached: ${page}`)}</p> : null}
        <Button type="submit" className="ml-auto" disabled={pending}>
          {pending ? tr("Envoi…", "Sending…") : tr("Envoyer la demande", "Send the request")}
        </Button>
      </div>
    </form>
  );
}

function TicketItem({ ticket, onChanged }: { ticket: Ticket; onChanged: () => Promise<void> }) {
  const [closing, setClosing] = useState(false);
  const closed = ticket.status === "closed";
  async function close() {
    setClosing(true);
    const { error } = await closeMyTicket(ticket.id);
    setClosing(false);
    if (error) return toast.error(supportError(error));
    toast.success(tr("Demande fermée.", "Request closed."));
    await onChanged();
  }
  return (
    <li>
      <details className="group rounded-xl border border-border bg-card" data-testid="my-ticket">
        <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0">
            <span className="font-semibold">{ticket.title}</span>
            <span className="block text-xs text-muted-foreground">
              #{ticket.number} · {kindLabel(ticket.kind)} · {tr(`mis à jour le ${fmt.date(ticket.updated_at)}`, `updated ${fmt.date(ticket.updated_at)}`)}
            </span>
          </span>
          <StatusPill status={statusTone(ticket.status)} label={statusLabel(ticket.status)} />
        </summary>
        <div className="space-y-3 border-t border-border px-4 py-4">
          <TicketThread ticketId={ticket.id} opening={{ body: ticket.body, created_at: ticket.created_at, author: tr("Vous", "You") }} canReply={!closed} onReplied={() => void onChanged()} />
          {!closed ? (
            <div className="flex justify-end">
              <Button size="sm" variant="ghost" disabled={closing} onClick={() => void close()}>
                {tr("Fermer la demande (c'est réglé)", "Close the request (it's sorted)")}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">{tr("Demande fermée : ouvrez-en une nouvelle si besoin.", "Request closed: open a new one if needed.")}</p>
          )}
        </div>
      </details>
    </li>
  );
}
