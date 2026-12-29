"use client";

import { useEffect, useId, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronDown,
  ClipboardList,
  CreditCard,
  FolderKanban,
  FolderOpen,
  LifeBuoy,
  MessagesSquare,
  LogIn,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  BookOpenText,
  LayoutDashboard,
  UserRound,
  X,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { LanguageSwitch } from "@/components/i18n/locale-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/card";
import { usePersistentOpen } from "@/components/ui/collapsible";
import { workbenchGroups, workbenchTabs } from "@/components/workbench/workbench-tabs";
import { signOutWorkbench } from "@/lib/auth/session";
import { InstallAppButton } from "@/components/layout/install-app-button";
import { tr } from "@/lib/i18n";
import type { WorkbenchTab } from "@/types";
import { SIDEBAR_STORAGE_KEY } from "@/lib/brand";
import { PLAN_LIMITS } from "@/lib/plans";
import { isSaasEnabled } from "@/lib/saas/mode";
import { useAppStore } from "@/lib/store/app-store";
import { useWorkbenchNav } from "@/lib/store/workbench-nav";
import { cn } from "@/lib/utils";
import { tipProps } from "@/components/ui/action-tip";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { isTrial } from "@/lib/auth/account";
import { IncidentBanner } from "@/components/monitoring/incident-banner";
import { ErrorReporter } from "@/components/monitoring/error-reporter";
import { ActivityPing } from "@/components/monitoring/activity-ping";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { NotificationPanelHost } from "@/components/notifications/notification-center";

const SIDEBAR_KEY = SIDEBAR_STORAGE_KEY;
/** Événement interne à l'onglet (non persisté). */
const SIDEBAR_EVENT = "dataclira-sidebar-change";

function readSidebarCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribeSidebar(onChange: () => void) {
  window.addEventListener(SIDEBAR_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(SIDEBAR_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function navLinks(trial: boolean) {
  return [
    { href: "/app", label: tr("Projets", "Projects"), icon: FolderKanban },
    { href: "/app/onboarding", label: tr("Nouveau projet", "New project"), icon: Plus },
    { href: "/app/collect", label: tr("Collecte terrain", "Field collection"), icon: ClipboardList, account: true },
    { href: "/publications", label: "Publications", icon: BookOpenText },
    { href: "/app/billing", label: tr("Abonnement", "Subscription"), icon: CreditCard, saas: true },
    { href: "/app/organisation", label: tr("Tableau de bord", "Dashboard"), icon: LayoutDashboard, cloud: true, account: true },
    { href: "/app/faq", label: tr("FAQ · Comment faire", "FAQ · How do I"), icon: LifeBuoy },
    { href: "/app/assistance", label: tr("Assistance", "Support"), icon: MessagesSquare, cloud: true, account: true },
    { href: "/app/account", label: tr("Compte & RGPD", "Account & GDPR"), icon: UserRound },
  ].filter(
    (link) => (!link.saas || isSaasEnabled()) && (!link.cloud || isCloudAuthEnabled()) && (!link.account || !trial),
  );
}

const itemClass = (active: boolean, collapsed: boolean) =>
  cn(
    "relative flex min-h-10 pointer-coarse:min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium transition-colors",
    collapsed && "justify-center px-0",
    active
      ? "bg-cyan-500/12 text-cyan-800 before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-cyan-600 dark:bg-cyan-400/10 dark:text-cyan-200 dark:before:bg-cyan-400"
      : "text-muted-foreground hover:bg-muted hover:text-foreground",
  );

/** Étapes du projet ouvert : section déroulante du menu, regroupée par étape du parcours. */
function ProjectSteps({ collapsed, onPick }: { collapsed: boolean; onPick: () => void }) {
  const project = useWorkbenchNav((state) => state.project);
  const tab = useWorkbenchNav((state) => state.tab);
  const setTab = useWorkbenchNav((state) => state.setTab);
  const [open, setOpen] = usePersistentOpen("sidebar-project", true);
  if (!project) return null;
  const tabs = new Map(workbenchTabs().map((item) => [item.id, item]));
  return (
    <div className="border-t border-border pt-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="sidebar-project-steps"
        onClick={() => setOpen(!open)}
        className={cn(
          "flex min-h-10 pointer-coarse:min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold hover:bg-muted",
          collapsed && "justify-center px-0",
        )}
        {...tipProps(open ? tr("Replier les étapes du projet", "Collapse the project steps") : tr("Afficher les étapes du projet", "Show the project steps"))}
      >
        <FolderOpen className="size-4 shrink-0 text-cyan-600 dark:text-cyan-400" aria-hidden />
        <span className={cn("min-w-0 flex-1 truncate", collapsed && "sr-only")}>{project.name}</span>
        {!collapsed && <ChevronDown className={cn("size-4 shrink-0 motion-safe:transition-transform", open && "rotate-180")} aria-hidden />}
      </button>
      {open && (
        <nav id="sidebar-project-steps" aria-label={tr("Étapes du projet", "Project steps")} className="mt-1 space-y-2">
          {workbenchGroups().map((group) => (
            <StepGroup
              key={group.id}
              group={group}
              collapsed={collapsed}
              renderItem={(id) => {
                const item = tabs.get(id)!;
                const label = id === "data" ? `${item.label} (${project.rows})` : item.label;
                return (
                  <li key={id}>
                    <button
                      type="button"
                      aria-current={tab === id ? "page" : undefined}
                      aria-label={collapsed ? label : undefined}
                      onClick={() => {
                        setTab(id);
                        onPick();
                      }}
                      className={itemClass(tab === id, collapsed)}
                      {...tipProps(`${item.tip}. ${item.help.split("\n")[0]}`)}
                    >
                      <item.icon className="size-4 shrink-0" aria-hidden />
                      {!collapsed && <span className="truncate">{label}</span>}
                    </button>
                  </li>
                );
              }}
              activeTab={tab}
            />
          ))}
        </nav>
      )}
    </div>
  );
}

/**
 * Un groupe d'étapes (Comprendre, Nettoyer…) repliable ; l'état est retenu.
 * Replié, il garde visible l'étape en cours pour ne jamais perdre où l'on est.
 * Menu réduit aux icônes : toutes les étapes restent affichées.
 */
function StepGroup({
  group,
  collapsed,
  activeTab,
  renderItem,
}: {
  group: { id: string; label: string; tabs: WorkbenchTab[] };
  collapsed: boolean;
  activeTab: WorkbenchTab;
  renderItem: (id: WorkbenchTab) => ReactNode;
}) {
  const [open, setOpen] = usePersistentOpen(`sidebar-group-${group.id}`, true);
  if (collapsed) {
    return (
      <div>
        <p className="sr-only">{group.label}</p>
        <ul className="space-y-0.5">{group.tabs.map(renderItem)}</ul>
      </div>
    );
  }
  const visible = open ? group.tabs : group.tabs.filter((id) => id === activeTab);
  const listId = `sidebar-group-${group.id}-list`;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-1 rounded-md px-3 pb-0.5 pt-1 pointer-coarse:min-h-11 pointer-coarse:py-0 text-left text-[11px] font-semibold text-muted-foreground/80 hover:text-foreground"
        {...tipProps(open ? tr(`Replier « ${group.label} »`, `Collapse “${group.label}”`) : tr(`Afficher « ${group.label} »`, `Show “${group.label}”`))}
      >
        <span className="min-w-0 flex-1 truncate">{group.label}</span>
        <ChevronDown className={cn("size-3.5 shrink-0 motion-safe:transition-transform", !open && "-rotate-90")} aria-hidden />
      </button>
      {visible.length > 0 && (
        <ul id={listId} className="space-y-0.5">
          {visible.map(renderItem)}
        </ul>
      )}
    </div>
  );
}

/**
 * Menu principal. Repliable (état retenu) pour laisser la place aux étapes du
 * projet : replié, il tient sur une rangée d'icônes, toujours accessibles.
 */
function MainMenu({ collapsed, pathname, trial, onNavigate }: { collapsed: boolean; pathname: string; trial: boolean; onNavigate: () => void }) {
  const [open, setOpen] = usePersistentOpen("sidebar-main", true);
  const links = navLinks(trial);
  const isActive = (href: string) => pathname === href || ((href === "/app/collect" || href === "/publications") && pathname.startsWith(`${href}/`));
  const compact = !collapsed && !open;
  return (
    <div>
      {!collapsed && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls="sidebar-main-menu"
          onClick={() => setOpen(!open)}
          className="flex w-full items-center gap-1 rounded-md px-3 pb-0.5 pt-1 pointer-coarse:min-h-11 pointer-coarse:py-0 text-left text-[11px] font-semibold text-muted-foreground/80 hover:text-foreground"
          {...tipProps(open ? tr("Replier le menu principal en une rangée d'icônes", "Fold the main menu into a row of icons") : tr("Afficher le menu principal en entier", "Show the full main menu"))}
        >
          <span className="min-w-0 flex-1 truncate">{tr("Menu", "Menu")}</span>
          <ChevronDown className={cn("size-3.5 shrink-0 motion-safe:transition-transform", !open && "-rotate-90")} aria-hidden />
        </button>
      )}
      <nav id="sidebar-main-menu" aria-label={tr("Menu principal", "Main menu")} className={compact ? "flex flex-wrap justify-between gap-y-1 px-1" : "space-y-0.5"}>
        {links.map((link) => {
          const active = isActive(link.href);
          return (
            <Link
              key={link.href}
              href={link.href}
              onClick={onNavigate}
              aria-label={collapsed || compact ? link.label : undefined}
              aria-current={active ? "page" : undefined}
              {...(collapsed || compact ? tipProps(link.label) : {})}
              className={
                compact
                  ? cn(
                      "flex size-8 pointer-coarse:size-11 items-center justify-center rounded-lg transition-colors",
                      active ? "bg-cyan-500/12 text-cyan-800 dark:bg-cyan-400/10 dark:text-cyan-200" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )
                  : itemClass(active, collapsed)
              }
            >
              <link.icon className="size-4 shrink-0" aria-hidden />
              {!collapsed && !compact && <span className="truncate">{link.label}</span>}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function SidebarContent({
  collapsed,
  onToggleCollapse,
  onNavigate,
}: {
  collapsed: boolean;
  onToggleCollapse?: () => void;
  onNavigate: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const user = useAppStore((state) => state.user);
  const subscription = useAppStore((state) => state.subscription);
  const plan = PLAN_LIMITS[subscription.plan];
  const toggleLabel = collapsed ? tr("Déplier le menu", "Expand menu") : tr("Replier le menu", "Collapse menu");
  const userName = user ? (user.fullName === "Chercheur local" ? tr("Chercheur local", "Local researcher") : user.fullName) : tr("Mode démo", "Demo mode");

  return (
    <div className="flex h-full flex-col gap-3 px-2 py-3">
      <div className={cn("flex items-center gap-2 px-1", collapsed ? "flex-col" : "justify-between")}>
        <Link href="/" aria-label={tr("Accueil Moko", "Moko home")} className={cn("min-w-0 overflow-hidden", !collapsed && "flex-1")} onClick={onNavigate}>
          <Logo compact={collapsed} badge={false} />
        </Link>
        <NotificationBell onNavigate={onNavigate} className={cn(!onToggleCollapse && "mr-10")} />
        {onToggleCollapse && (
          <Button type="button" variant="ghost" size="icon" className="size-9 shrink-0" onClick={onToggleCollapse} aria-expanded={!collapsed} aria-label={toggleLabel} tip={toggleLabel}>
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </Button>
        )}
      </div>

      <MainMenu collapsed={collapsed} pathname={pathname} trial={isTrial(user)} onNavigate={onNavigate} />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <ProjectSteps collapsed={collapsed} onPick={onNavigate} />
      </div>

      {isSaasEnabled() && !collapsed && (
        <Link href="/pricing" onClick={onNavigate} className="block rounded-xl border border-border bg-card p-3 text-sm hover:border-cyan-500/50">
          <span className="block text-[11px] font-semibold text-muted-foreground">{tr("Plan actuel", "Current plan")}</span>
          <span className="font-semibold">{plan.label}</span>
        </Link>
      )}

      <div className={cn("space-y-2 border-t border-border pt-3", collapsed && "flex flex-col items-center")}>
        {isTrial(user) ? (
          <Button
            asChild
            variant="accent"
            size={collapsed ? "icon" : "sm"}
            className={cn(!collapsed && "w-full")}
            tip={tr("Connexion ou inscription : vos projets d'essai sont gardés", "Sign in or sign up: your trial projects are kept")}
          >
            <Link href="/login" onClick={onNavigate} aria-label={collapsed ? tr("Se connecter", "Sign in") : undefined}>
              <LogIn className="size-4" aria-hidden />
              {!collapsed && tr("Se connecter", "Sign in")}
            </Link>
          </Button>
        ) : null}
        <Link
          href="/app/account"
          onClick={onNavigate}
          aria-label={collapsed ? tr(`Compte de ${userName}`, `${userName}'s account`) : undefined}
          {...tipProps(tr("Ouvrir la page Compte", "Open the Account page"))}
          className={cn(
            "flex min-h-11 items-center gap-2 rounded-lg px-2 py-1 hover:bg-muted",
            collapsed && "justify-center px-0",
            pathname === "/app/account" && "bg-muted",
          )}
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold ring-1 ring-border" aria-hidden>
            {userName.slice(0, 1).toUpperCase()}
          </span>
          {!collapsed && (
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{userName}</span>
              {isCloudAuthEnabled() ? (
                <Badge tone={isTrial(user) ? "amber" : "indigo"}>
                  {isTrial(user) ? tr("Essai sans compte", "No-account trial") : tr("Local + cloud", "Local + cloud")}
                </Badge>
              ) : (
                <Badge tone="cyan">{tr("Mode local", "Local mode")}</Badge>
              )}
            </span>
          )}
        </Link>
        <InstallAppButton compact={collapsed} />
        <div className={cn("flex items-center gap-2 px-1", collapsed ? "flex-col" : "justify-between")}>
          <LanguageSwitch className={cn(collapsed && "flex-col")} />
          <div className={cn("flex items-center gap-1", collapsed && "flex-col")}>
            <ThemeToggle />
            {user ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label={tr("Quitter la session locale", "Leave local session")}
                tip={tr("Fermer la session ; vos projets restent enregistrés sur cet ordinateur", "Close the session; your projects stay saved on this computer")}
                onClick={() => {
                  void signOutWorkbench(() => router.push("/"));
                }}
              >
                <LogOut className="size-4" />
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // Préférence lue depuis localStorage sans setState dans un effet (pas de double rendu),
  // `false` côté serveur pour une hydratation stable ; synchronisée entre onglets.
  const collapsed = useSyncExternalStore(subscribeSidebar, readSidebarCollapsed, () => false);
  const [drawer, setDrawer] = useState(false);
  const project = useWorkbenchNav((state) => state.project);
  const tab = useWorkbenchNav((state) => state.tab);
  const step = project ? workbenchTabs().find((item) => item.id === tab)?.label : undefined;

  const drawerId = useId();

  // Écran élargi pendant que le tiroir est ouvert : il disparaît (lg:hidden), il ne
  // doit pas laisser la page inerte derrière lui.
  useEffect(() => {
    if (!drawer) return;
    const wide = window.matchMedia("(min-width: 1024px)");
    const onChange = () => wide.matches && setDrawer(false);
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, [drawer]);

  function toggleSidebar() {
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? "0" : "1");
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new Event(SIDEBAR_EVENT));
  }

  return (
    <div
      className={cn(
        "min-h-screen bg-background transition-[grid-template-columns] duration-300 lg:grid",
        collapsed ? "lg:grid-cols-[72px_1fr]" : "lg:grid-cols-[248px_1fr]",
      )}
    >
      {/* Ordinateur : menu fixe à gauche. */}
      <aside className="no-print hidden border-r border-border bg-sidebar lg:sticky lg:top-0 lg:block lg:h-screen">
        <SidebarContent collapsed={collapsed} onToggleCollapse={toggleSidebar} onNavigate={() => undefined} />
      </aside>

      {/* Téléphone / tablette : barre fine + menu en tiroir. */}
      <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-sidebar/95 px-3 backdrop-blur lg:hidden">
        <Button type="button" variant="ghost" size="icon" aria-label={tr("Ouvrir le menu", "Open the menu")} aria-expanded={drawer} aria-controls={drawerId} onClick={() => setDrawer(true)}>
          <Menu className="size-5" />
        </Button>
        <Link href="/" aria-label={tr("Accueil Moko", "Moko home")}>
          <Logo compact />
        </Link>
        {step && <span className="ml-1 min-w-0 truncate text-sm font-semibold">{step}</span>}
        <NotificationBell className="ml-auto" />
      </header>
      {/* <dialog> modal (guide « navigation-drawer ») : page inerte, Échap, focus rendu
          au bouton Menu ; un appui sur la zone assombrie ferme le tiroir. */}
      {drawer && (
        <Modal
          id={drawerId}
          label={tr("Menu", "Menu")}
          closedBy="any"
          onDismiss={() => setDrawer(false)}
          className="no-print m-0 h-dvh max-h-none w-72 max-w-[85vw] lg:hidden"
        >
          <div className="relative h-full overflow-y-auto border-r border-border bg-sidebar shadow-xl">
            <Button type="button" variant="ghost" size="icon" className="absolute right-2 top-3 z-10" aria-label={tr("Fermer le menu", "Close the menu")} data-autofocus onClick={() => setDrawer(false)}>
              <X className="size-5" />
            </Button>
            <SidebarContent key={pathname} collapsed={false} onNavigate={() => setDrawer(false)} />
          </div>
        </Modal>
      )}

      <NotificationPanelHost navWidth={collapsed ? 72 : 248} />

      <main className="min-w-0 overflow-x-clip">
        <IncidentBanner />
        <ErrorReporter />
        <ActivityPing />
        <div className="p-4 sm:p-6 lg:p-8">{children}</div>
      </main>
    </div>
  );
}
