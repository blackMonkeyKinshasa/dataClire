"use client";

import { useState } from "react";
import { Crosshair, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MediaInput } from "@/components/collect/field/media-input";
import { isMediaType, type Answer, type GeoPoint, type MediaType, type Question } from "@/lib/collect/form";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

// box-border + min-w-0/max-w-full : un champ ne dépasse jamais la largeur de l'écran
// (Safari iOS donne aux textarea et champs date une largeur propre qui élargissait la page).
const inputClass =
  "box-border block h-14 w-full min-w-0 max-w-full rounded-lg border border-input bg-card px-4 text-lg text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Saisie d'une réponse, pensée pour le doigt (grandes cibles, clavier adapté). */
export function QuestionInput({
  question,
  value,
  onChange,
  describedBy,
  recordId,
}: {
  question: Question;
  value: Answer | undefined;
  onChange: (value: Answer) => void;
  describedBy?: string;
  /** Fiche en cours : les fichiers joints y sont rattachés (ADR 0034). */
  recordId?: string;
}) {
  const id = `field-${question.name}`;
  if (isMediaType(question.type))
    return (
      <MediaInput
        question={question as Question & { type: MediaType }}
        value={typeof value === "string" ? value : null}
        recordId={recordId}
        onChange={onChange}
        describedBy={describedBy}
      />
    );
  switch (question.type) {
    case "note":
      return null;
    case "text":
      return (
        <textarea
          id={id}
          aria-describedby={describedBy}
          aria-required={question.required || undefined}
          className={cn(inputClass, "h-auto min-h-28 resize-y py-3")}
          // Réponse de l'enquêté : mots douteux soulignés, jamais remplacés d'office
          // (noms de lieux, de personnes, mots en langue locale).
          spellCheck
          autoCorrect="off"
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "integer":
    case "decimal":
      return (
        <div className="flex items-center gap-3">
          <input
            id={id}
            aria-describedby={describedBy}
            aria-required={question.required || undefined}
            className={inputClass}
            // type=text + inputMode : accepte la virgule décimale des claviers français.
            type="text"
            inputMode={question.type === "integer" ? "numeric" : "decimal"}
            autoComplete="off"
            value={value === null || value === undefined ? "" : String(value)}
            onChange={(e) => onChange(e.target.value.trim() === "" ? null : e.target.value.trim())}
          />
          {question.unit && <span className="shrink-0 text-lg text-muted-foreground">{question.unit}</span>}
        </div>
      );
    case "date":
      return (
        <input
          id={id}
          aria-describedby={describedBy}
          aria-required={question.required || undefined}
          // iOS Safari donne au champ date une largeur propre qui déborde de l'écran.
          className={cn(inputClass, "appearance-none text-left [&::-webkit-date-and-time-value]:text-left")}
          type="date"
          min={typeof question.min === "string" ? question.min : undefined}
          max={typeof question.max === "string" ? question.max : undefined}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value || null)}
        />
      );
    case "select_one":
      return (
        <div role="radiogroup" aria-labelledby={`${id}-label`} aria-describedby={describedBy} aria-required={question.required || undefined} className="grid gap-2 @xl:grid-cols-2">
          {(question.choices ?? []).map((choice) => {
            const checked = value === choice.value;
            return (
              <label
                key={choice.value}
                className={cn(
                  "flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border px-4 text-base",
                  checked ? "border-cyan-600 bg-cyan-500/15 font-semibold" : "border-input bg-card",
                )}
              >
                <input
                  type="radio"
                  className="size-5 accent-cyan-600"
                  name={id}
                  checked={checked}
                  onChange={() => onChange(choice.value)}
                />
                {choice.label}
              </label>
            );
          })}
          {typeof value === "string" && value && !question.required && (
            <Button type="button" variant="ghost" size="sm" className="justify-self-start @xl:col-span-2" onClick={() => onChange(null)}>
              {tr("Effacer la réponse", "Clear the answer")}
            </Button>
          )}
        </div>
      );
    case "select_multiple": {
      const selected = Array.isArray(value) ? value : [];
      return (
        <div role="group" aria-labelledby={`${id}-label`} aria-describedby={describedBy} className="grid gap-2 @xl:grid-cols-2">
          {(question.choices ?? []).map((choice) => {
            const checked = selected.includes(choice.value);
            return (
              <label
                key={choice.value}
                className={cn(
                  "flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border px-4 text-base",
                  checked ? "border-cyan-600 bg-cyan-500/15 font-semibold" : "border-input bg-card",
                )}
              >
                <input
                  type="checkbox"
                  className="size-5 accent-cyan-600"
                  checked={checked}
                  onChange={() =>
                    onChange(checked ? selected.filter((item) => item !== choice.value) : [...selected, choice.value])
                  }
                />
                {choice.label}
              </label>
            );
          })}
        </div>
      );
    }
    case "geopoint":
      return <GeoInput value={value as GeoPoint | null | undefined} onChange={onChange} describedBy={describedBy} />;
  }
}

function GeoInput({ value, onChange, describedBy }: { value: GeoPoint | null | undefined; onChange: (value: Answer) => void; describedBy?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  function capture() {
    if (!window.isSecureContext) {
      setError(
        tr(
          "Le GPS n'est disponible que sur une adresse sécurisée (https). En test local sur le réseau, laissez la position vide.",
          "GPS is only available on a secure (https) address. In a local network test, leave the position empty.",
        ),
      );
      return;
    }
    if (!navigator.geolocation) {
      setError(tr("Ce téléphone ne donne pas la position.", "This phone cannot give its position."));
      return;
    }
    setBusy(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setBusy(false);
        onChange({
          lat: Number(position.coords.latitude.toFixed(6)),
          lng: Number(position.coords.longitude.toFixed(6)),
          accuracy: Math.round(position.coords.accuracy),
        });
      },
      (problem) => {
        setBusy(false);
        setError(
          problem.code === problem.PERMISSION_DENIED
            ? tr("Position refusée : autorisez la localisation pour ce site.", "Position refused: allow location for this site.")
            : tr("Position introuvable. Allez à découvert et réessayez.", "Position not found. Move outdoors and try again."),
        );
      },
      { enableHighAccuracy: true, timeout: 30_000, maximumAge: 0 },
    );
  }
  return (
    <div className="space-y-2" aria-describedby={describedBy}>
      <Button type="button" variant="outline" className="h-14 w-full text-base" onClick={capture} disabled={busy}>
        {busy ? <Loader2 className="size-5 animate-spin" /> : <Crosshair className="size-5" />}
        {value ? tr("Reprendre la position", "Capture the position again") : tr("Capturer la position GPS", "Capture the GPS position")}
      </Button>
      {value && (
        <p className="font-mono text-sm">
          {value.lat.toFixed(6)}, {value.lng.toFixed(6)}
          {value.accuracy ? ` · ±${value.accuracy} m` : ""}
        </p>
      )}
      {error && <p className="text-sm text-rose-700 dark:text-rose-400">{error}</p>}
    </div>
  );
}
