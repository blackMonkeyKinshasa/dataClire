"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, MapPin, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { tr } from "@/lib/i18n";
import type { AssignedForm } from "@/lib/collect/types";

/**
 * Recensement (ADR 0032) : avant une nouvelle fiche, l'enquêteur choisit la zone
 * (zone de dénombrement…) où il se trouve, parmi celles qui lui sont confiées.
 */
export function ZonePicker({ form, onPick, onBack }: { form: AssignedForm; onPick: (zoneId: string) => void; onBack: () => void }) {
  const [query, setQuery] = useState("");
  const zones = useMemo(() => form.zones ?? [], [form.zones]);
  const shown = useMemo(() => {
    const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const matching = words.length ? zones.filter((zone) => words.every((word) => `${zone.label} ${zone.path}`.toLocaleLowerCase().includes(word))) : zones;
    return matching.slice(0, 200);
  }, [zones, query]);

  return (
    <div className="mx-auto max-w-xl space-y-4 p-4 md:max-w-3xl md:p-6">
      <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={onBack}>
        <ArrowLeft className="size-4" aria-hidden />
        {tr("Retour", "Back")}
      </Button>
      <div>
        <h1 className="text-lg font-semibold">{tr("Où êtes-vous ?", "Where are you?")}</h1>
        <p className="text-sm text-muted-foreground">
          {tr(`Choisissez la zone de cette fiche (${form.title}).`, `Choose the area of this record (${form.title}).`)}
        </p>
      </div>
      {zones.length > 8 && (
        <div className="space-y-1">
          <Label htmlFor="zone-search">{tr("Chercher une zone", "Search an area")}</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input id="zone-search" type="search" className="h-11 pl-9" value={query} onChange={(event) => setQuery(event.target.value)} autoComplete="off" />
          </div>
        </div>
      )}
      <Card className="p-0">
        <ul className="divide-y divide-[#c5ceda] dark:divide-border" data-testid="zone-list">
          {shown.map((zone) => (
            <li key={zone.id}>
              <button type="button" onClick={() => onPick(zone.id)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left">
                <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{zone.label.split(" › ").at(-1)}</span>
                  <span className="block truncate text-xs text-muted-foreground">{zone.label}</span>
                </span>
              </button>
            </li>
          ))}
          {!shown.length && <li className="px-4 py-3 text-sm text-muted-foreground">{tr("Aucune zone ne correspond.", "No area matches.")}</li>}
        </ul>
      </Card>
      {zones.length > shown.length && (
        <p className="text-xs text-muted-foreground">
          {tr(`${shown.length} zones affichées sur ${zones.length} : précisez la recherche.`, `${shown.length} of ${zones.length} areas shown: refine the search.`)}
        </p>
      )}
    </div>
  );
}
