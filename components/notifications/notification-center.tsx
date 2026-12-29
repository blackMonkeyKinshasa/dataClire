"use client";

import { useCallback, useEffect, useId, useState, useSyncExternalStore, type CSSProperties } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { useRouter } from "next/navigation";
import { ArrowLeft, BookOpenText, Building2, CheckCheck, ClipboardList, LifeBuoy, Settings2, Trash2, X, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/empty-state";
import { tr } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import {
  announceNotificationsChanged,
  answerInvitation,
  INVITATION_KIND,
  dayBucket,
  deleteNotification,
  groupLabel,
  groupOf,
  listNotifications,
  markRead,
  mutedKinds,
  NOTIFICATION_SETTINGS,
  notificationText,
  safeLink,
  setMuted,
  settingLabel,
  timeAgo,
  type AppNotification,
  type NotificationGroup,
} from "@/lib/notifications/notifications";
import { ORGS_CHANGED } from "@/lib/cloud/orgs-events";
import { cn } from "@/lib/utils";

const GROUP_ICON: Record<NotificationGroup, LucideIcon> = {
  publications: BookOpenText,
  organisation: Building2,
  support: LifeBuoy,
  collect: ClipboardList,
};

type Filter = "all" | "unread" | NotificationGroup;
const FILTERS: Filter[] = ["all", "unread", "publications", "organisation", "support", "collect"];
const GROUPS: NotificationGroup[] = ["publications", "organisation", "support", "collect"];

// ---------------------------------------------------------------------------
// Ouverture du panneau : un seul panneau pour toute l'application (AppShell), ouvert
// par la cloche du menu, qu'elle soit dans le menu fixe ou dans le tiroir du téléphone.
// ---------------------------------------------------------------------------
const PANEL_EVENT = "dataclira-notification-panel";
let panelOpen = false;

function subscribePanel(onChange: () => void) {
  window.addEventListener(PANEL_EVENT, onChange);
  return () => window.removeEventListener(PANEL_EVENT, onChange);
}

export function setNotificationPanel(open: boolean) {
  if (panelOpen === open) return;
  panelOpen = open;
  window.dispatchEvent(new Event(PANEL_EVENT));
}

export function useNotificationPanelOpen() {
  return useSyncExternalStore(
    subscribePanel,
    () => panelOpen,
    () => false,
  );
}

export const NOTIFICATION_PANEL_ID = "notification-panel";

/**
 * Panneau des notifications, déplié juste à droite du menu (ADR 0018) : titre, bouton
 * « Réglages » et la liste ; « Réglages » remplace la liste par les cases à cocher, dans
 * le même panneau, avec un retour. `<dialog>` modal : page inerte, Échap, focus rendu à
 * la cloche ; un clic hors du panneau le ferme.
 */
export function NotificationPanelHost({ navWidth }: { navWidth: number }) {
  const open = useNotificationPanelOpen();
  const [view, setView] = useState<"list" | "settings">("list");
  const titleId = useId();
  if (!open) return null;
  const close = () => {
    setView("list");
    setNotificationPanel(false);
  };
  const settings = view === "settings";
  return (
    <Modal
      id={NOTIFICATION_PANEL_ID}
      labelledBy={titleId}
      closedBy="any"
      onDismiss={close}
      className="notif-panel no-print"
      // Largeur du menu fixe : le panneau se déplie juste à sa droite (0 sur téléphone).
      style={{ "--nav-width": `${navWidth}px` } as CSSProperties}
    >
      <div className="flex h-full flex-col border-r border-border bg-sidebar shadow-xl" data-testid="notification-panel">
        <header className="flex items-center gap-1 border-b border-border px-3 py-3">
          {settings && (
            <button
              type="button"
              onClick={() => setView("list")}
              aria-label={tr("Retour aux notifications", "Back to notifications")}
              data-tip={tr("Retour", "Back")}
              className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground pointer-coarse:size-11"
            >
              <ArrowLeft className="size-4" aria-hidden />
            </button>
          )}
          <h2 id={titleId} className={cn("min-w-0 flex-1 truncate text-base font-semibold", !settings && "pl-1")}>
            {settings ? tr("Réglages des notifications", "Notification settings") : "Notifications"}
          </h2>
          {!settings && (
            <button
              type="button"
              onClick={() => setView("settings")}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground pointer-coarse:min-h-11"
            >
              <Settings2 className="size-4" aria-hidden />
              {tr("Réglages", "Settings")}
            </button>
          )}
          <button
            type="button"
            onClick={close}
            data-autofocus
            aria-label={tr("Fermer les notifications", "Close notifications")}
            data-tip={tr("Fermer", "Close")}
            className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground pointer-coarse:size-11"
          >
            <X className="size-4" aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {settings ? <NotificationSettings compact /> : <NotificationFeed compact onNavigate={close} />}
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Liste
// ---------------------------------------------------------------------------

/** Filtres, « Tout marquer comme lu » et notifications rangées par jour. */
export function NotificationFeed({ compact = false, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
  const router = useRouter();
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  const refresh = useCallback(async () => {
    try {
      setItems(await listNotifications(200));
    } catch {
      setItems([]);
      toast.error(tr("Notifications indisponibles pour l'instant.", "Notifications unavailable for now."));
    }
  }, []);

  useEffect(() => {
    // Chargement au montage du panneau ou de la page.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  async function readAll() {
    try {
      await markRead();
      setItems((list) => list?.map((item) => ({ ...item, read_at: item.read_at ?? new Date().toISOString() })) ?? null);
      announceNotificationsChanged();
      toast.success(tr("Tout est marqué comme lu.", "Everything marked as read."));
    } catch {
      toast.error(tr("Action impossible, réessayez.", "Could not do that, try again."));
    }
  }

  async function open(item: AppNotification) {
    if (!item.read_at) {
      await markRead([item.id]).catch(() => undefined);
      announceNotificationsChanged();
    }
    const link = safeLink(item.link);
    if (link) {
      onNavigate?.();
      router.push(link);
    } else setItems((list) => list?.map((entry) => (entry.id === item.id ? { ...entry, read_at: new Date().toISOString() } : entry)) ?? null);
  }

  async function answer(item: AppNotification, accept: boolean) {
    const invitation = typeof item.data?.invitation === "string" ? item.data.invitation : item.subject_id;
    const org = typeof item.data?.org === "string" ? item.data.org : "";
    if (!invitation) return;
    try {
      await answerInvitation(invitation, accept);
      toast.success(accept ? tr(`Vous avez rejoint ${org}.`, `You joined ${org}.`) : tr(`Invitation de ${org} refusée.`, `Invitation from ${org} declined.`));
      if (accept) window.dispatchEvent(new Event(ORGS_CHANGED));
    } catch {
      toast.error(tr("Invitation expirée ou retirée.", "Invitation expired or withdrawn."));
    }
    // Réponse donnée (ou invitation plus valable) : la base a retiré la notification.
    await refresh();
    announceNotificationsChanged();
  }

  async function remove(item: AppNotification) {
    try {
      await deleteNotification(item.id);
      setItems((list) => list?.filter((entry) => entry.id !== item.id) ?? null);
      announceNotificationsChanged();
    } catch {
      toast.error(tr("Suppression impossible.", "Could not delete."));
    }
  }

  const all = items ?? [];
  const unread = all.filter((item) => !item.read_at).length;
  const count = (key: Filter) => (key === "all" ? all.length : key === "unread" ? unread : all.filter((item) => groupOf(item.kind) === key).length);
  const shown = all.filter((item) => (filter === "all" ? true : filter === "unread" ? !item.read_at : groupOf(item.kind) === filter));
  const buckets = (["today", "week", "older"] as const)
    .map((bucket) => ({ bucket, list: shown.filter((item) => dayBucket(item.created_at) === bucket) }))
    .filter((entry) => entry.list.length > 0);
  const bucketLabel = { today: tr("Aujourd'hui", "Today"), week: tr("Cette semaine", "This week"), older: tr("Plus ancien", "Older") };
  const pad = compact ? "px-3" : "";

  return (
    <div className={cn("space-y-4", compact && "py-3")}>
      <div className={cn("flex flex-wrap items-center justify-between gap-2", pad)}>
        <p className="text-sm text-muted-foreground" role="status">
          {items === null
            ? tr("Chargement…", "Loading…")
            : unread > 0
              ? tr(`${unread} non lue(s) sur ${all.length}`, `${unread} unread of ${all.length}`)
              : tr("Vous êtes à jour.", "You're all caught up.")}
        </p>
        <button
          type="button"
          onClick={() => void readAll()}
          disabled={unread === 0}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-cyan-700 hover:bg-muted disabled:pointer-events-none disabled:text-muted-foreground disabled:opacity-60 dark:text-cyan-300 pointer-coarse:min-h-11"
        >
          <CheckCheck className="size-4" aria-hidden />
          {tr("Tout marquer comme lu", "Mark all as read")}
        </button>
      </div>

      <div className={cn("-mx-1 flex gap-1 overflow-x-auto px-1 pb-1", compact && "mx-0 flex-wrap overflow-visible px-3 pb-0")} role="group" aria-label={tr("Filtrer", "Filter")}>
        {FILTERS.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={cn(
              "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors pointer-coarse:min-h-11",
              filter === key
                ? "bg-cyan-500/12 text-cyan-800 dark:bg-cyan-400/10 dark:text-cyan-200"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {groupLabel(key)}
            <span className="text-xs tabular-nums opacity-70" aria-hidden>
              {count(key)}
            </span>
          </button>
        ))}
      </div>

      {items === null ? null : shown.length === 0 ? (
        <div className={pad}>
          <EmptyState
            compact
            title={filter === "unread" ? tr("Aucune notification non lue", "No unread notification") : tr("Aucune notification", "No notification")}
            description={tr(
              "Commentaires, « j'aime », nouveaux membres, réponses de l'équipe Moko : tout arrivera ici.",
              "Comments, likes, new members, answers from the Moko team: everything will show up here.",
            )}
          />
        </div>
      ) : (
        buckets.map(({ bucket, list }) => (
          <section key={bucket} aria-label={bucketLabel[bucket]} className="space-y-1.5">
            <h3 className={cn("text-xs font-semibold text-muted-foreground", pad)} aria-hidden>
              {bucketLabel[bucket]}
            </h3>
            <ul className={cn(!compact && "overflow-hidden rounded-xl border border-border bg-card", compact && "border-y border-border")}>
              {list.map((item) => (
                <NotificationRow
                  key={item.id}
                  item={item}
                  onOpen={() => void open(item)}
                  onRemove={() => void remove(item)}
                  onAnswer={item.kind === INVITATION_KIND ? (accept) => void answer(item, accept) : undefined}
                />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

function NotificationRow({
  item,
  onOpen,
  onRemove,
  onAnswer,
}: {
  item: AppNotification;
  onOpen: () => void;
  onRemove: () => void;
  onAnswer?: (accept: boolean) => void;
}) {
  const [answering, setAnswering] = useState(false);
  const group = groupOf(item.kind);
  const Icon = GROUP_ICON[group];
  const { title, detail } = notificationText(item);
  const unread = !item.read_at;
  return (
    <li
      className={cn("group relative flex gap-3 border-b border-border px-3 py-3 last:border-b-0", unread && "bg-cyan-500/5 dark:bg-cyan-400/5")}
      data-testid="notification"
    >
      <span
        className={cn(
          "mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg",
          unread ? "bg-cyan-500/12 text-cyan-700 dark:text-cyan-300" : "bg-muted text-muted-foreground",
        )}
        aria-hidden
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpen}
          className="block w-full text-left text-sm leading-5 after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-cyan-500"
        >
          {unread && <span className="sr-only">{tr("Non lue : ", "Unread: ")}</span>}
          <span className={unread ? "font-semibold" : undefined}>{title}</span>
        </button>
        {detail && <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{detail}</p>}
        {onAnswer && (
          <div className="relative z-10 mt-2 flex flex-wrap gap-2" role="group" aria-label={tr(`Répondre : ${title}`, `Answer: ${title}`)}>
            <Button
              size="sm"
              variant="accent"
              disabled={answering}
              onClick={() => {
                setAnswering(true);
                onAnswer(true);
              }}
            >
              {tr("Accepter", "Accept")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={answering}
              onClick={() => {
                setAnswering(true);
                onAnswer(false);
              }}
            >
              {tr("Refuser", "Decline")}
            </Button>
          </div>
        )}
        <p className="mt-1 text-xs text-muted-foreground">
          <time dateTime={item.created_at}>{timeAgo(item.created_at)}</time>
          {" · "}
          {groupLabel(group)}
        </p>
      </div>
      <div className="relative z-10 flex shrink-0 items-start gap-1">
        {unread && <span className="mt-2 size-2 rounded-sm bg-cyan-600 dark:bg-cyan-400" aria-hidden />}
        <button
          type="button"
          onClick={onRemove}
          aria-label={tr(`Supprimer : ${title}`, `Delete: ${title}`)}
          data-tip={tr("Supprimer", "Delete")}
          className="grid size-8 place-items-center rounded-md text-muted-foreground opacity-60 hover:bg-muted hover:text-foreground hover:opacity-100 focus-visible:opacity-100 pointer-coarse:size-11"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      </div>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Réglages
// ---------------------------------------------------------------------------

/** « Me prévenir quand… » : chaque type peut être coupé ; la case change tout de suite. */
export function NotificationSettings({ compact = false }: { compact?: boolean }) {
  const [muted, setMutedState] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    mutedKinds()
      .then(setMutedState)
      .catch(() => setMutedState([]));
  }, []);

  async function toggle(kind: string, on: boolean) {
    if (!muted) return;
    const previous = muted;
    const next = on ? muted.filter((item) => item !== kind) : [...muted, kind];
    setMutedState(next);
    setSaving(true);
    try {
      setMutedState(await setMuted(next));
      toast.success(tr("Réglage enregistré.", "Setting saved."));
    } catch {
      setMutedState(previous);
      toast.error(tr("Réglage non enregistré.", "Setting not saved."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={cn("space-y-4", compact && "px-3 py-4")}>
      <div>
        <p className="text-sm font-semibold">{tr("Me prévenir quand…", "Notify me when…")}</p>
        <DismissibleHint id="notification-prefs" variant="inline">
          {tr(
            "Décochez ce qui ne vous intéresse pas. Rien ne part par e-mail pour l'instant.",
            "Untick what you don't need. Nothing is sent by email for now.",
          )}
        </DismissibleHint>
      </div>
      <div className={cn("grid gap-4", compact ? "grid-cols-1" : "rounded-xl border border-border bg-card p-5 sm:grid-cols-2")}>
        {GROUPS.map((group) => {
          const Icon = GROUP_ICON[group];
          return (
            <fieldset
              key={group}
              className={cn("space-y-0.5", compact && "rounded-xl border border-border bg-card px-3 py-2.5")}
              disabled={muted === null}
              aria-busy={saving}
            >
              <legend className={cn("mb-1 flex items-center gap-2 text-sm font-semibold", compact && "float-left w-full pt-0.5")}>
                <Icon className="size-4 text-muted-foreground" aria-hidden />
                {groupLabel(group)}
              </legend>
              {NOTIFICATION_SETTINGS.filter((item) => item.group === group).map((item) => (
                <label key={item.kind} className="flex min-h-10 cursor-pointer items-start gap-2.5 rounded-md py-1.5 text-sm clear-left">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 shrink-0 accent-cyan-600"
                    checked={!(muted ?? []).includes(item.kind)}
                    onChange={(event) => void toggle(item.kind, event.target.checked)}
                  />
                  <span>{settingLabel(item.kind)}</span>
                </label>
              ))}
            </fieldset>
          );
        })}
      </div>
    </div>
  );
}
