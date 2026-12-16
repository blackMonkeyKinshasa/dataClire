"use client";

import { useRef, useState } from "react";
import { HardDriveUpload, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, apiErrorMessage } from "@/components/collect/admin-api";
import { useAdminApi } from "@/components/collect/collect-api";
import { CollapsibleCard } from "@/components/ui/collapsible";
import { tr } from "@/lib/i18n";

type ImportResult = {
  enumerator: string;
  stored: number;
  duplicate: number;
  review: number;
  rejected: Array<{ id: string; reason: string }>;
  drafts: number;
};

/**
 * Dernier recours quand un téléphone ne peut pas envoyer : l'enquêteur exporte
 * une sauvegarde (fichier), le superviseur l'importe ici. Les fiches déjà reçues
 * sont reconnues et ne sont pas comptées deux fois.
 */
export function BackupImportCard({ onImported }: { onImported?: () => void }) {
  const adminApi = useAdminApi();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  async function importFile(file: File) {
    setBusy(true);
    setResult(null);
    try {
      let body: unknown;
      try {
        body = JSON.parse(await file.text());
      } catch {
        throw new ApiError("bad_backup", 400);
      }
      const next = await adminApi<ImportResult>("backup", { body });
      setResult(next);
      toast.success(tr(`Sauvegarde de ${next.enumerator} importée.`, `Backup from ${next.enumerator} imported.`));
      onImported?.();
    } catch (error) {
      const code = error instanceof ApiError ? error.code : "";
      toast.error(
        code === "bad_backup"
          ? tr("Ce fichier n'est pas une sauvegarde de l'application enquêteur.", "This file is not an enumerator app backup.")
          : code === "unknown_enumerator"
            ? tr("Enquêteur inconnu : la sauvegarde vient d'une autre organisation.", "Unknown enumerator: the backup comes from another organisation.")
            : apiErrorMessage(error),
      );
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <CollapsibleCard
      storageKey="collect:backup"
      name={tr("l'import de sauvegarde", "backup import")}
      defaultOpen={false}
      title={
        <h2 className="flex items-center gap-2 text-base font-bold">
          <HardDriveUpload className="size-5 text-cyan-600 dark:text-cyan-400" aria-hidden />
          {tr("Importer la sauvegarde d'un téléphone", "Import a phone backup")}
        </h2>
      }
      summary={tr("Dernier recours si un téléphone ne peut pas envoyer", "Last resort when a phone cannot send")}
      className="text-sm"
    >
      <p className="text-muted-foreground">
        {tr(
          "Si un téléphone ne peut pas envoyer (pas de réseau, panne), l'enquêteur appuie sur « Sauvegarde (fichier) » et vous transmet le fichier. Les fiches déjà reçues ne sont pas doublées ; une fiche modifiée après coup est refusée.",
          "If a phone cannot send (no network, failure), the enumerator taps “Backup (file)” and gives you the file. Records already received are not duplicated; a record changed afterwards is refused.",
        )}
      </p>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        aria-label={tr("Fichier de sauvegarde", "Backup file")}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importFile(file);
        }}
      />
      <Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <HardDriveUpload className="size-4" />}
        {tr("Choisir le fichier…", "Choose the file…")}
      </Button>
      {result && (
        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2" data-testid="backup-result">
          <p className="font-semibold">{result.enumerator}</p>
          <p>
            {tr(
              `${result.stored} nouvelle(s) fiche(s) · ${result.duplicate} déjà reçue(s) · ${result.review} à vérifier`,
              `${result.stored} new record(s) · ${result.duplicate} already received · ${result.review} to review`,
            )}
          </p>
          {result.drafts > 0 && (
            <p className="text-muted-foreground">
              {tr(
                `${result.drafts} brouillon(s) non terminé(s) : l'enquêteur doit les terminer sur le téléphone.`,
                `${result.drafts} unfinished draft(s): the enumerator must finish them on the phone.`,
              )}
            </p>
          )}
          {result.rejected.length > 0 && (
            <p className="text-rose-700 dark:text-rose-400">
              {tr(`${result.rejected.length} fiche(s) refusée(s) :`, `${result.rejected.length} record(s) refused:`)}{" "}
              {result.rejected.map((item) => `${item.id.slice(0, 8)} (${item.reason})`).join(", ")}
            </p>
          )}
        </div>
      )}
    </CollapsibleCard>
  );
}
