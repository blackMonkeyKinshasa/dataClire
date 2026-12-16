"use client";

import { useEffect, useId, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogIn, Menu } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { LanguageSwitch } from "@/components/i18n/locale-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { tr } from "@/lib/i18n";
import { isSaasEnabled } from "@/lib/saas/mode";
import { isTrial } from "@/lib/auth/account";
import { useAppStore } from "@/lib/store/app-store";

function siteLinks() {
  return [
    { href: "/#modules", label: "Modules" },
    { href: "/#workflow", label: tr("Parcours", "How it works") },
    ...(isSaasEnabled() ? [{ href: "/pricing", label: tr("Tarifs", "Pricing") }] : []),
    { href: "/publications", label: "Publications" },
    { href: "/confidentialite", label: tr("Confidentialité", "Privacy") },
    { href: "/conditions", label: tr("Conditions", "Terms") },
  ];
}

/** Popover natif (guide « navbar ») ; polyfill chargé seulement s'il manque. */
function usePopoverSupport() {
  useEffect(() => {
    if (!Object.hasOwn(HTMLElement.prototype, "popover")) void import("@oddbird/popover-polyfill");
  }, []);
}

export function MarketingHeader() {
  const user = useAppStore((state) => state.user);
  const pathname = usePathname();
  const menuId = useId();
  const menu = useRef<HTMLUListElement>(null);
  usePopoverSupport();
  const links = siteLinks();
  // Comptes activés et personne de connecté (ou essai local) : accès direct à /login.
  const signIn = isTrial(user);
  const current = (href: string) => (href === pathname ? ("page" as const) : undefined);
  // Lien suivi dans le menu : on le referme (la navigation ne recharge pas la page).
  const close = () => {
    if (menu.current?.matches(":popover-open")) menu.current.hidePopover();
  };

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-header backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6">
        <Link href="/" aria-label={tr("Accueil DataClira", "DataClira home")} className="min-w-0 shrink">
          {/* Très petit écran : l'icône seule, pour laisser la place au menu. */}
          <Logo className="max-[26rem]:[&>div]:hidden" />
        </Link>
        <nav aria-label={tr("Navigation principale", "Main navigation")} className="hidden items-center gap-5 text-sm text-muted-foreground lg:flex">
          {links.map((link) => (
            <Link key={link.href} href={link.href} aria-current={current(link.href)} className="hover:text-foreground aria-[current=page]:font-semibold aria-[current=page]:text-foreground">
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <LanguageSwitch />
          <ThemeToggle />
          <Button asChild tip={tr("Créer un projet à partir d'un fichier ou d'un serveur de collecte", "Create a project from a file or a data-collection server")} variant="ghost" size="sm" className="hidden sm:inline-flex">
            <Link href="/app/onboarding">{tr("Nouveau projet", "New project")}</Link>
          </Button>
          {signIn ? (
            <Button asChild tip={tr("Connexion ou inscription, par code e-mail ou Google", "Sign in or sign up, by email code or Google")} variant="outline" size="sm">
              <Link href="/login" aria-current={current("/login")}>
                <LogIn className="size-4" aria-hidden />
                <span className="max-sm:sr-only">{tr("Se connecter", "Sign in")}</span>
              </Link>
            </Button>
          ) : null}
          <Button asChild tip={tr("Ouvrir la liste de vos projets", "Open your project list")} size="sm">
            <Link href="/app">
              <span className="sm:hidden">{user ? tr("Studio", "Studio") : tr("Essayer", "Try it")}</span>
              <span className="hidden sm:inline">
                {user ? tr("Ouvrir le studio", "Open the studio") : tr("Essayer sans compte", "Try without an account")}
              </span>
            </Link>
          </Button>
          <nav aria-label={tr("Navigation principale", "Main navigation")} className="lg:hidden">
            <button
              type="button"
              {...({ popovertarget: menuId } as Record<string, string>)}
              aria-controls={menuId}
              className="inline-flex size-10 items-center justify-center rounded-xl border border-border text-sm font-medium hover:bg-muted pointer-coarse:size-11"
            >
              <Menu className="size-5" aria-hidden />
              <span className="sr-only">Menu</span>
            </button>
            <ul
              ref={menu}
              id={menuId}
              {...({ popover: "auto" } as Record<string, string>)}
              className="site-menu m-0 w-[min(80dvw,20rem)] rounded-2xl border border-border bg-card p-2 text-sm shadow-xl"
            >
              {links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} aria-current={current(link.href)} onClick={close} className="flex min-h-11 items-center rounded-lg px-3 hover:bg-muted aria-[current=page]:font-semibold aria-[current=page]:text-cyan-700 dark:aria-[current=page]:text-cyan-300">
                    {link.label}
                  </Link>
                </li>
              ))}
              <li className="mt-1 border-t border-border pt-1">
                <Link href="/app/onboarding" onClick={close} className="flex min-h-11 items-center rounded-lg px-3 hover:bg-muted">
                  {tr("Nouveau projet", "New project")}
                </Link>
              </li>
            </ul>
          </nav>
        </div>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t border-border py-10 text-sm text-muted-foreground">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>
          © {new Date().getFullYear()} DataClira —{" "}
          {tr("science ouverte, données maîtrisées.", "open science, data under your control.")}
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {isSaasEnabled() && <Link href="/pricing">{tr("Tarifs", "Pricing")}</Link>}
          <Link href="/app">{tr("Studio local", "Local studio")}</Link>
          <Link href="/publications">Publications</Link>
          <Link href="/confidentialite">{tr("Confidentialité", "Privacy")}</Link>
          <Link href="/conditions">{tr("Conditions", "Terms")}</Link>
          <span>{tr("Sauvegarde navigateur · Open Science", "Saved in your browser · Open Science")}</span>
        </div>
      </div>
    </footer>
  );
}
