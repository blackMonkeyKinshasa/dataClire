"use client";

import { useCallback, useEffect, useState } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import Link from "next/link";
import { ArrowRight, BookOpen, FileText, Globe2, Lock, Search, Users } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/app-shell";
import { MarketingFooter, MarketingHeader } from "@/components/layout/marketing-header";
import { useAppStore } from "@/lib/store/app-store";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/section-header";
import { Badge, Card } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { loadCloudContext } from "@/lib/cloud/projects";
import { formatNumber, tr } from "@/lib/i18n";
import {
  listMyPublications,
  listPublications,
  withdrawPublication,
  type PublicationSummary,
} from "@/lib/publications/client";
import { searchPublications } from "@/lib/publications/search";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { formatDateTime } from "@/lib/utils";
import { EmptyState } from "@/components/ui/empty-state";
import { PublicationActions } from "@/components/publications/publication-actions";
import { publicationSocial, savedPublicationIds, type PublicationSocial } from "@/lib/publications/social";
import { VerifiedBadge } from "@/components/organisations/verified-badge";

type Tab = "public" | "internal" | "saved" | "mine";

/**
 * Visiteur de passage : en-tête du site. Utilisateur de l'application (profil sur cet
 * appareil) : même menu latéral que le reste du studio, pour ne pas le perdre en route.
 */
export function PublicationsShell({ children }: { children: React.ReactNode }) {
  const inApp = useAppStore((state) => Boolean(state.user));
  if (inApp) return <AppShell>{children}</AppShell>;
  return (
    <div className="min-h-screen bg-background">
      <MarketingHeader />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">{children}</main>
      <MarketingFooter />
    </div>
  );
}

export function PublicationBadges({ publication }: { publication: PublicationSummary }) {
  return (
    <>
      {publication.visibility === "public" ? (
        <Badge tone="emerald">
          <Globe2 className="mr-1 inline size-3" aria-hidden />
          {tr("Grand public", "Public")}
        </Badge>
      ) : (
        <Badge tone="indigo">
          <Users className="mr-1 inline size-3" aria-hidden />
          {tr("Interne", "Internal")}
        </Badge>
      )}
      <Badge tone="cyan">
        <FileText className="mr-1 inline size-3" aria-hidden />
        {tr("Rapport PDF", "PDF report")}
      </Badge>
      {publication.publisher_verified && <VerifiedBadge />}
    </>
  );
}

async function fetchAll() {
  try {
    const context = isCloudAuthEnabled() ? await loadCloudContext().catch(() => null) : null;
    const [all, own, saved] = await Promise.all([
      listPublications(),
      context ? listMyPublications(context.userId) : Promise.resolve([]),
      context ? savedPublicationIds().catch(() => [] as string[]) : Promise.resolve([] as string[]),
    ]);
    const social = await publicationSocial(all.map((item) => item.id)).catch(() => ({}) as Record<string, PublicationSocial>);
    return { all, own, saved, social, failed: false, member: context ? { userId: context.userId } : null };
  } catch {
    return { all: [] as PublicationSummary[], own: [] as PublicationSummary[], saved: [] as string[], social: {} as Record<string, PublicationSocial>, failed: true, member: null };
  }
}

export function PublicationsList() {
  const cloud = isSupabaseConfigured();
  const [tab, setTab] = useState<Tab>("public");
  const [items, setItems] = useState<PublicationSummary[] | null>(null);
  const [mine, setMine] = useState<PublicationSummary[]>([]);
  const [member, setMember] = useState<{ userId: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [confirmDialog, confirm] = useConfirm();
  const [social, setSocial] = useState<Record<string, PublicationSocial>>({});
  const [savedOrder, setSavedOrder] = useState<string[]>([]);

  const apply = useCallback((result: Awaited<ReturnType<typeof fetchAll>>) => {
    setMember(result.member);
    setItems(result.all);
    setMine(result.own);
    setSocial(result.social);
    setSavedOrder(result.saved);
    setFailed(result.failed);
  }, []);

  useEffect(() => {
    if (cloud) void fetchAll().then(apply);
  }, [cloud, apply]);

  async function withdraw(publication: PublicationSummary) {
    const ok = await confirm({
      title: tr("Retirer la publication ?", "Withdraw the publication?"),
      body: tr(
        `« ${publication.title} » ne sera plus visible par personne. Ce retrait est définitif.`,
        `“${publication.title}” will no longer be visible to anyone. This cannot be undone.`,
      ),
      confirmLabel: tr("Retirer", "Withdraw"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await withdrawPublication(publication.id);
      toast.success(tr("Publication retirée.", "Publication withdrawn."));
      apply(await fetchAll());
    } catch {
      toast.error(tr("Retrait impossible.", "Could not withdraw."));
    }
  }

  const publicItems = (items ?? []).filter((item) => item.visibility === "public");
  const internalItems = (items ?? []).filter((item) => item.visibility === "internal");
  // Enregistrées : dans l'ordre d'enregistrement (la plus récente d'abord) ; le bouton
  // « Enregistrer » d'une carte l'ajoute ou la retire tout de suite.
  const savedItems = [
    ...savedOrder.filter((id) => social[id]?.saved !== false),
    ...Object.keys(social).filter((id) => social[id]?.saved && !savedOrder.includes(id)),
  ]
    .map((id) => (items ?? []).find((item) => item.id === id))
    .filter((item): item is PublicationSummary => Boolean(item));
  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "public", label: tr("Grand public", "Public"), count: publicItems.length },
    ...(member
      ? [
          { id: "internal" as const, label: tr("Mes équipes", "My teams"), count: internalItems.length },
          { id: "saved" as const, label: tr("Enregistrées", "Saved"), count: savedItems.length },
          { id: "mine" as const, label: tr("Mes publications", "My publications"), count: mine.length },
        ]
      : []),
  ];
  const inTab = tab === "public" ? publicItems : tab === "internal" ? internalItems : tab === "saved" ? savedItems : mine;
  const filtered = verifiedOnly && tab !== "mine" ? inTab.filter((item) => item.publisher_verified) : inTab;
  const searching = query.trim() !== "";
  const shown = searching ? searchPublications(filtered, query) : filtered;

  return (
    <PublicationsShell>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-1 basis-80 items-start gap-4">
          <IconTile icon={BookOpen} className="size-12 max-sm:hidden" />
          <div className="min-w-0">
          <h1 className="text-3xl font-semibold">Publications</h1>
          <DismissibleHint id="publications-intro" variant="inline" className="mt-1 max-w-2xl">
            {tr(
              "Rapports de recherche finaux (PDF), publiés par les membres de Moko. Les données brutes ne sont jamais publiées. Connectez-vous pour commenter un rapport.",
              "Final research reports (PDF), published by Moko members. Raw data is never published. Sign in to comment on a report.",
            )}
          </DismissibleHint>
          </div>
        </div>
        {member && (
          <Button asChild size="sm" variant="outline" tip={tr("Ouvrez un projet puis « Publier »", "Open a project, then “Publish”")}>
            <Link href="/app">{tr("Publier depuis un projet", "Publish from a project")}</Link>
          </Button>
        )}
      </div>

      {!cloud ? (
        <Card className="mt-8 p-6 text-sm text-muted-foreground">
          {tr("Les publications ne sont pas disponibles sur cette installation (mode local seul).", "Publications are not available on this installation (local-only mode).")}
        </Card>
      ) : (
        <>
          {tabs.length > 1 && (
            <div role="group" aria-label={tr("Catégories de publications", "Publication categories")} className="mt-8 flex w-fit max-w-full flex-wrap gap-1 rounded-lg border border-border bg-muted/50 p-1">
              {tabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={tab === item.id}
                  aria-controls="pub-panel"
                  onClick={() => setTab(item.id)}
                  className={
                    tab === item.id
                      ? "min-h-10 rounded-md border border-border bg-card px-3 text-sm font-semibold text-cyan-800 dark:text-cyan-300"
                      : "min-h-10 rounded-md border border-transparent px-3 text-sm font-medium text-muted-foreground hover:text-foreground"
                  }
                >
                  {item.label} <span className="font-mono text-xs">({item.count})</span>
                </button>
              ))}
            </div>
          )}

          <search className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
            <label className="relative w-full max-w-md">
              <span className="sr-only">{tr("Rechercher une publication", "Search publications")}</span>
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={tr("Titre, auteur, organisation, discipline…", "Title, author, organisation, discipline…")}
                enterKeyHint="search"
                className="min-h-11 w-full rounded-lg border border-input bg-card pr-3 pl-9 text-sm placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:outline-none"
              />
            </label>
            {tab !== "mine" && (
              <label className="flex min-h-10 w-fit items-center gap-2 text-sm">
                <input type="checkbox" checked={verifiedOnly} onChange={(event) => setVerifiedOnly(event.target.checked)} className="size-4 accent-sky-600" />
                {tr("Seulement les organisations vérifiées", "Verified organisations only")}
                <VerifiedBadge compact />
              </label>
            )}
            <p role="status" className="w-full text-xs text-muted-foreground" data-testid="publication-search-count">
              {searching && items !== null && !failed
                ? tr(`${formatNumber(shown.length)} résultat(s) sur ${formatNumber(filtered.length)}`, `${formatNumber(shown.length)} result(s) of ${formatNumber(filtered.length)}`)
                : ""}
            </p>
          </search>

          <section id="pub-panel" aria-label={tabs.find((item) => item.id === tab)?.label} aria-busy={items === null} className="mt-6">
            {items === null ? (
              <ul className="grid gap-4 md:grid-cols-2" aria-label={tr("Chargement des publications", "Loading publications")}>
                {[0, 1].map((key) => (
                  <li key={key} className="space-y-3 rounded-xl border border-border bg-card p-5">
                    <span className="block h-5 w-2/3 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                    <span className="block h-3 w-full animate-pulse rounded bg-muted motion-reduce:animate-none" />
                    <span className="block h-3 w-4/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                  </li>
                ))}
              </ul>
            ) : failed ? (
              <Card className="px-6">
                <EmptyState
                  art="shelf"
                  title={tr("Les publications ne sont pas disponibles pour le moment", "Publications are not available right now")}
                  description={tr("Le service ne répond pas. Réessayez dans quelques minutes.", "The service is not responding. Try again in a few minutes.")}
                />
              </Card>
            ) : shown.length === 0 ? (
              <Card className="px-6">
                <EmptyState
                  art="shelf"
                  title={
                    tab === "mine"
                      ? tr("Vous n'avez encore rien publié", "You haven't published anything yet")
                      : tab === "saved" && !searching
                      ? tr("Aucune publication enregistrée", "No saved publication")
                      : searching && filtered.length
                        ? tr(`Aucune publication ne correspond à « ${query.trim()} »`, `No publication matches “${query.trim()}”`)
                        : verifiedOnly && inTab.length
                        ? tr("Aucune publication d'une organisation vérifiée ici", "No publication from a verified organisation here")
                        : tr("Aucune publication pour l'instant", "No publications yet")
                  }
                  description={
                    searching && filtered.length
                      ? tr("Essayez moins de mots, ou une autre orthographe.", "Try fewer words, or another spelling.")
                      : tab === "mine"
                      ? tr("Ouvrez un projet nettoyé et choisissez « Publier ».", "Open a cleaned project and choose “Publish”.")
                      : tab === "saved"
                      ? tr("Le bouton « Enregistrer » d'une publication la garde ici pour plus tard.", "A publication's “Save” button keeps it here for later.")
                      : tr("Les travaux publiés par les chercheurs apparaîtront ici.", "Work published by researchers will show up here.")
                  }
                />
              </Card>
            ) : (
              <ul className="grid gap-4 md:grid-cols-2">
                {shown.map((publication) => (
                  <li key={publication.id}>
                    <PublicationCard
                      publication={publication}
                      social={social[publication.id]}
                      signedIn={Boolean(member)}
                      onSocial={(next) => setSocial((current) => ({ ...current, [publication.id]: next }))}
                      onWithdraw={
                        tab === "mine" && publication.status === "published" ? () => void withdraw(publication) : undefined
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      {confirmDialog}
    </PublicationsShell>
  );
}

function PublicationCard({
  publication,
  onWithdraw,
  social,
  signedIn,
  onSocial,
}: {
  publication: PublicationSummary;
  onWithdraw?: () => void;
  social?: PublicationSocial;
  signedIn: boolean;
  onSocial: (next: PublicationSocial) => void;
}) {
  const live = publication.status === "published";
  return (
    <Card className="flex h-full flex-col gap-4 p-5 transition-colors hover:border-cyan-600/50 dark:hover:border-cyan-400/50">
      <div className="flex flex-wrap gap-1.5">
        {live ? (
          <PublicationBadges publication={publication} />
        ) : (
          <Badge tone="rose">
            <Lock className="mr-1 inline size-3" aria-hidden />
            {tr("Retirée", "Withdrawn")}
          </Badge>
        )}
        {publication.discipline && <Badge>{publication.discipline}</Badge>}
      </div>
      <div className="min-w-0">
        <h2 id={`pub-${publication.id}`} className="text-lg font-semibold leading-snug">
          {live ? (
            <Link href={`/publications/${publication.id}`} className="hover:underline">
              {publication.title}
            </Link>
          ) : (
            publication.title
          )}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          <span className={publication.publisher_verified ? "inline-flex items-center gap-1 font-semibold text-foreground" : undefined}>
            {publication.publisher}
            {publication.publisher_verified && <VerifiedBadge compact className="[&_svg]:size-3.5" />}
          </span>
          {publication.authors && ` · ${publication.authors}`}
          {publication.published_at && ` · ${formatDateTime(publication.published_at)}`}
        </p>
      </div>
      {publication.summary && <p className="line-clamp-3 text-sm text-foreground/90">{publication.summary}</p>}
      <dl className="mt-auto grid grid-cols-3 divide-x divide-border rounded-lg bg-muted/50 py-3 text-xs text-muted-foreground [&>div]:flex [&>div]:flex-col [&>div]:justify-between [&>div]:px-3">
        <div>
          <dt>{tr("Lignes analysées", "Rows analysed")}</dt>
          <dd className="mt-0.5 text-base font-semibold tabular-nums text-foreground">{formatNumber(publication.row_count ?? 0)}</dd>
        </div>
        <div>
          <dt>{tr("Variables", "Variables")}</dt>
          <dd className="mt-0.5 text-base font-semibold tabular-nums text-foreground">{publication.column_count ?? 0}</dd>
        </div>
        <div>
          <dt>{tr("Complétude", "Completeness")}</dt>
          <dd className="mt-0.5 text-base font-semibold tabular-nums text-foreground">{publication.completeness ?? 0} %</dd>
        </div>
      </dl>
      {live && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <PublicationActions
            compact
            publication={publication}
            social={social}
            signedIn={signedIn}
            onChange={onSocial}
            commentsHref={`/publications/${publication.id}#comments`}
          />
          <Button asChild size="sm" variant="outline">
            <Link href={`/publications/${publication.id}`} aria-describedby={`pub-${publication.id}`}>
              {tr("Lire le rapport", "Read the report")}
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </div>
      )}
      {onWithdraw && (
        <div>
          <Button type="button" size="sm" variant="outline" onClick={onWithdraw} tip={tr("Retirer définitivement cette publication", "Permanently withdraw this publication")}>
            {tr("Retirer", "Withdraw")}
          </Button>
        </div>
      )}
    </Card>
  );
}
