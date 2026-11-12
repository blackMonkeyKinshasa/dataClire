"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { HardDrive, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/lib/store/app-store";

export function LocalContinue({
  title = "Continuer sans compte",
  description = "Vos projets restent dans ce navigateur (sauvegarde locale). Aucun email ni code requis pour explorer DataClira.",
}: {
  title?: string;
  description?: string;
}) {
  const router = useRouter();
  const user = useAppStore((state) => state.user);
  const signIn = useAppStore((state) => state.signIn);

  function continueLocal() {
    if (!user) {
      signIn({
        email: "local@dataclera.demo",
        fullName: "Chercheur local",
        institution: "Mode démonstration",
      });
    }
    toast.success("Mode local activé — données enregistrées sur cet appareil.");
    router.push("/app");
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-cyan-500/25 bg-cyan-500/5 p-4">
        <p className="flex items-center gap-2 text-sm font-bold text-foreground">
          <HardDrive className="size-4 text-cyan-500" />
          {title}
        </p>
        <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      </div>
      <Button type="button" className="min-h-11 w-full" variant="accent" onClick={continueLocal}>
        <Sparkles className="size-4" />
        Ouvrir le workbench
      </Button>
      <Button asChild type="button" variant="outline" className="min-h-11 w-full">
        <Link href="/app/onboarding">Importer un fichier</Link>
      </Button>
    </div>
  );
}
