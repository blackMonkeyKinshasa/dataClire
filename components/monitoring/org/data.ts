import { createClient } from "@/lib/supabase/client";
import type { Agent } from "@/lib/monitoring/dashboard";

/** Réponse de org_dashboard() (supabase/migrations/20261220090000_dashboards.sql). */
export type OrgRole = "owner" | "admin" | "researcher" | "analyst" | "viewer";

export type OrgDay = {
  day: string;
  submissions: number;
  review: number;
  agents: number;
  queries_opened: number;
  queries_resolved: number;
  active_members: number | null;
  errors: number | null;
};

export type SurveyProgress = {
  id: string;
  title: string;
  project: string;
  status: "open" | "closed";
  public: boolean;
  public_max: number | null;
  submissions: number;
  submissions_period: number;
  review: number;
  agents: number;
  median_minutes: number | null;
  first_at: string | null;
  last_at: string | null;
  open_queries: number;
};

export type Member = {
  user_id: string;
  name: string | null;
  email: string;
  role: OrgRole;
  joined_at: string;
  last_active: string | null;
  active_days_30d: number;
  last_sign_in_at: string | null;
  actions_30d: number;
  is_me: boolean;
};

export type Invitation = { id: string; email: string; role: OrgRole; created_at: string; expires_at: string };
export type Counter = { used: number; limit: number | null };

export type OrgDashboard = {
  role: OrgRole;
  days: number;
  organization: { name: string; kind: "personal" | "team"; plan: string; created_at: string };
  projects: number;
  series: OrgDay[];
  quality: {
    submissions: number;
    review: number;
    timed: number;
    median_minutes: number | null;
    open_queries: number;
    answered_queries: number;
    resolution_hours: number | null;
    not_imported: number;
    by_source: Record<string, number>;
  };
  surveys: SurveyProgress[];
  agents?: Agent[];
  /** Agents actifs (non révoqués) et ceux qui ont envoyé sur la période (ADR 0031) ; `agents` n'en liste que 500. */
  agents_total?: { agents: number; active: number };
  team?: {
    members: number;
    max_members: number | null;
    by_role: Record<string, number>;
    active_7d: number;
    active_30d: number;
    list: Member[];
    invitations: Invitation[];
  };
  usage?: {
    month_fraction: number;
    storage_bytes: Counter;
    rows: Counter;
    projects: Counter;
    submissions_month: Counter;
    compute_seconds_month: Counter;
    ai_tokens_month: Counter;
  };
  jobs?: Record<string, number>;
};

export type OrgAlert = { severity: string; code: string; message: string; entity_id: string | null };
export type OrgError = { at: string; level: string; source: string; code: string; message: string };

export type SurveyToImport = { id: string; title: string; project: string; not_imported: number };

export type OrgBundle = { dashboard: OrgDashboard; alerts: OrgAlert[]; errors: OrgError[]; toImport: SurveyToImport[] };

const isAdmin = (role: string) => role === "owner" || role === "admin";

export async function fetchOrgBundle(org: string, days: number, role: string): Promise<OrgBundle | null> {
  const supabase = createClient();
  const [dashboard, alerts, errors, toImport] = await Promise.all([
    supabase.rpc("org_dashboard", { p_org: org, p_days: days }),
    isAdmin(role) ? supabase.rpc("org_alerts", { p_org: org }) : Promise.resolve({ data: [], error: null }),
    isAdmin(role) ? supabase.rpc("org_recent_errors", { p_org: org, p_days: Math.min(days, 90) }) : Promise.resolve({ data: [], error: null }),
    supabase.rpc("org_surveys_to_import", { p_org: org }),
  ]);
  if (dashboard.error || !dashboard.data) return null;
  return {
    dashboard: dashboard.data as OrgDashboard,
    alerts: (alerts.data ?? []) as OrgAlert[],
    errors: (errors.data ?? []) as OrgError[],
    toImport: (toImport.data ?? []) as SurveyToImport[],
  };
}

/** Message lisible pour une erreur Postgres levée par les fonctions d'équipe. */
export function teamError(error: { message?: string; code?: string } | null): string | null {
  if (!error) return null;
  return error.message?.replace(/^.*?:\s*/, "") || error.code || "Erreur";
}

export type InviteResult = { delivery: "notified" | "emailed" | "saved"; reason?: string } | { error: string; message?: string };

/**
 * Invitation par e-mail (route serveur) : notification si la personne a un compte, sinon
 * lien d'inscription envoyé par e-mail.
 */
export async function inviteMember(org: string, email: string, role: OrgRole): Promise<InviteResult> {
  try {
    const response = await fetch("/api/organisations/invitations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId: org, email, role }),
    });
    return (await response.json()) as InviteResult;
  } catch {
    return { error: "network" };
  }
}

export async function changeRole(org: string, user: string, role: OrgRole) {
  return createClient().rpc("change_member_role", { p_org: org, p_user: user, p_role: role });
}

/** Même rôle pour plusieurs membres, tout ou rien ; renvoie le nombre de rôles changés. */
export async function changeRoles(org: string, users: string[], role: OrgRole) {
  return createClient().rpc("change_member_roles", { p_org: org, p_users: users, p_role: role });
}

export async function removeMember(org: string, user: string) {
  return createClient().rpc("remove_member", { p_org: org, p_user: user });
}

export async function revokeInvitation(invitation: string) {
  return createClient().rpc("revoke_invitation", { p_invitation: invitation });
}
