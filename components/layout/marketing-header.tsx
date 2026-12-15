"use client";

import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { LanguageSwitch } from "@/components/i18n/locale-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { tr } from "@/lib/i18n";
import { isSaasEnabled } from "@/lib/saas/mode";
import { useAppStore } from "@/lib/store/app-store";

export function MarketingHeader() {
  const user = useAppStore((state) => state.user);
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-header backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6">
        <Link href="/" aria-label={tr("Accueil DataClira", "DataClira home")} className="min-w-0 shrink">
          <Logo />
        </Link>
        <nav aria-label={tr("Navigation principale", "Main navigation")} className="hidden items-center gap-5 text-sm text-muted-foreground lg:flex">
          <Link href="/#modules" className="hover:text-foreground">
            Modules
          </Link>
          <Link href="/#workflow" className="hover:text-foreground">
            {tr("Parcours", "How it works")}
          </Link>
          {isSaasEnabled() && (
            <Link href="/pricing" className="hover:text-foreground">
              {tr("Tarifs", "Pricing")}
            </Link>
          )}
          <Link href="/publications" className="hover:text-foreground">
            Publications
          </Link>
          <Link href="/confidentialite" className="hover:text-foreground">
            {tr("Confidentialité", "Privacy")}
          </Link>
          <Link href="/conditions" className="hover:text-foreground">
            {tr("Conditions", "Terms")}
          </Link>
        </nav>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <LanguageSwitch />
          <ThemeToggle />
          <Button asChild tip={tr("Créer un projet à partir d'un fichier ou d'un serveur de collecte", "Create a project from a file or a data-collection server")} variant="ghost" size="sm" className="hidden sm:inline-flex">
            <Link href="/app/onboarding">{tr("Nouveau projet", "New project")}</Link>
          </Button>
          <Button asChild tip={tr("Ouvrir la liste de vos projets", "Open your project list")} size="sm">
            <Link href="/app">
              <span className="sm:hidden">{user ? tr("Studio", "Studio") : tr("Essayer", "Try it")}</span>
              <span className="hidden sm:inline">
                {user ? tr("Ouvrir le studio", "Open the studio") : tr("Essayer sans compte", "Try without an account")}
              </span>
            </Link>
          </Button>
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
