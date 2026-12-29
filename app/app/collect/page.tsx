"use client";

import { FolderOpen } from "lucide-react";
import { SupervisorGate, SignOutButton } from "@/components/collect/supervisor-gate";
import { ChangeProjectButton, CloudCollectGate } from "@/components/collect/cloud-collect-gate";
import { SurveysCard } from "@/components/collect/surveys-card";
import { EnumeratorsCard } from "@/components/collect/enumerators-card";
import { useCollectMode } from "@/components/collect/collect-api";
import { FieldLinkCard } from "@/components/collect/field-link-card";
import { BackupImportCard } from "@/components/collect/backup-import-card";
import { FieldHelp } from "@/components/ui/field-help";
import { hasCloudAccount } from "@/lib/auth/account";
import { tr } from "@/lib/i18n";
import { useAppStore } from "@/lib/store/app-store";

function Workspace() {
  // Superviseurs et équipes par enquête : comptes cloud seulement (ADR 0019).
  const cloud = useCollectMode() === "cloud";
  return (
    <>
      <SurveysCard />
      <EnumeratorsCard />
      {cloud && <EnumeratorsCard kind="supervisors" />}
      {/* items-start : un bloc ouvert n'étire pas son voisin replié (il paraissait ouvert et vide). */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <FieldLinkCard />
        <BackupImportCard />
      </div>
    </>
  );
}

export default function CollectPage() {
  // Compte cloud : tout passe par Supabase. Sinon : serveur local (Wi-Fi, sans internet).
  const cloud = useAppStore((state) => hasCloudAccount(state.user));
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <p className="text-xs font-semibold text-cyan-700 dark:text-cyan-400">
          {tr("Collecte terrain", "Field collection")}
        </p>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold">
          {tr("Enquêtes et enquêteurs", "Surveys and enumerators")}
          <FieldHelp
            side="bottom"
            label={tr("Aide : collecte terrain", "Help: field collection")}
            text={tr(
              "Créez le questionnaire (le dictionnaire des variables), donnez un code d'accès à chaque enquêteur, puis suivez les fiches qui arrivent. Les enquêteurs saisissent sur leur téléphone, même sans réseau, et envoient quand ils le décident. Chaque bloc se replie : votre choix est gardé.",
              "Build the questionnaire (the variable dictionary), give each enumerator an access code, then follow incoming records. Enumerators enter data on their phone, even without network, and send when they decide. Each block folds away: your choice is kept.",
            )}
          />
        </h1>
      </div>
      {cloud ? (
        <CloudCollectGate>
          {(project, changeProject) => (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <FolderOpen className="size-5 shrink-0 text-primary" aria-hidden />
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">{tr("Projet en cours", "Current project")}</p>
                    <p className="truncate text-base font-semibold text-foreground" data-testid="current-project">
                      {project.name}
                      {project.orgName ? <span className="font-normal text-muted-foreground"> · {project.orgName}</span> : null}
                    </p>
                  </div>
                </div>
                <ChangeProjectButton onClick={changeProject} />
              </div>
              <Workspace />
            </div>
          )}
        </CloudCollectGate>
      ) : (
        <SupervisorGate>
          {(org, signOut) => (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <p className="text-muted-foreground">
                  {org.name}
                  {org.supervisorName ? ` · ${org.supervisorName}` : ""}
                </p>
                <SignOutButton onSignOut={signOut} />
              </div>
              <Workspace />
            </div>
          )}
        </SupervisorGate>
      )}
    </div>
  );
}
