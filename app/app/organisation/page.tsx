"use client";

import { useEffect, useId, useState } from "react";
import { Building2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/input";
import { VerificationCard } from "@/components/organisations/verification-card";
import { VerifiedBadge } from "@/components/organisations/verified-badge";
import { DataTable, StatTile, StatusPill, fmt, usageStatus, type Status } from "@/components/monitoring/ui";
import { loadCloudContext, setOrgDefaultStorage, type CloudOrg } from "@/lib/cloud/projects";
import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";
import type { StorageMode } from "@/types";

/* eslint-disable @typescript-eslint/no-explicit-any -- réponses JSON des fonctions de supervision */
type Overview = Record<string, any>;
type Alert = { severity: string; code: string; message: string; entity_id: string | null };
type Member = { user_id: string; full_name: string | null; email: string | null; role: string; last_sign_in_at: string | null; last_action_at: string | null; actions_30d: number };
type Agent = { agent_id: string; display_name: string; role: string; project_name: string; revoked: boolean; submissions_total: number; submissions_7d: number; submissions_review: number; last_seen_at: string | null; last_submission_at: string | null };
type Activity = { day: string; submissions: number; jobs: number; jobs_failed: number; actions: number; active_members: number };
type ErrorRow = { at: string; level: string; source: string; code: string; message: string };

type Data = { overview: Overview; alerts: Alert[]; members: Member[]; agents: Agent[]; activity: Activity[]; errors: ErrorRow[] };

const ROLE_LABEL: Record<string, () => string> = {
  owner: () => tr("Propriétaire", "Owner"),
  admin: () => tr("Administrateur", "Admin"),
  researcher: () => tr("Chercheur", "Researcher"),
  analyst: () => tr("Analyste", "Analyst"),
  viewer: () => tr("Lecteur", "Viewer"),
};

/** Supervision de l'organisation (propriétaires et administrateurs), ADR 0011. */
export default function OrganisationPage() {
  const id = useId();
  const [orgs, setOrgs] = useState<CloudOrg[] | null>(null);
  const [orgId, setOrgId] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    loadCloudContext()
      .then((context) => {
        const admin = (context?.orgs ?? []).filter((org) => org.role === "owner" || org.role === "admin");
        setOrgs(admin);
        setOrgId(admin[0]?.id ?? "");
      })
      .catch(() => setOrgs([]));
  }, []);

  async function load(org: string) {
    const next = await fetchOrg(org);
    setLoading(false);
    if (!next) toast.error(tr("Supervision indisponible pour cet espace.", "Monitoring unavailable for this space."));
    setData(next);
  }

  useEffect(() => {
    if (!orgId) return;
    let active = true;
    fetchOrg(orgId).then((next) => {
      if (active) setData(next);
    });
    return () => {
      active = false;
    };
  }, [orgId]);

  if (orgs === null) return <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>;
  if (orgs.length === 0) {
    return (
      <Card className="mx-auto max-w-xl p-6">
        <h1 className="text-xl font-semibold">{tr("Supervision", "Monitoring")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {tr(
            "Réservé aux propriétaires et administrateurs d’un espace cloud. Connectez-vous avec votre compte pour voir l’activité de votre équipe.",
            "For owners and admins of a cloud space. Sign in with your account to see your team's activity.",
          )}
        </p>
      </Card>
    );
  }

  const org = orgs.find((item) => item.id === orgId);
  const o = data?.overview;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <Building2 className="size-5 text-cyan-700 dark:text-cyan-400" aria-hidden />
            {tr("Supervision de l’espace", "Space monitoring")}
            {org?.verifiedAt ? <VerifiedBadge /> : null}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {tr("Activité, consommation et collecte de terrain. Aucune donnée de recherche n’est affichée ici.", "Activity, usage and field collection. No research data is shown here.")}
          </p>
        </div>
        <div className="flex items-end gap-2">
          {orgs.length > 1 ? (
            <div>
              <Label htmlFor={`${id}-org`}>{tr("Espace", "Space")}</Label>
              <select id={`${id}-org`} value={orgId} onChange={(e) => setOrgId(e.target.value)} className="mt-1 h-11 rounded-lg border border-border bg-background px-3 text-sm">
                {orgs.map((item) => (
                  <option key={item.id} value={item.id}>{item.kind === "personal" ? tr("Espace personnel", "Personal space") : item.verifiedAt ? tr(`${item.name} (vérifiée)`, `${item.name} (verified)`) : item.name}</option>
                ))}
              </select>
            </div>
          ) : null}
          <Button variant="outline" disabled={loading} onClick={() => { setLoading(true); void load(orgId); }} tip={tr("Recharger les chiffres", "Reload the figures")}>
            <RefreshCw className="size-4" aria-hidden />
            {tr("Actualiser", "Refresh")}
          </Button>
        </div>
      </div>

      {org ? <VerificationCard key={org.id} org={org} /> : null}

      {org ? <DefaultStorage org={org} onSaved={(mode) => setOrgs((list) => list?.map((x) => (x.id === org.id ? { ...x, defaultStorage: mode } : x)) ?? null)} /> : null}

      {o ? (
        <>
          <section aria-label={tr("Alertes", "Alerts")} aria-live="polite">
            {data!.alerts.length ? (
              <ul className="space-y-2">
                {data!.alerts.map((alert, index) => (
                  <li key={`${alert.code}-${index}`} className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm">
                    <StatusPill status={(alert.severity === "critical" ? "critical" : alert.severity === "info" ? "info" : "warning") as Status} />
                    <span>{alert.message}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm"><StatusPill status="ok" label={tr("Aucune alerte", "No alerts")} /></p>
            )}
          </section>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label={tr("Membres", "Members")} value={fmt.of(o.team.members, o.team.max_members)} hint={tr(`${fmt.n(o.team.pending_invitations)} invitation(s) en attente`, `${fmt.n(o.team.pending_invitations)} pending invitation(s)`)} status={usageStatus(o.team.members, o.team.max_members)} />
            <StatTile label={tr("Projets", "Projects")} value={fmt.of(o.content.projects, o.content.max_projects)} hint={tr(`${fmt.n(o.content.datasets)} jeu(x) · ${fmt.n(o.content.rows)} lignes`, `${fmt.n(o.content.datasets)} dataset(s) · ${fmt.n(o.content.rows)} rows`)} status={usageStatus(o.content.projects, o.content.max_projects)} />
            <StatTile label={tr("Stockage", "Storage")} value={fmt.of(o.usage.storage_bytes.used, o.usage.storage_bytes.limit, fmt.bytes)} status={usageStatus(o.usage.storage_bytes.used, o.usage.storage_bytes.limit)} />
            <StatTile label={tr("Fiches ce mois", "Submissions this month")} value={fmt.of(o.usage.submissions_month.used, o.usage.submissions_month.limit)} hint={tr(`${fmt.n(o.collect.submissions_24h)} sur 24 h`, `${fmt.n(o.collect.submissions_24h)} in 24 h`)} status={usageStatus(o.usage.submissions_month.used, o.usage.submissions_month.limit)} />
            <StatTile label={tr("Enquêtes ouvertes", "Open surveys")} value={fmt.n(o.collect.surveys_open)} hint={tr(`${fmt.n(o.collect.public_links)} lien(s) public(s)`, `${fmt.n(o.collect.public_links)} public link(s)`)} />
            <StatTile label={tr("Agents actifs (7 j)", "Active agents (7 d)")} value={fmt.of(o.collect.field_agents_active_7d, o.collect.field_agents)} />
            <StatTile label={tr("Fiches à vérifier", "Submissions to review")} value={fmt.n(o.collect.submissions_review)} hint={tr(`${fmt.n(o.collect.not_imported)} non importée(s)`, `${fmt.n(o.collect.not_imported)} not imported`)} />
            <StatTile label={tr("Erreurs (7 j)", "Errors (7 d)")} value={fmt.n(o.errors_7d)} status={Number(o.errors_7d) ? "warning" : "ok"} hint={tr(`Dernière action : ${fmt.date(o.last_activity_at)}`, `Last action: ${fmt.date(o.last_activity_at)}`)} />
          </div>

          <DataTable
            caption={tr("Membres de l’équipe", "Team members")}
            rows={data!.members}
            rowKey={(row) => row.user_id}
            columns={[
              { key: "name", label: tr("Nom", "Name"), render: (r) => <><span className="font-semibold">{r.full_name || "—"}</span><span className="block text-xs text-muted-foreground">{r.email}</span></> },
              { key: "role", label: tr("Rôle", "Role"), render: (r) => ROLE_LABEL[r.role]?.() ?? r.role },
              { key: "signin", label: tr("Dernière connexion", "Last sign-in"), render: (r) => fmt.date(r.last_sign_in_at) },
              { key: "action", label: tr("Dernière action", "Last action"), render: (r) => fmt.date(r.last_action_at) },
              { key: "n", label: tr("Actions (30 j)", "Actions (30 d)"), numeric: true, render: (r) => fmt.n(r.actions_30d) },
            ]}
          />

          <DataTable
            caption={tr("Équipe de terrain", "Field team")}
            rows={data!.agents}
            rowKey={(row) => row.agent_id}
            empty={tr("Aucun agent de terrain pour l’instant.", "No field agents yet.")}
            columns={[
              { key: "name", label: tr("Agent", "Agent"), render: (r) => <><span className="font-semibold">{r.display_name}</span>{r.revoked ? <span className="block text-xs text-muted-foreground">{tr("Accès révoqué", "Access revoked")}</span> : null}</> },
              { key: "project", label: tr("Projet", "Project"), render: (r) => r.project_name },
              { key: "seen", label: tr("Vu le", "Last seen"), render: (r) => fmt.date(r.last_seen_at) },
              { key: "total", label: tr("Fiches", "Submissions"), numeric: true, render: (r) => fmt.n(r.submissions_total) },
              { key: "7d", label: tr("7 jours", "7 days"), numeric: true, render: (r) => fmt.n(r.submissions_7d) },
              { key: "review", label: tr("À vérifier", "To review"), numeric: true, render: (r) => fmt.n(r.submissions_review) },
            ]}
          />

          <DataTable
            caption={tr("Activité des 14 derniers jours", "Activity, last 14 days")}
            rows={data!.activity}
            rowKey={(row) => row.day}
            columns={[
              { key: "day", label: tr("Jour", "Day"), render: (r) => r.day },
              { key: "sub", label: tr("Fiches", "Submissions"), numeric: true, render: (r) => fmt.n(r.submissions) },
              { key: "jobs", label: tr("Tâches", "Jobs"), numeric: true, render: (r) => fmt.n(r.jobs) },
              { key: "failed", label: tr("Échecs", "Failed"), numeric: true, render: (r) => fmt.n(r.jobs_failed) },
              { key: "actions", label: tr("Actions", "Actions"), numeric: true, render: (r) => fmt.n(r.actions) },
              { key: "people", label: tr("Personnes actives", "Active people"), numeric: true, render: (r) => fmt.n(r.active_members) },
            ]}
          />

          <DataTable
            caption={tr("Erreurs récentes (7 jours)", "Recent errors (7 days)")}
            rows={data!.errors}
            rowKey={(row, index) => `${row.at}-${index}`}
            empty={tr("Aucune erreur signalée.", "No errors reported.")}
            columns={[
              { key: "at", label: tr("Quand", "When"), render: (r) => fmt.date(r.at) },
              { key: "level", label: tr("Niveau", "Level"), render: (r) => <StatusPill status={r.level === "warn" ? "warning" : "critical"} label={r.level} /> },
              { key: "code", label: "Code", render: (r) => <code className="text-xs">{r.code}</code> },
              { key: "msg", label: "Message", render: (r) => r.message },
            ]}
          />
        </>
      ) : loading ? (
        <p className="text-sm text-muted-foreground" aria-live="polite">{tr("Chargement…", "Loading…")}</p>
      ) : null}
    </div>
  );
}

async function fetchOrg(org: string): Promise<Data | null> {
  const supabase = createClient();
  const args = { p_org: org };
  const [overview, alerts, members, agents, activity, errors] = await Promise.all([
    supabase.rpc("org_overview", args),
    supabase.rpc("org_alerts", args),
    supabase.rpc("org_member_activity", args),
    supabase.rpc("org_field_monitoring", args),
    supabase.rpc("org_activity", { p_org: org, p_days: 14 }),
    supabase.rpc("org_recent_errors", args),
  ]);
  if (overview.error) return null;
  return {
    overview: overview.data as Overview,
    alerts: (alerts.data ?? []) as Alert[],
    members: (members.data ?? []) as Member[],
    agents: (agents.data ?? []) as Agent[],
    activity: ((activity.data ?? []) as Activity[]).slice().reverse(),
    errors: (errors.data ?? []) as ErrorRow[],
  };
}

function DefaultStorage({ org, onSaved }: { org: CloudOrg; onSaved: (mode: StorageMode) => void }) {
  const id = useId();
  async function choose(mode: StorageMode) {
    try {
      await setOrgDefaultStorage(org.id, mode);
      onSaved(mode);
      toast.success(tr("Mode par défaut enregistré.", "Default mode saved."));
    } catch {
      toast.error(tr("Réservé aux administrateurs de l’espace.", "Space admins only."));
    }
  }
  return (
    <Card className="p-4">
      <fieldset>
        <legend className="text-sm font-semibold">{tr("Nouveaux projets de cet espace : par défaut", "New projects in this space: default")}</legend>
        <div className="mt-2 flex flex-wrap gap-4">
          {(["cloud", "local"] as const).map((mode) => (
            <label key={mode} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="radio" name={`${id}-default`} checked={org.defaultStorage === mode} onChange={() => void choose(mode)} className="accent-cyan-700" />
              {mode === "cloud" ? tr("Dans le cloud (recommandé pour une équipe)", "In the cloud (recommended for a team)") : tr("Sur l’appareil de chacun", "On each person's device")}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{tr("Chaque membre garde le choix au moment de créer un projet.", "Each member can still choose when creating a project.")}</p>
      </fieldset>
    </Card>
  );
}
