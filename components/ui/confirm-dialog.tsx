"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { tr } from "@/lib/i18n";

type ConfirmOptions = {
  title: string;
  /** Explication : ce qui va se passer, en clair. */
  body: ReactNode;
  confirmLabel: string;
  /** Action qui efface quelque chose : bouton rouge. */
  destructive?: boolean;
};

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

/**
 * Fenêtre de confirmation de l'application (à la place de `window.confirm`) :
 * elle dit précisément ce qui sera fait, et rien ne se passe sans « Confirmer ».
 *
 *   const [confirmDialog, confirm] = useConfirm();
 *   if (await confirm({ title, body, confirmLabel })) …
 *   return <>{…}{confirmDialog}</>;
 */
export function useConfirm() {
  const [pending, setPending] = useState<Pending | null>(null);
  const confirm = useCallback(
    (options: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ ...options, resolve })),
    [],
  );
  const close = useCallback(
    (ok: boolean) => {
      pending?.resolve(ok);
      setPending(null);
    },
    [pending],
  );
  const dialog = pending ? <ConfirmDialog options={pending} onClose={close} /> : null;
  return [dialog, confirm] as const;
}

function ConfirmDialog({ options, onClose }: { options: ConfirmOptions; onClose: (ok: boolean) => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Le focus va sur « Annuler » : une touche Entrée par réflexe n'efface rien.
    cancelRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-100 flex items-center justify-center bg-slate-950/70 p-4" onClick={() => onClose(false)}>
      <Card
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-body"
        className="w-full max-w-md space-y-4 p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="confirm-title" className="flex items-center gap-2 text-base font-bold">
          {options.destructive && <AlertTriangle className="size-5 shrink-0 text-rose-500" aria-hidden />}
          {options.title}
        </h2>
        <div id="confirm-body" className="space-y-2 text-sm text-muted-foreground">
          {options.body}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button ref={cancelRef} type="button" variant="outline" onClick={() => onClose(false)}>
            {tr("Annuler", "Cancel")}
          </Button>
          <Button
            type="button"
            variant={options.destructive ? "destructive" : "accent"}
            className={options.destructive ? "bg-rose-600 text-white hover:bg-rose-700" : undefined}
            onClick={() => onClose(true)}
          >
            {options.confirmLabel}
          </Button>
        </div>
      </Card>
    </div>
  );
}
