"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { useAppStore } from "@/lib/store/app-store";
import { downloadText } from "@/lib/utils";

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
    toast.success("Profil mis à jour.");
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-black">Profil local & données</h1>
      <p className="text-sm text-muted-foreground">
        Pas de compte cloud pour l&apos;instant : le profil et les projets sont stockés dans ce
        navigateur (Zustand). Vous pouvez les exporter ou les effacer à tout moment.
      </p>
      <Card className="p-6">
        <form className="grid gap-4 md:grid-cols-2" onSubmit={onSubmit}>
          <div className="md:col-span-2">
            <Label htmlFor="email">Identifiant local</Label>
            <Input id="email" value={user?.email ?? "local@dataclira.demo"} disabled />
          </div>
          <div>
            <Label htmlFor="fullName">Nom</Label>
            <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="institution">Institution</Label>
            <Input id="institution" value={institution} onChange={(e) => setInstitution(e.target.value)} />
          </div>
          <div className="md:col-span-2">
            <Label htmlFor="country">Pays</Label>
            <Input id="country" value={country} onChange={(e) => setCountry(e.target.value)} />
          </div>
          <div className="md:col-span-2">
            <Button type="submit">Enregistrer le profil</Button>
          </div>
        </form>
      </Card>
      <Card className="space-y-4 p-6">
        <h2 className="font-bold">Portabilité et oubli</h2>
        <p className="text-sm text-muted-foreground">
          Exportez une copie JSON de vos projets, ou supprimez définitivement toutes les données
          locales (droit à l&apos;effacement).
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() =>
              downloadText(
                "dataclira-export.json",
                JSON.stringify({ user, projects }, null, 2),
                "application/json",
              )
            }
          >
            Télécharger mes données
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              deleteAccount();
              toast.success("Compte et projets supprimés de cet appareil.");
              router.push("/");
            }}
          >
            Effacer les données locales
          </Button>
        </div>
      </Card>
    </div>
  );
}
