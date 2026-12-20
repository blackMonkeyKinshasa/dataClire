import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";

/**
 * Tickets d'assistance (ADR 0017) : tout compte écrit à l'équipe DataClira pour signaler
 * un problème, demander une fonctionnalité ou un graphique ; l'équipe répond dans /admin.
 * Tables et fonctions : supabase/migrations/20261222090000_team_support_budget.sql.
 */

export type TicketKind = "bug" | "feature" | "chart" | "question" | "account" | "other";
export type TicketStatus = "open" | "in_progress" | "waiting" | "resolved" | "closed";
export type TicketPriority = "low" | "normal" | "high" | "urgent";

export const TICKET_KINDS: TicketKind[] = ["bug", "feature", "chart", "question", "account", "other"];
export const TICKET_STATUSES: TicketStatus[] = ["open", "in_progress", "waiting", "resolved", "closed"];
export const TICKET_PRIORITIES: TicketPriority[] = ["low", "normal", "high", "urgent"];

export type Ticket = {
  id: string;
  number: number;
  kind: TicketKind;
  title: string;
  body: string;
  page: string | null;
  status: TicketStatus;
  priority: TicketPriority;
  awaiting_staff: boolean;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
};

export type StaffTicket = Ticket & {
  author_name: string | null;
  author_email: string | null;
  org_name: string | null;
  assigned_name: string | null;
  messages: number;
  /** Ticket écrit par la personne de l'équipe elle-même : elle y répond en auteur. */
  is_mine: boolean;
};

export type TicketMessage = { id: number; from_staff: boolean; internal: boolean; body: string; created_at: string; author_name: string | null };

export function kindLabel(kind: TicketKind): string {
  switch (kind) {
    case "bug":
      return tr("Signaler un problème", "Report a problem");
    case "feature":
      return tr("Demander une fonctionnalité", "Request a feature");
    case "chart":
      return tr("Demander un graphique", "Request a chart");
    case "question":
      return tr("Poser une question", "Ask a question");
    case "account":
      return tr("Compte ou organisation", "Account or organisation");
    default:
      return tr("Autre", "Other");
  }
}

export function kindHint(kind: TicketKind): string {
  switch (kind) {
    case "bug":
      return tr("Ce que vous faisiez, ce qui s'est passé, ce que vous attendiez.", "What you were doing, what happened, what you expected.");
    case "feature":
      return tr("Le besoin, pour qui, et ce que cela vous ferait gagner.", "The need, for whom, and what it would save you.");
    case "chart":
      return tr("Le graphique voulu, les variables (sans données nominatives) et la question qu'il doit éclairer.", "The chart you want, the variables (no personal data) and the question it should answer.");
    default:
      return tr("Décrivez votre demande. N'envoyez jamais de données de répondants.", "Describe your request. Never send respondent data.");
  }
}

export function statusLabel(status: TicketStatus): string {
  switch (status) {
    case "open":
      return tr("Ouvert", "Open");
    case "in_progress":
      return tr("En cours", "In progress");
    case "waiting":
      return tr("En attente de votre réponse", "Waiting for your reply");
    case "resolved":
      return tr("Résolu", "Resolved");
    default:
      return tr("Fermé", "Closed");
  }
}

export function priorityLabel(priority: TicketPriority): string {
  switch (priority) {
    case "low":
      return tr("Basse", "Low");
    case "high":
      return tr("Haute", "High");
    case "urgent":
      return tr("Urgente", "Urgent");
    default:
      return tr("Normale", "Normal");
  }
}

/** Couleur d'état (toujours avec un libellé). */
export function statusTone(status: TicketStatus): "ok" | "warning" | "info" {
  if (status === "resolved" || status === "closed") return "ok";
  if (status === "waiting") return "warning";
  return "info";
}

/** Chemin de la page d'où vient la demande (jamais l'adresse complète : ni domaine ni paramètres). */
export function safePagePath(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, "https://local.invalid");
    const path = url.pathname.slice(0, 300);
    return /^\/[^\s]*$/.test(path) ? path : null;
  } catch {
    return null;
  }
}

/** Contrôle du formulaire avant envoi (mêmes bornes que la base). */
export function ticketProblems(input: { title: string; body: string }): string[] {
  const problems: string[] = [];
  const title = input.title.trim();
  const body = input.body.trim();
  if (title.length < 3) problems.push(tr("Le titre doit faire au moins 3 caractères.", "The title needs at least 3 characters."));
  if (title.length > 160) problems.push(tr("Le titre fait au plus 160 caractères.", "The title is at most 160 characters."));
  if (!body) problems.push(tr("Décrivez votre demande.", "Describe your request."));
  if (body.length > 5000) problems.push(tr("La description fait au plus 5 000 caractères.", "The description is at most 5,000 characters."));
  return problems;
}

/** Message lisible pour une erreur Postgres levée par les fonctions d'assistance. */
export function supportError(error: { message?: string; code?: string } | null): string {
  if (!error) return "";
  if (error.code === "54000") return error.message ?? tr("Trop de demandes, réessayez plus tard.", "Too many requests, try later.");
  if (error.code === "42501") return tr("Connectez-vous avec votre compte pour écrire à l'assistance.", "Sign in with your account to contact support.");
  return error.message || tr("Envoi impossible.", "Could not send.");
}

const TICKET_COLUMNS = "id, number, kind, title, body, page, status, priority, awaiting_staff, created_at, updated_at, resolved_at";

export async function myTickets(): Promise<Ticket[] | null> {
  const { data, error } = await createClient().from("support_tickets").select(TICKET_COLUMNS).order("updated_at", { ascending: false }).limit(200);
  return error ? null : ((data ?? []) as Ticket[]);
}

export async function createTicket(input: { kind: TicketKind; title: string; body: string; org: string | null; page: string | null }) {
  return createClient().rpc("create_support_ticket", {
    p_kind: input.kind,
    p_title: input.title.trim(),
    p_body: input.body.trim(),
    p_org: input.org,
    p_page: safePagePath(input.page),
  });
}

export async function ticketThread(ticket: string): Promise<TicketMessage[]> {
  const { data } = await createClient().rpc("support_ticket_thread", { p_ticket: ticket });
  return (data ?? []) as TicketMessage[];
}

export async function replyTicket(ticket: string, body: string, internal = false) {
  return createClient().rpc("reply_support_ticket", { p_ticket: ticket, p_body: body.trim(), p_internal: internal });
}

export async function closeMyTicket(ticket: string) {
  return createClient().rpc("close_my_support_ticket", { p_ticket: ticket });
}

export async function platformTickets(): Promise<StaffTicket[] | null> {
  const { data, error } = await createClient().rpc("platform_support_tickets", { p_limit: 500 });
  return error ? null : ((data ?? []) as StaffTicket[]);
}

export async function platformUpdateTicket(ticket: string, patch: { status?: TicketStatus; priority?: TicketPriority; assignToMe?: boolean }) {
  return createClient().rpc("platform_update_ticket", {
    p_ticket: ticket,
    p_status: patch.status ?? null,
    p_priority: patch.priority ?? null,
    p_assign_to_me: patch.assignToMe ?? null,
  });
}

/** Chiffres de la file : à traiter, attente de l'équipe, délai médian de résolution (heures). */
export function ticketStats(list: Array<Pick<StaffTicket, "status" | "awaiting_staff" | "kind" | "created_at" | "resolved_at">>) {
  const open = list.filter((ticket) => ticket.status !== "resolved" && ticket.status !== "closed");
  const hours = list
    .filter((ticket) => ticket.resolved_at)
    .map((ticket) => (Date.parse(ticket.resolved_at!) - Date.parse(ticket.created_at)) / 3_600_000)
    .filter((value) => Number.isFinite(value) && value >= 0)
    .sort((a, b) => a - b);
  const median = hours.length ? (hours.length % 2 ? hours[(hours.length - 1) / 2] : (hours[hours.length / 2 - 1] + hours[hours.length / 2]) / 2) : null;
  const byKind = Object.fromEntries(TICKET_KINDS.map((kind) => [kind, list.filter((ticket) => ticket.kind === kind).length])) as Record<TicketKind, number>;
  return {
    open: open.length,
    awaitingStaff: open.filter((ticket) => ticket.awaiting_staff).length,
    resolved: list.length - open.length,
    medianHours: median,
    byKind,
  };
}
