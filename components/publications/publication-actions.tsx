"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bookmark, Copy, Heart, Lock, MessageSquare, Share2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { formatNumber, tr } from "@/lib/i18n";
import { announceNotificationsChanged } from "@/lib/notifications/notifications";
import {
  EMPTY_SOCIAL,
  publicationUrl,
  shareTargets,
  socialError,
  toggleLike,
  toggleSave,
  type PublicationSocial,
} from "@/lib/publications/social";
import { cn } from "@/lib/utils";

type Target = { id: string; title: string; visibility: "public" | "internal" };

const actionClass = (active: boolean, tone: "rose" | "cyan") =>
  cn(
    "inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors pointer-coarse:min-h-11",
    active
      ? tone === "rose"
        ? "text-rose-700 hover:bg-rose-500/10 dark:text-rose-400"
        : "text-cyan-800 hover:bg-cyan-500/10 dark:text-cyan-300"
      : "text-muted-foreground hover:bg-muted hover:text-foreground",
  );

/**
 * J'aime, commentaires, enregistrer, partager (ADR 0018).
 * Sans compte : les compteurs s'affichent, l'action propose de se connecter.
 */
export function PublicationActions({
  publication,
  social,
  signedIn,
  onChange,
  commentsHref,
  compact = false,
}: {
  publication: Target;
  social: PublicationSocial | undefined;
  signedIn: boolean;
  onChange: (next: PublicationSocial) => void;
  /** Lien vers les commentaires (liste) ; absent : ancre #comments de la page. */
  commentsHref?: string;
  compact?: boolean;
}) {
  const router = useRouter();
  const state = social ?? EMPTY_SOCIAL;
  const [busy, setBusy] = useState<"like" | "save" | null>(null);
  const [sharing, setSharing] = useState(false);

  function needAccount() {
    toast(tr("Connectez-vous pour aimer ou enregistrer une publication.", "Sign in to like or save a publication."), {
      action: { label: tr("Se connecter", "Sign in"), onClick: () => router.push("/login") },
    });
  }

  async function like() {
    if (!signedIn) return needAccount();
    if (busy) return;
    setBusy("like");
    // Affichage immédiat, corrigé par la réponse de la base.
    onChange({ ...state, liked: !state.liked, likes: Math.max(0, state.likes + (state.liked ? -1 : 1)) });
    try {
      const result = await toggleLike(publication.id);
      onChange({ ...state, liked: result.liked, likes: result.likes });
      announceNotificationsChanged();
    } catch (error) {
      onChange(state);
      toast.error(socialError(error));
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!signedIn) return needAccount();
    if (busy) return;
    setBusy("save");
    try {
      const saved = await toggleSave(publication.id);
      onChange({ ...state, saved });
      toast.success(
        saved
          ? tr("Enregistrée : retrouvez-la dans « Enregistrées ».", "Saved: find it under “Saved”.")
          : tr("Retirée de vos enregistrements.", "Removed from your saved items."),
      );
    } catch (error) {
      toast.error(socialError(error));
    } finally {
      setBusy(null);
    }
  }

  const likeLabel = state.liked ? tr("Je n'aime plus", "Unlike") : tr("J'aime", "Like");
  return (
    <div className={cn("flex flex-wrap items-center gap-1", compact && "-ml-2.5")} data-testid="publication-actions">
      <button
        type="button"
        aria-pressed={state.liked}
        aria-label={tr(`J'aime (${state.likes})`, `Like (${state.likes})`)}
        data-tip={likeLabel}
        onClick={() => void like()}
        className={actionClass(state.liked, "rose")}
      >
        <Heart className={cn("size-4", state.liked && "fill-current")} aria-hidden />
        <span className="tabular-nums" aria-hidden>
          {formatNumber(state.likes)}
        </span>
        {!compact && (
          <span className="max-sm:sr-only" aria-hidden>
            {tr("J'aime", "Like")}
          </span>
        )}
      </button>

      <Link
        href={commentsHref ?? "#comments"}
        aria-label={tr(`Commentaires (${state.comments})`, `Comments (${state.comments})`)}
        className={actionClass(false, "cyan")}
      >
        <MessageSquare className="size-4" aria-hidden />
        <span className="tabular-nums" aria-hidden>
          {formatNumber(state.comments)}
        </span>
        {!compact && (
          <span className="max-sm:sr-only" aria-hidden>
            {tr("Commenter", "Comment")}
          </span>
        )}
      </Link>

      <button
        type="button"
        aria-pressed={state.saved}
        onClick={() => void save()}
        data-tip={state.saved ? tr("Retirer de mes enregistrements", "Remove from saved") : tr("Garder pour plus tard", "Keep for later")}
        className={actionClass(state.saved, "cyan")}
      >
        <Bookmark className={cn("size-4", state.saved && "fill-current")} aria-hidden />
        <span className={cn(compact && "sr-only")}>{state.saved ? tr("Enregistrée", "Saved") : tr("Enregistrer", "Save")}</span>
      </button>

      <button type="button" onClick={() => setSharing(true)} className={actionClass(false, "cyan")} aria-haspopup="dialog">
        <Share2 className="size-4" aria-hidden />
        <span className={cn(compact && "sr-only")}>{tr("Partager", "Share")}</span>
      </button>

      {sharing && <ShareDialog publication={publication} onClose={() => setSharing(false)} />}
    </div>
  );
}

function ShareDialog({ publication, onClose }: { publication: Target; onClose: () => void }) {
  const ids = useId();
  const url = publicationUrl(window.location.origin, publication.id);
  const isPublic = publication.visibility === "public";
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const targets = shareTargets(url, publication.title).filter((target) => isPublic || target.id === "email");

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(tr("Lien copié.", "Link copied."));
    } catch {
      toast.error(tr("Copie impossible : sélectionnez le lien et copiez-le.", "Could not copy: select the link and copy it."));
    }
  }

  async function nativeShare() {
    try {
      await navigator.share({ title: publication.title, url });
    } catch (error) {
      // Annulé par la personne : rien à dire.
      if ((error as DOMException)?.name !== "AbortError") toast.error(tr("Partage impossible.", "Could not share."));
    }
  }

  return (
    <Modal labelledBy={`${ids}-title`} describedBy={`${ids}-hint`} closedBy="any" onDismiss={onClose} className="max-w-md">
      <Card className="space-y-4 p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <h1 id={`${ids}-title`} className="text-base font-semibold">
            {tr("Partager la publication", "Share the publication")}
          </h1>
          <Button type="button" variant="ghost" size="icon" className="-mr-2 -mt-2" aria-label={tr("Fermer", "Close")} onClick={onClose}>
            <X className="size-4" />
          </Button>
        </div>
        <p id={`${ids}-hint`} className={cn("flex gap-2 text-sm", isPublic ? "text-muted-foreground" : "rounded-lg bg-amber-500/10 px-3 py-2")}>
          {!isPublic && <Lock className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />}
          {isPublic
            ? tr("Publication grand public : toute personne qui a le lien peut lire le rapport.", "Public publication: anyone with the link can read the report.")
            : tr(
                "Publication interne : le lien ne s'ouvre que pour les membres de l'organisation connectés.",
                "Internal publication: the link only opens for signed-in members of the organisation.",
              )}
        </p>
        <div className="flex gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">{tr("Lien de la publication", "Publication link")}</span>
            <input
              readOnly
              value={url}
              data-autofocus
              onFocus={(event) => event.currentTarget.select()}
              className="min-h-11 w-full rounded-lg border border-border bg-background px-3 font-mono text-xs"
            />
          </label>
          <Button type="button" onClick={() => void copy()}>
            <Copy className="size-4" aria-hidden />
            {tr("Copier", "Copy")}
          </Button>
        </div>
        {canNativeShare && (
          <Button type="button" variant="outline" className="w-full" onClick={() => void nativeShare()}>
            <Share2 className="size-4" aria-hidden />
            {tr("Partager avec une application…", "Share with an app…")}
          </Button>
        )}
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label={tr("Partager sur", "Share on")}>
          {targets.map((target) => (
            <li key={target.id}>
              <a
                href={target.href}
                target={target.id === "email" ? undefined : "_blank"}
                rel="noopener noreferrer"
                className="flex min-h-11 items-center justify-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted"
              >
                {target.label}
              </a>
            </li>
          ))}
        </ul>
      </Card>
    </Modal>
  );
}
