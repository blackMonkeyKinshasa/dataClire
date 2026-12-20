import { createClient } from "@/lib/supabase/client";

/** Réponse de platform_dashboard() (supabase/migrations/20261220090000_dashboards.sql). */
export type PlatformDay = {
  day: string;
  submissions: number;
  jobs: number;
  jobs_failed: number;
  job_p95_seconds: number | null;
  warnings: number;
  errors: number;
  signups: number;
  active_users: number;
  new_teams: number;
  access_failures: number;
};

export type PlatformDashboard = {
  role: "superadmin" | "support" | "observer";
  days: number;
  slo_target: number;
  series: PlatformDay[];
  availability: Array<{ component: string; checks: number; availability: number | null; p95_latency_ms: number | null; last_status: "ok" | "degraded" | "down"; last_at: string }>;
  saturation: {
    queued: number;
    running: number;
    stalled: number;
    oldest_queued_seconds: number | null;
    near_quota: Array<{ org_id: string; name: string; plan: string; metric: string; used: number; limit: number; percent: number }>;
  };
  growth: {
    users: number;
    dau: number;
    wau: number;
    mau: number;
    avg_dau_30d: number;
    teams: number;
    by_plan: Record<string, number>;
    signups_period: number;
    activated_period: number;
    cohorts: Array<{ week: string; size: number; retention: Array<number | null> }>;
  };
  verifications_pending: number;
};

/* eslint-disable @typescript-eslint/no-explicit-any -- lignes de platform_org_stats / error_summary */
export type PlatformBundle = {
  dashboard: PlatformDashboard;
  overview: any;
  orgs: any[];
  errors: any[];
  jobs: any[];
  incidents: Incident[];
  staff: Staff[];
};

export type Incident = { id: string; title: string; severity: string; status: string; public_message: string | null; started_at: string };
export type Staff = { user_id: string; email: string; full_name: string | null; role: PlatformDashboard["role"]; granted_at: string; last_active: string | null; is_me: boolean };

export async function fetchPlatformBundle(days: number): Promise<PlatformBundle | null> {
  const supabase = createClient();
  const hours = Math.min(days * 24, 24 * 90);
  const [dashboard, overview, orgs, errors, jobs, incidents, staff] = await Promise.all([
    supabase.rpc("platform_dashboard", { p_days: days }),
    supabase.rpc("platform_overview"),
    supabase.rpc("platform_org_stats", { p_limit: 200 }),
    supabase.rpc("platform_error_summary", { p_hours: hours }),
    supabase.rpc("platform_job_stats", { p_hours: hours }),
    supabase.rpc("active_incidents"),
    supabase.rpc("platform_staff"),
  ]);
  if (dashboard.error || !dashboard.data) return null;
  return {
    dashboard: dashboard.data as PlatformDashboard,
    overview: overview.data ?? {},
    orgs: orgs.data ?? [],
    errors: errors.data ?? [],
    jobs: jobs.data ?? [],
    incidents: (incidents.data ?? []) as Incident[],
    staff: (staff.data ?? []) as Staff[],
  };
}
