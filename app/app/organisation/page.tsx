"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { LogOut, Plus, RefreshCw, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { Tabs } from "@/components/ui/tabs";
import { PeriodPicker } from "@/components/monitoring/charts";
import { RoleGuidePanel } from "@/components/monitoring/role-guide";
import { fetchOrgBundle, type OrgBundle } from "@/components/monitoring/org/data";
import { forgetResolvedAlerts, useOrgAlerts } from "@/components/monitoring/org/closed-alerts";
import { OrgOverview } from "@/components/monitoring/org/overview";
import { OrgField } from "@/components/monitoring/org/field";
import { OrgTeam } from "@/components/monitoring/org/team";
import { OrgUsage } from "@/components/monitoring/org/usage";
import { OrgBudget } from "@/components/monitoring/org/budget";
import { MyInvitations } from "@/components/organisations/my-invitations";
import { CreateOrgForm } from "@/components/organisations/create-org-form";
import { VerificationCard } from "@/components/organisations/verification-card";
import { VerifiedBadge } from "@/components/organisations/verified-badge";
import { agentFlags, type Period } from "@/lib/monitoring/dashboard";
import { roleLabel, type RoleKey } from "@/lib/monitoring/roles";
import { loadCloudContext, setOrgDefaultStorage, type CloudOrg } from "@/lib/cloud/projects";
import { ORGS_CHANGED } from "@/lib/cloud/orgs-events";
import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";
import type { StorageMode } from "@/types";

const NO_ALERTS: OrgBundle["alerts"] = [];

type TabKey = "overview" | "field" | "budget" | "team" | "usage" | "settings" | "roles";

/**
 * Tableau de bord de l'organisation (ADR 0015), ouvert à tous les membres : chacun voit
 * les sections de son rôle (la base ne renvoie rien d'autre).
 */
export default function OrganisationPage() {
  const id = useId();
  const [orgs, setOrgs] = useState<CloudOrg[] | null>(null);
  const [orgId, setOrgId] = useState("");
  const [period, setPeriod] = useState<Period>(30);
  const [tab, setTab] = useState<TabKey>("overview");
  const [bundle, setBundle] = useState<OrgBundle | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [budgetProject, setBudgetProject] = useState("");
  const [creating, setCreating] = useState(false);
  const [confirmDialog, confirm] = useConfirm();
  const orgAlerts = useOrgAlerts(orgId, bundle?.alerts ?? NO_ALERTS);

  const loadOrgs = useCallback(async (select?: string, wanted?: string | null) => {
    const context = await loadCloudContext().catch(() => null);
    const list = context?.orgs ?? [];
    // Les espaces d'équipe d'abord : c'est là que se passe le travail à plusieurs.
    list.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "team" ? -1 : 1));
    setOrgs(list);
    setOrgId((current) => select ?? (current || list.find((item) => item.id === wanted)?.id || list[0]?.id || ""));
  }, []);

  useEffect(() => {
    // Chargement initial du contexte cloud (asynchrone, hors du rendu).
    // Lien d'un projet : /app/organisation?tab=budget&space=…&project=…
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "budget") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTab("budget");
      setBudgetProject(params.get("project") ?? "");
    }
    void loadOrgs(undefined, params.get("space"));
    // Invitation acceptée depuis le panneau des notifications : la liste change.
    const reload = () => void loadOrgs();
    window.addEventListener(ORGS_CHANGED, reload);
    return () => window.removeEventListener(ORGS_CHANGED, reload);
  }, [loadOrgs]);

  async function leave(target: CloudOrg) {
    const ok = await confirm({
      title: tr(`Quitter ${target.name} ?`, `Leave ${target.name}?`),
      body: tr(
        "Vous ne verrez plus ses projets, ses enquêtes ni ses publications internes. Ce que vous y avez fait reste à l'organisation. Pour revenir, il faudra une nouvelle invitation.",
        "You will no longer see its projects, surveys or internal publications. What you did there stays with the organisation. Coming back needs a new invitation.",
      ),
      confirmLabel: tr("Quitter l'organisation", "Leave the organisation"),
      destructive: true,
    });
    if (!ok) return;
    const supabase = createClient();
    const { data } = await supabase.auth.getUser();
    const { error } = await supabase.rpc("remove_member", { p_org: target.id, p_user: data.user?.id });
    if (error) {
      toast.error(
        /propriétaire/.test(error.message)
          ? tr("Vous êtes le seul propriétaire : nommez d'abord un autre propriétaire.", "You are the only owner: appoint another owner first.")
          : tr("Impossible de quitter l'organisation.", "Could not leave the organisation."),
      );
      return;
    }
    toast.success(tr(`Vous avez quitté ${target.name}.`, `You left ${target.name}.`));
    setOrgId("");
    await loadOrgs();
  }

  const org = orgs?.find((item) => item.id === orgId);

  const load = useCallback(async () => {
    if (!org) return;
    setState("loading");
    const next = await fetchOrgBundle(org.id, period, org.role);
    if (!next) {
      setState("error");
      toast.error(tr("Tableau de bord indisponible pour cet espace.", "Dashboard unavailable for this space."));
      return;
    }
    forgetResolvedAlerts(org.id, next.alerts);
    setBundle(next);
    setState("idle");
  }, [org, period]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (orgs === null) return <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>;
  if (orgs.length === 0) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <MyInvitations onAccepted={(joined) => void loadOrgs(joined)} />
        <Card className="p-6">
          <h1 className="text-xl font-semibold">{tr("Tableau de bord", "Dashboard")}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {tr(
              "Réservé aux membres d'un espace cloud. Connectez-vous avec votre compte pour suivre la collecte, l'équipe et la consommation.",
              "For members of a cloud space. Sign in with your account to follow collection, the team and usage.",
            )}
          </p>
        </Card>
      </div>
    );
  }

  const role = (bundle?.dashboard.role ?? org?.role ?? "viewer") as RoleKey;
  const isAdmin = role === "owner" || role === "admin";
  const canField = isAdmin || role === "researcher";
  const d = bundle?.dashboard;
  const flaggedAgents = d?.agents?.filter((agent) => agentFlags(agent).length > 0).length ?? 0;

  // Bulle de chaque onglet : ce qu'il contient, puis ce que compte le chiffre affiché à côté.
  const alertCount = orgAlerts.open.length;
  const inviteCount = d?.team?.invitations.length ?? 0;
  const withCount = (text: string, count: number, meaning: string) => (count ? `${text} ${meaning}` : text);
  const tabs = [
    {
      key: "overview" as const,
      label: tr("Vue d'ensemble", "Overview"),
      badge: alertCount || undefined,
      tip: withCount(
        tr("L'essentiel de la collecte : fiches reçues, qualité, corrections et avancement de chaque enquête.", "Collection at a glance: submissions received, quality, corrections and progress of each survey."),
        alertCount,
        tr(`Le chiffre ${alertCount} : nombre d'alertes à lire en haut de cet onglet.`, `The number ${alertCount}: alerts to read at the top of this tab.`),
      ),
    },
    ...(canField
      ? [{
          key: "field" as const,
          label: tr("Terrain", "Field"),
          badge: flaggedAgents || undefined,
          tip: withCount(
            tr("Le travail de chaque enquêteur : fiches envoyées, durée des entretiens, qualité, dernier envoi.", "Each enumerator's work: submissions sent, interview length, quality, last upload."),
            flaggedAgents,
            tr(`Le chiffre ${flaggedAgents} : nombre d'enquêteurs à surveiller (entretiens trop courts, silence, beaucoup de fiches à vérifier…).`, `The number ${flaggedAgents}: enumerators to watch (interviews too short, silent, many flagged submissions…).`),
          ),
        }]
      : []),
    ...(canField ? [{ key: "budget" as const, label: tr("Budget", "Budget"), tip: tr("L'argent des projets : montants prévus, dépenses, reste à dépenser et justificatifs.", "Project money: planned amounts, expenses, what is left and receipts.") }] : []),
    ...(isAdmin
      ? [{
          key: "team" as const,
          label: tr("Équipe", "Team"),
          badge: inviteCount || undefined,
          tip: withCount(
            tr("Les membres de l'espace : inviter, changer un rôle, repérer les comptes inactifs.", "The members of the space: invite, change a role, spot inactive accounts."),
            inviteCount,
            tr(`Le chiffre ${inviteCount} : nombre d'invitations sans réponse.`, `The number ${inviteCount}: invitations with no answer yet.`),
          ),
        }]
      : []),
    ...(isAdmin ? [{ key: "usage" as const, label: tr("Consommation", "Usage"), tip: tr("Ce que l'espace utilise par rapport à ses limites : fiches du mois, stockage, calcul.", "What the space uses against its limits: submissions this month, storage, computing.") }] : []),
    ...(isAdmin ? [{ key: "settings" as const, label: tr("Réglages", "Settings"), tip: tr("Logo et vérification de l'organisation, stockage par défaut des nouveaux projets.", "Organisation logo and verification, default storage for new projects.") }] : []),
    { key: "roles" as const, label: tr("Rôles et droits", "Roles and rights"), tip: tr("Ce que chaque rôle peut voir et faire, dont le vôtre.", "What each role can see and do, including yours.") },
  ];
  const activeTab = tabs.some((item) => item.key === tab) ? tab : "overview";

  return (
    <div className="space-y-6">
      <MyInvitations onAccepted={(joined) => void loadOrgs(joined)} />

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
            {tr("Tableau de bord", "Dashboard")}
            {org?.verifiedAt ? <VerifiedBadge /> : null}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {org?.kind === "personal" ? tr("Espace personnel", "Personal space") : org?.name}
            {" · "}
            {tr(`Votre rôle : ${roleLabel(role)}`, `Your role: ${roleLabel(role)}`)}
            {" · "}
            <button type="button" onClick={() => setTab("roles")} className="font-semibold text-cyan-700 underline-offset-4 hover:underline dark:text-cyan-400">
              {tr("ce que vous voyez et pouvez faire", "what you see and can do")}
            </button>
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {orgs.length > 1 ? (
            <div>
              <label htmlFor={`${id}-org`} className="sr-only">{tr("Espace", "Space")}</label>
              <select id={`${id}-org`} value={orgId} onChange={(event) => setOrgId(event.target.value)} className="h-11 max-w-[16rem] rounded-lg border border-border bg-card px-3 text-sm">
                {orgs.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.kind === "personal" ? tr("Espace personnel", "Personal space") : item.name} · {roleLabel(item.role)}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {org?.kind === "team" ? (
            <Button variant="ghost" onClick={() => void leave(org)} tip={tr("Quitter l'organisation", "Leave the organisation")}>
              <LogOut aria-hidden />
              {tr("Quitter", "Leave")}
            </Button>
          ) : null}
          <Button variant="outline" onClick={() => setCreating((open) => !open)} aria-expanded={creating}>
            <Plus aria-hidden />
            {tr("Nouvelle organisation", "New organisation")}
          </Button>
          <PeriodPicker value={period} onChange={setPeriod} />
          <Button variant="outline" size="icon" disabled={state === "loading"} onClick={() => void load()} aria-label={tr("Actualiser les chiffres", "Refresh the figures")} tip={tr("Actualiser les chiffres", "Refresh the figures")}>
            <RefreshCw className={state === "loading" ? "animate-spin motion-reduce:animate-none" : undefined} aria-hidden />
          </Button>
        </div>
      </header>

      {creating ? (
        <CreateOrgForm
          onCancel={() => setCreating(false)}
          onCreated={(created) => {
            setCreating(false);
            setTab("overview");
            void loadOrgs(created);
          }}
        />
      ) : null}

      {!creating && orgs.every((item) => item.kind === "personal") ? (
        <DismissibleHint
          id="organisation-solo"
          testId="solo-hint"
          icon={Users}
          title={tr("Vous travaillez seul : c'est votre espace personnel.", "You work alone: this is your personal space.")}
          action={
            <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
              <Plus aria-hidden />
              {tr("Créer une organisation", "Create an organisation")}
            </Button>
          }
        >
          {tr(
            "Une organisation n'est utile que pour travailler en groupe (membres, rôles, enquêteurs partagés). Créez-en une, ou acceptez une invitation : elle arrive dans vos notifications. Vous pouvez faire partie de plusieurs organisations.",
            "An organisation is only needed to work as a group (members, roles, shared enumerators). Create one, or accept an invitation: it arrives in your notifications. You can belong to several organisations.",
          )}
        </DismissibleHint>
      ) : null}

      {isAdmin && org?.kind === "team" && !org.logoPath && activeTab !== "settings" ? (
        <p className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm" role="status">
          <span>{tr("Ajoutez le logo de l'organisation : il est exigé pour la faire vérifier.", "Add the organisation's logo: it is required to get it verified.")}</span>
          <Button size="sm" variant="ghost" onClick={() => setTab("settings")}>
            {tr("Ajouter le logo", "Add the logo")}
          </Button>
        </p>
      ) : null}

      <Tabs label={tr("Sections du tableau de bord", "Dashboard sections")} items={tabs} value={activeTab} onChange={setTab}>
        {activeTab === "roles" ? (
          <RoleGuidePanel groups={["organisation", "field"]} current={role} />
        ) : activeTab === "budget" && org ? (
          <OrgBudget key={org.id} orgId={org.id} orgName={org.name} isAdmin={isAdmin} initialProject={budgetProject} />
        ) : activeTab === "settings" && org ? (
          <div className="space-y-4">
            <VerificationCard key={org.id} org={org} onLogoChange={(path) => setOrgs((list) => list?.map((x) => (x.id === org.id ? { ...x, logoPath: path } : x)) ?? null)} />
            <DefaultStorage org={org} onSaved={(mode) => setOrgs((list) => list?.map((x) => (x.id === org.id ? { ...x, defaultStorage: mode } : x)) ?? null)} />
          </div>
        ) : !bundle ? (
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {state === "error" ? tr("Impossible de charger les chiffres.", "Could not load the figures.") : tr("Chargement…", "Loading…")}
          </p>
        ) : activeTab === "field" ? (
          <OrgField bundle={bundle} />
        ) : activeTab === "team" && org ? (
          <OrgTeam bundle={bundle} orgId={org.id} onChanged={load} />
        ) : activeTab === "usage" ? (
          <OrgUsage bundle={bundle} />
        ) : (
          <OrgOverview bundle={bundle} alerts={orgAlerts} />
        )}
      </Tabs>
      {confirmDialog}
    </div>
  );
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
        <legend className="text-base font-semibold">{tr("Stockage par défaut des nouveaux projets", "Default storage for new projects")}</legend>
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
