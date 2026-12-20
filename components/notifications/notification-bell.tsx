"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { isTrial } from "@/lib/auth/account";
import { tr } from "@/lib/i18n";
import { NOTIFICATIONS_CHANGED, unreadCount } from "@/lib/notifications/notifications";
import { useAppStore } from "@/lib/store/app-store";
import { NOTIFICATION_PANEL_ID, setNotificationPanel, useNotificationPanelOpen } from "@/components/notifications/notification-center";
import { cn } from "@/lib/utils";

/** Toutes les 60 s quand l'onglet est visible, au retour sur l'onglet et à chaque page. */
const POLL_MS = 60_000;

function useUnreadCount(enabled: boolean) {
  const pathname = usePathname();
  // null : pas de session cloud (rien à afficher).
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      unreadCount()
        .then((value) => alive && setCount(value))
        .catch(() => alive && setCount(null));
    };
    refresh();
    const timer = window.setInterval(refresh, POLL_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener(NOTIFICATIONS_CHANGED, refresh);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener(NOTIFICATIONS_CHANGED, refresh);
    };
  }, [enabled, pathname]);

  return enabled ? count : null;
}

/** Cloche du menu : ouvre le panneau des notifications ; pastille = non lues (99+ au-delà). */
export function NotificationBell({ className, onNavigate }: { className?: string; onNavigate?: () => void }) {
  const user = useAppStore((state) => state.user);
  const enabled = isCloudAuthEnabled() && Boolean(user) && !isTrial(user);
  const count = useUnreadCount(enabled);
  const open = useNotificationPanelOpen();
  if (!enabled || count === null) return null;
  const label =
    count > 0
      ? tr(`Notifications : ${count} non lue(s)`, `Notifications: ${count} unread`)
      : tr("Notifications : rien de nouveau", "Notifications: nothing new");
  return (
    <button
      type="button"
      onClick={() => {
        // Ferme d'abord le tiroir du menu (téléphone) : le panneau prend sa place.
        onNavigate?.();
        setNotificationPanel(!open);
      }}
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? NOTIFICATION_PANEL_ID : undefined}
      data-testid="notification-bell"
      data-tip={label}
      className={cn(
        "relative grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:size-11",
        open && "bg-cyan-500/12 text-cyan-800 dark:text-cyan-200",
        className,
      )}
    >
      <Bell className="size-4" aria-hidden />
      {count > 0 && (
        <span
          className="absolute -right-0.5 -top-0.5 min-w-4 rounded-md bg-rose-600 px-1 text-center text-[10px] font-semibold leading-4 text-white tabular-nums"
          aria-hidden
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </button>
  );
}
