"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Download, ShieldCheck } from "lucide-react";
import { PublicationBadges, PublicationsShell } from "@/components/publications/publications-list";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatNumber, tr } from "@/lib/i18n";
import { fetchRows, getPublication, type PublicationDetail, type RowsPage } from "@/lib/publications/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { formatDateTime } from "@/lib/utils";

const PAGE = 50;

/**
 * Lecteur d'une publication. Les lignes arrivent page par page (`no-store`) et ne vivent
 * que dans l'état React de cette page : ni IndexedDB, ni localStorage, ni cache HTTP.
 * Fermer l'onglet efface tout ; seul le bouton « Télécharger » (si l'auteur l'a permis)
 * enregistre un fichier.
 */
export function PublicationViewer({ id }: { id: string }) {
  // Sans Supabase (mode local seul) : rien à afficher.
  const [publication, setPublication] = useState<PublicationDetail | null | undefined>(() => (isSupabaseConfigured() ? undefined : null));
  const [page, setPage] = useState<RowsPage | null>(null);
  const [offset, setOffset] = useState(0);
  const [rowsError, setRowsError] = useState(false);
  const captionId = useId();

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    getPublication(id)
      .then(setPublication)
      .catch(() => setPublication(null));
  }, [id]);

  useEffect(() => {
    if (!publication) return;
    const controller = new AbortController();
    fetchRows(id, offset, PAGE, controller.signal)
      .then((next) => {
        setPage(next);
        setRowsError(false);
      })
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) setRowsError(true);
      });
    return () => controller.abort();
  }, [id, offset, publication]);

  if (publication === undefined) {
    return (
      <PublicationsShell>
        <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>
      </PublicationsShell>
    );
  }
  if (publication === null) {
    return (
      <PublicationsShell>
        <BackLink />
        <Card className="mt-6 p-6 text-sm">
          {tr(
            "Publication introuvable : elle a été retirée, ou elle est réservée aux membres d'une équipe (connectez-vous).",
            "Publication not found: it was withdrawn, or it's restricted to a team's members (sign in).",
          )}
        </Card>
      </PublicationsShell>
    );
  }

  const labels = new Map(publication.codebook.map((variable) => [variable.name, variable.label]));
  const total = page?.total ?? publication.row_count ?? 0;
  const last = Math.min(offset + PAGE, total);
  const canDownload = publication.access === "read_download";

  return (
    <PublicationsShell>
      <BackLink />
      <article className="mt-4 space-y-6">
        <header className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            <PublicationBadges publication={publication} />
          </div>
          <h1 className="text-3xl font-black tracking-tight">{publication.title}</h1>
          <p className="text-sm text-muted-foreground">
            {publication.publisher}
            {publication.authors && ` · ${publication.authors}`}
            {publication.published_at && ` · ${tr("publié le", "published")} ${formatDateTime(publication.published_at)}`}
            {publication.discipline && ` · ${publication.discipline}`}
          </p>
          {publication.summary && <p className="max-w-3xl whitespace-pre-line leading-relaxed">{publication.summary}</p>}
        </header>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">{tr("Lignes", "Rows")}</dt>
              <dd className="font-mono font-semibold">{formatNumber(publication.row_count ?? 0)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{tr("Variables", "Variables")}</dt>
              <dd className="font-mono font-semibold">{publication.column_count ?? 0}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{tr("Cellules remplies", "Filled cells")}</dt>
              <dd className="font-mono font-semibold">{publication.completeness ?? 0} %</dd>
            </div>
          </dl>
          {canDownload && (
            <Button asChild variant="accent" size="sm" tip={tr("Télécharger le fichier CSV de la publication", "Download the publication's CSV file")}>
              <a href={`/api/publications/${publication.id}/download`} download>
                <Download className="size-4" aria-hidden />
                {tr("Télécharger (CSV)", "Download (CSV)")}
              </a>
            </Button>
          )}
        </div>

        {!canDownload && (
          <p className="flex gap-2 rounded-xl border border-border bg-muted/40 p-3 text-sm">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
            <span>
              {tr(
                "Lecture seule : l'auteur n'a pas autorisé le téléchargement. Les données s'affichent par pages et ne sont pas enregistrées sur votre appareil ; tout disparaît quand vous fermez la page.",
                "Read only: the author did not allow downloading. Data is shown page by page and isn't saved on your device; everything is gone when you close the page.",
              )}
            </span>
          </p>
        )}

        <section aria-labelledby={captionId} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id={captionId} className="text-lg font-bold">
              {tr("Données", "Data")}
            </h2>
            <nav aria-label={tr("Pages de données", "Data pages")} className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground" aria-live="polite">
                {total ? `${formatNumber(offset + 1)}–${formatNumber(last)} / ${formatNumber(total)}` : "0"}
              </span>
              <Button type="button" size="icon" variant="outline" aria-label={tr("Page précédente", "Previous page")} disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
                <ChevronLeft className="size-4" aria-hidden />
              </Button>
              <Button type="button" size="icon" variant="outline" aria-label={tr("Page suivante", "Next page")} disabled={last >= total} onClick={() => setOffset(offset + PAGE)}>
                <ChevronRight className="size-4" aria-hidden />
              </Button>
            </nav>
          </div>

          {rowsError ? (
            <Card className="p-6 text-sm">{tr("Impossible de charger les données.", "Could not load the data.")}</Card>
          ) : !page ? (
            <p className="text-sm text-muted-foreground">{tr("Chargement des données…", "Loading data…")}</p>
          ) : (
            <div tabIndex={0} role="region" aria-label={tr("Tableau des données", "Data table")} className="max-h-[70vh] overflow-auto rounded-2xl border border-border bg-card">
              <table className="min-w-full border-separate border-spacing-0 text-xs">
                <thead className="sticky top-0 z-10 bg-muted">
                  <tr>
                    <th scope="col" className="border-b border-border px-3 py-2 text-right font-medium text-muted-foreground">
                      #
                    </th>
                    {page.columns.map((name) => (
                      <th key={name} scope="col" className="border-b border-border px-3 py-2 text-left font-medium" title={labels.get(name) || undefined}>
                        <span className="font-mono">{name}</span>
                        {labels.get(name) && labels.get(name) !== name && <span className="block font-normal text-muted-foreground">{labels.get(name)}</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {page.rows.map((row, index) => (
                    <tr key={page.offset + index} className="odd:bg-muted/30">
                      <th scope="row" className="border-b border-border px-3 py-1.5 text-right font-mono font-normal text-muted-foreground">
                        {formatNumber(page.offset + index + 1)}
                      </th>
                      {row.map((value, c) => (
                        <td key={c} className="max-w-64 truncate border-b border-border px-3 py-1.5" title={value.length > 40 ? value : undefined}>
                          {value}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby={`${captionId}-codebook`} className="space-y-3">
          <h2 id={`${captionId}-codebook`} className="text-lg font-bold">
            {tr("Dictionnaire des variables", "Codebook")}
          </h2>
          <div tabIndex={0} role="region" aria-label={tr("Tableau du dictionnaire", "Codebook table")} className="overflow-auto rounded-2xl border border-border bg-card">
            <table className="min-w-full border-separate border-spacing-0 text-xs">
              <thead className="bg-muted">
                <tr>
                  <th scope="col" className="border-b border-border px-3 py-2 text-left font-medium">{tr("Variable", "Variable")}</th>
                  <th scope="col" className="border-b border-border px-3 py-2 text-left font-medium">{tr("Libellé", "Label")}</th>
                  <th scope="col" className="border-b border-border px-3 py-2 text-left font-medium">Type</th>
                  <th scope="col" className="border-b border-border px-3 py-2 text-left font-medium">{tr("Codes manquants", "Missing codes")}</th>
                  <th scope="col" className="border-b border-border px-3 py-2 text-right font-medium">{tr("Remplie", "Filled")}</th>
                </tr>
              </thead>
              <tbody>
                {publication.codebook.map((variable) => (
                  <tr key={variable.name}>
                    <th scope="row" className="border-b border-border px-3 py-1.5 text-left font-mono font-normal">{variable.name}</th>
                    <td className="border-b border-border px-3 py-1.5">{variable.label}</td>
                    <td className="border-b border-border px-3 py-1.5">{variable.type}</td>
                    <td className="border-b border-border px-3 py-1.5 font-mono">{variable.missingValues.join(", ") || "—"}</td>
                    <td className="whitespace-nowrap border-b border-border px-3 py-1.5 text-right font-mono">
                      {publication.column_completeness?.[variable.name] ?? "—"} %
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </article>
    </PublicationsShell>
  );
}

function BackLink() {
  return (
    <Link href="/publications" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden />
      {tr("Toutes les publications", "All publications")}
    </Link>
  );
}
