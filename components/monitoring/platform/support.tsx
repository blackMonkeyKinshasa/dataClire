"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { RefreshCw, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ChartCard, Kpi, KpiStrip, ShareBar } from "@/components/monitoring/charts";
import { StatusPill, fmt } from "@/components/monitoring/ui";
import { TicketThread } from "@/components/support/ticket-thread";
import {
  TICKET_KINDS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  kindLabel,
  platformTickets,
  platformUpdateTicket,
  priorityLabel,
  statusLabel,
  statusTone,
  supportError,
  ticketStats,
  type StaffTicket,
  type TicketKind,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/support/tickets";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Filter = "todo" | "all" | TicketStatus;

/**
 * File des tickets d'assistance (ADR 0017). Lecture : toute l'équipe DataClira ; réponse,
 * statut, priorité : support et superadmin. Les tickets qui attendent l'équipe passent en tête.
 */
export function PlatformSupport({ canAct, onCount }: { canAct: boolean; onCount?: (waiting: number) => void }) {
  const id = useId();
  const [tickets, setTickets] = useState<StaffTicket[] | null>(null);
  const [filter, setFilter] = useState<Filter>("todo");
  const [kind, setKind] = useState<TicketKind | "">("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const list = await platformTickets();
    setLoading(false);
    setTickets(list ?? []);
    if (list) onCount?.(ticketStats(list).awaitingStaff);
  }, [onCount]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const stats = useMemo(() => ticketStats(tickets ?? []), [tickets]);
  // Le ticket déplié reste affiché même s'il sort du filtre (ex. passé à « Résolu »).
  const shown = (tickets ?? []).filter(
    (ticket) =>
      ticket.id === openId ||
      ((filter === "all" || (filter === "todo" ? ticket.status !== "resolved" && ticket.status !== "closed" : ticket.status === filter)) &&
        (!kind || ticket.kind === kind)),
  );

  async function update(ticket: StaffTicket, patch: { status?: TicketStatus; priority?: TicketPriority; assignToMe?: boolean }, done: string) {
    const { error } = await platformUpdateTicket(ticket.id, patch);
    if (error) return toast.error(supportError(error));
    toast.success(done);
    await load();
  }

  if (!tickets) return <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>;

  return (
    <div className="space-y-6">
      <KpiStrip label={tr("Chiffres de l'assistance", "Support figures")}>
        <Kpi label={tr("Tickets ouverts", "Open tickets")} value={fmt.n(stats.open)} />
        <Kpi
          label={tr("En attente de l'équipe", "Waiting for the team")}
          value={fmt.n(stats.awaitingStaff)}
          hint={tr("dernier message de l'utilisateur, sans réponse", "user wrote last, no answer yet")}
          status={stats.awaitingStaff ? "warning" : "ok"}
        />
        <Kpi label={tr("Résolus ou fermés", "Resolved or closed")} value={fmt.n(stats.resolved)} />
        <Kpi
          label={tr("Délai médian de résolution", "Median time to resolve")}
          value={stats.medianHours == null ? "—" : stats.medianHours < 48 ? tr(`${Math.round(stats.medianHours)} h`, `${Math.round(stats.medianHours)} h`) : tr(`${Math.round(stats.medianHours / 24)} j`, `${Math.round(stats.medianHours / 24)} d`)}
        />
      </KpiStrip>

      <ChartCard
        title={tr("Demandes par type", "Requests by type")}
        why={tr("Les demandes de graphiques et de fonctionnalités nourrissent la feuille de route ; les problèmes passent d'abord.", "Chart and feature requests feed the roadmap; problems come first.")}
      >
        <ShareBar label={tr("Types", "Types")} parts={TICKET_KINDS.map((item) => ({ label: kindLabel(item), value: stats.byKind[item] }))} />
      </ChartCard>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor={`${id}-status`} className="mb-1 block text-xs font-semibold text-muted-foreground">{tr("État", "Status")}</label>
          <select id={`${id}-status`} value={filter} onChange={(event) => setFilter(event.target.value as Filter)} className="h-11 rounded-lg border border-border bg-card px-3 text-sm">
            <option value="todo">{tr("À traiter", "To handle")}</option>
            <option value="all">{tr("Tous", "All")}</option>
            {TICKET_STATUSES.map((status) => (
              <option key={status} value={status}>{statusLabel(status)}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-kind`} className="mb-1 block text-xs font-semibold text-muted-foreground">{tr("Type", "Type")}</label>
          <select id={`${id}-kind`} value={kind} onChange={(event) => setKind(event.target.value as TicketKind | "")} className="h-11 rounded-lg border border-border bg-card px-3 text-sm">
            <option value="">{tr("Tous les types", "All types")}</option>
            {TICKET_KINDS.map((item) => (
              <option key={item} value={item}>{kindLabel(item)}</option>
            ))}
          </select>
        </div>
        <Button variant="outline" size="icon" className="ml-auto" disabled={loading} onClick={() => void load()} aria-label={tr("Actualiser les tickets", "Refresh tickets")}>
          <RefreshCw className={loading ? "animate-spin motion-reduce:animate-none" : undefined} aria-hidden />
        </Button>
      </div>

      {shown.length === 0 ? (
        <EmptyState compact title={tr("Aucun ticket ici", "No ticket here")} description={tr("Changez le filtre pour voir les autres tickets.", "Change the filter to see other tickets.")} />
      ) : (
        <ul className="space-y-2" aria-label={tr("Tickets", "Tickets")}>
          {shown.map((ticket) => {
            const open = openId === ticket.id;
            return (
              <li key={ticket.id} className="rounded-xl border border-border bg-card" data-testid="staff-ticket">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpenId(open ? null : ticket.id)}
                  className="flex min-h-14 w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-muted/50"
                >
                  <span className="min-w-0">
                    <span className="font-semibold">{ticket.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      #{ticket.number} · {kindLabel(ticket.kind)} · {ticket.author_name || ticket.author_email || tr("compte supprimé", "deleted account")}
                      {ticket.org_name ? ` · ${ticket.org_name}` : ""} · {fmt.date(ticket.updated_at)}
                      {ticket.assigned_name ? ` · ${tr("suivi par", "handled by")} ${ticket.assigned_name}` : ""}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-3 text-xs">
                    {ticket.awaiting_staff && ticket.status !== "closed" ? <StatusPill status="warning" label={tr("À répondre", "Needs answer")} /> : null}
                    <span className={cn(ticket.priority === "urgent" || ticket.priority === "high" ? "font-semibold" : "text-muted-foreground")}>
                      {tr("Priorité", "Priority")} : {priorityLabel(ticket.priority)}
                    </span>
                    <StatusPill status={statusTone(ticket.status)} label={statusLabel(ticket.status)} />
                  </span>
                </button>
                {open ? (
                  <div className="space-y-4 border-t border-border px-4 py-4">
                    {ticket.page ? <p className="text-xs text-muted-foreground">{tr(`Envoyé depuis ${ticket.page}`, `Sent from ${ticket.page}`)}</p> : null}
                    {canAct ? (
                      <div className="flex flex-wrap items-end gap-3">
                        <div>
                          <label htmlFor={`${id}-${ticket.id}-status`} className="mb-1 block text-xs font-semibold text-muted-foreground">{tr("État", "Status")}</label>
                          <select
                            id={`${id}-${ticket.id}-status`}
                            value={ticket.status}
                            onChange={(event) => void update(ticket, { status: event.target.value as TicketStatus }, tr("État mis à jour.", "Status updated."))}
                            className="h-11 rounded-lg border border-border bg-background px-3 text-sm"
                          >
                            {TICKET_STATUSES.map((status) => (
                              <option key={status} value={status}>{statusLabel(status)}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor={`${id}-${ticket.id}-priority`} className="mb-1 block text-xs font-semibold text-muted-foreground">{tr("Priorité", "Priority")}</label>
                          <select
                            id={`${id}-${ticket.id}-priority`}
                            value={ticket.priority}
                            onChange={(event) => void update(ticket, { priority: event.target.value as TicketPriority }, tr("Priorité mise à jour.", "Priority updated."))}
                            className="h-11 rounded-lg border border-border bg-background px-3 text-sm"
                          >
                            {TICKET_PRIORITIES.map((priority) => (
                              <option key={priority} value={priority}>{priorityLabel(priority)}</option>
                            ))}
                          </select>
                        </div>
                        <Button variant="outline" onClick={() => void update(ticket, { assignToMe: true }, tr("Ticket pris en charge.", "Ticket taken."))}>
                          <UserCheck aria-hidden />
                          {tr("Je m'en occupe", "I'll take it")}
                        </Button>
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">{tr("Lecture seule (rôle observateur).", "Read-only (observer role).")}</p>
                    )}
                    {ticket.is_mine ? (
                      <p className="text-xs text-muted-foreground">
                        {tr("Votre propre demande : vous y répondez en tant qu'auteur, depuis la page Assistance.", "Your own request: you answer it as its author, from the Support page.")}
                      </p>
                    ) : null}
                    <TicketThread
                      key={ticket.id + ticket.updated_at}
                      ticketId={ticket.id}
                      opening={{ body: ticket.body, created_at: ticket.created_at, author: ticket.author_name || ticket.author_email }}
                      staff={!ticket.is_mine}
                      canReply={canAct && !ticket.is_mine && ticket.status !== "closed"}
                      onReplied={() => void load()}
                    />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
