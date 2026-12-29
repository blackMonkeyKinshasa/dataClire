"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, FileText, Mic, PenLine, Video, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { answerText, isMediaType, type MediaType, type Question } from "@/lib/collect/form";
import type { CollectMode } from "@/components/collect/collect-api";
import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";

/** Espace des fichiers joints des fiches, mode cloud (ADR 0034). */
const SURVEY_MEDIA = "survey-media";

export interface MediaRef {
  submissionId: string;
  fileName: string;
}

const key = (item: MediaRef) => `${item.submissionId}/${item.fileName}`;

function localUrl(surveyId: string, item: MediaRef, download = false) {
  return `/api/collect/admin/surveys/${encodeURIComponent(surveyId)}/media/${item.submissionId}/${item.fileName}${download ? "?download=1" : ""}`;
}

/**
 * Adresses des fichiers affichés : directes en mode local (session du superviseur),
 * signées pour 10 minutes en mode cloud, demandées en une fois pour toute la page.
 */
export function useMediaUrls(mode: CollectMode, surveyId: string, items: MediaRef[]): Map<string, string> {
  const wanted = useMemo(() => [...new Set(items.map(key))].sort(), [items]);
  const signature = wanted.join("|");
  const [signed, setSigned] = useState<{ signature: string; urls: Map<string, string> }>({ signature: "", urls: new Map() });

  useEffect(() => {
    if (mode !== "cloud" || !wanted.length) return;
    let alive = true;
    void createClient()
      .storage.from(SURVEY_MEDIA)
      .createSignedUrls(
        wanted.map((item) => `${surveyId}/${item}`),
        600,
      )
      .then(({ data }) => {
        if (!alive) return;
        const urls = new Map<string, string>();
        for (const row of data ?? []) if (row.signedUrl && row.path) urls.set(row.path.slice(surveyId.length + 1), row.signedUrl);
        setSigned({ signature, urls });
      });
    return () => {
      alive = false;
    };
    // `signature` résume `wanted` : pas de nouvelle demande à chaque rendu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, surveyId, signature]);

  return useMemo(() => {
    if (mode === "cloud") return signed.signature === signature ? signed.urls : new Map();
    return new Map(items.map((item) => [key(item), localUrl(surveyId, item)]));
  }, [items, mode, signature, signed, surveyId]);
}

async function downloadUrl(mode: CollectMode, surveyId: string, item: MediaRef): Promise<string | null> {
  if (mode !== "cloud") return localUrl(surveyId, item, true);
  const { data } = await createClient()
    .storage.from(SURVEY_MEDIA)
    .createSignedUrl(`${surveyId}/${key(item)}`, 60, { download: item.fileName });
  return data?.signedUrl ?? null;
}

const isImage = (type: MediaType, fileName: string) =>
  type === "photo" || type === "annotate" || type === "signature" || type === "drawing" || (type === "file" && /\.(jpg|png)$/.test(fileName));

function TypeIcon({ type }: { type: MediaType }) {
  if (type === "audio") return <Mic className="size-3.5" aria-hidden />;
  if (type === "video") return <Video className="size-3.5" aria-hidden />;
  if (type === "signature" || type === "drawing") return <PenLine className="size-3.5" aria-hidden />;
  return <FileText className="size-3.5" aria-hidden />;
}

/** Cellule d'un fichier joint : vignette (images) ou bouton ; ouvre la visionneuse. */
export function MediaCell({
  mode,
  surveyId,
  question,
  submissionId,
  value,
  url,
}: {
  mode: CollectMode;
  surveyId: string;
  question: Question;
  submissionId: string;
  value: unknown;
  url: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  if (!isMediaType(question.type) || typeof value !== "string" || !value) return null;
  const type = question.type;
  const word = answerText(value, question);
  const item = { submissionId, fileName: value };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border bg-soft px-1.5 text-xs font-semibold hover:bg-soft-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`${word} : ${question.label}`}
        data-testid="media-cell"
      >
        {isImage(type, value) && url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" loading="lazy" className="size-8 rounded bg-white object-cover" />
        ) : (
          <TypeIcon type={type} />
        )}
        <span className="pr-1">{word}</span>
      </button>
      {open && <MediaViewer mode={mode} surveyId={surveyId} item={item} type={type} label={question.label} url={url} onClose={() => setOpen(false)} />}
    </>
  );
}

function MediaViewer({
  mode,
  surveyId,
  item,
  type,
  label,
  url,
  onClose,
}: {
  mode: CollectMode;
  surveyId: string;
  item: MediaRef;
  type: MediaType;
  label: string;
  url: string | undefined;
  onClose: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    const href = await downloadUrl(mode, surveyId, item);
    setBusy(false);
    if (href) window.location.assign(href);
    else setFailed(true);
  }
  return (
    <Modal onDismiss={onClose} closedBy="any" labelledBy="media-viewer-title" className="max-w-3xl">
      <Card className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <h2 id="media-viewer-title" className="min-w-0 flex-1 truncate font-semibold">
            {label}
          </h2>
          <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={onClose} aria-label={tr("Fermer", "Close")}>
            <X className="size-4" aria-hidden />
          </Button>
        </div>
        <div className="min-h-0 space-y-3 overflow-y-auto p-4">
          {!url || failed ? (
            <p className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm text-amber-800 dark:text-amber-300" role="status">
              {tr(
                "Fichier pas encore reçu : le téléphone l'envoie après la fiche, au prochain « Envoyer » avec du réseau.",
                "File not received yet: the phone sends it after the record, at the next “Send” with network.",
              )}
            </p>
          ) : isImage(type, item.fileName) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={label} className="max-h-[70vh] w-full rounded bg-white object-contain" onError={() => setFailed(true)} />
          ) : type === "audio" ? (
            <audio controls src={url} className="w-full" onError={() => setFailed(true)} />
          ) : type === "video" ? (
            <video controls src={url} className="max-h-[70vh] w-full rounded" playsInline onError={() => setFailed(true)} />
          ) : (
            <p className="text-sm text-muted-foreground">
              {tr("Aperçu indisponible pour ce type de fichier : téléchargez-le.", "No preview for this file type: download it.")}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => void download()}>
              <Download className="size-4" aria-hidden />
              {tr("Télécharger", "Download")}
            </Button>
            <span className="font-mono text-xs text-muted-foreground">{item.fileName}</span>
          </div>
        </div>
      </Card>
    </Modal>
  );
}
