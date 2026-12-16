"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { LanguageSwitch } from "@/components/i18n/locale-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * « Retour » : page précédente si elle vient de DataClira (onglet ouvert depuis l'application),
 * sinon `fallback` (lien direct, nouvel onglet, favori).
 */
export function BackButton({ fallback = "/", className }: { fallback?: string; className?: string }) {
  const router = useRouter();
  function back() {
    let sameSite = false;
    try {
      sameSite = Boolean(document.referrer) && new URL(document.referrer).origin === location.origin;
    } catch {
      sameSite = false;
    }
    if (sameSite && history.length > 1) router.back();
    else router.push(fallback);
  }
  return (
    <Button type="button" variant="ghost" size="sm" className={className} onClick={back} tip={tr("Revenir à la page précédente", "Go back to the previous page")}>
      <ArrowLeft className="size-4" aria-hidden />
      {tr("Retour", "Back")}
    </Button>
  );
}

/** Barre fine des pages isolées (connexion, inscription, console…) : logo, retour, langue, thème. */
export function BackBar({
  fallback = "/",
  className,
  controls = true,
  logo = true,
}: {
  fallback?: string;
  className?: string;
  controls?: boolean;
  logo?: boolean;
}) {
  return (
    <header className={cn("flex items-center justify-between gap-2", className)}>
      <div className="flex min-w-0 items-center gap-1">
        <BackButton fallback={fallback} />
        {logo && (
          <Link href="/" aria-label={tr("Accueil DataClira", "DataClira home")} className="min-w-0 shrink">
            <Logo compact />
          </Link>
        )}
      </div>
      {controls && (
        <div className="flex shrink-0 items-center gap-1.5">
          <LanguageSwitch />
          <ThemeToggle />
        </div>
      )}
    </header>
  );
}
