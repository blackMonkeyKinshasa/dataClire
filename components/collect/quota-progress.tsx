"use client";

import { useId, useState } from "react";
import { Check, CheckCircle2, Loader2, Target, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseQuota, quotaState } from "@/lib/collect/quota";
import { tr } from "@/lib/i18n";
import { cn, formatNumber } from "@/lib/utils";

/**
 * Avancement face à un quota de fiches (ADR 0030) : barre native `<progress>` et texte
 * « 12 / 50 ». Quota atteint ou dépassé : icône et mot, jamais la couleur seule.
 */
export function QuotaProgress({ count, quota, label, className }: { count: number; quota?: number | null; label: string; className?: string }) {
  const state = quotaState(count, quota);
  if (state === "none") return null;
  return (
    <div className={cn("space-y-1", className)} data-testid="quota-progress">
      <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums">
          <span className="font-semibold">{formatNumber(count)}</span>
          <span className="text-muted-foreground"> / {formatNumber(quota!)}</span>
        </span>
      </div>
      <progress
        className="quota-progress"
        data-state={state}
        max={quota!}
        value={Math.min(count, quota!)}
        aria-label={tr(`${label} : ${count} sur ${quota}`, `${label}: ${count} of ${quota}`)}
      />
      {state === "reached" && (
        <p className="flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="size-3.5" aria-hidden /> {tr("Quota atteint", "Quota reached")}
        </p>
      )}
      {state === "over" && (
        <p className="flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
          <TriangleAlert className="size-3.5" aria-hidden />
          {tr(
            `Quota dépassé de ${formatNumber(count - quota!)} : les fiches en plus sont reçues, à vérifier`,
            `Quota exceeded by ${formatNumber(count - quota!)}: extra records are received, to be reviewed`,
          )}
        </p>
      )}
    </div>
  );
}

/**
 * Réglage d'un quota (vide = aucun). `room` : fiches encore libres dans le quota de
 * l'équipe, affichées et vérifiées avant l'envoi ; la base contrôle de toute façon.
 */
export function QuotaEditor({
  quota,
  room,
  label,
  disabled,
  onSave,
}: {
  quota?: number | null;
  room?: number | null;
  label: string;
  disabled?: boolean;
  onSave: (quota: number | null) => Promise<void>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const parsed = parseQuota(value);
    if (!parsed.ok) return setError(tr("Nombre entier de 1 à 10 000 000, ou vide pour aucun quota.", "Whole number from 1 to 10,000,000, or empty for no quota."));
    if (parsed.quota != null && room != null && parsed.quota > room) {
      return setError(tr(`Au plus ${formatNumber(room)} : c'est ce qui reste dans le quota de l'équipe.`, `At most ${formatNumber(room)}: that is what is left in the team quota.`));
    }
    setSaving(true);
    try {
      await onSave(parsed.quota);
      setOpen(false);
      setError(null);
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : tr("Enregistrement impossible : vérifiez le réseau.", "Could not save: check the network."));
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() => {
          setValue(quota ? String(quota) : "");
          setError(null);
          setOpen(true);
        }}
        aria-label={tr(`Quota : ${label}`, `Quota: ${label}`)}
      >
        <Target className="size-4" aria-hidden />
        {quota ? tr(`Quota : ${formatNumber(quota)}`, `Quota: ${formatNumber(quota)}`) : tr("Fixer un quota", "Set a quota")}
      </Button>
    );
  }
  return (
    <form onSubmit={save} className="w-full space-y-1.5" data-testid="quota-editor">
      <label htmlFor={id} className="block text-xs font-medium">
        {tr(`Quota de fiches : ${label}`, `Record quota: ${label}`)}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={tr("Aucun", "None")}
          className="h-11 w-32"
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint`}
        />
        <Button type="submit" size="sm" className="min-h-11" disabled={saving}>
          {saving ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />}
          {tr("Enregistrer", "Save")}
        </Button>
        <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={() => setOpen(false)}>
          {tr("Annuler", "Cancel")}
        </Button>
      </div>
      <p id={`${id}-hint`} className={cn("text-xs", error ? "font-medium text-rose-700 dark:text-rose-400" : "text-muted-foreground")} role={error ? "alert" : undefined}>
        {error ??
          (room != null
            ? tr(`Reste à répartir dans l'équipe : ${formatNumber(room)}. Vide = aucun quota.`, `Left to share in the team: ${formatNumber(room)}. Empty = no quota.`)
            : tr("Vide = aucun quota.", "Empty = no quota."))}
      </p>
    </form>
  );
}
