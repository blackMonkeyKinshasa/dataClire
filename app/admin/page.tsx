"use client";

import { FormEvent, useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/brand/logo";
import { BackButton } from "@/components/layout/back-bar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { DataTable, StatTile, StatusPill, fmt, type Status } from "@/components/monitoring/ui";
import { VerificationReview } from "@/components/organisations/verification-review";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";

/* eslint-disable @typescript-eslint/no-explicit-any -- réponses JSON des fonctions de plateforme */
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
          <h1 className="text-xl font-semibold">{tr("Connexion requise", "Sign-in required")}</h1>
          <p className="mt-2 text-muted-foreground">{tr("Réservé à l’équipe DataClira.", "DataClira team only.")}</p>
          <Link href="/login" className="mt-4 inline-block text-cyan-700 underline dark:text-cyan-400">{tr("Se connecter", "Sign in")}</Link>
        </Card>
      ) : null}
      {gate === "enroll" ? (
        <Card className="mx-auto max-w-md space-y-4 p-6">
          <h1 className="text-xl font-semibold">{tr("Activer la double authentification", "Turn on two-factor authentication")}</h1>
          {enroll ? (
            <>
              <p className="text-sm text-muted-foreground">{tr("Scannez ce code avec une application d’authentification (Aegis, Google Authenticator, 1Password…), puis saisissez le code à 6 chiffres.", "Scan this code with an authenticator app (Aegis, Google Authenticator, 1Password…), then enter the 6-digit code.")}</p>
              {/* eslint-disable-next-line @next/next/no-img-element -- QR en data: URI SVG fourni par Supabase */}
              <img src={enroll.qr} alt={tr("QR code de la double authentification", "Two-factor QR code")} className="mx-auto size-48 rounded-lg bg-white p-2" />
              <p className="text-xs text-muted-foreground">
                {tr("Ou saisissez la clé :", "Or type the key:")} <code className="break-all font-mono" data-testid="totp-secret">{enroll.secret}</code>
              </p>
              <CodeForm onSubmit={verify} />
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">{tr("La console plateforme exige un second facteur (application TOTP).", "The platform console requires a second factor (TOTP app).")}</p>
              <Button onClick={() => void startEnroll()}>{tr("Commencer", "Start")}</Button>
            </>
          )}
        </Card>
      ) : null}
      {gate === "verify" ? (
        <Card className="mx-auto max-w-md space-y-4 p-6">
          <h1 className="text-xl font-semibold">{tr("Code de l’application d’authentification", "Authenticator app code")}</h1>
          <CodeForm onSubmit={verify} />
        </Card>
      ) : null}
      {gate === "ready" ? <Console onForbidden={forbid} /> : null}
      {gate === "forbidden" ? (
        <Card className="mx-auto max-w-md p-6 text-sm">
          <h1 className="text-xl font-semibold">{tr("Accès refusé", "Access denied")}</h1>
          <p className="mt-2 text-muted-foreground">{tr("Ce compte ne fait pas partie de l’équipe DataClira.", "This account is not part of the DataClira team.")}</p>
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
        <Input id={`${id}-code`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} className="h-12 text-center font-mono text-2xl tracking-[0.4em]" />
      </div>
      <Button type="submit" variant="accent" className="w-full" disabled={pending}>{pending ? tr("Vérification…", "Checking…") : tr("Valider", "Confirm")}</Button>
    </form>
  );
}

type Incident = { id: string; title: string; severity: string; status: string; public_message: string | null; started_at: string };

function Console({ onForbidden }: { onForbidden: () => void }) {
  const [data, setData] = useState<ConsoleData | null>(null);
  const [loading, setLoading] = useState(false);

  async function load() {
    const next = await fetchConsole();
    setLoading(false);
    if (!next) return onForbidden();
    setData(next);
  }

  useEffect(() => {
    fetchConsole().then((next) => (next ? setData(next) : onForbidden()));
  }, [onForbidden]);

  if (!data) return <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>;
  const o = data.overview;
  const health = Object.entries((o.health ?? {}) as Record<string, { status: Status; at: string; latency_ms: number | null }>);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">{tr("Santé et usage de la plateforme", "Platform health and usage")}</h1>
        <Button variant="outline" disabled={loading} onClick={() => { setLoading(true); void load(); }}>
          <RefreshCw className="size-4" aria-hidden />
          {tr("Actualiser", "Refresh")}
        </Button>
      </div>

      <section aria-labelledby="health-title" className="space-y-2">
        <h2 id="health-title" className="text-base font-semibold">{tr("Composants", "Components")}</h2>
        {health.length ? (
          <ul className="flex flex-wrap gap-3">
            {health.map(([component, value]) => (
              <li key={component} className="rounded-xl border border-border px-3 py-2 text-sm">
                <span className="font-semibold">{component}</span>{" "}
                <StatusPill status={value.status} />
                <span className="block text-xs text-muted-foreground">
                  {value.latency_ms != null ? `${value.latency_ms} ms · ` : ""}{fmt.date(value.at)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{tr("Aucune sonde reçue. Planifiez /api/health (toutes les 5 min).", "No probe yet. Schedule /api/health (every 5 min).")}</p>
        )}
      </section>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label={tr("Utilisateurs", "Users")} value={fmt.n(o.users.total)} hint={tr(`${fmt.n(o.users.active_7d)} actifs · ${fmt.n(o.users.new_7d)} nouveaux (7 j)`, `${fmt.n(o.users.active_7d)} active · ${fmt.n(o.users.new_7d)} new (7 d)`)} />
        <StatTile label={tr("Organisations", "Organisations")} value={fmt.n(Number(o.organizations.team) + Number(o.organizations.personal))} hint={tr(`${fmt.n(o.organizations.team)} équipes`, `${fmt.n(o.organizations.team)} teams`)} />
        <StatTile label={tr("Projets cloud", "Cloud projects")} value={fmt.n(o.projects)} hint={tr(`${fmt.n(o.datasets)} jeux de données`, `${fmt.n(o.datasets)} datasets`)} />
        <StatTile label={tr("Stockage", "Storage")} value={fmt.bytes(o.storage_bytes)} />
        <StatTile label={tr("Fiches (24 h)", "Submissions (24 h)")} value={fmt.n(o.collect.submissions_24h)} hint={tr(`${fmt.n(o.collect.surveys_open)} enquêtes ouvertes`, `${fmt.n(o.collect.surveys_open)} open surveys`)} />
        <StatTile label={tr("Échecs de code d’accès (24 h)", "Access-code failures (24 h)")} value={fmt.n(o.collect.access_failures_24h)} status={Number(o.collect.access_failures_24h) > 50 ? "warning" : undefined} />
        <StatTile label={tr("Tâches", "Jobs")} value={`${fmt.n(o.jobs.running)} / ${fmt.n(o.jobs.queued)}`} hint={tr(`en cours / en file · ${fmt.n(o.jobs.stalled)} bloquée(s)`, `running / queued · ${fmt.n(o.jobs.stalled)} stalled`)} status={Number(o.jobs.stalled) ? "warning" : undefined} />
        <StatTile label={tr("Erreurs (24 h)", "Errors (24 h)")} value={fmt.n(Number(o.errors.error_24h) + Number(o.errors.critical_24h))} status={Number(o.errors.critical_24h) ? "critical" : Number(o.errors.error_24h) ? "warning" : "ok"} hint={tr(`${fmt.n(o.open_incidents)} incident(s) ouvert(s)`, `${fmt.n(o.open_incidents)} open incident(s)`)} />
      </div>

      <Incidents incidents={data.incidents} onChange={load} />

      <VerificationReview />

      <DataTable
        caption={tr("Organisations", "Organisations")}
        rows={data.orgs}
        rowKey={(row) => row.org_id}
        columns={[
          { key: "name", label: tr("Nom", "Name"), render: (r) => <><span className="font-semibold">{r.name}</span><span className="block text-xs text-muted-foreground">{r.kind === "team" ? tr("Équipe", "Team") : tr("Personnel", "Personal")} · {r.plan}</span></> },
          { key: "members", label: tr("Membres", "Members"), numeric: true, render: (r) => fmt.n(r.members) },
          { key: "projects", label: tr("Projets", "Projects"), numeric: true, render: (r) => fmt.n(r.projects) },
          { key: "sub", label: tr("Fiches (30 j)", "Submissions (30 d)"), numeric: true, render: (r) => fmt.n(r.submissions_30d) },
          { key: "storage", label: tr("Stockage", "Storage"), numeric: true, render: (r) => fmt.bytes(r.storage_bytes) },
          { key: "errors", label: tr("Erreurs (7 j)", "Errors (7 d)"), numeric: true, render: (r) => fmt.n(r.errors_7d) },
          { key: "last", label: tr("Dernière activité", "Last activity"), render: (r) => fmt.date(r.last_activity_at) },
        ]}
      />

      <DataTable
        caption={tr("Erreurs groupées (24 h)", "Grouped errors (24 h)")}
        rows={data.errors}
        rowKey={(row) => `${row.source}-${row.code}`}
        empty={tr("Aucune erreur sur 24 h.", "No errors in 24 h.")}
        columns={[
          { key: "level", label: tr("Niveau", "Level"), render: (r) => <StatusPill status={r.level === "warn" ? "warning" : "critical"} label={r.level} /> },
          { key: "code", label: "Code", render: (r) => <><code className="text-xs">{r.code}</code><span className="block text-xs text-muted-foreground">{r.source}</span></> },
          { key: "n", label: tr("Nombre", "Count"), numeric: true, render: (r) => fmt.n(r.events) },
          { key: "orgs", label: tr("Organisations", "Organisations"), numeric: true, render: (r) => fmt.n(r.organizations) },
          { key: "last", label: tr("Dernière", "Last"), render: (r) => fmt.date(r.last_at) },
          { key: "msg", label: tr("Exemple", "Sample"), render: (r) => r.sample_message },
        ]}
      />

      <DataTable
        caption={tr("Tâches de calcul (24 h)", "Compute jobs (24 h)")}
        rows={data.jobs}
        rowKey={(row) => `${row.kind}-${row.status}`}
        empty={tr("Aucune tâche sur 24 h.", "No jobs in 24 h.")}
        columns={[
          { key: "kind", label: tr("Type", "Kind"), render: (r) => r.kind },
          { key: "status", label: tr("Statut", "Status"), render: (r) => r.status },
          { key: "n", label: tr("Nombre", "Count"), numeric: true, render: (r) => fmt.n(r.jobs) },
          { key: "avg", label: tr("Durée moyenne (s)", "Mean duration (s)"), numeric: true, render: (r) => fmt.n(r.avg_seconds) },
          { key: "p95", label: "p95 (s)", numeric: true, render: (r) => fmt.n(r.p95_seconds) },
        ]}
      />
    </div>
  );
}

type ConsoleData = { overview: any; orgs: any[]; errors: any[]; jobs: any[]; incidents: Incident[] };

async function fetchConsole(): Promise<ConsoleData | null> {
  const supabase = createClient();
  const [overview, orgs, errors, jobs, incidents] = await Promise.all([
    supabase.rpc("platform_overview"),
    supabase.rpc("platform_org_stats", { p_limit: 100 }),
    supabase.rpc("platform_error_summary", { p_hours: 24 }),
    supabase.rpc("platform_job_stats", { p_hours: 24 }),
    supabase.rpc("active_incidents"),
  ]);
  if (overview.error) return null;
  return { overview: overview.data, orgs: orgs.data ?? [], errors: errors.data ?? [], jobs: jobs.data ?? [], incidents: (incidents.data ?? []) as Incident[] };
}

function Incidents({ incidents, onChange }: { incidents: Incident[]; onChange: () => Promise<unknown> }) {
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
    const ok = await rpc({ p_id: null, p_title: title.trim(), p_severity: severity, p_status: "investigating", p_components: [], p_public_message: message.trim() || null, p_internal_notes: null });
    if (ok) {
      setTitle("");
      setMessage("");
      toast.success(tr("Incident publié : le bandeau s’affiche pour tous.", "Incident published: the banner shows for everyone."));
    }
  }

  return (
    <Card className="space-y-4 p-4">
      <h2 className="text-base font-semibold">{tr("Incidents en cours", "Ongoing incidents")}</h2>
      {incidents.length ? (
        <ul className="space-y-2">
          {incidents.map((incident) => (
            <li key={incident.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
              <span>
                <StatusPill status={incident.severity === "minor" ? "warning" : "critical"} label={incident.severity} />{" "}
                <span className="font-semibold">{incident.title}</span> · {incident.status} · {fmt.date(incident.started_at)}
              </span>
              <Button size="sm" variant="outline" onClick={() => void rpc({ p_id: incident.id, p_title: incident.title, p_severity: incident.severity, p_status: "resolved", p_components: [], p_public_message: incident.public_message, p_internal_notes: null })}>
                {tr("Marquer résolu", "Mark resolved")}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm"><StatusPill status="ok" label={tr("Aucun incident", "No incidents")} /></p>
      )}
      <form onSubmit={create} className="grid gap-3 md:grid-cols-[2fr_1fr_auto] md:items-end">
        <div>
          <Label htmlFor={`${id}-title`}>{tr("Nouvel incident", "New incident")}</Label>
          <Input id={`${id}-title`} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder={tr("Ex. : envois de fiches ralentis", "E.g. slow submission uploads")} />
        </div>
        <div>
          <Label htmlFor={`${id}-sev`}>{tr("Gravité", "Severity")}</Label>
          <select id={`${id}-sev`} value={severity} onChange={(e) => setSeverity(e.target.value)} className="mt-1 h-11 w-full rounded-lg border border-border bg-background px-3 text-sm">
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
    </Card>
  );
}
