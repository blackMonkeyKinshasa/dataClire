import { APP_NAME } from "@/lib/brand";
import { formatNumber, tr } from "@/lib/i18n";
import { categoryLabel, type Expense } from "@/lib/budget/budget";
import {
  formatDate,
  formatPercent,
  fundingKindLabel,
  monthLabel,
  type AlertLevel,
  type FinanceAnalysis,
  type FundingSource,
  type PortfolioProject,
  type Tranche,
  portfolio,
} from "@/lib/budget/finance";
import type { ReportModel, ReportSection, ReportTable } from "@/lib/engine/report-export";

/**
 * Rapports de gestion financière (ADR 0021), au format commun des rapports
 * (lib/engine/report-export) : PDF par impression, Word et Excel. Les montants des
 * tableaux sont des nombres sans symbole (la devise est dans l'en-tête de colonne),
 * pour rester calculables dans Excel.
 */

export type FinanceReportKind = "management" | "budget" | "cashflow" | "donor" | "journal";

export const FINANCE_REPORTS: FinanceReportKind[] = ["management", "budget", "cashflow", "donor", "journal"];

export function reportKindLabel(kind: FinanceReportKind | "portfolio"): string {
  switch (kind) {
    case "management":
      return tr("Rapport de gestion financière (complet)", "Financial management report (full)");
    case "budget":
      return tr("Suivi budgétaire : prévu et réalisé", "Budget monitoring: planned vs actual");
    case "cashflow":
      return tr("Plan de trésorerie", "Cash flow plan");
    case "donor":
      return tr("Rapport financier au bailleur", "Donor financial report");
    case "journal":
      return tr("Journal des dépenses", "Expense ledger");
    default:
      return tr("Portefeuille des projets", "Project portfolio");
  }
}

export function reportKindHint(kind: FinanceReportKind | "portfolio"): string {
  switch (kind) {
    case "management":
      return tr(
        "Pour la direction : synthèse, alertes et actions, exécution, financement, trésorerie, contrôle interne.",
        "For management: summary, alerts and actions, execution, funding, cash, internal control.",
      );
    case "budget":
      return tr("Écarts par catégorie et par poste, sur la période et en cumul.", "Variances by category and item, for the period and cumulative.");
    case "cashflow":
      return tr("Entrées, sorties et solde mois par mois, réel puis projeté.", "Inflows, outflows and balance month by month, actual then projected.");
    case "donor":
      return tr(
        "Pour une source de financement : fonds reçus, utilisation, solde et pièces.",
        "For one funding source: funds received, use, balance and supporting documents.",
      );
    case "journal":
      return tr(
        "Toutes les dépenses de la période, avec statut, approbation et justificatifs.",
        "Every expense in the period, with status, approval and receipts.",
      );
    default:
      return tr(
        "Tous les projets de l'organisation : budget, exécution, trésorerie, alertes.",
        "All the organisation's projects: budget, execution, cash, alerts.",
      );
  }
}

export type FinanceReportContext = {
  kind: FinanceReportKind;
  orgName: string;
  projectName: string;
  author: string;
  analysis: FinanceAnalysis;
  sources: FundingSource[];
  tranches: Tranche[];
  expenses: Expense[];
  surveys: Record<string, string>;
  agents: Record<string, string>;
  receipts: Record<string, number>;
  /** Rapport au bailleur : la source choisie. */
  sourceId?: string | null;
  /** Date de génération (AAAA-MM-JJ). */
  generatedOn: string;
};

const num = (value: number) => formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (value: number | null) => formatPercent(value, 1);

export function levelLabel(level: AlertLevel): string {
  return level === "critical" ? tr("Critique", "Critical") : level === "warning" ? tr("À surveiller", "Watch") : tr("Information", "Information");
}

function periodText(a: FinanceAnalysis) {
  return a.from
    ? tr(`du ${formatDate(a.from)} au ${formatDate(a.asOf)}`, `from ${formatDate(a.from)} to ${formatDate(a.asOf)}`)
    : tr(`arrêté au ${formatDate(a.asOf)}`, `as of ${formatDate(a.asOf)}`);
}

function moneyText(value: number, currency: string) {
  return `${num(value)} ${currency}`;
}

// ---------------------------------------------------------------------------
// Sections réutilisées
// ---------------------------------------------------------------------------

function summarySection(ctx: FinanceReportContext): ReportSection {
  const a = ctx.analysis;
  const c = a.currency;
  const critical = a.alerts.filter((alert) => alert.level === "critical").length;
  const warning = a.alerts.filter((alert) => alert.level === "warning").length;
  const paragraphs = [
    a.planned > 0
      ? tr(
          `Au ${formatDate(a.asOf)}, le projet a engagé ${moneyText(a.engaged, c)}, soit ${pct(a.engagement)} d'un budget de ${moneyText(a.planned, c)} ; ${moneyText(a.paid, c)} sont payés (taux d'exécution ${pct(a.execution)}) et ${moneyText(a.committed, c)} restent engagés à payer. Il reste ${moneyText(a.available, c)} disponibles.`,
          `As of ${formatDate(a.asOf)}, the project has committed ${moneyText(a.engaged, c)}, ${pct(a.engagement)} of a ${moneyText(a.planned, c)} budget; ${moneyText(a.paid, c)} is paid (execution rate ${pct(a.execution)}) and ${moneyText(a.committed, c)} is committed but unpaid. ${moneyText(a.available, c)} remains available.`,
        )
      : tr(
          "Aucune prévision n'est encore saisie : le taux d'exécution ne peut pas être calculé.",
          "No planned item yet: the execution rate cannot be computed.",
        ),
  ];
  if (a.elapsed != null) {
    paragraphs.push(
      tr(
        `${pct(a.elapsed)} de la durée du projet est écoulée. Dépense moyenne récente : ${moneyText(a.burnRate, c)} par mois.${a.forecast != null ? ` Au rythme actuel, le coût final est estimé à ${moneyText(a.forecast, c)} (écart ${a.variance! >= 0 ? "favorable" : "défavorable"} de ${moneyText(Math.abs(a.variance!), c)}).` : ""}`,
        `${pct(a.elapsed)} of the project duration has elapsed. Recent average spend: ${moneyText(a.burnRate, c)} a month.${a.forecast != null ? ` At the current pace the final cost is estimated at ${moneyText(a.forecast, c)} (${a.variance! >= 0 ? "favourable" : "adverse"} variance of ${moneyText(Math.abs(a.variance!), c)}).` : ""}`,
      ),
    );
  }
  if (a.agreed > 0) {
    paragraphs.push(
      tr(
        `Financement accordé : ${moneyText(a.agreed, c)}, dont ${moneyText(a.receivedTotal, c)} reçus. Trésorerie du projet (reçu − payé) : ${moneyText(a.cash, c)}, soit ${moneyText(a.cashAfterCommitments, c)} après paiement des engagements.`,
        `Funding agreed: ${moneyText(a.agreed, c)}, of which ${moneyText(a.receivedTotal, c)} received. Project cash (received − paid): ${moneyText(a.cash, c)}, ${moneyText(a.cashAfterCommitments, c)} after paying commitments.`,
      ),
    );
  }
  paragraphs.push(
    critical + warning
      ? tr(
          `${critical} alerte(s) critique(s) et ${warning} point(s) de vigilance demandent une décision (détail ci-dessous).`,
          `${critical} critical alert(s) and ${warning} watch point(s) need a decision (details below).`,
        )
      : tr("Aucune alerte critique ni point de vigilance.", "No critical alert or watch point."),
  );
  return { id: "summary", title: tr("Synthèse", "Summary"), paragraphs };
}

function indicatorsSection(ctx: FinanceReportContext): ReportSection {
  const a = ctx.analysis;
  const c = a.currency;
  const rows: string[][] = [
    [tr("Budget prévu", "Planned budget"), num(a.planned)],
    [tr("Prévu à date (plan de décaissement)", "Planned to date (disbursement plan)"), num(a.plannedToDate)],
    [tr("Payé (cumul)", "Paid (cumulative)"), num(a.paid)],
    ...(a.from ? [[tr("Payé sur la période", "Paid in the period"), num(a.periodPaid)]] : []),
    [tr("Engagé non payé", "Committed, unpaid"), num(a.committed)],
    [tr("Disponible (prévu − engagé − payé)", "Available (planned − committed − paid)"), num(a.available)],
    [tr("Taux d'exécution (payé / prévu)", "Execution rate (paid / planned)"), pct(a.execution)],
    [tr("Taux d'engagement", "Commitment rate"), pct(a.engagement)],
    [tr("Temps écoulé", "Time elapsed"), pct(a.elapsed)],
    [tr("Dépense moyenne mensuelle (90 jours)", "Average monthly spend (90 days)"), num(a.burnRate)],
    [tr("Coût final estimé (tendance)", "Estimated final cost (trend)"), a.forecast == null ? "—" : num(a.forecast)],
    [tr("Financement accordé", "Funding agreed"), num(a.agreed)],
    [tr("Fonds reçus", "Funds received"), num(a.receivedTotal)],
    [tr("Reste à recevoir", "Still to receive"), num(a.toReceive)],
    [tr("Besoin non couvert", "Unfunded need"), num(a.fundingGap)],
    [tr("Trésorerie (reçu − payé)", "Cash (received − paid)"), num(a.cash)],
    [tr("Trésorerie après engagements", "Cash after commitments"), num(a.cashAfterCommitments)],
    [tr("Autonomie de trésorerie (mois)", "Cash runway (months)"), a.runwayMonths == null ? "—" : formatNumber(a.runwayMonths, { maximumFractionDigits: 1 })],
  ];
  return {
    id: "indicators",
    title: tr("Indicateurs clés", "Key indicators"),
    paragraphs: [],
    table: { headers: [tr("Indicateur", "Indicator"), tr(`Valeur (${c})`, `Value (${c})`)], rows },
  };
}

function alertsSection(ctx: FinanceReportContext): ReportSection {
  const alerts = ctx.analysis.alerts;
  return {
    id: "alerts",
    title: tr("Alertes et actions recommandées", "Alerts and recommended actions"),
    paragraphs: alerts.length ? [] : [tr("Aucune alerte à la date d'arrêté.", "No alert at the reporting date.")],
    table: alerts.length
      ? {
          headers: [tr("Niveau", "Level"), tr("Constat", "Finding"), tr("Détail", "Detail"), tr("Action recommandée", "Recommended action")],
          rows: alerts.map((alert) => [levelLabel(alert.level), alert.title, alert.detail, alert.action]),
        }
      : undefined,
  };
}

function categorySection(ctx: FinanceReportContext): ReportSection {
  const a = ctx.analysis;
  const c = a.currency;
  const headers = [
    tr("Catégorie", "Category"),
    tr(`Prévu (${c})`, `Planned (${c})`),
    ...(a.from ? [tr(`Payé période (${c})`, `Paid period (${c})`)] : []),
    tr(`Payé cumul (${c})`, `Paid cumulative (${c})`),
    tr(`Engagé (${c})`, `Committed (${c})`),
    tr(`Disponible (${c})`, `Available (${c})`),
    tr("Taux", "Rate"),
  ];
  const rows = a.byCategory.map((row) => [
    row.label,
    num(row.planned),
    ...(a.from ? [num(row.periodPaid)] : []),
    num(row.paid),
    num(row.committed),
    num(row.available),
    pct(row.rate),
  ]);
  rows.push([tr("Total", "Total"), num(a.planned), ...(a.from ? [num(a.periodPaid)] : []), num(a.paid), num(a.committed), num(a.available), pct(a.engagement)]);
  return {
    id: "categories",
    title: tr("Exécution par catégorie", "Execution by category"),
    paragraphs: [
      tr(
        "Taux = (payé + engagé) / prévu. Au-delà de 100 %, la catégorie est en dépassement.",
        "Rate = (paid + committed) / planned. Above 100% the category is over budget.",
      ),
    ],
    table: { headers, rows },
    chart: a.byCategory.length
      ? {
          direction: "bar",
          title: tr("Prévu et engagé par catégorie", "Planned and committed by category"),
          categories: a.byCategory.map((row) => row.label),
          series: [
            { name: tr("Prévu", "Planned"), values: a.byCategory.map((row) => row.planned) },
            { name: tr("Payé + engagé", "Paid + committed"), values: a.byCategory.map((row) => row.paid + row.committed) },
          ],
        }
      : undefined,
  };
}

function linesSection(ctx: FinanceReportContext): ReportSection {
  const a = ctx.analysis;
  const c = a.currency;
  const rows = a.byLine.map((row) => [
    row.label,
    categoryLabel(row.category),
    row.source ?? "—",
    num(row.planned),
    num(row.engaged),
    num(row.available),
    pct(row.rate),
  ]);
  return {
    id: "lines",
    title: tr("Exécution par poste budgétaire", "Execution by budget item"),
    paragraphs: [
      a.unlinked > 0
        ? tr(
            `${moneyText(a.unlinked, c)} de dépenses ne sont rattachées à aucun poste (comptées dans leur catégorie).`,
            `${moneyText(a.unlinked, c)} of spend is not linked to an item (counted in its category).`,
          )
        : tr("Chaque dépense est rattachée à son poste.", "Every expense is linked to its item."),
    ],
    table: rows.length
      ? {
          headers: [
            tr("Poste", "Item"),
            tr("Catégorie", "Category"),
            tr("Source", "Source"),
            tr(`Prévu (${c})`, `Planned (${c})`),
            tr(`Engagé + payé (${c})`, `Committed + paid (${c})`),
            tr(`Disponible (${c})`, `Available (${c})`),
            tr("Taux", "Rate"),
          ],
          rows,
        }
      : undefined,
  };
}

function fundingSection(ctx: FinanceReportContext): ReportSection {
  const a = ctx.analysis;
  const c = a.currency;
  return {
    id: "funding",
    title: tr("Financement", "Funding"),
    paragraphs: a.bySource.length
      ? [tr("Solde = fonds reçus − payé − engagé, imputés à la source.", "Balance = funds received − paid − committed, charged to the source.")]
      : [tr("Aucune source de financement saisie.", "No funding source recorded.")],
    table: a.bySource.length
      ? {
          headers: [
            tr("Source", "Source"),
            tr("Type", "Type"),
            tr("Référence", "Reference"),
            tr(`Accordé (${c})`, `Agreed (${c})`),
            tr(`Reçu (${c})`, `Received (${c})`),
            tr(`À recevoir (${c})`, `To receive (${c})`),
            tr(`Dont en retard (${c})`, `Of which late (${c})`),
            tr(`Payé (${c})`, `Paid (${c})`),
            tr(`Engagé (${c})`, `Committed (${c})`),
            tr(`Solde (${c})`, `Balance (${c})`),
          ],
          rows: a.bySource.map((row) => [
            row.name,
            fundingKindLabel(row.kind),
            row.reference ?? "—",
            num(row.agreed),
            num(row.received),
            num(row.toReceive),
            num(row.late),
            num(row.paid),
            num(row.committed),
            num(row.balance),
          ]),
        }
      : undefined,
  };
}

function tranchesTable(ctx: FinanceReportContext, onlySource?: string | null): ReportTable {
  const c = ctx.analysis.currency;
  const names = new Map(ctx.sources.map((source) => [source.id, source.name]));
  const list = ctx.tranches.filter((tranche) => !onlySource || tranche.funding_id === onlySource).sort((x, y) => x.expected_on.localeCompare(y.expected_on));
  return {
    headers: [
      tr("Source", "Source"),
      tr("Versement", "Payment"),
      tr("Attendu le", "Due"),
      tr(`Montant attendu (${c})`, `Expected (${c})`),
      tr("Reçu le", "Received"),
      tr(`Montant reçu (${c})`, `Received (${c})`),
      tr("État", "Status"),
    ],
    rows: list.map((tranche) => [
      names.get(tranche.funding_id) ?? "—",
      tranche.label || "—",
      tranche.expected_on,
      num(tranche.amount),
      tranche.received_on && tranche.received_on <= ctx.analysis.asOf ? tranche.received_on : "—",
      tranche.received_amount != null && tranche.received_on && tranche.received_on <= ctx.analysis.asOf ? num(tranche.received_amount) : "—",
      tranche.received_on && tranche.received_on <= ctx.analysis.asOf
        ? tr("Reçu", "Received")
        : tranche.expected_on < ctx.analysis.asOf
          ? tr("En retard", "Late")
          : tr("À venir", "Upcoming"),
    ]),
  };
}

function cashflowSection(ctx: FinanceReportContext): ReportSection {
  const a = ctx.analysis;
  const c = a.currency;
  const rows = a.cashflow.map((row) => [
    monthLabel(row.month),
    num(row.receivedIn),
    num(row.expectedIn),
    num(row.paidOut),
    num(row.committedOut),
    num(row.plannedOut),
    row.balance == null ? "—" : num(row.balance),
    row.projected == null ? "—" : num(row.projected),
  ]);
  return {
    id: "cashflow",
    title: tr("Plan de trésorerie mensuel", "Monthly cash flow plan"),
    paragraphs: [
      tr(
        "Solde réel = fonds reçus − paiements, cumulés jusqu'au mois d'arrêté. Solde projeté = solde réel − engagements + versements attendus − reste du plan de décaissement (le retard pris sur le plan est réparti sur les mois restants).",
        "Actual balance = funds received − payments, cumulated to the reporting month. Projected balance = actual balance − commitments + expected payments − remaining disbursement plan (any lag on the plan is spread over the remaining months).",
      ),
      a.firstNegative
        ? tr(`Le solde projeté devient négatif en ${monthLabel(a.firstNegative)}.`, `The projected balance turns negative in ${monthLabel(a.firstNegative)}.`)
        : tr("Le solde projeté reste positif sur toute la période.", "The projected balance stays positive over the whole period."),
      ...(a.unscheduled > 0
        ? [
            tr(
              `${moneyText(a.unscheduled, c)} de prévisions n'ont pas de période : saisissez les dates du projet pour les planifier.`,
              `${moneyText(a.unscheduled, c)} of planned items have no period: enter the project dates to schedule them.`,
            ),
          ]
        : []),
    ],
    table: {
      headers: [
        tr("Mois", "Month"),
        tr(`Reçu (${c})`, `Received (${c})`),
        tr(`Attendu (${c})`, `Expected (${c})`),
        tr(`Payé (${c})`, `Paid (${c})`),
        tr(`Engagé (${c})`, `Committed (${c})`),
        tr(`Plan (${c})`, `Plan (${c})`),
        tr(`Solde réel (${c})`, `Actual balance (${c})`),
        tr(`Solde projeté (${c})`, `Projected balance (${c})`),
      ],
      rows,
    },
    chart: a.cashflow.length
      ? {
          direction: "column",
          title: tr("Entrées et sorties par mois", "Inflows and outflows by month"),
          categories: a.cashflow.map((row) => monthLabel(row.month)),
          series: [
            {
              name: tr("Entrées (reçues ou attendues)", "Inflows (received or expected)"),
              values: a.cashflow.map((row) => (row.month <= a.asOf.slice(0, 7) ? row.receivedIn : row.expectedIn)),
            },
            {
              name: tr("Sorties (payées ou planifiées)", "Outflows (paid or planned)"),
              values: a.cashflow.map((row) => (row.month <= a.asOf.slice(0, 7) ? row.paidOut : row.plannedOut)),
            },
          ],
        }
      : undefined,
  };
}

function expenseRows(ctx: FinanceReportContext, list: Expense[]) {
  const names = new Map(ctx.sources.map((source) => [source.id, source.name]));
  return list
    .slice()
    .sort((x, y) => x.spent_on.localeCompare(y.spent_on))
    .map((expense) => [
      expense.spent_on,
      expense.label,
      categoryLabel(expense.category),
      expense.survey_id ? (ctx.surveys[expense.survey_id] ?? "") : tr("Commun", "Shared"),
      expense.field_agent_id ? (ctx.agents[expense.field_agent_id] ?? "") : "",
      expense.payee ?? "",
      expense.reference ?? "",
      expense.funding_id ? (names.get(expense.funding_id) ?? "") : "—",
      (expense.status ?? "paid") === "paid" ? tr("Payée", "Paid") : tr("Engagée", "Committed"),
      expense.approved_at ? tr("Approuvée", "Approved") : "—",
      String(ctx.receipts[expense.id] ?? 0),
      num(expense.amount),
    ]);
}

function journalSection(ctx: FinanceReportContext, onlySource?: string | null): ReportSection {
  const a = ctx.analysis;
  const list = ctx.expenses.filter(
    (expense) => expense.spent_on <= a.asOf && (!a.from || expense.spent_on >= a.from) && (!onlySource || expense.funding_id === onlySource),
  );
  const totalAmount = list.reduce((acc, expense) => acc + Math.round(expense.amount * 100), 0) / 100;
  return {
    id: "journal",
    title: tr("Journal des dépenses", "Expense ledger"),
    paragraphs: [
      tr(
        `${list.length} dépense(s) ${periodText(a)}, pour ${moneyText(totalAmount, a.currency)}. Les agents de terrain sont désignés par leur pseudonyme.`,
        `${list.length} expense(s) ${periodText(a)}, totalling ${moneyText(totalAmount, a.currency)}. Field agents are shown by pseudonym.`,
      ),
    ],
    table: list.length
      ? {
          headers: [
            tr("Date", "Date"),
            tr("Libellé", "Label"),
            tr("Catégorie", "Category"),
            tr("Enquête", "Survey"),
            tr("Agent", "Agent"),
            tr("Bénéficiaire", "Payee"),
            tr("N° de pièce", "Reference"),
            tr("Source", "Source"),
            tr("Statut", "Status"),
            tr("Approbation", "Approval"),
            tr("Justificatifs", "Receipts"),
            tr(`Montant (${a.currency})`, `Amount (${a.currency})`),
          ],
          rows: expenseRows(ctx, list),
        }
      : undefined,
  };
}

function controlSection(ctx: FinanceReportContext): ReportSection {
  const a = ctx.analysis;
  const c = a.currency;
  const sum = (list: Expense[]) => list.reduce((acc, expense) => acc + Math.round(expense.amount * 100), 0) / 100;
  return {
    id: "control",
    title: tr("Contrôle interne", "Internal control"),
    paragraphs: [
      tr(
        "Une dépense au-dessus du seuil d'approbation doit être approuvée par un administrateur qui ne l'a pas saisie ; toute modification du montant annule l'approbation. Chaque paiement doit porter son justificatif.",
        "An expense above the approval threshold must be approved by an admin who did not record it; changing the amount cancels the approval. Every payment needs its receipt.",
      ),
    ],
    table: {
      headers: [tr("Point de contrôle", "Control point"), tr("Nombre", "Count"), tr(`Montant (${c})`, `Amount (${c})`)],
      rows: [
        [
          tr("Dépenses à approuver (au-dessus du seuil)", "Expenses awaiting approval (above threshold)"),
          String(a.awaitingApproval.length),
          num(sum(a.awaitingApproval)),
        ],
        [tr("Paiements sans justificatif", "Payments without receipt"), String(a.withoutReceipt.length), num(sum(a.withoutReceipt))],
        [tr("Engagements de plus de 45 jours", "Commitments older than 45 days"), String(a.oldCommitments.length), num(sum(a.oldCommitments))],
        [tr("Dépenses hors période du projet", "Expenses outside the project period"), String(a.outsidePeriod.length), num(sum(a.outsidePeriod))],
        [tr("Dépenses sans source de financement", "Expenses without funding source"), String(a.withoutSource.length), num(sum(a.withoutSource))],
      ],
    },
  };
}

function signatureSection(): ReportSection {
  return {
    id: "signatures",
    title: tr("Visa", "Sign-off"),
    paragraphs: [
      tr("Établi par (nom, fonction, date, signature) : ……………………………………………", "Prepared by (name, position, date, signature): ……………………………………………"),
      tr(
        "Vérifié et approuvé par (nom, fonction, date, signature) : ……………………………………………",
        "Checked and approved by (name, position, date, signature): ……………………………………………",
      ),
    ],
  };
}

// ---------------------------------------------------------------------------
// Rapports
// ---------------------------------------------------------------------------

function donorSections(ctx: FinanceReportContext): ReportSection[] {
  const a = ctx.analysis;
  const c = a.currency;
  const source = ctx.sources.find((item) => item.id === ctx.sourceId);
  const row = a.bySource.find((item) => item.id === ctx.sourceId);
  if (!source || !row)
    return [
      { id: "none", title: tr("Source introuvable", "Source not found"), paragraphs: [tr("Choisissez une source de financement.", "Pick a funding source.")] },
    ];
  const spent = ctx.expenses.filter((expense) => expense.funding_id === source.id && expense.spent_on <= a.asOf);
  const lines = a.byLine.filter((line) => line.sourceId === source.id);
  const byCat = new Map<string, { planned: number; period: number; paid: number; committed: number }>();
  for (const line of lines) {
    const cur = byCat.get(line.category) ?? { planned: 0, period: 0, paid: 0, committed: 0 };
    cur.planned += line.planned;
    byCat.set(line.category, cur);
  }
  for (const expense of spent) {
    const cur = byCat.get(expense.category) ?? { planned: 0, period: 0, paid: 0, committed: 0 };
    if ((expense.status ?? "paid") === "paid") {
      cur.paid += expense.amount;
      if (!a.from || expense.spent_on >= a.from) cur.period += expense.amount;
    } else cur.committed += expense.amount;
    byCat.set(expense.category, cur);
  }
  const catRows = [...byCat.entries()].map(([key, v]) => [
    categoryLabel(key as Expense["category"]),
    num(v.planned),
    num(v.period),
    num(v.paid),
    num(v.committed),
    num(v.planned - v.paid - v.committed),
  ]);
  return [
    {
      id: "agreement",
      title: tr("Convention de financement", "Funding agreement"),
      paragraphs: [
        tr(
          `${source.name} (${fundingKindLabel(source.kind)})${source.reference ? `, référence ${source.reference}` : ""} : ${moneyText(source.amount, c)} accordés${source.indirect_rate ? `, dont frais de gestion plafonnés à ${source.indirect_rate} % des coûts directs (${moneyText(row.indirectAllowed, c)})` : ""}.`,
          `${source.name} (${fundingKindLabel(source.kind)})${source.reference ? `, reference ${source.reference}` : ""}: ${moneyText(source.amount, c)} agreed${source.indirect_rate ? `, with overhead capped at ${source.indirect_rate}% of direct costs (${moneyText(row.indirectAllowed, c)})` : ""}.`,
        ),
        tr(
          `Fonds reçus : ${moneyText(row.received, c)} ; dépenses imputées : ${moneyText(row.paid, c)} payées ${a.from ? `(dont ${moneyText(row.periodPaid, c)} sur la période) ` : ""}et ${moneyText(row.committed, c)} engagées. Solde disponible : ${moneyText(row.balance, c)}.`,
          `Funds received: ${moneyText(row.received, c)}; charged expenses: ${moneyText(row.paid, c)} paid ${a.from ? `(${moneyText(row.periodPaid, c)} in the period) ` : ""}and ${moneyText(row.committed, c)} committed. Available balance: ${moneyText(row.balance, c)}.`,
        ),
      ],
    },
    { id: "receipts", title: tr("Réception des fonds", "Funds received"), paragraphs: [], table: tranchesTable(ctx, source.id) },
    {
      id: "use",
      title: tr("Utilisation des fonds par catégorie", "Use of funds by category"),
      paragraphs: [tr("Prévu = postes du budget financés par cette source.", "Planned = budget items funded by this source.")],
      table: catRows.length
        ? {
            headers: [
              tr("Catégorie", "Category"),
              tr(`Prévu (${c})`, `Planned (${c})`),
              tr(`Payé période (${c})`, `Paid period (${c})`),
              tr(`Payé cumul (${c})`, `Paid cumulative (${c})`),
              tr(`Engagé (${c})`, `Committed (${c})`),
              tr(`Reste (${c})`, `Remaining (${c})`),
            ],
            rows: catRows,
          }
        : undefined,
    },
    journalSection(ctx, source.id),
    signatureSection(),
  ];
}

export function financeReportModel(ctx: FinanceReportContext): ReportModel {
  const a = ctx.analysis;
  const source = ctx.kind === "donor" ? ctx.sources.find((item) => item.id === ctx.sourceId) : null;
  const title = source ? `${reportKindLabel("donor")} — ${source.name}` : reportKindLabel(ctx.kind);
  let sections: ReportSection[];
  switch (ctx.kind) {
    case "budget":
      sections = [summarySection(ctx), categorySection(ctx), linesSection(ctx), alertsSection(ctx)];
      break;
    case "cashflow":
      sections = [
        summarySection(ctx),
        cashflowSection(ctx),
        { id: "tranches", title: tr("Échéancier des versements", "Payment schedule"), paragraphs: [], table: tranchesTable(ctx) },
        fundingSection(ctx),
      ];
      break;
    case "donor":
      sections = donorSections(ctx);
      break;
    case "journal":
      sections = [journalSection(ctx)];
      break;
    default:
      sections = [
        summarySection(ctx),
        alertsSection(ctx),
        indicatorsSection(ctx),
        categorySection(ctx),
        linesSection(ctx),
        fundingSection(ctx),
        cashflowSection(ctx),
        controlSection(ctx),
        signatureSection(),
      ];
  }
  return {
    title,
    subtitle: `${ctx.projectName} · ${ctx.orgName} · ${periodText(a)} · ${tr("montants en", "amounts in")} ${a.currency}`,
    authors: tr(`Établi par ${ctx.author} le ${formatDate(ctx.generatedOn)}`, `Prepared by ${ctx.author} on ${formatDate(ctx.generatedOn)}`),
    sections,
    footer: tr(
      `Généré avec ${APP_NAME} à partir du budget du projet — document de gestion interne.`,
      `Made with ${APP_NAME} from the project budget — internal management document.`,
    ),
  };
}

export function portfolioReportModel(input: { orgName: string; author: string; generatedOn: string; asOf: string; projects: PortfolioProject[] }): ReportModel {
  const { rows, totals } = portfolio(input.projects);
  const sections: ReportSection[] = [
    {
      id: "totals",
      title: tr("Totaux par devise", "Totals by currency"),
      paragraphs: [tr("Les montants de devises différentes ne sont jamais additionnés.", "Amounts in different currencies are never added together.")],
      table: {
        headers: [
          tr("Devise", "Currency"),
          tr("Projets", "Projects"),
          tr("Prévu", "Planned"),
          tr("Engagé + payé", "Committed + paid"),
          tr("Payé", "Paid"),
          tr("Accordé", "Agreed"),
          tr("Reçu", "Received"),
          tr("Trésorerie", "Cash"),
          tr("Alertes critiques", "Critical alerts"),
        ],
        rows: totals.map((row) => [
          row.currency,
          String(row.projects),
          num(row.planned),
          num(row.engaged),
          num(row.paid),
          num(row.agreed),
          num(row.received),
          num(row.cash),
          String(row.critical),
        ]),
      },
    },
    {
      id: "projects",
      title: tr("Projets", "Projects"),
      paragraphs: [tr("Classés par nombre d'alertes critiques.", "Sorted by number of critical alerts.")],
      table: {
        headers: [
          tr("Projet", "Project"),
          tr("Devise", "Currency"),
          tr("Prévu", "Planned"),
          tr("Payé", "Paid"),
          tr("Exécution", "Execution"),
          tr("Temps écoulé", "Time elapsed"),
          tr("Disponible", "Available"),
          tr("Trésorerie", "Cash"),
          tr("Coût final estimé", "Estimated final cost"),
          tr("Alertes critiques", "Critical alerts"),
          tr("Points de vigilance", "Watch points"),
        ],
        rows: rows.map(({ name, analysis: a }) => [
          name,
          a.currency,
          num(a.planned),
          num(a.paid),
          pct(a.execution),
          pct(a.elapsed),
          num(a.available),
          num(a.cash),
          a.forecast == null ? "—" : num(a.forecast),
          String(a.alerts.filter((alert) => alert.level === "critical").length),
          String(a.alerts.filter((alert) => alert.level === "warning").length),
        ]),
      },
    },
    {
      id: "alerts",
      title: tr("Alertes critiques", "Critical alerts"),
      paragraphs: rows.some(({ analysis }) => analysis.alerts.some((alert) => alert.level === "critical"))
        ? []
        : [tr("Aucune alerte critique.", "No critical alert.")],
      table: {
        headers: [tr("Projet", "Project"), tr("Constat", "Finding"), tr("Détail", "Detail"), tr("Action recommandée", "Recommended action")],
        rows: rows.flatMap(({ name, analysis: a }) =>
          a.alerts.filter((alert) => alert.level === "critical").map((alert) => [name, alert.title, alert.detail, alert.action]),
        ),
      },
    },
  ];
  return {
    title: reportKindLabel("portfolio"),
    subtitle: `${input.orgName} · ${tr(`arrêté au ${formatDate(input.asOf)}`, `as of ${formatDate(input.asOf)}`)}`,
    authors: tr(`Établi par ${input.author} le ${formatDate(input.generatedOn)}`, `Prepared by ${input.author} on ${formatDate(input.generatedOn)}`),
    sections,
    footer: tr(`Généré avec ${APP_NAME} — document de gestion interne.`, `Made with ${APP_NAME} — internal management document.`),
  };
}
