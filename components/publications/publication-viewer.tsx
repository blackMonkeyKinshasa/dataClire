"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BadgeCheck, Download, ExternalLink, LogIn, MessageSquare, Reply, Trash2 } from "lucide-react";
import { VerifiedBadge } from "@/components/organisations/verified-badge";
import { toast } from "sonner";
import { PublicationBadges, PublicationsShell } from "@/components/publications/publications-list";
import { PublicationActions } from "@/components/publications/publication-actions";
import { publicationSocial, type PublicationSocial } from "@/lib/publications/social";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/section-header";
import { Badge, Card } from "@/components/ui/card";
import { Label, Textarea } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { formatNumber, numberLocale, tr } from "@/lib/i18n";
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
import { cn, formatDateTime } from "@/lib/utils";

/**
 * Lecteur d'une publication : le rapport final (PDF) dans la page, puis les commentaires
 * des utilisateurs connectés qui peuvent la lire.
 */
export function PublicationViewer({ id }: { id: string }) {
  // Sans Supabase (mode local seul) : rien à afficher.
  const [publication, setPublication] = useState<PublicationDetail | null | undefined>(() => (isSupabaseConfigured() ? undefined : null));
  const userId = useSignedInUser();
  const [social, setSocial] = useState<PublicationSocial | undefined>(undefined);

  // Compteurs et état « j'aime / enregistrée » : relus quand la session est connue.
  useEffect(() => {
    if (!isSupabaseConfigured() || userId === undefined) return;
    publicationSocial([id])
      .then((map) => setSocial(map[id]))
      .catch(() => undefined);
  }, [id, userId]);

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
          <h1 className="text-3xl font-semibold">{publication.title}</h1>
          <p className="text-sm text-muted-foreground">
            <span className={publication.publisher_verified ? "inline-flex items-center gap-1 font-semibold text-foreground" : undefined}>
              {publication.publisher}
              {publication.publisher_verified && <VerifiedBadge compact />}
            </span>
            {publication.authors && ` · ${publication.authors}`}
            {publication.published_at && ` · ${tr("publié le", "published")} ${formatDateTime(publication.published_at)}`}
            {publication.discipline && ` · ${publication.discipline}`}
          </p>
          {publication.publisher_verified && (
            <p className="flex max-w-3xl items-start gap-2 rounded-xl border border-sky-500/40 bg-sky-500/5 px-3 py-2 text-sm" data-testid="verified-publisher">
              <BadgeCheck className="mt-0.5 size-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden />
              <span>
                {tr(
                  `Publié par une organisation vérifiée : l'équipe DataClira a contrôlé l'identité de « ${publication.publisher} » (nom légal, enregistrement, site officiel).`,
                  `Published by a verified organisation: the DataClira team checked the identity of “${publication.publisher}” (legal name, registration, official website).`,
                )}
              </span>
            </p>
          )}
          {publication.summary && <p className="max-w-3xl whitespace-pre-line leading-relaxed">{publication.summary}</p>}
          <div className="border-y border-border py-1.5">
            <PublicationActions publication={publication} social={social} signedIn={Boolean(userId)} onChange={setSocial} />
          </div>
        </header>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <dl className="grid grid-cols-3 divide-x divide-border rounded-lg border border-border bg-card py-3 text-sm [&>div]:flex [&>div]:flex-col [&>div]:justify-between [&>div]:px-4">
            <div>
              <dt className="text-xs text-muted-foreground">{tr("Lignes analysées", "Rows analysed")}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums">{formatNumber(publication.row_count ?? 0)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{tr("Variables", "Variables")}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums">{publication.column_count ?? 0}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{tr("Cellules remplies", "Filled cells")}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums">{publication.completeness ?? 0} %</dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm" tip={tr("Ouvrir le rapport dans un nouvel onglet", "Open the report in a new tab")}>
              <a href={reportUrl(publication.id)} target="_blank" rel="noopener">
                <ExternalLink className="size-4" aria-hidden />
                {tr("Ouvrir", "Open")}
              </a>
            </Button>
            {userId ? (
              <Button asChild variant="accent" size="sm" tip={tr("Télécharger le rapport PDF", "Download the PDF report")}>
                <a href={reportUrl(publication.id, true)} download>
                  <Download className="size-4" aria-hidden />
                  {tr("Télécharger (PDF)", "Download (PDF)")}
                </a>
              </Button>
            ) : userId === null ? (
              <Button asChild variant="accent" size="sm" tip={tr("Le téléchargement est réservé aux utilisateurs connectés", "Downloading is for signed-in users")}>
                <Link href="/login">
                  <LogIn className="size-4" aria-hidden />
                  {tr("Se connecter pour télécharger", "Sign in to download")}
                </Link>
              </Button>
            ) : null}
          </div>
        </div>

        {/* Les navigateurs de téléphone n'affichent pas toujours un PDF dans un cadre : « Ouvrir » reste là. */}
        <iframe
          // Sans compte : barre d'outils du lecteur PDF masquée (Chrome, Edge), pas de bouton d'enregistrement.
          src={userId ? reportUrl(publication.id) : `${reportUrl(publication.id)}#toolbar=0&navpanes=0`}
          title={tr(`Rapport : ${publication.title}`, `Report: ${publication.title}`)}
          className="h-[80vh] w-full rounded-xl border border-border bg-muted"
          data-testid="publication-report"
        />
        <p className="-mt-4 text-xs text-muted-foreground">
          {tr(
            "Le rapport ne s'affiche pas (fréquent sur téléphone) ? Utilisez « Ouvrir ».",
            "The report doesn't show (common on phones)? Use “Open”.",
          )}
        </p>

        <Comments publication={publication} userId={userId} />
      </article>
    </PublicationsShell>
  );
}

/** undefined : on ne sait pas encore ; null : pas connecté (ou session anonyme d'enquêteur). */
function useSignedInUser() {
  const [userId, setUserId] = useState<string | null | undefined>(() => (isSupabaseConfigured() ? undefined : null));
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let cancelled = false;
    void createClient()
      .auth.getUser()
      .then(({ data }) => {
        if (!cancelled) setUserId(data.user && !data.user.is_anonymous ? data.user.id : null);
      })
      .catch(() => !cancelled && setUserId(null));
    return () => {
      cancelled = true;
    };
  }, []);
  return userId;
}

/** « il y a 5 min », « hier »… ; date complète au survol. */
function relativeTime(iso: string, now: number) {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const format = new Intl.RelativeTimeFormat(numberLocale(), { numeric: "auto", style: "short" });
  const abs = Math.abs(seconds);
  if (abs < 60) return format.format(0, "second");
  if (abs < 3600) return format.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return format.format(Math.round(seconds / 3600), "hour");
  if (abs < 86400 * 30) return format.format(Math.round(seconds / 86400), "day");
  return new Intl.DateTimeFormat(numberLocale(), { dateStyle: "medium" }).format(new Date(iso));
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts.at(-1)![0] : "")).toUpperCase() || "?";
}

const AVATAR_TONES = [
  "bg-cyan-600 text-white",
  "bg-indigo-600 text-white",
  "bg-emerald-600 text-white",
  "bg-amber-500 text-black",
  "bg-rose-600 text-white",
  "bg-violet-600 text-white",
];

function Avatar({ comment, small }: { comment: PublicationComment; small?: boolean }) {
  let hash = 0;
  for (const char of comment.author_id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-semibold",
        small ? "size-7 text-[0.65rem]" : "size-9 text-xs",
        AVATAR_TONES[hash % AVATAR_TONES.length],
      )}
    >
      {initials(comment.author_name)}
    </span>
  );
}

type Thread = { root: PublicationComment; replies: PublicationComment[] };

function Comments({ publication, userId }: { publication: PublicationDetail; userId: string | null | undefined }) {
  const ids = useId();
  const [dialog, confirm] = useConfirm();
  const [moderator, setModerator] = useState(false);
  const [comments, setComments] = useState<PublicationComment[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    listComments(publication.id)
      .then((list) => {
        if (cancelled) return;
        setComments(list);
        setNow(Date.now());
        setLoadError(false);
      })
      .catch(() => !cancelled && setLoadError(true));
    void canModerate(publication.id)
      .catch(() => false)
      .then((mod) => !cancelled && setModerator(mod));
    return () => {
      cancelled = true;
    };
  }, [publication.id, userId]);

  // Fils : commentaires de premier niveau, réponses dans l'ordre chronologique.
  const threads = useMemo<Thread[]>(() => {
    const replies = new Map<string, PublicationComment[]>();
    const roots: PublicationComment[] = [];
    for (const comment of comments ?? []) {
      if (comment.parent_id) replies.set(comment.parent_id, [...(replies.get(comment.parent_id) ?? []), comment]);
      else roots.push(comment);
    }
    return roots.map((root) => ({ root, replies: replies.get(root.id) ?? [] }));
  }, [comments]);

  async function post(body: string, parentId?: string) {
    const added = await addComment(publication.id, body, parentId);
    setComments((current) => [...(current ?? []), added]);
    setNow(Date.now());
  }

  function failed(error: unknown) {
    toast.error(
      error instanceof PublishError && error.code === "rate_limited"
        ? tr("Trop de messages en peu de temps. Réessayez dans quelques minutes.", "Too many messages in a short time. Try again in a few minutes.")
        : tr("Message non envoyé. Vérifiez la connexion.", "Message not sent. Check the connection."),
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    setPending(true);
    try {
      await post(draft);
      setDraft("");
    } catch (error) {
      failed(error);
    } finally {
      setPending(false);
    }
  }

  async function remove(comment: PublicationComment) {
    const ok = await confirm({
      title: comment.parent_id ? tr("Supprimer cette réponse ?", "Delete this reply?") : tr("Supprimer ce commentaire ?", "Delete this comment?"),
      body: comment.parent_id
        ? tr("Elle disparaît pour tous les lecteurs.", "It disappears for all readers.")
        : tr("Il disparaît pour tous les lecteurs, avec ses réponses.", "It disappears for all readers, with its replies."),
      confirmLabel: tr("Supprimer", "Delete"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteComment(comment.id);
      setComments((current) => (current ?? []).filter((item) => item.id !== comment.id && item.parent_id !== comment.id));
    } catch {
      toast.error(tr("Suppression impossible.", "Could not delete."));
    }
  }

  const count = threads.length;

  return (
    <section id="comments" aria-labelledby={`${ids}-title`} className="max-w-3xl scroll-mt-6 space-y-4" data-testid="publication-comments">
      <h2 id={`${ids}-title`} className="flex items-center gap-3 text-lg font-semibold">
        <IconTile icon={MessageSquare} />
        {tr("Commentaires", "Comments")}
        {count > 0 && <span className="font-mono text-sm font-normal text-muted-foreground">({count})</span>}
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
          <form onSubmit={submit} className="space-y-2">
            <Label htmlFor={`${ids}-body`} className="sr-only">
              {tr("Votre commentaire", "Your comment")}
            </Label>
            <Textarea
              id={`${ids}-body`}
              name="comment"
              required
              rows={3}
              maxLength={MAX_COMMENT}
              placeholder={tr("Votre commentaire sur ce rapport…", "Your comment on this report…")}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-describedby={`${ids}-count`}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p id={`${ids}-count`} className="text-xs text-muted-foreground">
                {tr(
                  `${draft.length} / ${MAX_COMMENT} · votre nom s'affiche avec le commentaire ; l'auteur du rapport peut vous répondre.`,
                  `${draft.length} / ${MAX_COMMENT} · your name is shown with the comment; the report's author can reply.`,
                )}
              </p>
              <Button type="submit" size="sm" variant="accent" disabled={pending || !draft.trim()}>
                {pending ? tr("Envoi…", "Sending…") : tr("Publier le commentaire", "Post comment")}
              </Button>
            </div>
          </form>

          {loadError ? (
            <p className="text-sm text-muted-foreground">{tr("Impossible de charger les commentaires.", "Could not load the comments.")}</p>
          ) : !comments ? (
            <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>
          ) : count === 0 ? (
            <p className="text-sm text-muted-foreground">{tr("Aucun commentaire pour l'instant.", "No comments yet.")}</p>
          ) : (
            <ol className="divide-y divide-border rounded-xl border border-border bg-card">
              {threads.map((thread) => (
                <CommentThread
                  key={thread.root.id}
                  thread={thread}
                  userId={userId}
                  moderator={moderator}
                  now={now}
                  onReply={(body) => post(body, thread.root.id)}
                  onFailed={failed}
                  onRemove={remove}
                />
              ))}
            </ol>
          )}
        </>
      )}
      {dialog}
    </section>
  );
}

function CommentThread({
  thread,
  userId,
  moderator,
  now,
  onReply,
  onFailed,
  onRemove,
}: {
  thread: Thread;
  userId: string;
  moderator: boolean;
  now: number;
  onReply: (body: string) => Promise<void>;
  onFailed: (error: unknown) => void;
  onRemove: (comment: PublicationComment) => void;
}) {
  const ids = useId();
  const { root, replies } = thread;
  // Droit de réponse : l'auteur du commentaire et l'éditeur (auteur de la publication, admin).
  const canReply = root.author_id === userId || moderator;
  const [repliesOpen, setRepliesOpen] = useState(replies.length <= 2);
  const [replying, setReplying] = useState(false);
  const [reply, setReply] = useState("");
  const [pending, setPending] = useState(false);
  const replyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (replying) replyRef.current?.focus();
  }, [replying]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!reply.trim()) return;
    setPending(true);
    try {
      await onReply(reply);
      setReply("");
      setReplying(false);
      setRepliesOpen(true);
    } catch (error) {
      onFailed(error);
    } finally {
      setPending(false);
    }
  }

  return (
    <li className="p-4" data-testid="publication-comment">
      <CommentBody comment={root} now={now} canDelete={root.author_id === userId || moderator} onRemove={onRemove}>
        {canReply && !replying && (
          <button
            type="button"
            className="inline-flex min-h-8 items-center gap-1 rounded-md px-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => setReplying(true)}
            aria-label={tr(`Répondre à ${root.author_name}`, `Reply to ${root.author_name}`)}
          >
            <Reply className="size-3.5" aria-hidden />
            {tr("Répondre", "Reply")}
          </button>
        )}
      </CommentBody>

      {(replies.length > 0 || replying) && (
        <div className="ml-[2.875rem] mt-2 border-l-2 border-border pl-3">
          {replies.length > 0 && (
            <details open={repliesOpen} onToggle={(e) => setRepliesOpen(e.currentTarget.open)} className="group">
              <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-md px-1.5 text-xs font-semibold text-cyan-700 hover:bg-muted dark:text-cyan-400 [&::-webkit-details-marker]:hidden">
                <span aria-hidden className="inline-block transition-transform group-open:rotate-90">›</span>
                {repliesOpen
                  ? tr("Masquer les réponses", "Hide replies")
                  : tr(`Voir ${replies.length > 1 ? `les ${replies.length} réponses` : "la réponse"}`, `View ${replies.length > 1 ? `${replies.length} replies` : "1 reply"}`)}
              </summary>
              <ol className="mt-1 space-y-3" aria-label={tr(`Réponses à ${root.author_name}`, `Replies to ${root.author_name}`)}>
                {replies.map((item) => (
                  <li key={item.id} data-testid="publication-reply">
                    <CommentBody comment={item} now={now} small canDelete={item.author_id === userId || moderator} onRemove={onRemove} />
                  </li>
                ))}
              </ol>
            </details>
          )}
          {replying && (
            <form onSubmit={send} className="mt-2 space-y-2">
              <Label htmlFor={`${ids}-reply`} className="sr-only">
                {tr(`Réponse à ${root.author_name}`, `Reply to ${root.author_name}`)}
              </Label>
              <Textarea
                ref={replyRef}
                id={`${ids}-reply`}
                name="reply"
                rows={2}
                required
                maxLength={MAX_COMMENT}
                placeholder={tr(`Répondre à ${root.author_name}…`, `Reply to ${root.author_name}…`)}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setReplying(false);
                }}
              />
              <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => setReplying(false)} disabled={pending}>
                  {tr("Annuler", "Cancel")}
                </Button>
                <Button type="submit" size="sm" variant="accent" disabled={pending || !reply.trim()}>
                  {pending ? tr("Envoi…", "Sending…") : tr("Envoyer la réponse", "Send reply")}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </li>
  );
}

function CommentBody({
  comment,
  now,
  small,
  canDelete,
  onRemove,
  children,
}: {
  comment: PublicationComment;
  now: number;
  small?: boolean;
  canDelete: boolean;
  onRemove: (comment: PublicationComment) => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex gap-2.5">
      <Avatar comment={comment} small={small} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-1.5 text-sm leading-tight">
          <span className="font-semibold">{comment.author_name}</span>
          {comment.from_publisher && (
            <Badge tone="cyan" className="px-1.5 py-0 text-[0.65rem]">
              {tr("Auteur", "Author")}
            </Badge>
          )}
          <span className="text-xs text-muted-foreground">
            · <time dateTime={comment.created_at} title={formatDateTime(comment.created_at)}>{relativeTime(comment.created_at, now)}</time>
          </span>
        </p>
        <p className={cn("mt-0.5 whitespace-pre-line break-words leading-relaxed", small ? "text-[0.8125rem]" : "text-sm")}>{comment.body}</p>
        <div className="-ml-1.5 mt-0.5 flex items-center gap-1">
          {children}
          {canDelete && (
            <button
              type="button"
              className="inline-flex min-h-8 items-center gap-1 rounded-md px-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-rose-700 dark:hover:text-rose-400"
              aria-label={tr(`Supprimer le message de ${comment.author_name}`, `Delete ${comment.author_name}'s message`)}
              onClick={() => onRemove(comment)}
            >
              <Trash2 className="size-3.5" aria-hidden />
              {tr("Supprimer", "Delete")}
            </button>
          )}
        </div>
      </div>
    </div>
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
