"use client";

import { useEffect, useState } from "react";
import { KeyRound, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FieldHelp } from "@/components/ui/field-help";
import { Input, Label } from "@/components/ui/input";
import { canStoreCredentials, forgetCredentials, hasCredentials, saveCredentials } from "@/lib/connectors/credentials";
import { runRemoteSync, type SyncRunResult } from "@/lib/connectors/run-sync";
import { HELP } from "@/lib/help/copy";
import { formatNumber, tr } from "@/lib/i18n";
import { useAppStore } from "@/lib/store/app-store";
import { formatDateTime } from "@/lib/utils";
import type { Project, RemoteLink } from "@/types";

const INTERVALS = [5, 15, 30, 60];
const selectClass = "h-10 rounded-lg border border-input bg-background px-2 text-sm";

function providerName(link: RemoteLink) {
  return link.provider === "odk" ? "ODK Central" : "KoboToolbox";
}

function announce(result: SyncRunResult, quiet = false) {
  if (!result.ok) {
    toast.error(result.error);
    return;
  }
  if (quiet && result.added === 0 && result.removed === 0 && !result.newColumns.length) return;
  const parts = [
    tr(`+${formatNumber(result.added)} nouvelle(s) réponse(s)`, `+${formatNumber(result.added)} new response(s)`),
    result.removed ? tr(`${formatNumber(result.removed)} retirée(s)`, `${formatNumber(result.removed)} removed`) : "",
    tr(`${formatNumber(result.total)} au total`, `${formatNumber(result.total)} in all`),
    result.newColumns.length ? tr(`nouvelles colonnes : ${result.newColumns.join(", ")}`, `new columns: ${result.newColumns.join(", ")}`) : "",
  ].filter(Boolean);
  toast.success(`${tr("Synchronisé", "Synced")} · ${parts.join(" · ")}`);
}

/**
 * Synchronisation automatique tant que le projet est ouvert (quel que soit l'onglet).
 * Sans serveur, rien ne tourne quand l'application est fermée.
 */
export function useRemoteAutoSync(project: Project | undefined) {
  const link = project?.remote;
  const auto = Boolean(link?.auto) && !project?.joins?.length;
  const intervalMs = (link?.intervalMin ?? 15) * 60_000;
  const lastSyncAt = link?.lastSyncAt;
  const projectId = project?.id ?? "";
  useEffect(() => {
    if (!auto || !projectId || !hasCredentials(projectId)) return;
    const since = lastSyncAt ? Date.now() - new Date(lastSyncAt).getTime() : intervalMs;
    let failures = 0;
    const tick = async () => {
      const result = await runRemoteSync(projectId);
      if (result.ok) {
        failures = 0;
        announce(result, true);
      } else if (failures++ === 0) {
        toast.error(tr(`Synchronisation automatique : ${result.error}`, `Automatic sync: ${result.error}`));
      }
    };
    let interval: ReturnType<typeof setInterval> | undefined;
    // Premier passage à l'échéance (rattrape le retard si le projet a été fermé longtemps).
    const first = setTimeout(() => {
      void tick();
      interval = setInterval(() => void tick(), intervalMs);
    }, Math.max(0, intervalMs - since));
    return () => {
      clearTimeout(first);
      if (interval) clearInterval(interval);
    };
    // lastSyncAt est volontairement exclu : chaque synchro le change et relancerait la minuterie.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, intervalMs, projectId]);
}

export function SyncCard({ project }: { project: Project }) {
  const link = project.remote;
  const updateProject = useAppStore((state) => state.updateProject);
  const [busy, setBusy] = useState(false);
  const [stored, setStored] = useState(false);
  const [showAccess, setShowAccess] = useState(false);
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);

  useEffect(() => {
    // localStorage : lu après le montage.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStored(hasCredentials(project.id));
  }, [project.id]);

  if (!link) return null;
  const kobo = link.provider === "kobo";
  const merged = Boolean(project.joins?.length);
  const typed = kobo ? token.trim() !== "" : email.trim() !== "" && password !== "";

  function setLink(patch: Partial<RemoteLink>) {
    updateProject(project.id, (current) => (current.remote ? { ...current, remote: { ...current.remote, ...patch } } : current));
  }

  async function sync() {
    setBusy(true);
    try {
      const access = typed ? (kobo ? { server: link!.server, token: token.trim() } : { server: link!.server, email: email.trim(), password }) : undefined;
      const result = await runRemoteSync(project.id, access);
      if (!result.ok && result.needsAccess) setShowAccess(true);
      if (result.ok && access) {
        if (remember && canStoreCredentials()) {
          await saveCredentials(project.id, access);
          setStored(true);
        }
        setToken("");
        setPassword("");
        setShowAccess(false);
      }
      announce(result);
    } finally {
      setBusy(false);
    }
  }

  function forget() {
    forgetCredentials(project.id);
    setStored(false);
    if (link?.auto) setLink({ auto: false });
    toast.message(tr("Jeton effacé de cet ordinateur.", "Token erased from this computer."));
  }

  const askAccess = !stored || showAccess;

  return (
    <div className="mt-4 space-y-4 rounded-xl border border-border p-4" data-testid="remote-sync">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="flex items-center gap-1 text-sm font-semibold">
          {tr("Synchronisation", "Sync")} {providerName(link)}
          <FieldHelp text={HELP.panels.sync} label={tr("Aide : synchronisation", "Help: sync")} />
        </h4>
        <span className="text-xs text-muted-foreground">
          « {link.formName} » · {link.server.replace(/^https?:\/\//, "")}
        </span>
      </div>
      <p className="text-sm text-muted-foreground" data-testid="sync-status">
        {link.lastSyncAt
          ? tr(
              `Dernière synchronisation : ${formatDateTime(link.lastSyncAt)} · +${formatNumber(link.lastAdded ?? 0)} réponse(s).`,
              `Last sync: ${formatDateTime(link.lastSyncAt)} · +${formatNumber(link.lastAdded ?? 0)} response(s).`,
            )
          : tr("Jamais synchronisé.", "Never synced.")}{" "}
        {tr(
          "Vos corrections, règles, transformations et votre rapport sont gardés ; seules les réponses sont mises à jour.",
          "Your corrections, rules, transforms and report are kept; only the responses are updated.",
        )}
      </p>

      {merged ? (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          {tr(
            "Ce projet a été fusionné avec un autre fichier : la synchronisation remplacerait la fusion. Créez un nouveau projet depuis le formulaire pour le suivre.",
            "This project was merged with another file: syncing would replace the merge. Create a new project from the form to follow it.",
          )}
        </p>
      ) : (
        <>
          {askAccess && (
            <div className="space-y-3 rounded-lg bg-muted/40 p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {kobo ? (
                  <div className="sm:col-span-2">
                    <Label htmlFor="sync-token">{tr("Jeton d'API KoboToolbox", "KoboToolbox API token")}</Label>
                    <Input id="sync-token" type="password" autoComplete="off" value={token} onChange={(event) => setToken(event.target.value)} />
                  </div>
                ) : (
                  <>
                    <div>
                      <Label htmlFor="sync-email">{tr("E-mail ODK Central", "ODK Central e-mail")}</Label>
                      <Input id="sync-email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} />
                    </div>
                    <div>
                      <Label htmlFor="sync-password">{tr("Mot de passe", "Password")}</Label>
                      <Input id="sync-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
                    </div>
                  </>
                )}
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-cyan-600" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
                {tr("Se souvenir sur cet ordinateur (chiffré)", "Remember on this computer (encrypted)")}
              </label>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="accent"
              onClick={sync}
              disabled={busy || (askAccess && !typed)}
              tip={tr("Télécharger les réponses du formulaire et mettre le projet à jour", "Download the form responses and update the project")}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
              {tr("Synchroniser maintenant", "Sync now")}
            </Button>
            {stored && (
              <>
                <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400" data-testid="sync-stored">
                  <KeyRound className="size-3.5" />
                  {tr("Accès gardé sur cet ordinateur, chiffré", "Access kept on this computer, encrypted")}
                </span>
                <Button variant="ghost" size="sm" onClick={() => setShowAccess((value) => !value)} tip={tr("Saisir un nouveau jeton", "Enter a new token")}>
                  {tr("Changer", "Change")}
                </Button>
                <Button variant="ghost" size="sm" onClick={forget} tip={tr("Effacer le jeton chiffré de cet ordinateur", "Erase the encrypted token from this computer")}>
                  {tr("Oublier le jeton", "Forget the token")}
                </Button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-cyan-600"
                checked={link.auto}
                disabled={!stored}
                onChange={(event) => setLink({ auto: event.target.checked })}
              />
              {tr("Synchroniser automatiquement toutes les", "Sync automatically every")}
            </label>
            <select
              aria-label={tr("Intervalle de synchronisation", "Sync interval")}
              className={selectClass}
              value={link.intervalMin}
              disabled={!stored}
              onChange={(event) => setLink({ intervalMin: Number(event.target.value) })}
            >
              {INTERVALS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes} min
                </option>
              ))}
            </select>
            <span className="text-xs text-muted-foreground">
              {stored
                ? tr("Tant que le projet est ouvert dans ce navigateur.", "While the project is open in this browser.")
                : tr("Gardez l'accès sur cet ordinateur pour l'activer.", "Keep the access on this computer to turn it on.")}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
