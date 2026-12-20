"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpenText, Building2, CheckCheck, ClipboardList, LifeBuoy, Settings2, Trash2, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { loadCloudContext } from "@/lib/cloud/projects";
import { tr } from "@/lib/i18n";
import {
  announceNotificationsChanged,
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
import { cn } from "@/lib/utils";

const GROUP_ICON: Record<NotificationGroup, LucideIcon> = {
  publications: BookOpenText,
  organisation: Building2,
  support: LifeBuoy,
  collect: ClipboardList,
};

type Filter = "all" | "unread" | NotificationGroup;
const FILTERS: Filter[] = ["all", "unread", "publications", "organisation", "support", "collect"];

/** Centre de notifications (ADR 0018) : tout ce qui concerne la personne et ses organisations. */
export default function NotificationsPage() {
  const router = useRouter();
  const [state, setState] = useState<"loading" | "signed-out" | "ready">("loading");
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
    loadCloudContext()
      .catch(() => null)
      .then(async (context) => {
        if (!context) return setState("signed-out");
        setState("ready");
        await refresh();
      });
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
    if (link) router.push(link);
    else setItems((list) => list?.map((entry) => (entry.id === item.id ? { ...entry, read_at: new Date().toISOString() } : entry)) ?? null);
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

  if (state === "loading") return <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>;
  if (state === "signed-out") {
    return (
      <Card className="mx-auto max-w-xl space-y-3 p-6">
        <h1 className="text-xl font-semibold">Notifications</h1>
        <p className="text-sm text-muted-foreground">
          {tr(
            "Connectez-vous pour suivre les commentaires et les « j'aime » sur vos publications, la vie de vos organisations et les réponses de l'équipe DataClira.",
            "Sign in to follow comments and likes on your publications, your organisations' activity and the DataClira team's answers.",
          )}
        </p>
        <Link href="/login" className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">
          {tr("Se connecter", "Sign in")}
        </Link>
      </Card>
    );
  }

  const all = items ?? [];
  const unread = all.filter((item) => !item.read_at).length;
  const count = (key: Filter) =>
    key === "all" ? all.length : key === "unread" ? unread : all.filter((item) => groupOf(item.kind) === key).length;
  const shown = all.filter((item) => (filter === "all" ? true : filter === "unread" ? !item.read_at : groupOf(item.kind) === filter));
  const buckets = (["today", "week", "older"] as const)
    .map((bucket) => ({ bucket, list: shown.filter((item) => dayBucket(item.created_at) === bucket) }))
    .filter((entry) => entry.list.length > 0);
  const bucketLabel = { today: tr("Aujourd'hui", "Today"), week: tr("Cette semaine", "This week"), older: tr("Plus ancien", "Older") };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Notifications</h1>
          <p className="mt-1 text-sm text-muted-foreground" role="status">
            {unread > 0
              ? tr(`${unread} non lue(s) sur ${all.length}`, `${unread} unread of ${all.length}`)
              : tr("Vous êtes à jour.", "You're all caught up.")}
          </p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void readAll()} disabled={unread === 0}>
            <CheckCheck className="size-4" aria-hidden />
            {tr("Tout marquer comme lu", "Mark all as read")}
          </Button>
          <Button asChild variant="ghost" size="sm">
            <a href="#notification-settings">
              <Settings2 className="size-4" aria-hidden />
              {tr("Réglages", "Settings")}
            </a>
          </Button>
        </div>
      </header>

      <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="group" aria-label={tr("Filtrer", "Filter")}>
        {FILTERS.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={cn(
              "inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors pointer-coarse:min-h-11",
              filter === key ? "bg-cyan-500/12 text-cyan-800 dark:bg-cyan-400/10 dark:text-cyan-200" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {groupLabel(key)}
            <span className="text-xs tabular-nums opacity-70" aria-hidden>
              {count(key)}
            </span>
          </button>
        ))}
      </div>

      {items === null ? (
        <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>
      ) : shown.length === 0 ? (
        <EmptyState
          compact
          title={filter === "unread" ? tr("Aucune notification non lue", "No unread notification") : tr("Aucune notification", "No notification")}
          description={tr(
            "Commentaires, « j'aime », nouveaux membres, réponses de l'équipe DataClira : tout arrivera ici.",
            "Comments, likes, new members, answers from the DataClira team: everything will show up here.",
          )}
        />
      ) : (
        buckets.map(({ bucket, list }) => (
          <section key={bucket} aria-labelledby={`notif-${bucket}`} className="space-y-2">
            <h2 id={`notif-${bucket}`} className="text-xs font-semibold text-muted-foreground">
              {bucketLabel[bucket]}
            </h2>
            <Card className="divide-y divide-border overflow-hidden p-0">
              <ul>
                {list.map((item) => (
                  <NotificationRow key={item.id} item={item} onOpen={() => void open(item)} onRemove={() => void remove(item)} />
                ))}
              </ul>
            </Card>
          </section>
        ))
      )}

      <NotificationSettings />
    </div>
  );
}

function NotificationRow({ item, onOpen, onRemove }: { item: AppNotification; onOpen: () => void; onRemove: () => void }) {
  const group = groupOf(item.kind);
  const Icon = GROUP_ICON[group];
  const { title, detail } = notificationText(item);
  const unread = !item.read_at;
  return (
    <li className={cn("group relative flex gap-3 border-b border-border px-4 py-3 last:border-b-0", unread && "bg-cyan-500/5 dark:bg-cyan-400/5")} data-testid="notification">
      <span className={cn("mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg", unread ? "bg-cyan-500/12 text-cyan-700 dark:text-cyan-300" : "bg-muted text-muted-foreground")} aria-hidden>
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <button type="button" onClick={onOpen} className="block w-full text-left text-sm leading-6 after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-cyan-500">
          {unread && <span className="sr-only">{tr("Non lue : ", "Unread: ")}</span>}
          <span className={unread ? "font-semibold" : undefined}>{title}</span>
        </button>
        {detail && <p className="line-clamp-2 text-sm text-muted-foreground">{detail}</p>}
        <p className="mt-0.5 text-xs text-muted-foreground">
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
          className="grid size-9 place-items-center rounded-md text-muted-foreground opacity-60 hover:bg-muted hover:text-foreground hover:opacity-100 focus-visible:opacity-100 pointer-coarse:size-11"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      </div>
    </li>
  );
}

/** « Me prévenir quand… » : chaque type peut être coupé. */
function NotificationSettings() {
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
    // La case change tout de suite ; elle revient en arrière si l'enregistrement échoue.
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

  const groups: NotificationGroup[] = ["publications", "organisation", "support", "collect"];
  return (
    <section id="notification-settings" aria-labelledby="notification-settings-title" className="scroll-mt-6 space-y-3">
      <div>
        <h2 id="notification-settings-title" className="text-lg font-semibold">
          {tr("Me prévenir quand…", "Notify me when…")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {tr("Décochez ce qui ne vous intéresse pas. Rien ne part par e-mail pour l'instant.", "Untick what you don't need. Nothing is sent by email for now.")}
        </p>
      </div>
      <Card className="grid gap-5 p-5 sm:grid-cols-2">
        {groups.map((group) => (
          <fieldset key={group} className="space-y-1" disabled={muted === null} aria-busy={saving}>
            <legend className="mb-1 text-sm font-semibold">{groupLabel(group)}</legend>
            {NOTIFICATION_SETTINGS.filter((item) => item.group === group).map((item) => (
              <label key={item.kind} className="flex min-h-10 cursor-pointer items-start gap-2.5 rounded-md py-1.5 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-cyan-600"
                  checked={!(muted ?? []).includes(item.kind)}
                  onChange={(event) => void toggle(item.kind, event.target.checked)}
                />
                <span>{settingLabel(item.kind)}</span>
              </label>
            ))}
          </fieldset>
        ))}
      </Card>
    </section>
  );
}
