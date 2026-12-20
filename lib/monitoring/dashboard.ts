/**
 * Calculs des tableaux de bord (ADR 0015), sans dépendance au navigateur : périodes,
 * comparaison avec la période précédente, projection de fin de mois, signaux par agent,
 * budget d'erreur. Les séries arrivent de la base avec la période précédente comprise.
 */

export type Period = 7 | 30 | 90;
export const PERIODS: Period[] = [7, 30, 90];

export type DayPoint = { day: string } & Record<string, unknown>;

/** Sépare une série de 2 × n jours en période courante et période précédente. */
export function splitPeriod<T extends DayPoint>(series: T[], days: number): { current: T[]; previous: T[] } {
  const sorted = [...series].sort((a, b) => a.day.localeCompare(b.day));
  return { current: sorted.slice(-days), previous: sorted.slice(-2 * days, -days) };
}

export function total<T extends Record<string, unknown>>(rows: T[], key: keyof T): number {
  return rows.reduce((sum, row) => sum + (Number(row[key]) || 0), 0);
}

export type Delta = { pct: number | null; direction: "up" | "down" | "flat" };

/**
 * Écart relatif entre deux valeurs. Null quand la période précédente est vide (on ne
 * calcule pas « +∞ % ») ; « flat » sous 1 % d'écart.
 */
export function delta(current: number, previous: number): Delta {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return { pct: null, direction: "flat" };
  if (previous === 0) return { pct: null, direction: current > 0 ? "up" : "flat" };
  const pct = ((current - previous) / previous) * 100;
  if (Math.abs(pct) < 1) return { pct: 0, direction: "flat" };
  return { pct: Math.round(pct), direction: pct > 0 ? "up" : "down" };
}

/** Part (0–100, une décimale) ; null si le dénominateur est nul. */
export function share(part: number, whole: number): number | null {
  if (!whole) return null;
  return Math.round((part / whole) * 1000) / 10;
}

export type QuotaState = "ok" | "warning" | "critical" | "none";

/**
 * Consommation face à une limite. Pour un compteur mensuel, `monthFraction` (part du mois
 * écoulée) donne la projection de fin de mois : à 40 % du quota au 10 du mois, on finira
 * au-dessus. Un compteur cumulé (stockage) n'a pas de projection.
 */
export function quota(used: number, limit: number | null | undefined, monthFraction?: number) {
  if (limit == null || limit <= 0) return { ratio: null, projected: null, state: "none" as QuotaState };
  const ratio = used / limit;
  const projected = monthFraction && monthFraction > 0.05 ? used / monthFraction / limit : null;
  const worst = Math.max(ratio, projected ?? 0);
  const state: QuotaState = ratio >= 1 ? "critical" : worst >= 1 || ratio >= 0.8 ? "warning" : "ok";
  return { ratio, projected, state };
}

export type Agent = {
  id: string;
  name: string;
  role: string;
  project: string;
  revoked: boolean;
  last_seen_at: string | null;
  last_submission_at: string | null;
  submissions: number;
  active_days: number;
  per_day: number | null;
  review: number;
  median_minutes: number | null;
  too_short: number;
  open_queries: number;
  answer_hours: number | null;
};

export type AgentFlag = "too_short" | "review" | "silent" | "slow_answers" | "open_queries";

/** Seuils indicatifs : à ajuster après l'enquête pilote (IPA, Banque mondiale). */
export const AGENT_THRESHOLDS = {
  tooShortShare: 0.1,
  reviewShare: 0.2,
  silentDays: 3,
  answerHours: 48,
  openQueries: 5,
};

/** Signaux à examiner pour un agent actif ; jamais une sanction automatique. */
export function agentFlags(agent: Agent, now = Date.now()): AgentFlag[] {
  if (agent.revoked) return [];
  const flags: AgentFlag[] = [];
  if (agent.submissions >= 5 && agent.too_short / agent.submissions > AGENT_THRESHOLDS.tooShortShare) flags.push("too_short");
  if (agent.submissions >= 5 && agent.review / agent.submissions > AGENT_THRESHOLDS.reviewShare) flags.push("review");
  const last = agent.last_submission_at ?? agent.last_seen_at;
  if (last && now - Date.parse(last) > AGENT_THRESHOLDS.silentDays * 86_400_000) flags.push("silent");
  if (agent.answer_hours != null && agent.answer_hours > AGENT_THRESHOLDS.answerHours) flags.push("slow_answers");
  if (agent.open_queries >= AGENT_THRESHOLDS.openQueries) flags.push("open_queries");
  return flags;
}

/**
 * Budget d'erreur : avec un objectif de 99,5 %, 0,5 % des contrôles peuvent échouer.
 * Renvoie la part du budget restante (1 = intact, 0 = épuisé, < 0 = dépassé).
 */
export function errorBudget(availability: number | null, target = 99.5): number | null {
  if (availability == null) return null;
  const allowed = 100 - target;
  if (allowed <= 0) return null;
  return Math.round(((allowed - (100 - availability)) / allowed) * 100) / 100;
}

/** Adhérence : actifs moyens par jour rapportés aux actifs du mois (0–100). */
export function stickiness(avgDaily: number, monthly: number): number | null {
  return share(avgDaily, monthly);
}

/** Jours depuis une date ISO (arrondi vers le bas) ; null sans date. */
export function daysSince(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const ms = now - Date.parse(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 86_400_000)) : null;
}
