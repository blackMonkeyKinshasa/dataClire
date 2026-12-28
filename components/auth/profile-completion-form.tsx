"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { MapPin } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { isValidPhone, normalizePhone } from "@/lib/auth/phone";
import { applyAuthUser, signOutWorkbench } from "@/lib/auth/session";
import { countryName, countryOptions } from "@/lib/countries";
import type { ApproxLocation } from "@/lib/geo";
import { tr } from "@/lib/i18n";
import { useAppStore } from "@/lib/store/app-store";
import { createClient } from "@/lib/supabase/client";

type Values = {
  fullName: string;
  institution: string;
  discipline: string;
  phone: string;
  country: string;
  region: string;
  city: string;
};

const DISCIPLINES = [
  "Épidémiologie",
  "Nutrition",
  "Santé publique",
  "Recherche clinique",
  "Biologie / laboratoire",
  "Sciences sociales",
  "Économie",
  "Démographie",
  "Agronomie",
  "Environnement",
];

export function WelcomeAsideText() {
  return (
    <div>
      <p className="text-3xl font-semibold">{tr("Encore une étape.", "One more step.")}</p>
      <p className="mt-3 max-w-md text-muted-foreground">
        {tr(
          "Votre fiche permet à vos collègues de vous reconnaître dans une organisation, et d’attribuer vos publications.",
          "Your profile lets colleagues recognise you in an organisation, and credits your publications.",
        )}
      </p>
    </div>
  );
}

/**
 * Fiche de première connexion. Enregistrée par `complete_profile` (une seule transaction :
 * profil + localisation). La localisation proposée vient de l'adresse IP, lue côté serveur ;
 * l'utilisateur la corrige librement, et elle n'est visible que de lui.
 */
export function ProfileCompletionForm({
  email,
  next,
  initial,
  guess,
}: {
  email: string;
  next: string;
  initial: Values;
  guess: ApproxLocation | null;
}) {
  const router = useRouter();
  const updateProfile = useAppStore((state) => state.updateProfile);
  const [values, setValues] = useState(initial);
  const [pending, setPending] = useState(false);

  const set = (key: keyof Values) => (event: { target: { value: string } }) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const guessed = Boolean(guess?.country);
  const fromIp = guessed && values.country === guess?.country && values.city === (guess?.city ?? "");

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (values.fullName.trim().length < 2) {
      toast.error(tr("Indiquez votre nom complet.", "Enter your full name."));
      return;
    }
    if (!values.country) {
      toast.error(tr("Choisissez votre pays.", "Choose your country."));
      return;
    }
    if (values.phone.trim() && !isValidPhone(values.phone)) {
      toast.error(tr("Numéro au format international, par exemple +243 81 234 5678 — ou laissez vide.", "Use the international format, e.g. +243 81 234 5678 — or leave it empty."));
      return;
    }

    setPending(true);
    let opened = false;
    try {
      const supabase = createClient();
      const phone = values.phone.trim() ? normalizePhone(values.phone) : null;
      const { error } = await supabase.rpc("complete_profile", {
        p_full_name: values.fullName.trim(),
        p_institution: values.institution.trim(),
        p_discipline: values.discipline.trim(),
        p_country: values.country,
        p_region: values.region.trim() || null,
        p_city: values.city.trim() || null,
        p_phone: phone,
        p_location_source: fromIp ? "ip" : "manual",
      });
      if (error) {
        toast.error(tr("Enregistrement impossible. Vérifiez les champs et réessayez.", "Could not save. Check the fields and try again."));
        return;
      }

      // Les métadonnées du compte suivent la fiche : elles alimentent le studio sur les autres appareils.
      const profile = {
        full_name: values.fullName.trim(),
        institution: values.institution.trim(),
        discipline: values.discipline.trim(),
        country: values.country,
        ...(phone ? { phone } : {}),
      };
      const { data } = await supabase.auth.updateUser({ data: profile });
      if (data.user) await applyAuthUser(data.user);
      else
        updateProfile({
          fullName: profile.full_name,
          institution: profile.institution,
          discipline: profile.discipline,
          country: profile.country,
        });

      toast.success(tr("Profil enregistré. Bienvenue !", "Profile saved. Welcome!"));
      router.replace(next);
      router.refresh();
      opened = true;
    } finally {
      // Réussi : le bouton reste en attente jusqu'à la page suivante.
      if (!opened) setPending(false);
    }
  }

  return (
    <form className="space-y-5" onSubmit={onSubmit}>
      <div>
        <h1 className="text-2xl font-semibold">{tr("Complétez votre profil", "Complete your profile")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {tr("Connecté avec", "Signed in as")} <span className="font-semibold text-foreground">{email}</span>.{" "}
          {tr("Ces informations ne sont demandées qu’une fois ; modifiables ensuite depuis « Compte ».", "Asked only once; editable later from “Account”.")}
        </p>
      </div>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">{tr("Vous", "About you")}</legend>
        <div className="sm:col-span-2">
          <Label htmlFor="fullName">{tr("Nom complet", "Full name")}</Label>
          <Input id="fullName" name="name" autoComplete="name" required minLength={2} maxLength={200} value={values.fullName} onChange={set("fullName")} />
        </div>
        <div>
          <Label htmlFor="institution">{tr("Institution / laboratoire", "Institution / laboratory")}</Label>
          <Input
            id="institution"
            name="organization"
            autoComplete="organization"
            maxLength={200}
            value={values.institution}
            onChange={set("institution")}
            aria-describedby="institution-hint"
          />
          <p id="institution-hint" className="mt-1 text-xs text-muted-foreground">
            {tr(
              "Facultatif, pour votre fiche. Aucune organisation n'est créée : vous travaillez d'abord dans votre espace personnel, et pourrez créer ou rejoindre une organisation plus tard.",
              "Optional, for your profile. No organisation is created: you first work in your personal space, and can create or join an organisation later.",
            )}
          </p>
        </div>
        <div>
          <Label htmlFor="discipline">{tr("Discipline", "Field")}</Label>
          <Input id="discipline" name="discipline" autoComplete="off" list="discipline-options" maxLength={100} value={values.discipline} onChange={set("discipline")} />
          <datalist id="discipline-options">
            {DISCIPLINES.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="phone">
            {tr("Téléphone", "Phone")} <span className="font-normal text-muted-foreground">{tr("(facultatif)", "(optional)")}</span>
          </Label>
          <Input
            id="phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            placeholder="+243 81 234 5678"
            value={values.phone}
            onChange={set("phone")}
            aria-describedby="phone-help"
          />
          <p id="phone-help" className="mt-1.5 text-xs text-muted-foreground">
            {tr("Format international avec l’indicatif du pays. Sert uniquement à vous joindre au sujet de votre compte.", "International format with the country code. Only used to reach you about your account.")}
          </p>
        </div>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">{tr("Localisation", "Location")}</legend>
        {guessed ? (
          <p className="flex items-start gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 text-sm sm:col-span-2" role="note">
            <MapPin className="mt-0.5 size-4 shrink-0 text-cyan-600 dark:text-cyan-400" aria-hidden />
            <span>
              {tr("Proposée d’après votre connexion : ", "Suggested from your connection: ")}
              <strong>{[guess?.city, countryName(guess?.country ?? "")].filter(Boolean).join(", ")}</strong>.{" "}
              {tr("Approximative — corrigez-la si besoin. Visible de vous seul.", "Approximate — correct it if needed. Visible only to you.")}
            </span>
          </p>
        ) : null}
        <div className="sm:col-span-2">
          <Label htmlFor="country">{tr("Pays", "Country")}</Label>
          <select
            id="country"
            name="country"
            autoComplete="country"
            required
            className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            value={values.country}
            onChange={set("country")}
          >
            <option value="">{tr("Choisir un pays…", "Choose a country…")}</option>
            {countryOptions().map((option) => (
              <option key={option.code} value={option.code}>
                {option.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="region">{tr("Province / région", "Province / region")}</Label>
          <Input id="region" name="region" autoComplete="address-level1" maxLength={100} value={values.region} onChange={set("region")} />
        </div>
        <div>
          <Label htmlFor="city">{tr("Ville", "City")}</Label>
          <Input id="city" name="city" autoComplete="address-level2" maxLength={100} value={values.city} onChange={set("city")} />
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          className="min-h-11 text-sm text-muted-foreground underline-offset-2 hover:underline"
          disabled={pending}
          onClick={() => {
            void signOutWorkbench(() => router.replace("/login"));
          }}
        >
          {tr("Se déconnecter", "Sign out")}
        </button>
        <Button type="submit" variant="accent" className="min-h-11" disabled={pending}>
          {pending ? tr("Enregistrement…", "Saving…") : tr("Enregistrer et ouvrir le studio", "Save and open the studio")}
        </Button>
      </div>
    </form>
  );
}
