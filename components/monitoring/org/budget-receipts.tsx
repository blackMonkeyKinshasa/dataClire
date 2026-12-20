"use client";

import { useId, useRef, useState } from "react";
import { ExternalLink, FileText, ImageIcon, Paperclip, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { formatBytes, RECEIPT_ACCEPT, RECEIPTS_PER_EXPENSE, receiptProblem, type Receipt } from "@/lib/budget/budget";
import { budgetError, deleteReceipt, receiptUrl, uploadReceipt } from "@/lib/budget/client";
import { tr } from "@/lib/i18n";

type Target = { org: string; project: string; expense: string };

/** Envoie plusieurs fichiers ; renvoie le nombre de pièces jointes. */
export async function attachReceipts(target: Target, files: File[], already: number): Promise<number> {
  let attached = 0;
  for (const file of files) {
    const problem = receiptProblem(file, already + attached);
    if (problem) {
      toast.error(`${file.name} : ${problem}`);
      continue;
    }
    const { error } = await uploadReceipt(target, file);
    if (error) toast.error(`${file.name} : ${budgetError(error)}`);
    else attached += 1;
  }
  return attached;
}

/** Ouvre une pièce dans un nouvel onglet par une adresse signée de 5 minutes. */
async function openReceipt(receipt: Receipt) {
  // L'onglet est ouvert pendant le clic (sinon bloqué comme fenêtre surgissante), puis dirigé.
  const tab = window.open("", "_blank");
  const url = await receiptUrl(receipt);
  if (!url) {
    tab?.close();
    return toast.error(tr("Pièce introuvable ou accès refusé.", "Receipt not found or access denied."));
  }
  if (tab) {
    tab.opener = null;
    tab.location.href = url;
  } else {
    window.location.assign(url);
  }
}

/** Liste des justificatifs d'une dépense, avec ajout et retrait. */
export function ReceiptsPanel({
  target,
  label,
  receipts,
  onChanged,
  onClose,
}: {
  target: Target;
  label: string;
  receipts: Receipt[];
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDialog, confirm] = useConfirm();
  const full = receipts.length >= RECEIPTS_PER_EXPENSE;

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    const attached = await attachReceipts(target, [...files], receipts.length);
    setBusy(false);
    if (input.current) input.current.value = "";
    if (attached) {
      toast.success(tr(`${attached} pièce(s) jointe(s).`, `${attached} receipt(s) attached.`));
      await onChanged();
    }
  }

  async function remove(receipt: Receipt) {
    const ok = await confirm({
      title: tr("Retirer cette pièce ?", "Remove this receipt?"),
      body: tr(`« ${receipt.file_name} » sera supprimée. Le retrait est journalisé.`, `“${receipt.file_name}” will be deleted. The removal is logged.`),
      confirmLabel: tr("Retirer", "Remove"),
      destructive: true,
    });
    if (!ok) return;
    const { error } = await deleteReceipt(receipt);
    if (error) return toast.error(budgetError(error));
    toast.success(tr("Pièce retirée.", "Receipt removed."));
    await onChanged();
  }

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3 rounded-lg bg-muted/50 p-3" data-testid="receipts-panel">
      <div className="flex items-start justify-between gap-2">
        <h4 id={`${id}-title`} className="text-sm font-semibold">
          {tr(`Justificatifs : ${label}`, `Receipts: ${label}`)}
          <span className="ml-2 font-normal text-muted-foreground">
            {receipts.length}/{RECEIPTS_PER_EXPENSE}
          </span>
        </h4>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="-mr-1 -mt-1 size-9"
          aria-label={tr("Fermer les justificatifs", "Close receipts")}
          onClick={onClose}
        >
          <X aria-hidden />
        </Button>
      </div>
      {receipts.length ? (
        <ul className="space-y-1.5" aria-label={tr("Pièces jointes", "Attached receipts")}>
          {receipts.map((receipt) => {
            const Icon = receipt.mime_type === "application/pdf" ? FileText : ImageIcon;
            return (
              <li key={receipt.id} className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5">
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm" title={receipt.file_name}>
                  {receipt.file_name}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatBytes(receipt.size_bytes)}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void openReceipt(receipt)}
                  aria-label={tr(`Ouvrir ${receipt.file_name}`, `Open ${receipt.file_name}`)}
                >
                  <ExternalLink aria-hidden />
                  <span className="max-sm:sr-only">{tr("Ouvrir", "Open")}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void remove(receipt)}
                  aria-label={tr(`Retirer ${receipt.file_name}`, `Remove ${receipt.file_name}`)}
                >
                  <Trash2 aria-hidden />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          {tr(
            "Aucune pièce : ajoutez la facture, le reçu ou une photo du bon de caisse.",
            "No receipt yet: add the invoice, the receipt or a photo of the cash voucher.",
          )}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          id={`${id}-file`}
          type="file"
          multiple
          accept={RECEIPT_ACCEPT}
          className="sr-only"
          disabled={busy || full}
          onChange={(event) => void add(event.target.files)}
        />
        <Button asChild variant="outline" size="sm" className={busy || full ? "pointer-events-none opacity-50" : undefined}>
          <label htmlFor={`${id}-file`} className="cursor-pointer">
            <Upload aria-hidden />
            {busy ? tr("Envoi…", "Uploading…") : tr("Ajouter une pièce", "Add a receipt")}
          </label>
        </Button>
        <span className="text-xs text-muted-foreground">{tr("PDF, JPEG, PNG ou WebP · 10 Mo au plus", "PDF, JPEG, PNG or WebP · 10 MB max")}</span>
      </div>
      {confirmDialog}
    </section>
  );
}

/** Bouton de la ligne de dépense : nombre de pièces, ouvre le panneau. */
export function ReceiptsToggle({
  count,
  open,
  label,
  controls,
  onToggle,
}: {
  count: number;
  open: boolean;
  label: string;
  controls: string;
  onToggle: () => void;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      aria-label={tr(`Justificatifs de ${label} : ${count}`, `Receipts for ${label}: ${count}`)}
      className={count ? undefined : "text-amber-700 dark:text-amber-400"}
    >
      <Paperclip aria-hidden />
      <span className="tabular-nums">{count}</span>
    </Button>
  );
}
