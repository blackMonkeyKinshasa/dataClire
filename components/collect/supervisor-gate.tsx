"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { KeyRound, Loader2, LogOut, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { adminApi, apiErrorMessage } from "@/components/collect/admin-api";
import { tr } from "@/lib/i18n";

interface SessionState {
  configured: boolean;
  signedIn: boolean;
  organisation?: { name: string; supervisorName: string };
}

/**
 * Accès à l'espace superviseur : première configuration (organisation + mot de passe),
 * puis connexion. Les enquêtes et les données ne sont visibles qu'une fois connecté.
 */
export function SupervisorGate({ children }: { children: (org: { name: string; supervisorName: string }, signOut: () => void) => ReactNode }) {
  const [session, setSession] = useState<SessionState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setSession(await adminApi<SessionState>("session"));
      setError(null);
    } catch (problem) {
      setError(apiErrorMessage(problem));
    }
  }, []);

  useEffect(() => {
    // Chargement initial de la session (appel réseau, pas un état dérivé).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  async function signOut() {
    await adminApi("session", { body: { action: "logout" } }).catch(() => undefined);
    await refresh();
  }

  if (error) {
    return (
      <Card className="mx-auto max-w-lg space-y-3 p-6">
        <p className="text-sm text-rose-700 dark:text-rose-400">{error}</p>
        <Button variant="outline" onClick={() => void refresh()}>
          {tr("Réessayer", "Try again")}
        </Button>
      </Card>
    );
  }
  if (!session) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> {tr("Chargement…", "Loading…")}
      </p>
    );
  }
  if (!session.configured) return <SetupForm onDone={refresh} />;
  if (!session.signedIn || !session.organisation) return <LoginForm onDone={refresh} />;
  return <>{children(session.organisation, () => void signOut())}</>;
}

function SetupForm({ onDone }: { onDone: () => Promise<void> }) {
  const [setupCode, setSetupCode] = useState("");
  const [name, setName] = useState("");
  const [supervisorName, setSupervisorName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (password !== confirm) {
      toast.error(tr("Les deux mots de passe ne sont pas identiques.", "The two passwords do not match."));
      return;
    }
    setBusy(true);
    try {
      await adminApi("session", { body: { action: "setup", setupCode, name, supervisorName, password } });
      toast.success(tr("Organisation créée.", "Organisation created."));
      await onDone();
    } catch (problem) {
      toast.error(apiErrorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mx-auto max-w-lg p-6">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <ShieldCheck className="size-5 text-cyan-600 dark:text-cyan-400" aria-hidden />
            {tr("Configurer votre organisation", "Set up your organisation")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {tr(
              "Une seule fois. Le mot de passe protège les questionnaires, les codes des enquêteurs et les données reçues. Il n'est jamais enregistré en clair.",
              "Only once. The password protects questionnaires, enumerator codes and received data. It is never stored in plain text.",
            )}
          </p>
        </div>
        <div>
          <Label htmlFor="org-setup-code">{tr("Code d'installation", "Setup code")}</Label>
          <p id="org-setup-code-help" className="mb-1 text-xs text-muted-foreground">
            {tr(
              "Affiché dans le terminal où le serveur DataClira a été lancé (ou valeur de COLLECT_SETUP_CODE). Il empêche une autre personne du réseau de prendre la place du superviseur.",
              "Shown in the terminal where the DataClira server was started (or the COLLECT_SETUP_CODE value). It stops someone else on the network from taking the supervisor's place.",
            )}
          </p>
          <Input
            id="org-setup-code"
            name="setup-code"
            required
            value={setupCode}
            onChange={(e) => setSetupCode(e.target.value)}
            autoComplete="one-time-code"
            autoCorrect="off"
            autoCapitalize="characters"
            spellCheck={false}
            enterKeyHint="next"
            aria-describedby="org-setup-code-help"
            className="font-mono"
          />
        </div>
        <div>
          <Label htmlFor="org-name">{tr("Nom de l'organisation", "Organisation name")}</Label>
          <Input id="org-name" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="organization" />
        </div>
        <div>
          <Label htmlFor="org-supervisor">{tr("Votre nom (superviseur)", "Your name (supervisor)")}</Label>
          <Input id="org-supervisor" value={supervisorName} onChange={(e) => setSupervisorName(e.target.value)} autoComplete="name" />
        </div>
        <div>
          <Label htmlFor="org-password">{tr("Mot de passe superviseur (10 caractères au moins)", "Supervisor password (at least 10 characters)")}</Label>
          <Input id="org-password" type="password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </div>
        <div>
          <Label htmlFor="org-password2">{tr("Confirmer le mot de passe", "Confirm the password")}</Label>
          <Input id="org-password2" type="password" required minLength={10} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        </div>
        <Button type="submit" variant="accent" disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {tr("Créer l'organisation", "Create the organisation")}
        </Button>
      </form>
    </Card>
  );
}

function LoginForm({ onDone }: { onDone: () => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await adminApi("session", { body: { action: "login", password } });
      await onDone();
    } catch (problem) {
      toast.error(apiErrorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mx-auto max-w-md p-6">
      <form onSubmit={submit} className="space-y-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <KeyRound className="size-5 text-cyan-600 dark:text-cyan-400" aria-hidden />
          {tr("Espace superviseur", "Supervisor area")}
        </h2>
        <div>
          <Label htmlFor="sup-password">{tr("Mot de passe superviseur", "Supervisor password")}</Label>
          <Input id="sup-password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus />
        </div>
        <Button type="submit" variant="accent" disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {tr("Se connecter", "Sign in")}
        </Button>
      </form>
    </Card>
  );
}

export function SignOutButton({ onSignOut }: { onSignOut: () => void }) {
  return (
    <Button type="button" variant="ghost" size="sm" onClick={onSignOut} tip={tr("Fermer la session superviseur sur cet ordinateur", "Close the supervisor session on this computer")}>
      <LogOut className="size-4" />
      {tr("Déconnexion", "Sign out")}
    </Button>
  );
}
