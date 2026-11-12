"use client";

import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/lib/store/app-store";

export function MarketingHeader() {
  const user = useAppStore((state) => state.user);
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-header backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link href="/" aria-label="Accueil DataClira">
          <Logo />
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
          <Link href="/#modules" className="hover:text-foreground">
            Modules
          </Link>
          <Link href="/#workflow" className="hover:text-foreground">
            Parcours
          </Link>
          <Link href="/pricing" className="hover:text-foreground">
            Tarifs
          </Link>
        </nav>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          {user ? (
            <Button asChild size="sm">
              <Link href="/app">Ouvrir le studio</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link href="/login">Connexion</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/signup">Essai gratuit</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t border-border py-10 text-sm text-muted-foreground">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>© {new Date().getFullYear()} DataClira — science ouverte, données maîtrisées.</p>
        <div className="flex gap-4">
          <Link href="/pricing">Tarifs</Link>
          <Link href="/login">Connexion</Link>
          <span>RGPD · Open Science</span>
        </div>
      </div>
    </footer>
  );
}
