"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CreditCard,
  FolderKanban,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Sparkles,
  UserRound,
  LifeBuoy,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { LanguageSwitch } from "@/components/i18n/locale-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { signOutWorkbench } from "@/lib/auth/session";
import { tr } from "@/lib/i18n";
import { PLAN_LIMITS } from "@/lib/plans";
import { isSaasEnabled } from "@/lib/saas/mode";
import { useAppStore } from "@/lib/store/app-store";
import { cn } from "@/lib/utils";
import { tipProps } from "@/components/ui/action-tip";

const SIDEBAR_KEY = "dataclera-sidebar-collapsed";
const SIDEBAR_EVENT = "dataclera-sidebar-change";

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

function navLinks() {
  return [
    { href: "/app", label: tr("Projets", "Projects"), icon: FolderKanban },
    { href: "/app/onboarding", label: tr("Nouveau projet", "New project"), icon: Plus },
    { href: "/app/billing", label: tr("Abonnement", "Subscription"), icon: CreditCard, saas: true },
    { href: "/app/faq", label: tr("FAQ · Comment faire", "FAQ · How do I"), icon: LifeBuoy },
    { href: "/app/account", label: tr("Compte & RGPD", "Account & GDPR"), icon: UserRound },
  ].filter((link) => !link.saas || isSaasEnabled());
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const user = useAppStore((state) => state.user);
  const subscription = useAppStore((state) => state.subscription);
  const plan = PLAN_LIMITS[subscription.plan];
  // Préférence lue depuis localStorage sans setState dans un effet (pas de double rendu),
  // `false` côté serveur pour une hydratation stable ; synchronisée entre onglets.
  const collapsed = useSyncExternalStore(subscribeSidebar, readSidebarCollapsed, () => false);
  const links = navLinks();
  const toggleLabel = collapsed ? tr("Déplier le menu", "Expand menu") : tr("Replier le menu", "Collapse menu");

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
        collapsed ? "lg:grid-cols-[72px_1fr]" : "lg:grid-cols-[240px_1fr]",
      )}
    >
      <aside className="no-print border-b border-border lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:overflow-y-auto lg:border-b-0 lg:border-r">
        <div
          className={cn(
            "flex items-center gap-2 px-3 py-4",
            collapsed ? "flex-col justify-center" : "justify-between",
          )}
        >
          <Link href="/" aria-label={tr("Accueil DataClira", "DataClira home")} className="shrink-0">
            <Logo compact className={cn(collapsed ? "flex" : "lg:hidden")} />
            <Logo className={cn("hidden", collapsed ? "hidden" : "lg:flex")} />
          </Link>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9 shrink-0"
            onClick={toggleSidebar}
            aria-expanded={!collapsed}
            aria-label={toggleLabel}
            tip={toggleLabel}
          >
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </Button>
          <div className={cn("lg:hidden", collapsed && "hidden")}>
            <ThemeToggle />
          </div>
        </div>

        <nav
          className={cn(
            "flex gap-1 overflow-x-auto px-2 pb-3 lg:flex-1 lg:flex-col lg:overflow-visible",
            collapsed && "max-lg:hidden",
          )}
        >
          {links.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                {...(collapsed ? tipProps(link.label) : {})}
                className={cn(
                  "flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium",
                  collapsed && "lg:justify-center lg:px-0",
                  active
                    ? "bg-cyan-500 text-slate-950"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <link.icon className="size-4 shrink-0" />
                <span className={cn(collapsed && "lg:hidden")}>{link.label}</span>
              </Link>
            );
          })}
        </nav>

        {isSaasEnabled() && (
          <div className={cn("mt-auto hidden px-3 pb-4 lg:block", collapsed && "px-2")}>
            <Link
              href="/pricing"
              title={tr("Voir la tarification", "See pricing")}
              className={cn(
                "block rounded-2xl border border-border bg-card p-3 transition-colors hover:border-cyan-500/50 hover:bg-cyan-500/5",
                collapsed && "p-2 text-center",
              )}
            >
              <p
                className={cn(
                  "text-[10px] font-bold uppercase tracking-wider text-muted-foreground",
                  collapsed && "sr-only",
                )}
              >
                {tr("Plan actuel", "Current plan")}
              </p>
              <p className={cn("mt-1 font-bold", collapsed && "mt-0 text-xs")}>
                {collapsed ? plan.label.slice(0, 1) : plan.label}
              </p>
              {!collapsed && (
                <>
                  <Badge
                    className="mt-2"
                    tone={subscription.status === "active" ? "emerald" : "amber"}
                  >
                    {subscription.status}
                  </Badge>
                  <p className="mt-2 text-[11px] text-cyan-500">{tr("Voir les tarifs →", "See pricing →")}</p>
                </>
              )}
            </Link>
          </div>
        )}
      </aside>

      <div className="min-w-0">
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border bg-header px-4 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9"
              onClick={toggleSidebar}
              aria-expanded={!collapsed}
              aria-label={toggleLabel}
              tip={toggleLabel}
            >
              {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
            </Button>
            <Sparkles className="size-4 text-cyan-500" />
            <span className="hidden sm:inline">{user ? (user.fullName === "Chercheur local" ? tr("Chercheur local", "Local researcher") : user.fullName) : tr("Mode démo chercheur", "Researcher demo mode")}</span>
            <Badge tone="cyan">{tr("Mode local", "Local mode")}</Badge>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitch />
            <ThemeToggle />
            {user ? (
              <Button
                variant="ghost"
                size="sm"
                tip={tr("Fermer la session ; vos projets restent enregistrés sur cet ordinateur", "Close the session; your projects stay saved on this computer")} onClick={() => {
                  void signOutWorkbench().then(() => router.push("/"));
                }}
              >
                <LogOut className="size-4" />
                <span className="hidden sm:inline">{tr("Quitter la session locale", "Leave local session")}</span>
              </Button>
            ) : (
              <Button asChild tip={tr("Créer un projet à partir d'un fichier ou d'un serveur de collecte", "Create a project from a file or a data-collection server")} size="sm" variant="outline">
                <Link href="/app/onboarding">{tr("Nouveau projet", "New project")}</Link>
              </Button>
            )}
          </div>
        </header>
        {/* overflow-x-clip et non hidden : hidden empêcherait la barre d'onglets et la palette du rapport de rester fixes. */}
        <div className="min-w-0 overflow-x-clip p-4 sm:p-6">{children}</div>
      </div>
    </div>
  );
}
