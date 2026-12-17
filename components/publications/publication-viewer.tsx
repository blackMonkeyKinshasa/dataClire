"use client";

import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, ExternalLink, MessageSquare, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PublicationBadges, PublicationsShell } from "@/components/publications/publications-list";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label, Textarea } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { formatNumber, tr } from "@/lib/i18n";
import {
  addComment,
  canModerate,
  deleteComment,
  getPublication,
  listComments,
  MAX_COMMENT,
  PublishError,
  reportUrl,
  type PublicationComment,
  type PublicationDetail,
} from "@/lib/publications/client";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { formatDateTime } from "@/lib/utils";

/**
 * Lecteur d'une publication : le rapport final (PDF) dans la page, puis les commentaires
 * des utilisateurs connectés qui peuvent la lire.
 */
export function PublicationViewer({ id }: { id: string }) {
  // Sans Supabase (mode local seul) : rien à afficher.
  const [publication, setPublication] = useState<PublicationDetail | null | undefined>(() => (isSupabaseConfigured() ? undefined : null));

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    getPublication(id)
      .then(setPublication)
      .catch(() => setPublication(null));
  }, [id]);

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
              <dt className="text-xs text-muted-foreground">{tr("Lignes analysées", "Rows analysed")}</dt>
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
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm" tip={tr("Ouvrir le rapport dans un nouvel onglet", "Open the report in a new tab")}>
              <a href={reportUrl(publication.id)} target="_blank" rel="noopener">
                <ExternalLink className="size-4" aria-hidden />
                {tr("Ouvrir", "Open")}
              </a>
            </Button>
            <Button asChild variant="accent" size="sm" tip={tr("Télécharger le rapport PDF", "Download the PDF report")}>
              <a href={reportUrl(publication.id, true)} download>
                <Download className="size-4" aria-hidden />
                {tr("Télécharger (PDF)", "Download (PDF)")}
              </a>
            </Button>
          </div>
        </div>

        {/* Les navigateurs de téléphone n'affichent pas toujours un PDF dans un cadre : « Ouvrir » reste là. */}
        <iframe
          src={reportUrl(publication.id)}
          title={tr(`Rapport : ${publication.title}`, `Report: ${publication.title}`)}
          className="h-[80vh] w-full rounded-2xl border border-border bg-muted"
          data-testid="publication-report"
        />
        <p className="-mt-4 text-xs text-muted-foreground">
          {tr(
            "Le rapport ne s'affiche pas (fréquent sur téléphone) ? Utilisez « Ouvrir » ou « Télécharger (PDF) ».",
            "The report doesn't show (common on phones)? Use “Open” or “Download (PDF)”.",
          )}
        </p>

        <Comments publication={publication} />
      </article>
    </PublicationsShell>
  );
}

function Comments({ publication }: { publication: PublicationDetail }) {
  const ids = useId();
  const [dialog, confirm] = useConfirm();
  // undefined : on ne sait pas encore ; null : pas connecté.
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [moderator, setModerator] = useState(false);
  const [comments, setComments] = useState<PublicationComment[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);

  const load = useCallback(async () => {
    try {
      setComments(await listComments(publication.id));
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [publication.id]);

  useEffect(() => {
    let cancelled = false;
    void createClient()
      .auth.getUser()
      .then(async ({ data }) => {
        if (cancelled) return;
        const uid = data.user && !data.user.is_anonymous ? data.user.id : null;
        setUserId(uid);
        if (!uid) return;
        void load();
        const mod = await canModerate(publication.id).catch(() => false);
        if (!cancelled) setModerator(mod);
      });
    return () => {
      cancelled = true;
    };
  }, [load, publication.id]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    setPending(true);
    try {
      const added = await addComment(publication.id, draft);
      setComments((current) => [...(current ?? []), added]);
      setDraft("");
    } catch (error) {
      toast.error(
        error instanceof PublishError && error.code === "rate_limited"
          ? tr("Trop de commentaires en peu de temps. Réessayez dans quelques minutes.", "Too many comments in a short time. Try again in a few minutes.")
          : tr("Commentaire non envoyé. Vérifiez la connexion.", "Comment not sent. Check the connection."),
      );
    } finally {
      setPending(false);
    }
  }

  async function remove(comment: PublicationComment) {
    const ok = await confirm({
      title: tr("Supprimer ce commentaire ?", "Delete this comment?"),
      body: tr("Il disparaît pour tous les lecteurs.", "It disappears for all readers."),
      confirmLabel: tr("Supprimer", "Delete"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteComment(comment.id);
      setComments((current) => (current ?? []).filter((item) => item.id !== comment.id));
    } catch {
      toast.error(tr("Suppression impossible.", "Could not delete."));
    }
  }

  return (
    <section aria-labelledby={`${ids}-title`} className="max-w-3xl space-y-4" data-testid="publication-comments">
      <h2 id={`${ids}-title`} className="flex items-center gap-2 text-lg font-bold">
        <MessageSquare className="size-5" aria-hidden />
        {tr("Commentaires", "Comments")}
        {comments && comments.length > 0 && <span className="font-mono text-sm font-normal text-muted-foreground">({comments.length})</span>}
      </h2>

      {userId === undefined ? (
        <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>
      ) : userId === null ? (
        <Card className="p-4 text-sm">
          {tr("Les commentaires sont réservés aux utilisateurs connectés. ", "Comments are for signed-in users. ")}
          <Link href="/login" className="font-semibold text-cyan-700 underline-offset-2 hover:underline dark:text-cyan-400">
            {tr("Se connecter", "Sign in")}
          </Link>
        </Card>
      ) : (
        <>
          {loadError ? (
            <p className="text-sm text-muted-foreground">{tr("Impossible de charger les commentaires.", "Could not load the comments.")}</p>
          ) : !comments ? (
            <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>
          ) : comments.length === 0 ? (
            <p className="text-sm text-muted-foreground">{tr("Aucun commentaire pour l'instant.", "No comments yet.")}</p>
          ) : (
            <ol className="space-y-3">
              {comments.map((comment) => (
                <li key={comment.id} className="rounded-2xl border border-border bg-card p-4" data-testid="publication-comment">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm">
                      <span className="font-semibold">{comment.author_name}</span>
                      <span className="text-muted-foreground"> · {formatDateTime(comment.created_at)}</span>
                    </p>
                    {(comment.author_id === userId || moderator) && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={tr(`Supprimer le commentaire de ${comment.author_name}`, `Delete ${comment.author_name}'s comment`)}
                        onClick={() => void remove(comment)}
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    )}
                  </div>
                  <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed">{comment.body}</p>
                </li>
              ))}
            </ol>
          )}

          <form onSubmit={submit} className="space-y-2">
            <Label htmlFor={`${ids}-body`}>{tr("Votre commentaire", "Your comment")}</Label>
            <Textarea
              id={`${ids}-body`}
              name="comment"
              required
              maxLength={MAX_COMMENT}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-describedby={`${ids}-count`}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p id={`${ids}-count`} className="text-xs text-muted-foreground">
                {tr(
                  `${draft.length} / ${MAX_COMMENT} caractères. Votre nom s'affiche avec le commentaire.`,
                  `${draft.length} / ${MAX_COMMENT} characters. Your name is shown with the comment.`,
                )}
              </p>
              <Button type="submit" size="sm" variant="accent" disabled={pending || !draft.trim()}>
                {pending ? tr("Envoi…", "Sending…") : tr("Publier le commentaire", "Post comment")}
              </Button>
            </div>
          </form>
        </>
      )}
      {dialog}
    </section>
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
