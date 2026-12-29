"use client";

import { useEffect, useState } from "react";
import { MonitorDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { tr } from "@/lib/i18n";

/** Événement de Chrome et Edge (non standard) : l'installation est possible. */
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

/**
 * « Installer l'application » : visible seulement quand le navigateur propose
 * l'installation (Chrome, Edge, ordinateur ou Android) et que Moko n'est pas déjà
 * ouvert comme application. Ailleurs (Safari, Firefox), la FAQ donne la marche à suivre.
 */
export function InstallAppButton({ compact = false }: { compact?: boolean }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);

  useEffect(() => {
    if (window.matchMedia("(display-mode: standalone)").matches) return;
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const onInstalled = () => {
      setPrompt(null);
      toast.success(tr("Moko est installé : ouvrez-le depuis le bureau ou le menu Démarrer.", "Moko is installed: open it from the desktop or Start menu."));
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!prompt) return null;
  const label = tr("Installer l'application", "Install the app");
  return (
    <Button
      type="button"
      variant="outline"
      size={compact ? "icon" : "sm"}
      className="w-full"
      aria-label={compact ? label : undefined}
      tip={tr("Ouvrir Moko dans sa propre fenêtre, depuis le bureau ou la barre des tâches", "Open Moko in its own window, from the desktop or taskbar")}
      onClick={async () => {
        await prompt.prompt();
        await prompt.userChoice;
        setPrompt(null);
      }}
    >
      <MonitorDown className="size-4" aria-hidden />
      {!compact && label}
    </Button>
  );
}
