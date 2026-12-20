/**
 * Missions de terrain des superviseurs (ADR 0023) : calculs purs, en centimes.
 *
 * - avancé : argent remis au superviseur ;
 * - accepté : dépenses examinées et acceptées (devenues dépenses du projet) ;
 * - à valider : dépenses déclarées, pas encore examinées ;
 * - en main : ce que le superviseur doit encore avoir (avancé − accepté − à valider − rendu) ;
 * - solde à régler : avancé − accepté − rendu. Positif : le superviseur doit le rendre ;
 *   négatif : l'organisation doit le rembourser.
 */
import type { BudgetCategory } from "@/lib/budget/budget";
import { createOutbox } from "@/lib/collect/outbox";
import { tr } from "@/lib/i18n";

export type MissionStatus = "open" | "closed";
export type MissionExpenseStatus = "submitted" | "accepted" | "rejected";
export type AdvanceMethod = "cash" | "mobile_money" | "bank" | "other";

export const ADVANCE_METHODS: AdvanceMethod[] = ["cash", "mobile_money", "bank", "other"];
/** Catégories proposées sur le téléphone (les salaires restent au siège). */
export const MISSION_CATEGORIES: BudgetCategory[] = [
  "transport",
  "per_diem",
  "lodging",
  "communication",
  "supplies",
  "incentives",
  "equipment",
  "fees",
  "other",
];

export interface MissionExpenseLike {
  amount: number;
  status: MissionExpenseStatus;
}

export interface MissionLike {
  budget: number;
  status: MissionStatus;
  returned: number;
  startsOn: string;
  endsOn: string;
}

const cents = (value: number) => Math.round((Number(value) || 0) * 100);
const units = (value: number) => value / 100;

export interface MissionTotals {
  budget: number;
  advanced: number;
  accepted: number;
  pending: number;
  rejected: number;
  returned: number;
  /** Encore utilisable dans l'enveloppe (budget − accepté − à valider). */
  remaining: number;
  /** Argent que le superviseur devrait avoir en main. */
  inHand: number;
  /** Avancé − accepté − rendu : > 0 à rendre, < 0 à rembourser. */
  balance: number;
  /** Part de l'enveloppe justifiée (accepté / budget), 0 à 1+. */
  used: number;
  overBudget: boolean;
  /** Avances plus élevées que l'enveloppe. */
  overAdvanced: boolean;
}

export function missionTotals(mission: MissionLike, advances: Array<{ amount: number }>, expenses: MissionExpenseLike[]): MissionTotals {
  const total = (list: Array<{ amount: number }>) => list.reduce((sum, item) => sum + cents(item.amount), 0);
  const budget = cents(mission.budget);
  const advanced = total(advances);
  const accepted = total(expenses.filter((item) => item.status === "accepted"));
  const pending = total(expenses.filter((item) => item.status === "submitted"));
  const rejected = total(expenses.filter((item) => item.status === "rejected"));
  const returned = cents(mission.returned);
  return {
    budget: units(budget),
    advanced: units(advanced),
    accepted: units(accepted),
    pending: units(pending),
    rejected: units(rejected),
    returned: units(returned),
    remaining: units(budget - accepted - pending),
    inHand: units(advanced - accepted - pending - returned),
    balance: units(advanced - accepted - returned),
    used: budget > 0 ? accepted / budget : 0,
    overBudget: accepted + pending > budget,
    overAdvanced: advanced > budget,
  };
}

/** Mission finie (date passée) mais pas clôturée : à solder. */
export function missionOverdue(mission: MissionLike, today: string): boolean {
  return mission.status === "open" && mission.endsOn < today;
}

export interface PortfolioMission extends MissionLike {
  advances: Array<{ amount: number }>;
  expenses: MissionExpenseLike[];
}

/** Totaux de toutes les missions d'un projet (une seule devise : celle du budget). */
export function missionsSummary(missions: PortfolioMission[], today: string) {
  const all = missions.map((mission) => ({ mission, totals: missionTotals(mission, mission.advances, mission.expenses) }));
  const open = all.filter((item) => item.mission.status === "open");
  const sum = (pick: (totals: MissionTotals) => number, list = all) => units(list.reduce((total, item) => total + cents(pick(item.totals)), 0));
  return {
    count: missions.length,
    open: open.length,
    budget: sum((totals) => totals.budget),
    advanced: sum((totals) => totals.advanced),
    accepted: sum((totals) => totals.accepted),
    pending: sum((totals) => totals.pending),
    pendingCount: missions.reduce((count, mission) => count + mission.expenses.filter((item) => item.status === "submitted").length, 0),
    /** Argent encore chez les superviseurs, missions ouvertes seulement. */
    outstanding: sum((totals) => Math.max(0, totals.balance), open),
    overdue: open.filter((item) => missionOverdue(item.mission, today)).length,
  };
}

export function advanceMethodLabel(method: AdvanceMethod | string): string {
  switch (method) {
    case "mobile_money":
      return tr("Mobile money", "Mobile money");
    case "bank":
      return tr("Virement", "Bank transfer");
    case "other":
      return tr("Autre", "Other");
    default:
      return tr("Espèces", "Cash");
  }
}

export function missionExpenseStatusLabel(status: MissionExpenseStatus | string): string {
  switch (status) {
    case "accepted":
      return tr("Acceptée", "Accepted");
    case "rejected":
      return tr("Refusée", "Refused");
    default:
      return tr("À valider", "To review");
  }
}

export function missionExpenseStatusTone(status: MissionExpenseStatus | string): "emerald" | "rose" | "amber" {
  return status === "accepted" ? "emerald" : status === "rejected" ? "rose" : "amber";
}

/** Dépense déclarée sur le téléphone, en attente de réseau. */
export interface PendingMissionExpense {
  clientId: string;
  missionId: string;
  spentOn: string;
  category: BudgetCategory;
  label: string;
  amount: number;
  payee: string;
}

export const missionOutbox = createOutbox<PendingMissionExpense>("dataclira-mission-expenses");
