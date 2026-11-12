"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CreditCard,
  FolderKanban,
  LogOut,
  Plus,
  Sparkles,
  UserRound,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { signOutWorkbench } from "@/lib/auth/session";
import { PLAN_LIMITS } from "@/lib/plans";
import { useAppStore } from "@/lib/store/app-store";
import { cn } from "@/lib/utils";

const links = [
  { href: "/app", label: "Projets", icon: FolderKanban },
  { href: "/app/onboarding", label: "Nouveau projet", icon: Plus },
  { href: "/app/billing", label: "Abonnement", icon: CreditCard },
  { href: "/app/account", label: "Compte & RGPD", icon: UserRound },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const user = useAppStore((state) => state.user);
  const subscription = useAppStore((state) => state.subscription);
  const plan = PLAN_LIMITS[subscription.plan];

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[240px_1fr]">
      <aside className="no-print border-b border-border lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between px-4 py-4">
          <Link href="/">
            <Logo compact className="lg:hidden" />
            <Logo className="hidden lg:flex" />
          </Link>
          <div className="lg:hidden">
            <ThemeToggle />
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col">
          {links.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  "flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium",
                  active
                    ? "bg-cyan-500 text-slate-950"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <link.icon className="size-4" />
                {link.label}
              </Link>
            );
          })}
        </nav>
        <div className="hidden px-4 pb-4 lg:block">
          <div className="rounded-2xl border border-border bg-card p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Plan actuel
            </p>
            <p className="mt-1 font-bold">{plan.label}</p>
            <Badge className="mt-2" tone={subscription.status === "active" ? "emerald" : "amber"}>
              {subscription.status}
            </Badge>
          </div>
        </div>
      </aside>
      <div className="min-w-0">
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border bg-header px-4 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Sparkles className="size-4 text-cyan-500" />
            <span>{user ? user.fullName : "Mode démo chercheur"}</span>
            <Badge tone="cyan">Mode local</Badge>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            {user ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  void signOutWorkbench().then(() => router.push("/"));
                }}
              >
                <LogOut className="size-4" />
                Quitter la session locale
              </Button>
            ) : (
              <Button asChild size="sm" variant="outline">
                <Link href="/app/onboarding">Nouveau projet</Link>
              </Button>
            )}
          </div>
        </header>
        <div className="p-4 sm:p-6">{children}</div>
      </div>
    </div>
  );
}
