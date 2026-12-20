import { APP_NAME } from "@/lib/brand";
import { formatNumber, tr } from "@/lib/i18n";
import { categoryLabel, type BudgetCategory } from "@/lib/budget/budget";
import { formatDate } from "@/lib/budget/finance";
import {
  advanceMethodLabel,
  missionExpenseStatusLabel,
  missionTotals,
  type AdvanceMethod,
  type MissionExpenseStatus,
  type MissionLike,
} from "@/lib/budget/missions";
import { createOutbox, type KeyValue } from "@/lib/collect/outbox";
import type { ReportModel, ReportSection } from "@/lib/engine/report-export";

/**
 * Rapports de mission des superviseurs (ADR 0024) : rédigés sur le téléphone pour le
 * supérieur, approuvés ou renvoyés pour compléments, exportés en Word ou PDF avec la
 * situation financière de la mission.
 */

export type MissionReportKind = "interim" | "final";
export type MissionReportStatus = "submitted" | "approved" | "changes_requested";

export const MISSION_REPORT_KINDS: MissionReportKind[] = ["interim", "final"];

/** Les rubriques du rapport, dans l'ordre du document. */
export const MISSION_REPORT_FIELDS = ["activities", "results", "difficulties", "recommendations"] as const;
export type MissionReportField = (typeof MISSION_REPORT_FIELDS)[number];

export interface MissionReportText {
  kind: MissionReportKind;
  periodStart: string;
  periodEnd: string;
  activities: string;
  results: string;
  difficulties: string;
  recommendations: string;
}

export interface MissionReport extends MissionReportText {
  id: string;
  status: MissionReportStatus;
  revision: number;
  note: string;
  submittedAt: string;
}

export function missionReportKindLabel(kind: MissionReportKind | string): string {
  return kind === "final" ? tr("Rapport final", "Final report") : tr("Rapport intermédiaire", "Interim report");
}

export function missionReportStatusLabel(status: MissionReportStatus | string): string {
  switch (status) {
    case "approved":
      return tr("Approuvé", "Approved");
    case "changes_requested":
      return tr("Compléments demandés", "Changes requested");
    default:
      return tr("À examiner", "To review");
  }
}

export function missionReportStatusTone(status: MissionReportStatus | string): "emerald" | "amber" | "rose" {
  return status === "approved" ? "emerald" : status === "changes_requested" ? "rose" : "amber";
}

export function missionReportFieldLabel(field: MissionReportField): string {
  switch (field) {
    case "activities":
      return tr("Activités réalisées", "Activities carried out");
    case "results":
      return tr("Résultats et avancement", "Results and progress");
    case "difficulties":
      return tr("Difficultés rencontrées et solutions", "Difficulties and solutions");
    default:
      return tr("Recommandations et prochaines étapes", "Recommendations and next steps");
  }
}

export function missionReportFieldHint(field: MissionReportField): string {
  switch (field) {
    case "activities":
      return tr("Lieux visités, équipes suivies, formations, contrôles faits…", "Places visited, teams followed, training, checks done…");
    case "results":
      return tr("Fiches collectées, objectifs atteints, qualité des données…", "Records collected, targets met, data quality…");
    case "difficulties":
      return tr("Accès, sécurité, refus, matériel, et ce qui a été fait.", "Access, safety, refusals, equipment, and what was done.");
    default:
      return tr("Besoins, décisions attendues, suite de la mission.", "Needs, decisions expected, next steps.");
  }
}

// ---------------------------------------------------------------------------
// Téléphone : brouillon et file d'attente hors réseau
// ---------------------------------------------------------------------------

/** Rapport prêt à partir ; `reportId` : renvoi d'un rapport à compléter. */
export interface PendingMissionReport extends MissionReportText {
  clientId: string;
  missionId: string;
  reportId: string | null;
}

export const missionReportOutbox = createOutbox<PendingMissionReport>("dataclira-mission-reports");

const local = () => (typeof globalThis.localStorage === "undefined" ? undefined : globalThis.localStorage);
const draftKey = (agentId: string, missionId: string) => `dataclira-mission-report-draft:${agentId}:${missionId}`;

/** Brouillon gardé sur le téléphone pendant la rédaction (coupure, appli fermée). */
export function loadReportDraft(
  agentId: string,
  missionId: string,
  storage: KeyValue | undefined = local(),
): (MissionReportText & { reportId: string | null }) | null {
  try {
    const value = JSON.parse(storage?.getItem(draftKey(agentId, missionId)) ?? "null");
    return value && typeof value === "object" && typeof value.activities === "string" ? value : null;
  } catch {
    return null;
  }
}

export function saveReportDraft(
  agentId: string,
  missionId: string,
  draft: (MissionReportText & { reportId: string | null }) | null,
  storage: KeyValue | undefined = local(),
) {
  if (!storage) return;
  if (draft) storage.setItem(draftKey(agentId, missionId), JSON.stringify(draft));
  else storage.removeItem(draftKey(agentId, missionId));
}

// ---------------------------------------------------------------------------
// Export (Word, PDF) pour le supérieur
// ---------------------------------------------------------------------------

export interface MissionReportContext {
  orgName: string;
  projectName: string;
  currency: string;
  supervisor: string;
  surveyTitle: string | null;
  mission: MissionLike & { title: string; place: string };
  advances: Array<{ amount: number; givenOn: string; method: AdvanceMethod; reference: string }>;
  expenses: Array<{ spentOn: string; category: BudgetCategory; label: string; amount: number; status: MissionExpenseStatus; receiptPath?: string | null }>;
  report: MissionReport;
  /** Nom de la personne qui a examiné le rapport, si connu. */
  reviewer?: string | null;
}

const num = (value: number) => formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Un paragraphe par ligne non vide (le téléphone écrit en texte simple). */
function paragraphs(text: string): string[] {
  const list = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  return list.length ? list : [tr("Rien à signaler.", "Nothing to report.")];
}

export function missionReportModel(ctx: MissionReportContext): ReportModel {
  const { mission, report } = ctx;
  const totals = missionTotals(mission, ctx.advances, ctx.expenses);
  const amount = tr(`Montant (${ctx.currency})`, `Amount (${ctx.currency})`);
  const sections: ReportSection[] = [
    {
      id: "mission",
      title: tr("La mission", "The mission"),
      paragraphs: [],
      table: {
        headers: [tr("Rubrique", "Item"), tr("Détail", "Detail")],
        rows: [
          [tr("Mission", "Mission"), mission.title],
          [tr("Superviseur", "Supervisor"), ctx.supervisor],
          [tr("Lieu", "Place"), mission.place || "—"],
          [tr("Dates de la mission", "Mission dates"), `${formatDate(mission.startsOn)} → ${formatDate(mission.endsOn)}`],
          [tr("Période couverte par le rapport", "Period covered"), `${formatDate(report.periodStart)} → ${formatDate(report.periodEnd)}`],
          [tr("Enquête", "Survey"), ctx.surveyTitle ?? "—"],
        ],
      },
    },
    ...MISSION_REPORT_FIELDS.map((field, index) => ({
      id: field,
      title: `${index + 1}. ${missionReportFieldLabel(field)}`,
      paragraphs: paragraphs(report[field]),
    })),
    {
      id: "finance",
      title: `${MISSION_REPORT_FIELDS.length + 1}. ${tr("Situation financière de la mission", "Mission financial position")}`,
      paragraphs: [
        totals.balance > 0
          ? tr(
              `Le superviseur détient ${num(totals.balance)} ${ctx.currency} non justifiés ou à rendre.`,
              `The supervisor holds ${num(totals.balance)} ${ctx.currency} not yet justified or to return.`,
            )
          : totals.balance < 0
            ? tr(
                `L'organisation doit ${num(-totals.balance)} ${ctx.currency} au superviseur.`,
                `The organisation owes the supervisor ${num(-totals.balance)} ${ctx.currency}.`,
              )
            : tr("Avances et dépenses acceptées s'équilibrent.", "Advances and accepted expenses balance out."),
      ],
      table: {
        headers: [tr("Poste", "Item"), amount],
        rows: [
          [tr("Enveloppe", "Envelope"), num(totals.budget)],
          [tr("Avances reçues", "Advances received"), num(totals.advanced)],
          [tr("Dépenses acceptées", "Accepted expenses"), num(totals.accepted)],
          [tr("Dépenses en attente d'examen", "Expenses awaiting review"), num(totals.pending)],
          [tr("Dépenses refusées", "Refused expenses"), num(totals.rejected)],
          [tr("Reliquat rendu", "Amount returned"), num(totals.returned)],
          [tr("Solde (avances − acceptées − rendu)", "Balance (advances − accepted − returned)"), num(totals.balance)],
        ],
      },
    },
  ];
  if (ctx.expenses.length) {
    sections.push({
      id: "expenses",
      title: tr("Détail des dépenses déclarées", "Declared expenses"),
      paragraphs: [],
      table: {
        headers: [tr("Date", "Date"), tr("Catégorie", "Category"), tr("Objet", "Purpose"), amount, tr("Statut", "Status"), tr("Photo du reçu", "Receipt photo")],
        rows: ctx.expenses.map((item) => [
          formatDate(item.spentOn),
          categoryLabel(item.category),
          item.label,
          num(item.amount),
          missionExpenseStatusLabel(item.status),
          item.receiptPath ? tr("Jointe", "Attached") : tr("Non", "No"),
        ]),
      },
    });
  }
  if (ctx.advances.length) {
    sections.push({
      id: "advances",
      title: tr("Avances reçues", "Advances received"),
      paragraphs: [],
      table: {
        headers: [tr("Date", "Date"), tr("Moyen", "Method"), tr("Référence", "Reference"), amount],
        rows: ctx.advances.map((item) => [formatDate(item.givenOn), advanceMethodLabel(item.method), item.reference || "—", num(item.amount)]),
      },
    });
  }
  sections.push({
    id: "review",
    title: tr("Avis du supérieur", "Supervisor's review"),
    paragraphs: [
      `${missionReportStatusLabel(report.status)}${ctx.reviewer ? ` — ${ctx.reviewer}` : ""}${report.note ? ` : ${report.note}` : ""}`,
      tr("Établi par (nom, date, signature) : ……………………………………………", "Prepared by (name, date, signature): ……………………………………………"),
      tr(
        "Vu et approuvé par (nom, fonction, date, signature) : ……………………………………………",
        "Seen and approved by (name, position, date, signature): ……………………………………………",
      ),
    ],
  });
  return {
    title: `${missionReportKindLabel(report.kind)} — ${mission.title}`,
    subtitle: `${ctx.projectName} · ${ctx.orgName} · ${formatDate(report.periodStart)} → ${formatDate(report.periodEnd)}`,
    authors: tr(
      `Rédigé par ${ctx.supervisor} (superviseur) · envoyé le ${formatDate(report.submittedAt.slice(0, 10))} · version ${report.revision}`,
      `Written by ${ctx.supervisor} (supervisor) · sent on ${formatDate(report.submittedAt.slice(0, 10))} · version ${report.revision}`,
    ),
    sections,
    footer: tr(`Généré avec ${APP_NAME} — rapport de mission de terrain.`, `Made with ${APP_NAME} — field mission report.`),
  };
}
