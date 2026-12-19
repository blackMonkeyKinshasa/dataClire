"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { HardDrive, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/lib/store/app-store";
import { tr } from "@/lib/i18n";

export function LocalContinue({
  title,
  description,
}: {
  title?: string;
  description?: string;
}) {
  title ??= tr("Continuer sans compte", "Continue without an account");
  description ??= tr(
    "Vos projets restent dans ce navigateur (sauvegarde locale). Aucun email ni code requis pour explorer DataClira.",
    "Your projects stay in this browser (local save). No email or code needed to explore DataClira.",
  );
  const router = useRouter();
  const user = useAppStore((state) => state.user);
  const signIn = useAppStore((state) => state.signIn);

  function continueLocal() {
    if (!user) {
      signIn({
        email: "local@dataclira.demo",
        fullName: "Chercheur local",
        institution: "Mode démonstration",
      });
    }
    toast.success(tr("Mode local activé — données enregistrées sur cet appareil.", "Local mode on — data saved on this device."));
    router.push("/app");
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <HardDrive className="size-4 text-cyan-500" />
          {title}
        </p>
        <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      </div>
      <Button type="button" className="min-h-11 w-full" variant="accent" tip={tr("Entrer dans l'application sans compte ; tout reste sur cet ordinateur", "Enter the app without an account; everything stays on this computer")} onClick={continueLocal}>
        <Sparkles className="size-4" />
        {tr("Ouvrir le workbench", "Open the workbench")}
      </Button>
      <Button asChild type="button" tip={tr("Créer un projet à partir d'un fichier de données", "Create a project from a data file")} variant="outline" className="min-h-11 w-full">
        <Link href="/app/onboarding">{tr("Importer un fichier", "Import a file")}</Link>
      </Button>
    </div>
  );
}
