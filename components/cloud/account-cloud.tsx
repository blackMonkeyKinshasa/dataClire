"use client";

import { FormEvent, useEffect, useId, useState } from "react";
import { Cloud } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/section-header";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { isValidPhone, normalizePhone } from "@/lib/auth/phone";
import { loadCloudContext, savePreferences, type CloudContext } from "@/lib/cloud/projects";
import { tr } from "@/lib/i18n";
import type { StorageMode } from "@/types";

type Preference = StorageMode | "ask";

/** Compte cloud : téléphone facultatif et préférence « cloud ou local » des nouveaux projets. */
export function AccountCloudSettings() {
  const id = useId();
  const [context, setContext] = useState<CloudContext | null>(null);
  const [phone, setPhone] = useState("");
  const [preference, setPreference] = useState<Preference>("ask");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    loadCloudContext()
      .then((value) => {
        if (!value) return;
        setContext(value);
        setPhone(value.phone ?? "");
        setPreference(value.preference ?? "ask");
      })
      .catch(() => undefined);
  }, []);

  if (!context) return null;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!context) return;
    if (phone.trim() && !isValidPhone(phone)) {
      toast.error(tr("Numéro au format international (+243…), ou laissez vide.", "International format (+243…), or leave it empty."));
      return;
    }
    setPending(true);
    try {
      await savePreferences(context.userId, {
        phone: phone.trim() ? normalizePhone(phone) : null,
        storage_preference: preference === "ask" ? null : preference,
      });
      toast.success(tr("Préférences du compte enregistrées.", "Account preferences saved."));
    } catch {
      toast.error(tr("Enregistrement impossible. Réessayez.", "Could not save. Try again."));
    } finally {
      setPending(false);
    }
  }

  const choices: Array<{ value: Preference; label: string }> = [
    { value: "ask", label: tr("Suivre l’organisation (personnel : cet appareil ; équipe : cloud)", "Follow the organisation (personal: this device; team: cloud)") },
    { value: "local", label: tr("Toujours sur cet appareil seulement", "Always on this device only") },
    { value: "cloud", label: tr("Toujours dans le cloud", "Always in the cloud") },
  ];

  return (
    <Card className="p-6">
      <SectionHeader divider icon={Cloud} title={<h2 className="text-base font-semibold">{tr("Compte cloud", "Cloud account")}</h2>} />
      <form className="mt-4 space-y-4" onSubmit={onSubmit}>
        <div>
          <Label htmlFor={`${id}-phone`}>
            {tr("Téléphone", "Phone")} <span className="font-normal text-muted-foreground">{tr("(facultatif)", "(optional)")}</span>
          </Label>
          <Input
            id={`${id}-phone`}
            type="tel"
            autoComplete="tel"
            placeholder="+243 81 234 5678"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{tr("Nouveaux projets : où les garder ?", "New projects: where to keep them?")}</legend>
          {choices.map((choice) => (
            <label key={choice.value} className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-pref`}
                value={choice.value}
                checked={preference === choice.value}
                onChange={() => setPreference(choice.value)}
                className="accent-cyan-700"
              />
              {choice.label}
            </label>
          ))}
          <p className="text-xs text-muted-foreground">
            {tr("Le choix reste modifiable projet par projet, à la création.", "You can still change it for each project when you create it.")}
          </p>
        </fieldset>
        <Button type="submit" disabled={pending}>
          {pending ? tr("Enregistrement…", "Saving…") : tr("Enregistrer", "Save")}
        </Button>
      </form>
    </Card>
  );
}
