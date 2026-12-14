"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { tipProps } from "@/components/ui/action-tip";
import { Logo, LogoMark } from "@/components/brand/logo";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { useAppStore } from "@/lib/store/app-store";
import { downloadText } from "@/lib/utils";
import { tr } from "@/lib/i18n";
import { AccountCloudSettings } from "@/components/cloud/account-cloud";

export default function AccountPage() {
  const router = useRouter();
  const user = useAppStore((state) => state.user);
  const updateProfile = useAppStore((state) => state.updateProfile);
  const deleteAccount = useAppStore((state) => state.deleteAccount);
  const projects = useAppStore((state) => state.projects);
  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [institution, setInstitution] = useState(user?.institution ?? "");
  const [country, setCountry] = useState(user?.country ?? "");

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    updateProfile({ fullName, institution, country });
    toast.success(tr("Profil mis à jour.", "Profile updated."));
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-black">{tr("Profil local & données", "Local profile & data")}</h1>
      <p className="text-sm text-muted-foreground">
        {tr("Pas de compte cloud pour l'instant : le profil et les projets sont stockés dans ce navigateur. Vous pouvez les exporter ou les effacer à tout moment.", "No cloud account for now: the profile and projects are stored in this browser. You can export or erase them at any time.")}
      </p>
      <Card className="p-6">
        <form className="grid gap-4 md:grid-cols-2" onSubmit={onSubmit}>
          <div className="md:col-span-2">
            <Label htmlFor="email">{tr("Identifiant local", "Local ID")}</Label>
            <Input id="email" value={user?.email ?? "local@dataclera.demo"} disabled />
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
            <Input id="country" value={country} onChange={(e) => setCountry(e.target.value)} />
          </div>
          <div className="md:col-span-2">
            <Button tip={tr("Enregistrer votre nom et votre institution sur cet ordinateur", "Save your name and institution on this computer")} type="submit">{tr("Enregistrer le profil", "Save the profile")}</Button>
          </div>
        </form>
      </Card>
      <AccountCloudSettings />
      <Card className="space-y-4 p-6">
        <h2 className="font-bold">{tr("Logo DataClira", "DataClira logo")}</h2>
        <p className="text-sm text-muted-foreground">
          {tr(
            "Pour un rapport, une présentation ou une affiche. PNG : image prête à coller (fond transparent). SVG : nette à toutes les tailles, pour l'impression.",
            "For a report, a slide deck or a poster. PNG: ready-to-paste image (transparent background). SVG: sharp at any size, for printing.",
          )}
        </p>
        <div className="flex flex-wrap items-center gap-6">
          <LogoMark className="size-16" />
          <Logo />
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            ["dataclira-logo-1024.png", tr("Logo PNG (grand)", "Logo PNG (large)"), tr("Image carrée de 1024 × 1024 pixels", "Square image, 1024 × 1024 pixels")],
            ["dataclira-logo-512.png", tr("Logo PNG (moyen)", "Logo PNG (medium)"), tr("Image carrée de 512 × 512 pixels", "Square image, 512 × 512 pixels")],
            ["dataclira-logo.svg", tr("Logo SVG", "Logo SVG"), tr("Format vectoriel : net à toutes les tailles", "Vector format: sharp at any size")],
            ["dataclira-logo-nom-fond-clair.png", tr("Logo + nom (fond clair)", "Logo + name (light background)"), tr("Pour une page blanche (Word, PowerPoint)", "For a white page (Word, PowerPoint)")],
            ["dataclira-logo-nom-fond-sombre.png", tr("Logo + nom (fond sombre)", "Logo + name (dark background)"), tr("Pour une diapositive ou une affiche foncée", "For a dark slide or poster")],
          ].map(([file, label, tip]) => (
            <a key={file} href={`/brand/${file}`} download={file} className={buttonVariants({ variant: "outline", size: "sm" })} {...tipProps(tip)}>
              {label}
            </a>
          ))}
        </div>
      </Card>
      <Card className="space-y-4 p-6">
        <h2 className="font-bold">{tr("Portabilité et oubli", "Portability and erasure")}</h2>
        <p className="text-sm text-muted-foreground">
          {tr("Exportez une copie JSON de vos projets, ou supprimez définitivement toutes les données locales (droit à l'effacement).", "Export a JSON copy of your projects, or permanently delete all local data (right to erasure).")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            tip={tr("Télécharger une copie de votre profil et de tous vos projets (fichier JSON)", "Download a copy of your profile and all your projects (JSON file)")} variant="outline"
            onClick={() =>
              downloadText(
                "dataclera-export.json",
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
