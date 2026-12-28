"use client";

import { FormEvent, useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { KeyRound, LayoutDashboard, Lock, LogIn, RefreshCw, ShieldCheck, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/brand/logo";
import { BackButton } from "@/components/layout/back-bar";
import { Button } from "@/components/ui/button";
import { IconTile, SectionHeader } from "@/components/ui/section-header";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { StatusPill, fmt } from "@/components/monitoring/ui";
import { Tabs } from "@/components/ui/tabs";
import { PlatformSite } from "@/components/monitoring/platform/site";
import { PlatformSupport } from "@/components/monitoring/platform/support";
import { platformTickets, ticketStats } from "@/lib/support/tickets";
import { PeriodPicker } from "@/components/monitoring/charts";
import { RoleGuidePanel } from "@/components/monitoring/role-guide";
import { fetchPlatformBundle, type Incident, type PlatformBundle } from "@/components/monitoring/platform/data";
import { PlatformHealth } from "@/components/monitoring/platform/health";
import { PlatformGrowth } from "@/components/monitoring/platform/growth";
import { PlatformOrgs } from "@/components/monitoring/platform/orgs";
import { PlatformStaff } from "@/components/monitoring/platform/staff";
import type { Period } from "@/lib/monitoring/dashboard";
import { roleLabel } from "@/lib/monitoring/roles";
import { VerificationReview } from "@/components/organisations/verification-review";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";

type Gate = "loading" | "signed-out" | "enroll" | "verify" | "ready" | "forbidden";

/**
 * Console de l'équipe DataClira (ADR 0011) : agrégats seulement, jamais de données de recherche.
 * Double authentification (TOTP, niveau aal2) exigée par la base elle-même.
 */
export default function AdminPage() {
  const [gate, setGate] = useState<Gate>(() => (isCloudAuthEnabled() ? "loading" : "signed-out"));
  const [enroll, setEnroll] = useState<{ factorId: string; qr: string; secret: string } | null>(null);
  const [factorId, setFactorId] = useState("");
  const forbid = useCallback(() => setGate("forbidden"), []);

  useEffect(() => {
    if (!isCloudAuthEnabled()) return;
    resolveGate().then(({ gate: next, factorId: factor }) => {
      if (factor) setFactorId(factor);
      setGate(next);
    });
  }, []);

  async function startEnroll() {
    const supabase = createClient();
    // Facteurs non vérifiés laissés par un essai précédent : on repart proprement.
    const { data: factors } = await supabase.auth.mfa.listFactors();
    for (const factor of factors?.all ?? []) {
      if (factor.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
    }
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `DataClira ${new Date().toISOString().slice(0, 10)}` });
    if (error || !data) return toast.error(tr("Activation impossible. Réessayez.", "Could not start enrolment. Try again."));
    setEnroll({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    setFactorId(data.id);
  }

  async function verify(code: string) {
    const supabase = createClient();
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (error) return toast.error(tr("Code refusé. Vérifiez l’heure du téléphone et réessayez.", "Code rejected. Check the phone clock and try again."));
    setEnroll(null);
    setGate("ready");
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1">
          <BackButton fallback="/app" />
          <Link href="/" aria-label={tr("Accueil DataClira", "DataClira home")}>
            <Logo />
          </Link>
        </div>
        <p className="flex items-center gap-2 text-sm font-semibold">
          <ShieldCheck className="size-4 text-emerald-700 dark:text-emerald-400" aria-hidden />
          {tr("Console plateforme", "Platform console")}
        </p>
      </header>
      {gate === "loading" ? <p className="text-sm text-muted-foreground">{tr("Vérification…", "Checking…")}</p> : null}
      {gate === "signed-out" ? (
        <Card className="mx-auto max-w-md p-6 text-sm">
          <SectionHeader icon={LogIn} title={<h1 className="text-xl font-semibold">{tr("Connexion requise", "Sign-in required")}</h1>} />
          <p className="mt-2 text-muted-foreground">{tr("Réservé à l’équipe DataClira.", "DataClira team only.")}</p>
          <Link href="/login" className="mt-4 inline-block text-cyan-700 underline dark:text-cyan-400">
            {tr("Se connecter", "Sign in")}
          </Link>
        </Card>
      ) : null}
      {gate === "enroll" ? (
        <Card className="mx-auto max-w-md space-y-4 p-6">
          <SectionHeader icon={KeyRound} title={<h1 className="text-xl font-semibold">{tr("Activer la double authentification", "Turn on two-factor authentication")}</h1>} />
          {enroll ? (
            <>
              <p className="text-sm text-muted-foreground">
                {tr(
                  "Scannez ce code avec une application d’authentification (Aegis, Google Authenticator, 1Password…), puis saisissez le code à 6 chiffres.",
                  "Scan this code with an authenticator app (Aegis, Google Authenticator, 1Password…), then enter the 6-digit code.",
                )}
              </p>
              {/* eslint-disable-next-line @next/next/no-img-element -- QR en data: URI SVG fourni par Supabase */}
              <img
                src={enroll.qr}
                alt={tr("QR code de la double authentification", "Two-factor QR code")}
                className="mx-auto size-48 rounded-lg bg-white p-2"
              />
              <p className="text-xs text-muted-foreground">
                {tr("Ou saisissez la clé :", "Or type the key:")}{" "}
                <code className="break-all font-mono" data-testid="totp-secret">
                  {enroll.secret}
                </code>
              </p>
              <CodeForm onSubmit={verify} />
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {tr("La console plateforme exige un second facteur (application TOTP).", "The platform console requires a second factor (TOTP app).")}
              </p>
              <Button onClick={() => void startEnroll()}>{tr("Commencer", "Start")}</Button>
            </>
          )}
        </Card>
      ) : null}
      {gate === "verify" ? (
        <Card className="mx-auto max-w-md space-y-4 p-6">
          <SectionHeader icon={KeyRound} title={<h1 className="text-xl font-semibold">{tr("Code de l’application d’authentification", "Authenticator app code")}</h1>} />
          <CodeForm onSubmit={verify} />
        </Card>
      ) : null}
      {gate === "ready" ? <Console onForbidden={forbid} /> : null}
      {gate === "forbidden" ? (
        <Card className="mx-auto max-w-md p-6 text-sm">
          <SectionHeader icon={Lock} title={<h1 className="text-xl font-semibold">{tr("Accès refusé", "Access denied")}</h1>} />
          <p className="mt-2 text-muted-foreground">
            {tr("Ce compte ne fait pas partie de l’équipe DataClira.", "This account is not part of the DataClira team.")}
          </p>
        </Card>
      ) : null}
    </div>
  );
}

/** Où en est la personne : connectée ? second facteur actif ? déjà vérifié ? */
async function resolveGate(): Promise<{ gate: Gate; factorId?: string }> {
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user || auth.user.is_anonymous) return { gate: "signed-out" };
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel === "aal2") return { gate: "ready" };
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const totp = factors?.totp.find((factor) => factor.status === "verified");
  return totp ? { gate: "verify", factorId: totp.id } : { gate: "enroll" };
}

function CodeForm({ onSubmit }: { onSubmit: (code: string) => Promise<unknown> }) {
  const id = useId();
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) return toast.error(tr("Le code comporte 6 chiffres.", "The code has 6 digits."));
    setPending(true);
    await onSubmit(code);
    setPending(false);
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <Label htmlFor={`${id}-code`}>{tr("Code à 6 chiffres", "6-digit code")}</Label>
        <Input
          id={`${id}-code`}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          className="h-12 text-center font-mono text-2xl tracking-[0.4em]"
        />
      </div>
      <Button type="submit" variant="accent" className="w-full" disabled={pending}>
        {pending ? tr("Vérification…", "Checking…") : tr("Valider", "Confirm")}
      </Button>
    </form>
  );
}

type TabKey = "health" | "growth" | "orgs" | "incidents" | "verifications" | "support" | "site" | "staff" | "roles";

function Console({ onForbidden }: { onForbidden: () => void }) {
  const [period, setPeriod] = useState<Period>(30);
  const [tab, setTab] = useState<TabKey>("health");
  const [bundle, setBundle] = useState<PlatformBundle | null>(null);
  const [loading, setLoading] = useState(false);
  const [supportWaiting, setSupportWaiting] = useState(0);

  useEffect(() => {
    // Badge de l'onglet Assistance : tickets qui attendent une réponse de l'équipe.
    platformTickets().then((list) => {
      if (list) setSupportWaiting(ticketStats(list).awaitingStaff);
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const next = await fetchPlatformBundle(period);
    setLoading(false);
    if (!next) return onForbidden();
    setBundle(next);
  }, [period, onForbidden]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (!bundle) return <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>;
  const d = bundle.dashboard;
  const canAct = d.role === "superadmin" || d.role === "support";
  const down = d.availability.filter((component) => component.last_status !== "ok").length;

  const tabs = [
    { key: "health" as const, label: tr("Santé", "Health"), badge: down || undefined },
    { key: "growth" as const, label: tr("Croissance", "Growth") },
    { key: "orgs" as const, label: tr("Organisations", "Organisations"), badge: d.saturation.near_quota.length || undefined },
    { key: "incidents" as const, label: tr("Incidents", "Incidents"), badge: bundle.incidents.length || undefined },
    { key: "verifications" as const, label: tr("Vérifications", "Verifications"), badge: d.verifications_pending || undefined },
    { key: "support" as const, label: tr("Assistance", "Support"), badge: supportWaiting || undefined },
    { key: "site" as const, label: tr("Site public", "Public site") },
    { key: "staff" as const, label: tr("Équipe DataClira", "DataClira team") },
    { key: "roles" as const, label: tr("Rôles et droits", "Roles and rights") },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 items-start gap-4">
          <IconTile icon={LayoutDashboard} className="size-12 max-sm:hidden" />
          <div className="min-w-0">
          <h1 className="text-2xl font-semibold">{tr("Console de la plateforme", "Platform console")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {tr(
              `Votre rôle : ${roleLabel(d.role)} · agrégats seulement, aucune donnée de recherche.`,
              `Your role: ${roleLabel(d.role)} · aggregates only, no research data.`,
            )}
          </p>
          </div>
        </div>
        <div className="flex items-end gap-2">
          <PeriodPicker value={period} onChange={setPeriod} />
          <Button
            variant="outline"
            size="icon"
            disabled={loading}
            onClick={() => void load()}
            aria-label={tr("Actualiser les chiffres", "Refresh the figures")}
          >
            <RefreshCw className={loading ? "animate-spin motion-reduce:animate-none" : undefined} aria-hidden />
          </Button>
        </div>
      </div>

      <Tabs label={tr("Sections de la console", "Console sections")} items={tabs} value={tab} onChange={setTab}>
        {tab === "health" ? (
          <PlatformHealth bundle={bundle} />
        ) : tab === "growth" ? (
          <PlatformGrowth bundle={bundle} />
        ) : tab === "orgs" ? (
          <PlatformOrgs bundle={bundle} />
        ) : tab === "incidents" ? (
          <Incidents incidents={bundle.incidents} onChange={load} canAct={canAct} />
        ) : tab === "verifications" ? (
          <VerificationReview />
        ) : tab === "support" ? (
          <PlatformSupport canAct={canAct} onCount={setSupportWaiting} />
        ) : tab === "site" ? (
          <PlatformSite canEdit={d.role === "superadmin"} />
        ) : tab === "staff" ? (
          <PlatformStaff bundle={bundle} onChanged={load} />
        ) : (
          <RoleGuidePanel groups={["platform"]} current={d.role} />
        )}
      </Tabs>
    </div>
  );
}

function Incidents({ incidents, onChange, canAct }: { incidents: Incident[]; onChange: () => Promise<unknown>; canAct: boolean }) {
  const id = useId();
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [severity, setSeverity] = useState("minor");

  async function rpc(args: Record<string, unknown>) {
    const { error } = await createClient().rpc("platform_upsert_incident", args);
    if (error) {
      toast.error(tr("Action refusée (rôle « support » minimum).", "Action denied (support role or higher)."));
      return false;
    }
    await onChange();
    return true;
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    const ok = await rpc({
      p_id: null,
      p_title: title.trim(),
      p_severity: severity,
      p_status: "investigating",
      p_components: [],
      p_public_message: message.trim() || null,
      p_internal_notes: null,
    });
    if (ok) {
      setTitle("");
      setMessage("");
      toast.success(tr("Incident publié : le bandeau s’affiche pour tous.", "Incident published: the banner shows for everyone."));
    }
  }

  return (
    <Card className="space-y-4 p-4">
      <SectionHeader divider icon={TriangleAlert} title={<h2 className="text-base font-semibold">{tr("Incidents en cours", "Ongoing incidents")}</h2>} />
      {incidents.length ? (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {incidents.map((incident) => (
            <li key={incident.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span>
                <StatusPill status={incident.severity === "minor" ? "warning" : "critical"} label={incident.severity} />{" "}
                <span className="font-semibold">{incident.title}</span> · {incident.status} · {fmt.date(incident.started_at)}
              </span>
              {canAct ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void rpc({
                      p_id: incident.id,
                      p_title: incident.title,
                      p_severity: incident.severity,
                      p_status: "resolved",
                      p_components: [],
                      p_public_message: incident.public_message,
                      p_internal_notes: null,
                    })
                  }
                >
                  {tr("Marquer résolu", "Mark resolved")}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm">
          <StatusPill status="ok" label={tr("Aucun incident", "No incidents")} />
        </p>
      )}
      {!canAct ? (
        <p className="text-sm text-muted-foreground">
          {tr("Publier ou clore un incident demande le rôle « support ».", "Publishing or closing an incident requires the support role.")}
        </p>
      ) : (
        <form onSubmit={create} className="grid gap-3 rounded-lg bg-muted/50 p-4 md:grid-cols-[2fr_1fr_auto] md:items-end">
          <div>
            <Label htmlFor={`${id}-title`}>{tr("Nouvel incident", "New incident")}</Label>
            <Input
              id={`${id}-title`}
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={tr("Ex. : envois de fiches ralentis", "E.g. slow submission uploads")}
            />
          </div>
          <div>
            <Label htmlFor={`${id}-sev`}>{tr("Gravité", "Severity")}</Label>
            <select
              id={`${id}-sev`}
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
              className="mt-1 h-11 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="minor">{tr("Mineure", "Minor")}</option>
              <option value="major">{tr("Majeure", "Major")}</option>
              <option value="critical">{tr("Critique", "Critical")}</option>
            </select>
          </div>
          <Button type="submit">{tr("Publier", "Publish")}</Button>
          <div className="md:col-span-3">
            <Label htmlFor={`${id}-msg`}>{tr("Message affiché aux utilisateurs (facultatif)", "Message shown to users (optional)")}</Label>
            <Input id={`${id}-msg`} value={message} onChange={(e) => setMessage(e.target.value)} />
          </div>
        </form>
      )}
    </Card>
  );
}
