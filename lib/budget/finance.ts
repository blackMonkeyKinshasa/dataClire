import { numberLocale, tr } from "@/lib/i18n";
import { BUDGET_CATEGORIES, categoryLabel, type BudgetCategory, type BudgetLine, type Expense } from "@/lib/budget/budget";

/**
 * Gestion financière d'un projet (ADR 0021) : financement, trésorerie, planification,
 * contrôle interne et alertes. Calculs purs, sans réseau ; tous les montants sont
 * additionnés en centimes. Les dates sont des chaînes ISO « AAAA-MM-JJ », les mois
 * des clés « AAAA-MM ».
 */

export type FundingKind = "grant" | "contract" | "own_funds" | "loan" | "in_kind" | "other";
export const FUNDING_KINDS: FundingKind[] = ["grant", "contract", "own_funds", "loan", "in_kind", "other"];

export function fundingKindLabel(kind: FundingKind): string {
  switch (kind) {
    case "grant":
      return tr("Subvention (bailleur)", "Grant (donor)");
    case "contract":
      return tr("Contrat de prestation", "Service contract");
    case "own_funds":
      return tr("Fonds propres", "Own funds");
    case "loan":
      return tr("Prêt ou avance", "Loan or advance");
    case "in_kind":
      return tr("Contribution en nature", "In-kind contribution");
    default:
      return tr("Autre", "Other");
  }
}

export type FundingSource = {
  id: string;
  name: string;
  kind: FundingKind;
  reference: string | null;
  amount: number;
  /** Frais de gestion (coûts indirects) autorisés, en % des coûts directs. */
  indirect_rate: number;
  notes: string;
};

export type Tranche = {
  id: string;
  funding_id: string;
  label: string;
  expected_on: string;
  amount: number;
  received_on: string | null;
  received_amount: number | null;
  reference: string | null;
  notes: string;
};

export type BudgetSettings = {
  currency: string;
  starts_on: string | null;
  ends_on: string | null;
  approval_threshold: number | null;
};

export type FinanceInput = {
  settings: BudgetSettings;
  lines: BudgetLine[];
  expenses: Expense[];
  sources: FundingSource[];
  tranches: Tranche[];
  /** Identifiants des dépenses qui ont au moins une pièce justificative. */
  withReceipt?: Set<string>;
};

export type FinanceOptions = {
  /** Date du jour (AAAA-MM-JJ) : sert de date d'arrêté si `to` est absent. */
  today: string;
  /** Période du rapport (bornes incluses). Le cumul s'arrête à `to`. */
  from?: string | null;
  to?: string | null;
};

// ---------------------------------------------------------------------------
// Dates et montants
// ---------------------------------------------------------------------------

const cents = (value: number) => Math.round(Number(value || 0) * 100);
const units = (value: number) => value / 100;
function total(values: number[]): number {
  return units(values.reduce((acc, value) => acc + cents(value), 0));
}

export const monthOf = (date: string) => date.slice(0, 7);

export function addMonths(month: string, count: number): string {
  const [year, mon] = month.split("-").map(Number);
  const index = year * 12 + (mon - 1) + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** Mois de `from` à `to` inclus (au plus 240, garde-fou contre une saisie aberrante). */
export function monthRange(from: string, to: string): string[] {
  const months: string[] = [];
  for (let month = from; month <= to && months.length < 240; month = addMonths(month, 1)) months.push(month);
  return months;
}

function daysBetween(a: string, b: string): number {
  return (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function monthLabel(month: string): string {
  const [year, mon] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(numberLocale(), { month: "short", year: "numeric", timeZone: "UTC" }).format(Date.UTC(year, mon - 1, 1));
}

export function formatDate(date: string): string {
  return new Intl.DateTimeFormat(numberLocale(), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(Date.parse(`${date}T00:00:00Z`));
}

export function formatPercent(value: number | null, digits = 0): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat(numberLocale(), { style: "percent", maximumFractionDigits: digits }).format(value);
}

// ---------------------------------------------------------------------------
// Plan de décaissement : chaque prévision répartie sur ses mois
// ---------------------------------------------------------------------------

/**
 * Montant d'une prévision réparti à parts égales sur sa période (sinon celle du projet),
 * au centime près : les centimes restants vont aux premiers mois. Sans aucune période
 * connue, la prévision n'est pas planifiée (liste vide).
 */
export function phaseLine(line: BudgetLine, settings: Pick<BudgetSettings, "starts_on" | "ends_on">): Array<{ month: string; amount: number }> {
  const start = line.starts_on ?? settings.starts_on;
  const end = line.ends_on ?? settings.ends_on ?? start;
  if (!start || !end) return [];
  const months = monthRange(monthOf(start), monthOf(end < start ? start : end));
  const amountCents = cents(line.amount);
  const share = Math.floor(amountCents / months.length);
  let rest = amountCents - share * months.length;
  return months.map((month) => {
    const extra = rest > 0 ? 1 : 0;
    rest -= extra;
    return { month, amount: units(share + extra) };
  });
}

// ---------------------------------------------------------------------------
// Analyse
// ---------------------------------------------------------------------------

export type AlertLevel = "critical" | "warning" | "info";
export type FinanceAlert = { level: AlertLevel; code: string; title: string; detail: string; action: string };

export type CategoryRow = {
  key: BudgetCategory;
  label: string;
  planned: number;
  committed: number;
  paid: number;
  periodPaid: number;
  available: number;
  /** Engagé (payé + engagé) / prévu. */
  rate: number | null;
};

export type LineRow = {
  id: string;
  label: string;
  category: BudgetCategory;
  sourceId: string | null;
  source: string | null;
  planned: number;
  engaged: number;
  paid: number;
  available: number;
  rate: number | null;
};

export type SourceRow = {
  id: string;
  name: string;
  kind: FundingKind;
  reference: string | null;
  agreed: number;
  received: number;
  toReceive: number;
  late: number;
  planned: number;
  committed: number;
  paid: number;
  periodPaid: number;
  /** Fonds reçus non encore dépensés ni engagés. */
  balance: number;
  /** Plafond des frais de gestion inclus dans l'accord : montant × taux / (100 + taux). */
  indirectAllowed: number;
  indirectRate: number;
  feesSpent: number;
};

export type CashRow = {
  month: string;
  plannedOut: number;
  paidOut: number;
  committedOut: number;
  expectedIn: number;
  receivedIn: number;
  /** Solde réel (reçu − payé, cumulé) jusqu'au mois d'arrêté ; null après. */
  balance: number | null;
  /** Solde projeté à partir du mois d'arrêté, si le plan et l'échéancier se réalisent ; null avant. */
  projected: number | null;
  cumulativePlanned: number;
  cumulativePaid: number | null;
};

const isPaid = (expense: Expense) => (expense.status ?? "paid") === "paid";

function analyseCore(input: FinanceInput, options: FinanceOptions) {
  const { settings, sources, tranches } = input;
  const asOf = options.to ?? options.today;
  const from = options.from ?? null;
  const expenses = input.expenses.filter((expense) => expense.spent_on <= asOf);
  const later = input.expenses.length - expenses.length;
  const lines = input.lines;
  const inPeriod = (date: string) => (!from || date >= from) && date <= asOf;

  const paidList = expenses.filter(isPaid);
  const committedList = expenses.filter((expense) => !isPaid(expense));
  const planned = total(lines.map((line) => line.amount));
  const paid = total(paidList.map((expense) => expense.amount));
  const committed = total(committedList.map((expense) => expense.amount));
  const engaged = units(cents(paid) + cents(committed));
  const available = units(cents(planned) - cents(engaged));
  const periodPaid = total(paidList.filter((expense) => inPeriod(expense.spent_on)).map((expense) => expense.amount));

  // -- temps écoulé et rythme
  const start = settings.starts_on;
  const end = settings.ends_on;
  const duration = start && end ? Math.max(1, daysBetween(start, end) + 1) : null;
  const elapsed = start && end && duration ? Math.min(1, Math.max(0, (daysBetween(start, asOf) + 1) / duration)) : null;
  const execution = planned > 0 ? paid / planned : null;
  const engagement = planned > 0 ? engaged / planned : null;
  const burnFrom = addDays(asOf, -89);
  const burnStart = start && start > burnFrom ? start : burnFrom;
  const burnDays = Math.max(1, daysBetween(burnStart, asOf) + 1);
  const recentPaid = total(paidList.filter((expense) => expense.spent_on >= burnStart).map((expense) => expense.amount));
  /** Dépense moyenne par mois sur les 90 derniers jours (ou depuis le début du projet). */
  const burnRate = start && asOf < start ? 0 : Math.round((recentPaid / burnDays) * 30.4375 * 100) / 100;
  // Prévision à terminaison par la tendance : payé ÷ part du temps écoulé, jamais sous l'engagé.
  let forecast: number | null = null;
  if (elapsed != null && elapsed >= 1) forecast = engaged;
  else if (elapsed != null && elapsed >= 0.15 && paid > 0) forecast = Math.max(engaged, Math.round((paid / elapsed) * 100) / 100);

  // -- financement
  const received = (tranche: Tranche) => tranche.received_on != null && tranche.received_on <= asOf;
  const agreed = total(sources.map((source) => source.amount));
  const receivedTotal = total(tranches.filter(received).map((tranche) => tranche.received_amount ?? 0));
  const lateTranches = tranches.filter((tranche) => !received(tranche) && tranche.expected_on < asOf);
  const scheduled = total(tranches.map((tranche) => tranche.amount));
  const cash = units(cents(receivedTotal) - cents(paid));
  const cashAfterCommitments = units(cents(cash) - cents(committed));
  /** Mois de dépenses couverts par la trésorerie au rythme actuel (0 si elle est épuisée). */
  const runwayMonths = cash <= 0 ? 0 : burnRate > 0 ? cash / burnRate : null;

  const sourceName = new Map(sources.map((source) => [source.id, source.name]));
  const bySource: SourceRow[] = sources.map((source) => {
    const mine = tranches.filter((tranche) => tranche.funding_id === source.id);
    const spentHere = expenses.filter((expense) => expense.funding_id === source.id);
    const rec = total(mine.filter(received).map((tranche) => tranche.received_amount ?? 0));
    const sPaid = total(spentHere.filter(isPaid).map((expense) => expense.amount));
    const sCommitted = total(spentHere.filter((expense) => !isPaid(expense)).map((expense) => expense.amount));
    return {
      id: source.id,
      name: source.name,
      kind: source.kind,
      reference: source.reference,
      agreed: source.amount,
      received: rec,
      toReceive: units(cents(source.amount) - cents(rec)),
      late: total(mine.filter((tranche) => lateTranches.includes(tranche)).map((tranche) => tranche.amount)),
      planned: total(lines.filter((line) => line.funding_id === source.id).map((line) => line.amount)),
      committed: sCommitted,
      paid: sPaid,
      periodPaid: total(spentHere.filter((expense) => isPaid(expense) && inPeriod(expense.spent_on)).map((expense) => expense.amount)),
      balance: units(cents(rec) - cents(sPaid) - cents(sCommitted)),
      indirectAllowed: Math.round(((source.amount * source.indirect_rate) / (100 + source.indirect_rate)) * 100) / 100,
      indirectRate: source.indirect_rate,
      feesSpent: total(spentHere.filter((expense) => expense.category === "fees").map((expense) => expense.amount)),
    };
  });

  // -- par catégorie et par poste
  const byCategory: CategoryRow[] = BUDGET_CATEGORIES.map((key) => {
    const p = total(lines.filter((line) => line.category === key).map((line) => line.amount));
    const mine = expenses.filter((expense) => expense.category === key);
    const pd = total(mine.filter(isPaid).map((expense) => expense.amount));
    const cm = total(mine.filter((expense) => !isPaid(expense)).map((expense) => expense.amount));
    return {
      key,
      label: categoryLabel(key),
      planned: p,
      committed: cm,
      paid: pd,
      periodPaid: total(mine.filter((expense) => isPaid(expense) && inPeriod(expense.spent_on)).map((expense) => expense.amount)),
      available: units(cents(p) - cents(pd) - cents(cm)),
      rate: p > 0 ? (pd + cm) / p : null,
    };
  }).filter((row) => row.planned || row.paid || row.committed);

  const byLine: LineRow[] = lines.map((line) => {
    const mine = expenses.filter((expense) => expense.line_id === line.id);
    const pd = total(mine.filter(isPaid).map((expense) => expense.amount));
    const eng = total(mine.map((expense) => expense.amount));
    return {
      id: line.id,
      label: line.label,
      category: line.category,
      sourceId: line.funding_id ?? null,
      source: line.funding_id ? (sourceName.get(line.funding_id) ?? null) : null,
      planned: line.amount,
      engaged: eng,
      paid: pd,
      available: units(cents(line.amount) - cents(eng)),
      rate: line.amount > 0 ? eng / line.amount : null,
    };
  });
  const unlinked = total(expenses.filter((expense) => !expense.line_id).map((expense) => expense.amount));

  // -- plan de trésorerie mensuel
  const phased = new Map<string, number>();
  let unscheduled = 0;
  for (const line of lines) {
    const parts = phaseLine(line, settings);
    if (!parts.length) unscheduled += cents(line.amount);
    for (const part of parts) phased.set(part.month, (phased.get(part.month) ?? 0) + cents(part.amount));
  }
  const asOfMonth = monthOf(asOf);
  const dataMonths = [
    ...phased.keys(),
    ...expenses.map((expense) => monthOf(expense.spent_on)),
    ...tranches.map((tranche) => monthOf(tranche.expected_on)),
    ...tranches.filter(received).map((tranche) => monthOf(tranche.received_on!)),
    ...(start ? [monthOf(start)] : []),
    ...(end ? [monthOf(end)] : []),
  ];
  const firstMonth = dataMonths.length ? dataMonths.reduce((a, b) => (a < b ? a : b)) : asOfMonth;
  const lastMonth = [asOfMonth, ...dataMonths].reduce((a, b) => (a > b ? a : b));
  const sumBy = <T>(items: T[], month: (item: T) => string, amount: (item: T) => number) => {
    const map = new Map<string, number>();
    for (const item of items) map.set(month(item), (map.get(month(item)) ?? 0) + cents(amount(item)));
    return map;
  };
  const paidByMonth = sumBy(
    paidList,
    (expense) => monthOf(expense.spent_on),
    (expense) => expense.amount,
  );
  const committedByMonth = sumBy(
    committedList,
    (expense) => monthOf(expense.spent_on),
    (expense) => expense.amount,
  );
  const expectedByMonth = sumBy(
    tranches,
    (tranche) => monthOf(tranche.expected_on),
    (tranche) => tranche.amount,
  );
  const receivedByMonth = sumBy(
    tranches.filter(received),
    (tranche) => monthOf(tranche.received_on!),
    (tranche) => tranche.received_amount ?? 0,
  );
  // Ce qui reste à recevoir : les versements en retard sont attendus le mois d'arrêté.
  const pendingIn = sumBy(
    tranches.filter((tranche) => !received(tranche)),
    (tranche) => (monthOf(tranche.expected_on) < asOfMonth ? asOfMonth : monthOf(tranche.expected_on)),
    (tranche) => tranche.amount,
  );

  const cashflow: CashRow[] = [];
  const months = monthRange(firstMonth, lastMonth);
  const remainingMonths = Math.max(1, months.filter((month) => month >= asOfMonth).length);
  let balance = 0;
  let projected = 0;
  let cumPlanned = 0;
  let cumPaid = 0;
  let firstNegative: string | null = null;
  // Après l'arrêté, on décaisse le plan restant : l'avance déjà prise sur le plan est
  // retranchée des mois suivants ; le retard est réparti sur les mois restants.
  let aheadOfPlan = 0;
  let backlogShare = 0;
  for (const month of months) {
    const plannedOut = phased.get(month) ?? 0;
    const paidOut = paidByMonth.get(month) ?? 0;
    const committedOut = committedByMonth.get(month) ?? 0;
    cumPlanned += plannedOut;
    if (month <= asOfMonth) {
      balance += (receivedByMonth.get(month) ?? 0) - paidOut;
      cumPaid += paidOut;
    }
    let projectedCell: number | null = null;
    if (month === asOfMonth) {
      const gap = cumPlanned - (cumPaid + cents(committed));
      aheadOfPlan = Math.max(0, -gap);
      backlogShare = Math.max(0, Math.round(gap / remainingMonths));
      projected = balance - cents(committed) - backlogShare + (pendingIn.get(month) ?? 0);
      projectedCell = projected;
    } else if (month > asOfMonth) {
      const absorbed = Math.min(aheadOfPlan, plannedOut);
      aheadOfPlan -= absorbed;
      projected += (pendingIn.get(month) ?? 0) - (plannedOut - absorbed) - backlogShare;
      projectedCell = projected;
    }
    if (projectedCell != null && projectedCell < 0 && !firstNegative) firstNegative = month;
    cashflow.push({
      month,
      plannedOut: units(plannedOut),
      paidOut: units(paidOut),
      committedOut: units(committedOut),
      expectedIn: units(expectedByMonth.get(month) ?? 0),
      receivedIn: units(receivedByMonth.get(month) ?? 0),
      balance: month <= asOfMonth ? units(balance) : null,
      projected: projectedCell == null ? null : units(projectedCell),
      cumulativePlanned: units(cumPlanned),
      cumulativePaid: month <= asOfMonth ? units(cumPaid) : null,
    });
  }
  const plannedToDate = units(cashflow.filter((row) => row.month <= asOfMonth).reduce((acc, row) => acc + cents(row.plannedOut), 0));

  // -- contrôle interne
  const threshold = settings.approval_threshold;
  const awaitingApproval = threshold ? expenses.filter((expense) => expense.amount >= threshold && !expense.approved_at) : [];
  const withoutReceipt = input.withReceipt ? expenses.filter((expense) => isPaid(expense) && !input.withReceipt!.has(expense.id)) : [];
  const oldCommitments = committedList.filter((expense) => daysBetween(expense.spent_on, asOf) > 45);
  const outsidePeriod = start && end ? expenses.filter((expense) => expense.spent_on < start || expense.spent_on > end) : [];
  const withoutSource = sources.length ? expenses.filter((expense) => !expense.funding_id) : [];

  const analysis = {
    currency: settings.currency,
    asOf,
    from,
    later,
    planned,
    paid,
    committed,
    engaged,
    available,
    periodPaid,
    plannedToDate,
    execution,
    engagement,
    elapsed,
    burnRate,
    forecast,
    variance: forecast == null ? null : units(cents(planned) - cents(forecast)),
    agreed,
    receivedTotal,
    scheduled,
    toReceive: units(cents(agreed) - cents(receivedTotal)),
    fundingGap: Math.max(0, units(cents(planned) - cents(agreed))),
    cash,
    cashAfterCommitments,
    runwayMonths,
    runOutDate: runwayMonths != null && cash > 0 ? addDays(asOf, Math.floor(runwayMonths * 30.4375)) : null,
    lateTranches,
    bySource,
    byCategory,
    byLine,
    unlinked,
    unscheduled: units(unscheduled),
    cashflow,
    firstNegative,
    awaitingApproval,
    withoutReceipt,
    oldCommitments,
    outsidePeriod,
    withoutSource,
  };
  return analysis;
}

type AnalysisCore = ReturnType<typeof analyseCore>;

export function financeAnalysis(input: FinanceInput, options: FinanceOptions) {
  const core = analyseCore(input, options);
  return { ...core, alerts: financeAlerts(core, input, options) };
}

export type FinanceAnalysis = ReturnType<typeof financeAnalysis>;

// ---------------------------------------------------------------------------
// Alertes : ce qui demande une décision, avec l'action conseillée
// ---------------------------------------------------------------------------

function money(value: number, currency: string) {
  try {
    return new Intl.NumberFormat(numberLocale(), { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
  } catch {
    return `${Math.round(value)} ${currency}`;
  }
}

const RANK: Record<AlertLevel, number> = { critical: 0, warning: 1, info: 2 };

function financeAlerts(a: AnalysisCore, input: FinanceInput, options: FinanceOptions): FinanceAlert[] {
  const m = (value: number) => money(value, a.currency);
  const alerts: FinanceAlert[] = [];
  const push = (level: AlertLevel, code: string, title: string, detail: string, action: string) => alerts.push({ level, code, title, detail, action });

  if (a.planned > 0 && a.engaged > a.planned) {
    push(
      "critical",
      "budget_overrun",
      tr("Budget total dépassé", "Total budget overrun"),
      tr(
        `Engagé ${m(a.engaged)} pour ${m(a.planned)} prévus (+${m(a.engaged - a.planned)}).`,
        `Committed ${m(a.engaged)} against ${m(a.planned)} planned (+${m(a.engaged - a.planned)}).`,
      ),
      tr(
        "Geler les nouvelles dépenses non essentielles et présenter une révision budgétaire au bailleur.",
        "Freeze non-essential spending and submit a budget revision to the donor.",
      ),
    );
  }
  for (const row of a.byCategory) {
    if (row.planned > 0 && row.rate != null && row.rate > 1) {
      push(
        "critical",
        `category_overrun:${row.key}`,
        tr(`Dépassement : ${row.label}`, `Overrun: ${row.label}`),
        tr(
          `${formatPercent(row.rate)} du prévu (${m(row.paid + row.committed)} pour ${m(row.planned)}).`,
          `${formatPercent(row.rate)} of plan (${m(row.paid + row.committed)} for ${m(row.planned)}).`,
        ),
        tr(
          "Réaffecter depuis un poste sous-consommé (avec l'accord du bailleur si la règle l'exige) ou réviser la prévision.",
          "Reallocate from an under-used item (with donor approval where required) or revise the plan.",
        ),
      );
    } else if (row.planned > 0 && row.rate != null && row.rate >= 0.9) {
      push(
        "warning",
        `category_near:${row.key}`,
        tr(`Bientôt épuisé : ${row.label}`, `Nearly used up: ${row.label}`),
        tr(`${formatPercent(row.rate)} engagé, reste ${m(row.available)}.`, `${formatPercent(row.rate)} committed, ${m(row.available)} left.`),
        tr("Vérifier que le reste suffit jusqu'à la fin des activités de ce poste.", "Check the remainder covers the item's remaining activities."),
      );
    } else if (row.planned === 0 && row.paid + row.committed > 0) {
      push(
        "warning",
        `unplanned:${row.key}`,
        tr(`Dépenses sans prévision : ${row.label}`, `Unplanned spend: ${row.label}`),
        tr(`${m(row.paid + row.committed)} hors budget.`, `${m(row.paid + row.committed)} outside the budget.`),
        tr(
          "Ajouter une prévision pour ce poste, ou reclasser ces dépenses dans la bonne catégorie.",
          "Add a planned item for this category, or reclassify these expenses.",
        ),
      );
    }
  }
  if (a.forecast != null && a.planned > 0 && a.forecast > a.planned * 1.05 && a.engaged <= a.planned) {
    push(
      "warning",
      "forecast_overrun",
      tr("Dépassement prévu à ce rythme", "Overrun expected at this pace"),
      tr(
        `Au rythme actuel, le projet coûterait ${m(a.forecast)}, soit ${m(a.forecast - a.planned)} de plus que prévu.`,
        `At the current pace the project would cost ${m(a.forecast)}, ${m(a.forecast - a.planned)} over plan.`,
      ),
      tr(
        "Revoir le rythme des décaissements ou chercher un financement complémentaire dès maintenant.",
        "Review the disbursement pace or seek extra funding now.",
      ),
    );
  }
  if (a.elapsed != null && a.execution != null && a.elapsed < 1) {
    const gap = a.execution - a.elapsed;
    if (gap > 0.15) {
      push(
        "warning",
        "pace_ahead",
        tr("Dépenses en avance sur le calendrier", "Spending ahead of schedule"),
        tr(
          `${formatPercent(a.execution)} du budget payé pour ${formatPercent(a.elapsed)} du temps écoulé.`,
          `${formatPercent(a.execution)} of the budget paid for ${formatPercent(a.elapsed)} of time elapsed.`,
        ),
        tr(
          "Vérifier qu'il s'agit d'achats de début de projet (matériel, formation) et non d'une dérive.",
          "Check these are start-up purchases (equipment, training) rather than drift.",
        ),
      );
    } else if (gap < -0.25 && a.elapsed > 0.3) {
      push(
        "warning",
        "pace_behind",
        tr("Sous-exécution du budget", "Budget under-spent"),
        tr(
          `${formatPercent(a.execution)} payé pour ${formatPercent(a.elapsed)} du temps écoulé.`,
          `${formatPercent(a.execution)} paid for ${formatPercent(a.elapsed)} of time elapsed.`,
        ),
        tr(
          "Activités en retard ? Replanifier, ou négocier une prolongation sans coût pour ne pas restituer de fonds.",
          "Activities late? Re-plan, or negotiate a no-cost extension to avoid returning funds.",
        ),
      );
    }
  }
  if (a.planned > 0 && input.sources.length === 0) {
    push(
      "info",
      "no_funding",
      tr("Aucune source de financement saisie", "No funding source recorded"),
      tr("La trésorerie et le rapport au bailleur ont besoin des accords et des versements.", "Cash flow and donor reports need agreements and payments."),
      tr(
        "Ajouter chaque bailleur ou contrat dans l'onglet Financement, avec son échéancier.",
        "Add each donor or contract in the Funding tab, with its schedule.",
      ),
    );
  } else if (a.fundingGap > 0) {
    push(
      "warning",
      "funding_gap",
      tr("Budget non couvert", "Budget not covered"),
      tr(
        `${m(a.fundingGap)} prévus n'ont pas de financement (${m(a.agreed)} accordés pour ${m(a.planned)} prévus).`,
        `${m(a.fundingGap)} of the plan is unfunded (${m(a.agreed)} agreed for ${m(a.planned)} planned).`,
      ),
      tr("Chercher un cofinancement ou réduire le budget aux fonds acquis.", "Seek co-funding or cut the budget to secured funds."),
    );
  }
  for (const tranche of a.lateTranches) {
    const source = input.sources.find((item) => item.id === tranche.funding_id)?.name ?? "";
    push(
      "warning",
      `late_tranche:${tranche.id}`,
      tr(`Versement en retard : ${source}`, `Late payment: ${source}`),
      tr(
        `${tranche.label || "Versement"} de ${m(tranche.amount)}, attendu le ${formatDate(tranche.expected_on)}.`,
        `${tranche.label || "Payment"} of ${m(tranche.amount)}, due ${formatDate(tranche.expected_on)}.`,
      ),
      tr(
        "Relancer le bailleur et vérifier que le rapport ou la pièce qui conditionne le versement a été envoyé.",
        "Follow up with the donor and check the report or document the payment depends on was sent.",
      ),
    );
  }
  if (a.cash < 0) {
    push(
      "critical",
      "cash_negative",
      tr("Trésorerie négative", "Negative cash"),
      tr(
        `Les paiements dépassent les fonds reçus de ${m(-a.cash)} : le projet est préfinancé par l'organisation.`,
        `Payments exceed funds received by ${m(-a.cash)}: the organisation is pre-financing the project.`,
      ),
      tr(
        "Demander le versement suivant ou une avance, et le noter dans le rapport financier.",
        "Request the next payment or an advance, and note it in the financial report.",
      ),
    );
  } else if (a.firstNegative) {
    push(
      "warning",
      "cash_shortfall",
      tr(`Trésorerie insuffisante prévue en ${monthLabel(a.firstNegative)}`, `Cash shortfall expected in ${monthLabel(a.firstNegative)}`),
      tr(
        "Si le plan et l'échéancier se réalisent, le solde deviendra négatif ce mois-là.",
        "If the plan and the schedule hold, the balance turns negative that month.",
      ),
      tr(
        "Avancer la demande de versement, décaler des dépenses ou prévoir une avance de fonds propres.",
        "Bring forward the payment request, defer spending or plan an internal advance.",
      ),
    );
  }
  const ended = input.settings.ends_on != null && a.asOf > input.settings.ends_on;
  if (a.runwayMonths != null && a.runwayMonths < 2 && a.cash > 0 && !ended && a.toReceive <= 0) {
    push(
      "warning",
      "runway",
      tr("Moins de deux mois de trésorerie", "Less than two months of cash"),
      tr(
        `Au rythme de ${m(a.burnRate)} par mois, les fonds disponibles tiennent jusqu'au ${formatDate(a.runOutDate!)}.`,
        `At ${m(a.burnRate)} a month, available funds last until ${formatDate(a.runOutDate!)}.`,
      ),
      tr("Préparer la clôture des activités ou un financement relais.", "Prepare to wind down activities or arrange bridge funding."),
    );
  }
  for (const row of a.bySource) {
    if (row.paid + row.committed > row.agreed) {
      push(
        "critical",
        `source_overrun:${row.id}`,
        tr(`Accord dépassé : ${row.name}`, `Agreement exceeded: ${row.name}`),
        tr(`${m(row.paid + row.committed)} imputés pour ${m(row.agreed)} accordés.`, `${m(row.paid + row.committed)} charged against ${m(row.agreed)} agreed.`),
        tr(
          "Imputer l'excédent à une autre source (fonds propres) : un bailleur ne rembourse pas au-delà de l'accord.",
          "Charge the excess to another source (own funds): a donor does not pay beyond the agreement.",
        ),
      );
    }
    if (row.indirectRate > 0 && row.feesSpent > row.indirectAllowed) {
      push(
        "warning",
        `indirect:${row.id}`,
        tr(`Frais de gestion au-delà du plafond : ${row.name}`, `Overhead above ceiling: ${row.name}`),
        tr(
          `${m(row.feesSpent)} de frais pour un plafond de ${m(row.indirectAllowed)} (${row.indirectRate} %).`,
          `${m(row.feesSpent)} of fees against a ${m(row.indirectAllowed)} ceiling (${row.indirectRate}%).`,
        ),
        tr(
          "Reclasser en coûts directs ce qui en relève, sinon l'excédent sera inéligible.",
          "Reclassify what are direct costs, otherwise the excess is ineligible.",
        ),
      );
    }
  }
  if (a.awaitingApproval.length) {
    push(
      "warning",
      "approval",
      tr("Dépenses à approuver", "Expenses awaiting approval"),
      tr(
        `${a.awaitingApproval.length} dépense(s) au-dessus du seuil de ${m(input.settings.approval_threshold ?? 0)}, pour ${m(total(a.awaitingApproval.map((e) => e.amount)))}.`,
        `${a.awaitingApproval.length} expense(s) above the ${m(input.settings.approval_threshold ?? 0)} threshold, totalling ${m(total(a.awaitingApproval.map((e) => e.amount)))}.`,
      ),
      tr(
        "Un administrateur qui ne les a pas saisies doit les approuver (séparation des tâches).",
        "An admin who did not record them must approve them (segregation of duties).",
      ),
    );
  }
  if (a.withoutReceipt.length) {
    push(
      "warning",
      "receipts",
      tr("Dépenses sans justificatif", "Expenses without receipt"),
      tr(
        `${a.withoutReceipt.length} paiement(s) pour ${m(total(a.withoutReceipt.map((e) => e.amount)))}.`,
        `${a.withoutReceipt.length} payment(s) totalling ${m(total(a.withoutReceipt.map((e) => e.amount)))}.`,
      ),
      tr(
        "Joindre facture ou reçu : une dépense non justifiée est rejetée à l'audit.",
        "Attach an invoice or receipt: unsupported spending is rejected at audit.",
      ),
    );
  }
  if (a.oldCommitments.length) {
    push(
      "info",
      "old_commitments",
      tr("Engagements anciens non payés", "Old unpaid commitments"),
      tr(
        `${a.oldCommitments.length} engagement(s) de plus de 45 jours, pour ${m(total(a.oldCommitments.map((e) => e.amount)))}.`,
        `${a.oldCommitments.length} commitment(s) older than 45 days, totalling ${m(total(a.oldCommitments.map((e) => e.amount)))}.`,
      ),
      tr("Payer, ou annuler ce qui ne sera pas dû, pour libérer le budget.", "Pay, or cancel what will not be owed, to free the budget."),
    );
  }
  if (a.outsidePeriod.length) {
    push(
      "info",
      "outside_period",
      tr("Dépenses hors de la période du projet", "Expenses outside the project period"),
      tr(
        `${a.outsidePeriod.length} dépense(s) datée(s) avant le début ou après la fin.`,
        `${a.outsidePeriod.length} expense(s) dated before the start or after the end.`,
      ),
      tr("Vérifier les dates : un bailleur refuse en général les dépenses hors période.", "Check the dates: donors usually reject out-of-period spending."),
    );
  }
  if (a.withoutSource.length) {
    push(
      "info",
      "without_source",
      tr("Dépenses sans source de financement", "Expenses without funding source"),
      tr(
        `${a.withoutSource.length} dépense(s) pour ${m(total(a.withoutSource.map((e) => e.amount)))} ne sont imputées à aucun bailleur.`,
        `${a.withoutSource.length} expense(s) totalling ${m(total(a.withoutSource.map((e) => e.amount)))} are not charged to any source.`,
      ),
      tr("Choisir la source de chaque dépense pour que le rapport par bailleur soit complet.", "Pick each expense's source so donor reports are complete."),
    );
  }
  if (ended && a.available > 0) {
    push(
      "info",
      "closing_balance",
      tr("Projet terminé : reliquat", "Project ended: remaining balance"),
      tr(`${m(a.available)} prévus n'ont pas été engagés.`, `${m(a.available)} of the plan was not committed.`),
      tr(
        "Préparer le rapport final : reliquat à restituer, ou réaffectation à négocier.",
        "Prepare the final report: balance to return, or reallocation to negotiate.",
      ),
    );
  }
  void options;
  return alerts.sort((x, y) => RANK[x.level] - RANK[y.level]);
}

// ---------------------------------------------------------------------------
// Portefeuille : plusieurs projets, totaux par devise (jamais additionnées entre elles)
// ---------------------------------------------------------------------------

export type PortfolioProject = { id: string; name: string; analysis: FinanceAnalysis };

export function portfolio(projects: PortfolioProject[]) {
  const byCurrency = new Map<
    string,
    { currency: string; projects: number; planned: number; engaged: number; paid: number; agreed: number; received: number; cash: number; critical: number }
  >();
  for (const { analysis } of projects) {
    const row = byCurrency.get(analysis.currency) ?? {
      currency: analysis.currency,
      projects: 0,
      planned: 0,
      engaged: 0,
      paid: 0,
      agreed: 0,
      received: 0,
      cash: 0,
      critical: 0,
    };
    row.projects += 1;
    row.planned += cents(analysis.planned);
    row.engaged += cents(analysis.engaged);
    row.paid += cents(analysis.paid);
    row.agreed += cents(analysis.agreed);
    row.received += cents(analysis.receivedTotal);
    row.cash += cents(analysis.cash);
    row.critical += analysis.alerts.filter((alert) => alert.level === "critical").length;
    byCurrency.set(analysis.currency, row);
  }
  const totals = [...byCurrency.values()].map((row) => ({
    ...row,
    planned: units(row.planned),
    engaged: units(row.engaged),
    paid: units(row.paid),
    agreed: units(row.agreed),
    received: units(row.received),
    cash: units(row.cash),
  }));
  const rows = [...projects].sort((a, b) => {
    const crit = (p: PortfolioProject) => p.analysis.alerts.filter((alert) => alert.level === "critical").length;
    return crit(b) - crit(a) || a.name.localeCompare(b.name);
  });
  return { rows, totals };
}
