"use client";

import { useId, useRef, useState } from "react";
import { ImageOff, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { checkLogoFile, orgLogoUrl, removeOrgLogo, uploadOrgLogo, type LogoProblem } from "@/lib/organisations/logo";
import { tr } from "@/lib/i18n";

function problemText(problem: LogoProblem) {
  if (problem === "size") return tr("Fichier trop lourd : 512 Ko au plus.", "File too large: 512 KB at most.");
  if (problem === "dimensions") return tr("Image trop petite : 64 × 64 pixels au moins.", "Image too small: at least 64 × 64 pixels.");
  return tr("Format refusé : PNG, JPEG ou WebP.", "Format refused: PNG, JPEG or WebP.");
}

/** Image du logo (ou emplacement vide) : carré, fond neutre, jamais déformée. */
export function OrgLogo({ path, name, size = "md" }: { path: string | null; name: string; size?: "sm" | "md" | "lg" }) {
  const url = orgLogoUrl(path);
  const box = size === "sm" ? "size-8" : size === "lg" ? "size-20" : "size-14";
  if (!url) {
    return (
      <span className={`${box} grid shrink-0 place-items-center rounded-lg border border-dashed border-border bg-muted text-muted-foreground`} aria-hidden>
        <ImageOff className="size-4" />
      </span>
    );
  }
  return (
    // Fichier déjà limité à 512 Kio par le stockage : pas besoin du redimensionneur de Next.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={tr(`Logo de ${name}`, `${name} logo`)} className={`${box} shrink-0 rounded-lg border border-border bg-white object-contain p-1`} loading="lazy" decoding="async" />
  );
}

/**
 * Logo de l'organisation : facultatif à la création, exigé pour demander la vérification.
 * Une organisation vérifiée ou en cours d'examen peut le remplacer, pas le retirer.
 */
export function LogoField({
  org,
  locked,
  onChange,
}: {
  org: { id: string; name: string; logoPath: string | null };
  /** Vérifiée ou en cours d'examen : le retrait est refusé (la base le refuse aussi). */
  locked: boolean;
  onChange: (path: string | null) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    const problem = await checkLogoFile(file);
    if (problem) {
      setError(problemText(problem));
      if (input.current) input.current.value = "";
      return;
    }
    setBusy(true);
    try {
      const path = await uploadOrgLogo(org.id, file, org.logoPath);
      onChange(path);
      toast.success(tr("Logo enregistré.", "Logo saved."));
    } catch {
      setError(tr("Envoi impossible. Réessayez ; seuls les administrateurs peuvent changer le logo.", "Upload failed. Try again; only admins can change the logo."));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    if (!org.logoPath) return;
    setBusy(true);
    try {
      await removeOrgLogo(org.id, org.logoPath);
      onChange(null);
      toast.success(tr("Logo retiré.", "Logo removed."));
    } catch {
      setError(tr("Retrait impossible.", "Could not remove the logo."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-4" data-testid="org-logo">
      <OrgLogo path={org.logoPath} name={org.name} size="lg" />
      <div className="min-w-0 flex-1 space-y-2">
        <label htmlFor={`${id}-file`} className="block text-sm font-semibold">
          {tr("Logo de l'organisation", "Organisation logo")}
        </label>
        <p id={`${id}-help`} className="text-xs text-muted-foreground">
          {tr(
            "PNG, JPEG ou WebP, 512 Ko au plus, carré de préférence. Facultatif pour travailler, exigé pour demander la vérification ; une fois vérifiée, il apparaît sur la page d'accueil.",
            "PNG, JPEG or WebP, 512 KB at most, square if possible. Optional to work, required to request verification; once verified, it appears on the home page.",
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={input}
            id={`${id}-file`}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`}
            aria-invalid={error ? true : undefined}
            disabled={busy}
            onChange={(event) => void pick(event.target.files?.[0])}
            tabIndex={-1}
            className="sr-only"
          />
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Upload aria-hidden />}
            {org.logoPath ? tr("Remplacer le logo", "Replace the logo") : tr("Ajouter un logo", "Add a logo")}
          </Button>
          {org.logoPath && !locked ? (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void remove()}>
              {tr("Retirer", "Remove")}
            </Button>
          ) : null}
        </div>
        {org.logoPath && locked ? (
          <p className="text-xs text-muted-foreground">{tr("Organisation vérifiée ou en cours d'examen : le logo peut être remplacé, pas retiré.", "Verified or under review: the logo can be replaced, not removed.")}</p>
        ) : null}
        <p id={`${id}-error`} role="status" aria-live="polite" className="text-xs font-semibold text-rose-700 dark:text-rose-400">
          {error}
        </p>
      </div>
    </div>
  );
}
