"use client";

import { SupervisorGate, SignOutButton } from "@/components/collect/supervisor-gate";
import { ChangeProjectButton, CloudCollectGate } from "@/components/collect/cloud-collect-gate";
import { SurveysCard } from "@/components/collect/surveys-card";
import { EnumeratorsCard } from "@/components/collect/enumerators-card";
import { FieldLinkCard } from "@/components/collect/field-link-card";
import { BackupImportCard } from "@/components/collect/backup-import-card";
import { hasCloudAccount } from "@/lib/auth/account";
import { tr } from "@/lib/i18n";
import { useAppStore } from "@/lib/store/app-store";

function Workspace() {
  return (
    <>
      <SurveysCard />
      <EnumeratorsCard />
      <div className="grid gap-6 lg:grid-cols-2">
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
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-700 dark:text-cyan-400">
          {tr("Collecte terrain", "Field collection")}
        </p>
        <h1 className="mt-1 text-2xl font-black">{tr("Enquêtes et enquêteurs", "Surveys and enumerators")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          {tr(
            "Créez le questionnaire (le dictionnaire des variables), donnez un code d'accès à chaque enquêteur, puis suivez les fiches qui arrivent. Les enquêteurs saisissent sur leur téléphone, même sans réseau.",
            "Build the questionnaire (the variable dictionary), give each enumerator an access code, then follow incoming records. Enumerators enter data on their phone, even without network.",
          )}
        </p>
      </div>
      {cloud ? (
        <CloudCollectGate>
          {(project, changeProject) => (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <p className="text-muted-foreground">
                  {tr("Projet :", "Project:")} <span className="font-semibold text-foreground">{project.name}</span>
                  {project.orgName ? ` · ${project.orgName}` : ""}
                </p>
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
