"use client";

import { useEffect, useId, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogIn, Menu } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { SiteFooter } from "@/components/layout/site-footer";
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
          {signIn ? (
            <>
              <Button asChild tip={tr("Connexion par code e-mail ou Google", "Sign in with an email code or Google")} variant="ghost" size="sm">
                <Link href="/login" aria-current={current("/login")}>
                  <LogIn className="size-4" aria-hidden />
                  <span className="max-sm:sr-only">{tr("Se connecter", "Sign in")}</span>
                </Link>
              </Button>
              <Button asChild tip={tr("Compte gratuit : vos projets dans le cloud, le travail en équipe et la collecte terrain", "Free account: your projects in the cloud, teamwork and field collection")} size="sm" className="max-sm:hidden">
                <Link href="/login">{tr("Créer un compte", "Create an account")}</Link>
              </Button>
            </>
          ) : (
            <>
              <Button asChild tip={tr("Créer un projet à partir d'un fichier ou d'un serveur de collecte", "Create a project from a file or a data-collection server")} variant="ghost" size="sm" className="hidden sm:inline-flex">
                <Link href="/app/onboarding">{tr("Nouveau projet", "New project")}</Link>
              </Button>
              <Button asChild tip={tr("Ouvrir la liste de vos projets", "Open your project list")} size="sm">
                <Link href="/app">
                  <span className="sm:hidden">{user ? tr("Studio", "Studio") : tr("Essayer", "Try it")}</span>
                  <span className="hidden sm:inline">{user ? tr("Ouvrir le studio", "Open the studio") : tr("Essayer sans compte", "Try without an account")}</span>
                </Link>
              </Button>
            </>
          )}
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
              className="site-menu m-0 w-[min(80dvw,20rem)] rounded-xl border border-border bg-card p-2 text-sm shadow-xl"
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
              {signIn ? (
                <>
                  <li>
                    <Link href="/login" onClick={close} className="flex min-h-11 items-center rounded-lg px-3 font-semibold hover:bg-muted">
                      {tr("Créer un compte", "Create an account")}
                    </Link>
                  </li>
                  <li>
                    <Link href="/app" onClick={close} className="flex min-h-11 items-center rounded-lg px-3 hover:bg-muted">
                      {tr("Essayer sans compte", "Try without an account")}
                    </Link>
                  </li>
                </>
              ) : null}
            </ul>
          </nav>
        </div>
      </div>
    </header>
  );
}

/** Pied de page public : contenu réglé dans la console /admin (« Site public »). */
export function MarketingFooter() {
  return <SiteFooter />;
}
