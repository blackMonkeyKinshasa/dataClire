"use client";

import { useState, type ComponentType } from "react";
import { AlertTriangle, CloudCheck, CloudDownload, CloudOff, Clock, HardDrive, Loader2, Lock, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { keepLocal, pullNow, saveNow, useCloudSync } from "@/lib/cloud/autosync";
import type { CloudSyncState } from "@/lib/cloud/workspace-state";
import { tr } from "@/lib/i18n";
import { cn, formatDateTime } from "@/lib/utils";
import type { Project } from "@/types";

type Look = { icon: ComponentType<{ className?: string }>; tone: string; label: string; help: string };

function look(state: CloudSyncState, project: Project, at?: string): Look {
  const where = project.cloud?.orgName ?? "";
  const when = at ? formatDateTime(at) : "";
  switch (state) {
    case "local":
      return {
        icon: HardDrive,
        tone: "text-muted-foreground",
        label: tr("Sur cet appareil seulement", "On this device only"),
        help: tr(
          "Ce projet n'existe que dans ce navigateur. Envoyez-le dans le cloud pour le retrouver sur un autre ordinateur.",
          "This project only exists in this browser. Send it to the cloud to open it on another computer.",
        ),
      };
    case "saved":
      return {
        icon: CloudCheck,
        tone: "text-emerald-700 dark:text-emerald-400",
        label: when ? tr(`Enregistré dans le cloud · ${when}`, `Saved to the cloud · ${when}`) : tr("Enregistré dans le cloud", "Saved to the cloud"),
        help: tr(
          `Données brutes et travail de nettoyage enregistrés dans « ${where} ». Connectez-vous avec le même compte sur un autre ordinateur pour les retrouver.`,
          `Raw data and cleaning work saved in “${where}”. Sign in with the same account on another computer to find them.`,
        ),
      };
    case "pending":
      return {
        icon: Clock,
        tone: "text-amber-700 dark:text-amber-400",
        label: tr("Modifications en attente d'envoi", "Changes waiting to be sent"),
        help: tr("Les dernières modifications partent dans quelques secondes.", "The latest changes are sent in a few seconds."),
      };
    case "saving":
      return {
        icon: Loader2,
        tone: "text-cyan-700 dark:text-cyan-400",
        label: tr("Envoi en cours…", "Sending…"),
        help: tr("Ne fermez pas l'onglet avant la fin de l'envoi.", "Keep the tab open until the upload ends."),
      };
    case "offline":
      return {
        icon: CloudOff,
        tone: "text-amber-700 dark:text-amber-400",
        label: tr("Hors ligne : envoi au retour du réseau", "Offline: sent when back online"),
        help: tr(
          "Vos modifications sont gardées sur cet appareil et partiront dès que la connexion revient.",
          "Your changes are kept on this device and sent once the connection is back.",
        ),
      };
    case "behind":
      return {
        icon: CloudDownload,
        tone: "text-amber-700 dark:text-amber-400",
        label: tr("Version plus récente dans le cloud", "Newer version in the cloud"),
        help: tr("Ce projet a été enregistré depuis un autre appareil.", "This project was saved from another device."),
      };
    case "conflict":
      return {
        icon: AlertTriangle,
        tone: "text-rose-700 dark:text-rose-400",
        label: tr("Modifié aussi sur un autre appareil", "Also changed on another device"),
        help: tr(
          "Les deux versions diffèrent. Choisissez celle à garder : l'autre sera remplacée.",
          "The two versions differ. Choose the one to keep: the other one will be replaced.",
        ),
      };
    case "readonly":
      return {
        icon: Lock,
        tone: "text-muted-foreground",
        label: tr("Lecture seule dans le cloud", "Read-only in the cloud"),
        help: tr(
          "Votre rôle ne permet pas d'enregistrer ce projet : vos modifications restent sur cet appareil.",
          "Your role cannot save this project: your changes stay on this device.",
        ),
      };
    case "unavailable":
      return {
        icon: CloudOff,
        tone: "text-muted-foreground",
        label: tr("Données brutes dans le cloud", "Raw data in the cloud"),
        help: tr(
          "L'enregistrement du travail de nettoyage n'est pas encore activé sur le serveur : seul le fichier brut est dans le cloud.",
          "Saving the cleaning work is not enabled on the server yet: only the raw file is in the cloud.",
        ),
      };
    default:
      return {
        icon: AlertTriangle,
        tone: "text-rose-700 dark:text-rose-400",
        label: tr("Échec de l'envoi", "Upload failed"),
        help: tr(
          "Nouvel essai automatique dans une minute. Vos modifications restent sur cet appareil.",
          "Automatic retry in one minute. Your changes stay on this device.",
        ),
      };
  }
}

export function useSaveState(project: Project) {
  const sync = useCloudSync((state) => state.byProject[project.id]);
  if (project.storage !== "cloud" || !project.cloud) return { state: "local" as const, at: undefined };
  return sync ?? { state: (project.cloud.contentHash ? "saved" : "pending") as CloudSyncState, at: project.cloud.syncedAt };
}

/**
 * Où sont les données de ce projet et si elles sont bien enregistrées (ADR 0028).
 * `detailed` ajoute l'explication et les choix (conflit, version plus récente).
 */
export function CloudSaveStatus({ project, detailed = false, className }: { project: Project; detailed?: boolean; className?: string }) {
  const { state, at } = useSaveState(project);
  const [busy, setBusy] = useState(false);
  const { icon: Icon, tone, label, help } = look(state, project, at);

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    try {
      await action();
      toast.success(done);
    } catch {
      toast.error(tr("Opération impossible. Vérifiez la connexion et réessayez.", "Operation failed. Check the connection and try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("min-w-0", className)}>
      <p role="status" className={cn("inline-flex items-center gap-1.5 text-xs font-medium", tone)} title={detailed ? undefined : help}>
        <Icon className={cn("size-3.5 shrink-0", state === "saving" && "animate-spin")} aria-hidden />
        <span>{label}</span>
      </p>
      {detailed && (state === "behind" || state === "conflict" || state === "error" || state === "local") && (
        <p className="mt-1 max-w-prose text-xs text-muted-foreground">{help}</p>
      )}
      {detailed && (state === "behind" || state === "conflict") && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant={state === "behind" ? "default" : "outline"}
            disabled={busy}
            tip={tr("Remplacer la copie de cet appareil par la version du cloud", "Replace this device's copy with the cloud version")}
            onClick={() => void run(() => pullNow(project.id), tr("Version du cloud récupérée.", "Cloud version retrieved."))}
          >
            <CloudDownload className="size-4" aria-hidden />
            {tr("Récupérer la version du cloud", "Get the cloud version")}
          </Button>
          {state === "conflict" && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              tip={tr("Envoyer la version de cet appareil à la place de celle du cloud", "Send this device's version in place of the cloud one")}
              onClick={() => void run(() => keepLocal(project.id), tr("Votre version est enregistrée dans le cloud.", "Your version is saved to the cloud."))}
            >
              {tr("Garder ma version", "Keep my version")}
            </Button>
          )}
        </div>
      )}
      {detailed && state === "error" && (
        <Button type="button" size="sm" variant="outline" className="mt-2" disabled={busy} onClick={() => void saveNow(project.id)}>
          <RefreshCw className="size-4" aria-hidden />
          {tr("Réessayer maintenant", "Retry now")}
        </Button>
      )}
    </div>
  );
}
