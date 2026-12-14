"use client";

import { useEffect, useId, useState } from "react";
import { Cloud, HardDrive } from "lucide-react";
import { Label } from "@/components/ui/input";
import { canWriteTo, loadCloudContext, suggestedStorage, type CloudContext, type CloudOrg } from "@/lib/cloud/projects";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { StorageMode } from "@/types";

export type StorageSelection = { mode: StorageMode; org?: CloudOrg };

/**
 * « Où garder ce projet ? » — local (cet appareil) ou cloud (une organisation).
 * Sans compte connecté, rien n'est affiché : le projet reste local.
 */
export function StorageChoice({ onChange }: { onChange: (value: StorageSelection) => void }) {
  const id = useId();
  const [context, setContext] = useState<CloudContext | null>(null);
  const [mode, setMode] = useState<StorageMode>("local");
  const [orgId, setOrgId] = useState("");

  useEffect(() => {
    let active = true;
    loadCloudContext()
      .then((value) => {
        if (!active || !value) return;
        const writable = value.orgs.filter(canWriteTo);
        const org = writable[0];
        const initial = suggestedStorage(value, org);
        setContext(value);
        setOrgId(org?.id ?? "");
        setMode(initial);
        onChange({ mode: initial, org });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
    // onChange est stable côté appelant (setState) ; chargement une seule fois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const writable = context?.orgs.filter(canWriteTo) ?? [];
  if (!context || writable.length === 0) return null;

  function update(nextMode: StorageMode, nextOrgId = orgId) {
    setMode(nextMode);
    setOrgId(nextOrgId);
    const org = writable.find((item) => item.id === nextOrgId);
    onChange({ mode: nextMode, org });
    // Organisation d'équipe : suggérer son mode par défaut quand on la choisit.
  }

  const options: Array<{ value: StorageMode; title: string; text: string; icon: typeof Cloud }> = [
    {
      value: "local",
      title: tr("Seulement sur cet appareil", "Only on this device"),
      text: tr("Rien ne quitte ce navigateur. Idéal pour un travail personnel ou des données très sensibles.", "Nothing leaves this browser. Best for personal work or very sensitive data."),
      icon: HardDrive,
    },
    {
      value: "cloud",
      title: tr("Dans le cloud de l’organisation", "In the organisation cloud"),
      text: tr("Le fichier brut est envoyé dans l’espace choisi : l’équipe le retrouve et vous l’ouvrez sur un autre appareil.", "The raw file is sent to the chosen space: your team finds it and you can open it on another device."),
      icon: Cloud,
    },
  ];

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold">{tr("Où garder ce projet ?", "Where should this project live?")}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              "flex cursor-pointer gap-3 rounded-xl border p-3 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-cyan-500",
              mode === option.value ? "border-cyan-600 bg-cyan-500/5" : "border-border",
            )}
          >
            <input
              type="radio"
              name={`${id}-storage`}
              value={option.value}
              checked={mode === option.value}
              onChange={() => update(option.value)}
              className="mt-1 accent-cyan-700"
            />
            <span>
              <span className="flex items-center gap-1.5 font-semibold">
                <option.icon className="size-4" aria-hidden />
                {option.title}
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">{option.text}</span>
            </span>
          </label>
        ))}
      </div>
      {mode === "cloud" ? (
        <div>
          <Label htmlFor={`${id}-org`}>{tr("Espace de destination", "Destination space")}</Label>
          <select
            id={`${id}-org`}
            value={orgId}
            onChange={(event) => update("cloud", event.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-border bg-background px-3 text-sm"
          >
            {writable.map((org) => (
              <option key={org.id} value={org.id}>
                {org.kind === "personal" ? tr("Espace personnel", "Personal space") : org.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </fieldset>
  );
}
