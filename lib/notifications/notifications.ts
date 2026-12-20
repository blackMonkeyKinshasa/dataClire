import { createClient } from "@/lib/supabase/client";
import { numberLocale, tr } from "@/lib/i18n";
import { roleLabel } from "@/lib/monitoring/roles";
import { reportKindLabel } from "@/lib/collect/field-reports";

/**
 * Notifications centrales (ADR 0018) : la base les écrit (triggers), l'interface les met
 * en mots dans la langue choisie à partir de `kind` et `data`.
 * Tables et fonctions : supabase/migrations/20261223090000_notifications_social.sql.
 */

export type NotificationKind =
  | "publication.comment"
  | "publication.reply"
  | "publication.like"
  | "publication.new"
  | "publication.withdrawn"
  | "org.member_joined"
  | "org.role_changed"
  | "org.removed"
  | "org.verification"
  | "org.invitation"
  | "org.invitation_declined"
  | "support.reply"
  | "support.status"
  | "collect.query_answered"
  | "collect.field_report"
  | "budget.mission_expense"
  | "budget.mission_report";

export type AppNotification = {
  id: string;
  org_id: string | null;
  kind: NotificationKind | string;
  subject_id: string | null;
  data: Record<string, unknown>;
  link: string | null;
  count: number;
  read_at: string | null;
  created_at: string;
};

export type NotificationGroup = "publications" | "organisation" | "support" | "collect";

/** Les réglages : par famille, avec les types qu'elle couvre. */
export const NOTIFICATION_SETTINGS: { kind: NotificationKind; group: NotificationGroup }[] = [
  { kind: "publication.comment", group: "publications" },
  { kind: "publication.reply", group: "publications" },
  { kind: "publication.like", group: "publications" },
  { kind: "publication.new", group: "publications" },
  { kind: "publication.withdrawn", group: "publications" },
  { kind: "org.member_joined", group: "organisation" },
  { kind: "org.role_changed", group: "organisation" },
  { kind: "org.removed", group: "organisation" },
  { kind: "org.verification", group: "organisation" },
  { kind: "org.invitation_declined", group: "organisation" },
  { kind: "support.reply", group: "support" },
  { kind: "support.status", group: "support" },
  { kind: "collect.query_answered", group: "collect" },
  { kind: "collect.field_report", group: "collect" },
  { kind: "budget.mission_expense", group: "collect" },
  { kind: "budget.mission_report", group: "collect" },
];

/** Invitation à rejoindre une organisation : toujours reçue (pas de réglage), à accepter ou refuser. */
export const INVITATION_KIND = "org.invitation";

export function groupOf(kind: string): NotificationGroup {
  return NOTIFICATION_SETTINGS.find((item) => item.kind === kind)?.group ?? "organisation";
}

export function groupLabel(group: NotificationGroup | "all" | "unread"): string {
  switch (group) {
    case "all":
      return tr("Tout", "All");
    case "unread":
      return tr("Non lues", "Unread");
    case "publications":
      return "Publications";
    case "organisation":
      return tr("Organisation", "Organisation");
    case "support":
      return tr("Assistance", "Support");
    default:
      return tr("Collecte", "Collection");
  }
}

/** Libellé du réglage (« Me prévenir quand… »). */
export function settingLabel(kind: NotificationKind): string {
  switch (kind) {
    case "publication.comment":
      return tr("quelqu'un commente une de mes publications", "someone comments on one of my publications");
    case "publication.reply":
      return tr("on répond à mon commentaire", "someone replies to my comment");
    case "publication.like":
      return tr("quelqu'un aime une de mes publications", "someone likes one of my publications");
    case "publication.new":
      return tr("mon organisation publie un rapport", "my organisation publishes a report");
    case "publication.withdrawn":
      return tr("un administrateur retire ma publication", "an admin withdraws my publication");
    case "org.member_joined":
      return tr("un membre rejoint l'organisation (administrateurs)", "a member joins the organisation (admins)");
    case "org.role_changed":
      return tr("mon rôle change", "my role changes");
    case "org.removed":
      return tr("je suis retiré d'une organisation", "I am removed from an organisation");
    case "org.verification":
      return tr("la vérification de l'organisation est décidée (administrateurs)", "the organisation's verification is decided (admins)");
    case "org.invitation_declined":
      return tr("une personne refuse mon invitation (administrateurs)", "someone declines my invitation (admins)");
    case "support.reply":
      return tr("l'équipe DataClira répond à ma demande", "the DataClira team answers my request");
    case "support.status":
      return tr("ma demande change d'état", "my request changes status");
    case "budget.mission_report":
      return tr("un superviseur envoie un rapport de mission", "a supervisor sends a mission report");
    case "budget.mission_expense":
      return tr("un superviseur déclare une dépense de mission", "a supervisor declares a mission expense");
    case "collect.field_report":
      return tr("le terrain envoie un signalement (refus, absence, accès…)", "the field sends a report (refusal, absence, access…)");
    default:
      return tr("un enquêteur répond à une demande de correction", "an enumerator answers a correction request");
  }
}

const text = (value: unknown) => (typeof value === "string" ? value : "");
const number = (value: unknown) => (typeof value === "number" ? value : Number(value) || 0);

function ticketStatus(status: string) {
  switch (status) {
    case "in_progress":
      return tr("en cours", "in progress");
    case "waiting":
      return tr("en attente de votre réponse", "waiting for your answer");
    case "resolved":
      return tr("résolue", "resolved");
    case "closed":
      return tr("fermée", "closed");
    default:
      return tr("ouverte", "open");
  }
}

/** Phrase principale et détail d'une notification. */
export function notificationText(item: Pick<AppNotification, "kind" | "data" | "count">): { title: string; detail?: string } {
  const data = item.data ?? {};
  const title = text(data.title);
  const actor = text(data.actor) || tr("Quelqu'un", "Someone");
  const org = text(data.org);
  const others = item.count - 1;
  switch (item.kind) {
    case "publication.comment":
      return {
        title:
          others > 0
            ? tr(`${actor} et ${others} autre(s) ont commenté « ${title} »`, `${actor} and ${others} other(s) commented on “${title}”`)
            : tr(`${actor} a commenté « ${title} »`, `${actor} commented on “${title}”`),
        detail: text(data.excerpt) || undefined,
      };
    case "publication.reply":
      return {
        title: tr(`${actor} a répondu à votre commentaire sur « ${title} »`, `${actor} replied to your comment on “${title}”`),
        detail: text(data.excerpt) || undefined,
      };
    case "publication.like": {
      const likes = Math.max(number(data.likes), item.count);
      return {
        title:
          likes > 1
            ? tr(`${actor} et ${likes - 1} autre(s) aiment « ${title} »`, `${actor} and ${likes - 1} other(s) like “${title}”`)
            : tr(`${actor} aime « ${title} »`, `${actor} likes “${title}”`),
      };
    }
    case "publication.new":
      return {
        title: tr(`Nouvelle publication de ${org || "votre organisation"} : « ${title} »`, `New publication from ${org || "your organisation"}: “${title}”`),
        detail: tr(`Par ${actor}`, `By ${actor}`),
      };
    case "publication.withdrawn":
      return { title: tr(`${actor} a retiré votre publication « ${title} »`, `${actor} withdrew your publication “${title}”`) };
    case "org.member_joined":
      return {
        title: tr(`${actor} a rejoint ${org}`, `${actor} joined ${org}`),
        detail: tr(`Rôle : ${roleLabel(text(data.role))}`, `Role: ${roleLabel(text(data.role))}`),
      };
    case "org.role_changed":
      return {
        title: tr(`Votre rôle dans ${org} : ${roleLabel(text(data.role))}`, `Your role in ${org}: ${roleLabel(text(data.role))}`),
        detail: data.previous ? tr(`Avant : ${roleLabel(text(data.previous))}`, `Before: ${roleLabel(text(data.previous))}`) : undefined,
      };
    case "org.removed":
      return { title: tr(`Vous ne faites plus partie de ${org}`, `You are no longer a member of ${org}`) };
    case "org.verification": {
      const status = text(data.status);
      return {
        title:
          status === "approved"
            ? tr(`${org} est maintenant vérifiée`, `${org} is now verified`)
            : status === "revoked"
              ? tr(`La vérification de ${org} a été retirée`, `${org}'s verification was revoked`)
              : tr(`La demande de vérification de ${org} est refusée`, `${org}'s verification request was declined`),
        detail: text(data.note) || undefined,
      };
    }
    case "org.invitation":
      return {
        title: tr(`${org} vous invite à rejoindre l'organisation`, `${org} invites you to join the organisation`),
        detail: tr(
          `Comme ${roleLabel(text(data.role)).toLowerCase()}${text(data.by) ? `, de la part de ${text(data.by)}` : ""}.`,
          `As ${roleLabel(text(data.role)).toLowerCase()}${text(data.by) ? `, from ${text(data.by)}` : ""}.`,
        ),
      };
    case "org.invitation_declined":
      return { title: tr(`${text(data.email)} a refusé de rejoindre ${org}`, `${text(data.email)} declined to join ${org}`) };
    case "support.reply":
      return {
        title:
          item.count > 1
            ? tr(`${item.count} réponses de l'équipe DataClira à « ${title} »`, `${item.count} answers from the DataClira team to “${title}”`)
            : tr(`L'équipe DataClira a répondu à « ${title} »`, `The DataClira team answered “${title}”`),
      };
    case "support.status":
      return { title: tr(`Votre demande « ${title} » est ${ticketStatus(text(data.status))}`, `Your request “${title}” is ${ticketStatus(text(data.status))}`) };
    case "collect.query_answered":
      return {
        title:
          item.count > 1
            ? tr(`${item.count} corrections à valider dans « ${text(data.survey)} »`, `${item.count} corrections to review in “${text(data.survey)}”`)
            : tr(`Une correction est à valider dans « ${text(data.survey)} »`, `A correction is waiting for review in “${text(data.survey)}”`),
      };
    case "collect.field_report":
      return {
        title:
          item.count > 1
            ? tr(`${item.count} signalements du terrain dans « ${text(data.survey)} »`, `${item.count} field reports in “${text(data.survey)}”`)
            : tr(`Signalement du terrain dans « ${text(data.survey)} »`, `Field report in “${text(data.survey)}”`),
        detail: reportKindLabel(text(data.kind)),
      };
    case "budget.mission_report":
      return {
        title:
          item.count > 1
            ? tr(`${item.count} rapports à examiner pour la mission « ${text(data.mission)} »`, `${item.count} reports to review for the mission “${text(data.mission)}”`)
            : tr(`Rapport de mission à examiner : « ${text(data.mission)} »`, `Mission report to review: “${text(data.mission)}”`),
        detail: text(data.kind) === "final" ? tr("Rapport final", "Final report") : tr("Rapport intermédiaire", "Interim report"),
      };
    case "budget.mission_expense":
      return {
        title:
          item.count > 1
            ? tr(`${item.count} dépenses à examiner pour la mission « ${text(data.mission)} »`, `${item.count} expenses to review for the mission “${text(data.mission)}”`)
            : tr(`Dépense à examiner pour la mission « ${text(data.mission)} »`, `Expense to review for the mission “${text(data.mission)}”`),
      };
    default:
      return { title: tr("Nouvelle activité", "New activity") };
  }
}

/** « il y a 5 min », « hier »… */
export function timeAgo(iso: string, now = Date.now()): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const format = new Intl.RelativeTimeFormat(numberLocale(), { numeric: "auto", style: "short" });
  const abs = Math.abs(seconds);
  if (abs < 60) return format.format(0, "second");
  if (abs < 3600) return format.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return format.format(Math.round(seconds / 3600), "hour");
  if (abs < 86400 * 30) return format.format(Math.round(seconds / 86400), "day");
  return new Intl.DateTimeFormat(numberLocale(), { dateStyle: "medium" }).format(new Date(iso));
}

/** Aujourd'hui / Cette semaine / Plus ancien, pour couper la liste. */
export function dayBucket(iso: string, now = Date.now()): "today" | "week" | "older" {
  const date = new Date(iso);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (date.getTime() >= start.getTime()) return "today";
  if (now - date.getTime() < 7 * 86400 * 1000) return "week";
  return "older";
}

/** Lien interne seulement (jamais une adresse externe ni javascript:). */
export function safeLink(link: string | null): string | null {
  return link && /^\/(?!\/)[A-Za-z0-9/_#?=&%.-]*$/.test(link) ? link : null;
}

const COLUMNS = "id, org_id, kind, subject_id, data, link, count, read_at, created_at";

export async function listNotifications(limit = 50): Promise<AppNotification[]> {
  const { data, error } = await createClient().from("notifications").select(COLUMNS).order("created_at", { ascending: false }).limit(limit);
  if (error) throw error;
  return (data ?? []) as AppNotification[];
}

export async function unreadCount(): Promise<number> {
  const { data, error } = await createClient().rpc("unread_notification_count");
  if (error) throw error;
  return Number(data) || 0;
}

export async function markRead(ids?: string[]) {
  const { error } = await createClient().rpc("mark_notifications_read", { p_ids: ids ?? null });
  if (error) throw error;
}

export async function deleteNotification(id: string) {
  const { error } = await createClient().from("notifications").delete().eq("id", id);
  if (error) throw error;
}

/** Réponse à une invitation reçue en notification ; la base retire la notification. */
export async function answerInvitation(invitation: string, accept: boolean) {
  const { error } = await createClient().rpc(accept ? "accept_invitation" : "decline_invitation", { p_invitation: invitation });
  if (error) throw error;
}

export async function mutedKinds(): Promise<string[]> {
  const { data } = await createClient().from("notification_preferences").select("muted").maybeSingle();
  return (data?.muted as string[] | undefined) ?? [];
}

export async function setMuted(kinds: string[]) {
  const { data, error } = await createClient().rpc("set_notification_muted", { p_kinds: kinds });
  if (error) throw error;
  return (data as string[]) ?? [];
}

/** Petit bus local : la cloche se met à jour quand la page des notifications change quelque chose. */
export const NOTIFICATIONS_CHANGED = "dataclira:notifications-changed";
export function announceNotificationsChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
}
