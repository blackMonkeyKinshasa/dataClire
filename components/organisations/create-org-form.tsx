"use client";

import { useId, useState, type FormEvent } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { Building2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/section-header";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { checkLogoFile, uploadOrgLogo } from "@/lib/organisations/logo";
import { orgSlug } from "@/lib/collect/cloud/orgs";
import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";

/**
 * Création d'une organisation d'équipe : nom obligatoire, logo facultatif (il ne devient
 * obligatoire qu'au moment de demander la vérification).
 */
export function CreateOrgForm({ onCreated, onCancel }: { onCreated: (id: string) => void; onCancel?: () => void }) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const file = form.get("logo");
    const logo = file instanceof File && file.size > 0 ? file : null;
    setError(null);
    if (logo) {
      const problem = await checkLogoFile(logo);
      if (problem) {
        setError(
          problem === "size"
            ? tr("Logo trop lourd : 512 Ko au plus.", "Logo too large: 512 KB at most.")
            : problem === "dimensions"
              ? tr("Logo trop petit : 64 × 64 pixels au moins.", "Logo too small: at least 64 × 64 pixels.")
              : tr("Logo : PNG, JPEG ou WebP.", "Logo: PNG, JPEG or WebP."),
        );
        return;
      }
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const created = await supabase.rpc("create_team_organization", { p_name: name, p_slug: orgSlug(name) });
      if (created.error || !created.data) throw created.error;
      const orgId = created.data as string;
      if (logo) {
        try {
          await uploadOrgLogo(orgId, logo, null);
        } catch {
          toast.warning(tr("Organisation créée, mais le logo n'a pas pu être envoyé : ajoutez-le dans « Réglages ».", "Organisation created, but the logo could not be uploaded: add it in “Settings”."));
        }
      }
      toast.success(tr(`Organisation « ${name} » créée.`, `Organisation “${name}” created.`));
      onCreated(orgId);
    } catch (cause) {
      const code = (cause as { code?: string } | null)?.code;
      setError(
        code === "23505"
          ? tr("Ce nom est déjà pris : précisez-le (ville, sigle…).", "This name is taken: make it more specific (city, acronym…).")
          : tr("Création impossible. Vérifiez le nom (1 à 120 caractères) et réessayez.", "Could not create it. Check the name (1 to 120 characters) and try again."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-5">
      <form onSubmit={(event) => void submit(event)} aria-labelledby={`${id}-title`} className="space-y-4">
        <div className="flex items-start gap-3 border-b border-border pb-4">
          <IconTile icon={Building2} />
          <div className="min-w-0 flex-1">
          <h2 id={`${id}-title`} className="flex items-center gap-2 text-base font-semibold">
            {tr("Nouvelle organisation", "New organisation")}
          </h2>
          <DismissibleHint id="org-create-why" variant="inline" className="mt-1">
            {tr(
              "Pour travailler à plusieurs : membres, collecte terrain, publications au nom de votre structure.",
              "To work together: members, field collection, publications in your institution's name.",
            )}
          </DismissibleHint>
          </div>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-name`}>{tr("Nom de l'organisation", "Organisation name")}</Label>
          <Input id={`${id}-name`} name="name" required minLength={2} maxLength={120} autoComplete="organization" />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-logo`}>{tr("Logo (facultatif)", "Logo (optional)")}</Label>
          <input
            id={`${id}-logo`}
            name="logo"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-describedby={`${id}-logo-help`}
            className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-border file:bg-card file:px-3 file:text-sm file:font-semibold file:text-foreground hover:file:bg-muted"
          />
          <p id={`${id}-logo-help`} className="text-xs text-muted-foreground">
            {tr(
              "PNG, JPEG ou WebP, 512 Ko au plus. Vous pourrez l'ajouter plus tard ; il sera exigé pour demander la vérification.",
              "PNG, JPEG or WebP, 512 KB at most. You can add it later; it will be required to request verification.",
            )}
          </p>
        </div>
        <p role="status" aria-live="polite" className="text-sm font-semibold text-rose-700 empty:hidden dark:text-rose-400">
          {error}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
            {tr("Créer l'organisation", "Create the organisation")}
          </Button>
          {onCancel ? (
            <Button type="button" variant="ghost" onClick={onCancel}>
              {tr("Annuler", "Cancel")}
            </Button>
          ) : null}
        </div>
      </form>
    </Card>
  );
}
