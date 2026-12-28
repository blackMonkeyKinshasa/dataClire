"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/section-header";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { useAppStore } from "@/lib/store/app-store";
import { downloadText } from "@/lib/utils";
import { tr } from "@/lib/i18n";
import { countryOptions, toCountryCode } from "@/lib/countries";
import { LOCAL_TRIAL_EMAIL } from "@/lib/auth/account";
import { AccountCloudSettings } from "@/components/cloud/account-cloud";

export default function AccountPage() {
  const router = useRouter();
  const user = useAppStore((state) => state.user);
  const updateProfile = useAppStore((state) => state.updateProfile);
  const signIn = useAppStore((state) => state.signIn);
  const deleteAccount = useAppStore((state) => state.deleteAccount);
  const projects = useAppStore((state) => state.projects);
  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [institution, setInstitution] = useState(user?.institution ?? "");
  // Ancienne saisie libre reprise si elle correspond à un pays connu.
  const [country, setCountry] = useState(() => toCountryCode(user?.country));

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    // Essai sans profil encore créé : on le crée sur cet appareil.
    if (user) updateProfile({ fullName, institution, country });
    else signIn({ email: LOCAL_TRIAL_EMAIL, fullName, institution, country });
    toast.success(tr("Profil mis à jour.", "Profile updated."));
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold">{tr("Profil local & données", "Local profile & data")}</h1>
      <p className="text-sm text-muted-foreground">
        {tr("Pas de compte cloud pour l'instant : le profil et les projets sont stockés dans ce navigateur. Vous pouvez les exporter ou les effacer à tout moment.", "No cloud account for now: the profile and projects are stored in this browser. You can export or erase them at any time.")}
      </p>
      <Card className="space-y-5 p-6">
        <SectionHeader divider icon={UserRound} title={<h2 className="text-base font-semibold">{tr("Votre profil", "Your profile")}</h2>}>
          {tr("Nom, institution et pays, gardés sur cet appareil.", "Name, institution and country, kept on this device.")}
        </SectionHeader>
        <form className="grid gap-4 md:grid-cols-2" onSubmit={onSubmit}>
          <div className="md:col-span-2">
            <Label htmlFor="email">{tr("Identifiant local", "Local ID")}</Label>
            {/* L'adresse technique du mode local ne change pas (elle repère les données déjà gardées) : on ne l'affiche pas. */}
            <Input id="email" value={user?.email && user.email !== LOCAL_TRIAL_EMAIL ? user.email : tr("Ce navigateur, sans compte", "This browser, no account")} disabled />
          </div>
          <div>
            <Label htmlFor="fullName">{tr("Nom", "Name")}</Label>
            <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="institution">Institution</Label>
            <Input id="institution" value={institution} onChange={(e) => setInstitution(e.target.value)} />
          </div>
          <div className="md:col-span-2">
            <Label htmlFor="country">{tr("Pays", "Country")}</Label>
            <select
              id="country"
              name="country"
              autoComplete="country"
              className="h-11 w-full rounded-lg border border-input bg-card px-3 text-sm"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
            >
              <option value="">{tr("Non précisé", "Not specified")}</option>
              {countryOptions().map((option) => (
                <option key={option.code} value={option.code}>
                  {option.name}
                </option>
              ))}
            </select>
            {user?.country && !toCountryCode(user.country) && (
              <p className="mt-1 text-xs text-muted-foreground">
                {tr(`Ancienne saisie : « ${user.country} ». Choisissez le pays dans la liste.`, `Previous entry: “${user.country}”. Pick the country from the list.`)}
              </p>
            )}
          </div>
          <div className="md:col-span-2">
            <Button tip={tr("Enregistrer votre nom et votre institution sur cet ordinateur", "Save your name and institution on this computer")} type="submit">{tr("Enregistrer le profil", "Save the profile")}</Button>
          </div>
        </form>
      </Card>
      <AccountCloudSettings />
      <Card className="space-y-4 p-6">
        <SectionHeader divider icon={ShieldCheck} title={<h2 className="text-base font-semibold">{tr("Portabilité et oubli", "Portability and erasure")}</h2>}>
          {tr("Exportez une copie JSON de vos projets, ou supprimez définitivement toutes les données locales (droit à l'effacement).", "Export a JSON copy of your projects, or permanently delete all local data (right to erasure).")}
        </SectionHeader>
        <div className="flex flex-wrap gap-2">
          <Button
            tip={tr("Télécharger une copie de votre profil et de tous vos projets (fichier JSON)", "Download a copy of your profile and all your projects (JSON file)")} variant="outline"
            onClick={() =>
              downloadText(
                "moko-export.json",
                JSON.stringify({ user, projects }, null, 2),
                "application/json",
              )
            }
          >
            {tr("Télécharger mes données", "Download my data")}
          </Button>
          <Button
            tip={tr("Effacer définitivement le profil et tous les projets de cet ordinateur", "Permanently erase the profile and all projects from this computer")} variant="destructive"
            onClick={() => {
              deleteAccount();
              toast.success(tr("Compte et projets supprimés de cet appareil.", "Account and projects deleted from this device."));
              router.push("/");
            }}
          >
            {tr("Effacer les données locales", "Erase local data")}
          </Button>
        </div>
      </Card>
    </div>
  );
}
