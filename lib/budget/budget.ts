import { formatNumber, numberLocale, tr } from "@/lib/i18n";

/**
 * Budget par projet (ADR 0017) : prévisions (lignes « quantité × coût unitaire ») et
 * dépenses réelles, salaires compris. Tables distinctes des enquêtes et des fiches
 * (supabase/migrations/20261222090000_team_support_budget.sql) ; ce module ne fait que
 * des calculs, sans accès réseau.
 */

export type BudgetCategory =
  | "salary"
  | "per_diem"
  | "transport"
  | "lodging"
  | "equipment"
  | "communication"
  | "supplies"
  | "training"
  | "incentives"
  | "fees"
  | "other"
  | BudgetUnit;

/** Unité 1 : ce que l'on compte, au même endroit que la catégorie (migration 20270112090000). */
export type BudgetUnit = "person" | "lump_sum" | "litre" | "piece";
export const BUDGET_UNITS: BudgetUnit[] = ["person", "lump_sum", "litre", "piece"];

export const BUDGET_CATEGORIES: BudgetCategory[] = [
  "salary",
  "per_diem",
  "transport",
  "lodging",
  "equipment",
  "communication",
  "supplies",
  "training",
  "incentives",
  "fees",
  "other",
  ...BUDGET_UNITS,
];

const isUnit = (category?: BudgetCategory): category is BudgetUnit => BUDGET_UNITS.includes(category as BudgetUnit);

/** Devises proposées d'abord (la base accepte tout code ISO 4217). */
export const COMMON_CURRENCIES = ["CDF", "USD", "EUR", "XAF", "XOF", "RWF", "BIF", "UGX", "KES", "TZS", "GBP", "CHF", "CAD"];

export function categoryLabel(category: BudgetCategory): string {
  switch (category) {
    case "salary":
      return tr("Salaires", "Salaries");
    case "per_diem":
      return tr("Per diem", "Per diem");
    case "transport":
      return tr("Transport et carburant", "Transport and fuel");
    case "lodging":
      return tr("Hébergement", "Lodging");
    case "equipment":
      return tr("Matériel (téléphones, balances, toises)", "Equipment (phones, scales, boards)");
    case "communication":
      return tr("Communication (crédit, internet)", "Communication (airtime, internet)");
    case "supplies":
      return tr("Fournitures", "Supplies");
    case "training":
      return tr("Formation", "Training");
    case "incentives":
      return tr("Compensations des participants", "Participant compensation");
    case "fees":
      return tr("Frais administratifs et autorisations", "Admin fees and permits");
    case "person":
      return tr("Personne", "Person");
    case "lump_sum":
      return tr("Forfait", "Lump sum");
    case "litre":
      return tr("Litre", "Litre");
    case "piece":
      return tr("Pièce", "Piece");
    default:
      return tr("Autres", "Other");
  }
}

export type BudgetLine = {
  id: string;
  survey_id: string | null;
  category: BudgetCategory;
  label: string;
  /** Total qui multiplie le coût unitaire : nombre × durée, ou nombre seul. */
  quantity: number;
  /** Détail nombre × durée ; absent ou nul sans durée. */
  units?: number | null;
  duration?: number | null;
  duration_unit?: DurationUnit | null;
  unit_cost: number;
  amount: number;
  notes: string;
  /** Gestion financière (ADR 0021) : source de financement et période de décaissement. */
  funding_id?: string | null;
  starts_on?: string | null;
  ends_on?: string | null;
};

export type ExpenseStatus = "committed" | "paid";

export type Expense = {
  id: string;
  survey_id: string | null;
  line_id: string | null;
  field_agent_id: string | null;
  category: BudgetCategory;
  label: string;
  amount: number;
  spent_on: string;
  payee: string | null;
  reference: string | null;
  notes: string;
  /** ADR 0021 : source, engagée (commande, contrat) ou payée, approbation. */
  funding_id?: string | null;
  status?: ExpenseStatus;
  approved_by?: string | null;
  approved_at?: string | null;
  created_by?: string | null;
};

export type Part = { key: string; label: string; planned: number; spent: number };

/** Somme en centimes pour éviter les erreurs d'arrondi des flottants. */
function sum(values: number[]): number {
  return values.reduce((acc, value) => acc + Math.round(Number(value) * 100), 0) / 100;
}

export type DurationUnit = "day" | "week" | "month" | "piece" | "lump_sum";
/** Unités de temps seules : serveur sans la migration 20270112090000. */
export const TIME_UNITS: DurationUnit[] = ["day", "week", "month"];
export const DURATION_UNITS: DurationUnit[] = [...TIME_UNITS, "piece", "lump_sum"];

/** « personnes », « litres »… : Unité 1 dans le détail d'une prévision. */
export function unitLabel(unit: BudgetUnit, count = 2): string {
  const many = Math.abs(count) >= 2;
  if (unit === "person") return tr(many ? "personnes" : "personne", count === 1 ? "person" : "people");
  if (unit === "litre") return tr(many ? "litres" : "litre", count === 1 ? "litre" : "litres");
  return durationLabel(unit, count);
}

/** « jours », « semaines », « mois », « pièces », « forfaits » : liste de choix et détail d'une prévision. */
export function durationLabel(unit: DurationUnit, count = 2): string {
  const many = Math.abs(count) >= 2;
  if (unit === "day") return tr(many ? "jours" : "jour", count === 1 ? "day" : "days");
  if (unit === "week") return tr(many ? "semaines" : "semaine", count === 1 ? "week" : "weeks");
  if (unit === "piece") return tr(many ? "pièces" : "pièce", count === 1 ? "piece" : "pieces");
  if (unit === "lump_sum") return tr(many ? "forfaits" : "forfait", count === 1 ? "lump sum" : "lump sums");
  return tr("mois", count === 1 ? "month" : "months");
}

/** Total à multiplier par le coût unitaire, arrondi comme la base (deux décimales). */
export function lineQuantity(units: number, duration: number | null): number {
  return duration == null ? units : Math.round(units * duration * 100) / 100;
}

/** « 12 personnes × 20 jours », « 12 × 20 jours » (catégorie simple), ou « 240 » sans Fréquence 2. */
export function quantityLabel(line: Pick<BudgetLine, "quantity" | "units" | "duration" | "duration_unit"> & { category?: BudgetCategory }): string {
  const number = (value: number) => formatNumber(value, { maximumFractionDigits: 2 });
  const first = (value: number) => (isUnit(line.category) ? `${number(value)} ${unitLabel(line.category, value)}` : number(value));
  if (line.units == null || line.duration == null || !line.duration_unit) return first(line.quantity);
  return `${first(line.units)} × ${number(line.duration)} ${durationLabel(line.duration_unit, line.duration)}`;
}

export function lineAmount(quantity: number, unitCost: number): number {
  return Math.round(quantity * unitCost * 100) / 100;
}

/**
 * Récapitulatif d'un projet : totaux, écart, et répartitions par catégorie, enquête, mois
 * et personne de terrain (salaires). `surveys` et `agents` donnent les libellés.
 */
export function budgetSummary(
  lines: BudgetLine[],
  expenses: Expense[],
  surveys: Record<string, string> = {},
  agents: Record<string, string> = {},
) {
  const planned = sum(lines.map((line) => line.amount ?? lineAmount(line.quantity, line.unit_cost)));
  const spent = sum(expenses.map((expense) => expense.amount));
  const salaries = sum(expenses.filter((expense) => expense.category === "salary").map((expense) => expense.amount));

  const byCategory: Part[] = BUDGET_CATEGORIES.map((category) => ({
    key: category,
    label: categoryLabel(category),
    planned: sum(lines.filter((line) => line.category === category).map((line) => line.amount)),
    spent: sum(expenses.filter((expense) => expense.category === category).map((expense) => expense.amount)),
  })).filter((part) => part.planned || part.spent);

  const surveyKeys = new Set<string>([...lines.map((line) => line.survey_id ?? ""), ...expenses.map((expense) => expense.survey_id ?? "")]);
  const bySurvey: Part[] = Array.from(surveyKeys)
    .map((key) => ({
      key,
      label: key ? (surveys[key] ?? tr("Enquête supprimée", "Deleted survey")) : tr("Commun au projet", "Shared by the project"),
      planned: sum(lines.filter((line) => (line.survey_id ?? "") === key).map((line) => line.amount)),
      spent: sum(expenses.filter((expense) => (expense.survey_id ?? "") === key).map((expense) => expense.amount)),
    }))
    .sort((a, b) => (a.key === "" ? 1 : b.key === "" ? -1 : b.spent + b.planned - (a.spent + a.planned)));

  const months = new Map<string, number>();
  for (const expense of expenses) {
    const month = expense.spent_on.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + Math.round(Number(expense.amount) * 100));
  }
  const byMonth = Array.from(months, ([month, cents]) => ({ month, spent: cents / 100 })).sort((a, b) => a.month.localeCompare(b.month));

  const agentTotals = new Map<string, number>();
  for (const expense of expenses) {
    if (expense.category !== "salary" || !expense.field_agent_id) continue;
    agentTotals.set(expense.field_agent_id, (agentTotals.get(expense.field_agent_id) ?? 0) + Math.round(Number(expense.amount) * 100));
  }
  const byAgent = Array.from(agentTotals, ([id, cents]) => ({ id, label: agents[id] ?? tr("Agent retiré", "Removed agent"), spent: cents / 100 })).sort(
    (a, b) => b.spent - a.spent,
  );

  const overruns = byCategory.filter((part) => part.planned > 0 && part.spent > part.planned).map((part) => part.key as BudgetCategory);
  const unplanned = byCategory.filter((part) => part.planned === 0 && part.spent > 0).map((part) => part.key as BudgetCategory);

  return {
    planned,
    spent,
    remaining: Math.round((planned - spent) * 100) / 100,
    /** Part du prévu déjà dépensée (null sans prévision). */
    used: planned > 0 ? spent / planned : null,
    salaries,
    salaryShare: spent > 0 ? salaries / spent : null,
    byCategory,
    bySurvey,
    byMonth,
    byAgent,
    overruns,
    unplanned,
  };
}

export type BudgetSummary = ReturnType<typeof budgetSummary>;

export function formatMoney(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat(numberLocale(), { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${new Intl.NumberFormat(numberLocale(), { maximumFractionDigits: 2 }).format(value)} ${currency}`;
  }
}

/** Montant saisi (« 12 500,50 », « 12500.5 ») → nombre, ou null s'il est illisible. */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[\s\u00a0\u202f]/g, "").replace(/,(?=\d{1,2}$)/, ".").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function csvCell(value: unknown): string {
  const text = value == null ? "" : String(value);
  // Neutralise les formules à l'ouverture dans un tableur.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",;\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Récapitulatif des dépenses en CSV (séparateur « ; », lisible par Excel en français). */
export function expensesCsv(
  expenses: Expense[],
  currency: string,
  surveys: Record<string, string>,
  agents: Record<string, string>,
  receipts: Record<string, number> = {},
): string {
  const header = [
    tr("Date", "Date"),
    tr("Catégorie", "Category"),
    tr("Libellé", "Label"),
    tr(`Montant (${currency})`, `Amount (${currency})`),
    tr("Enquête", "Survey"),
    tr("Agent (pseudonyme)", "Agent (pseudonym)"),
    tr("Bénéficiaire", "Payee"),
    tr("N° de pièce", "Reference"),
    tr("Justificatifs joints", "Attached receipts"),
    tr("Note", "Note"),
  ];
  const rows = [...expenses]
    .sort((a, b) => a.spent_on.localeCompare(b.spent_on))
    .map((expense) => [
      expense.spent_on,
      categoryLabel(expense.category),
      expense.label,
      Number(expense.amount).toFixed(2),
      expense.survey_id ? (surveys[expense.survey_id] ?? "") : "",
      expense.field_agent_id ? (agents[expense.field_agent_id] ?? "") : "",
      expense.payee ?? "",
      expense.reference ?? "",
      String(receipts[expense.id] ?? 0),
      expense.notes,
    ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(";")).join("\n");
}

// ---------------------------------------------------------------------------
// Pièces justificatives (migration 20261224090000_budget_receipts.sql)
// ---------------------------------------------------------------------------

export type Receipt = { id: string; expense_id: string; storage_path: string; file_name: string; mime_type: string; size_bytes: number; created_at: string };

export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;
export const RECEIPTS_PER_EXPENSE = 10;
export const RECEIPT_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
/** Pour le sélecteur de fichiers (appareil photo du téléphone compris). */
export const RECEIPT_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";

/** Raison du refus d'un fichier, ou null s'il est accepté. */
export function receiptProblem(file: { type: string; size: number }, alreadyAttached = 0): string | null {
  if (!RECEIPT_TYPES[file.type]) return tr("Format refusé : PDF, JPEG, PNG ou WebP.", "Format refused: PDF, JPEG, PNG or WebP.");
  if (file.size <= 0) return tr("Fichier vide.", "Empty file.");
  if (file.size > RECEIPT_MAX_BYTES) return tr("Fichier trop lourd : 10 Mo au plus.", "File too large: 10 MB at most.");
  if (alreadyAttached >= RECEIPTS_PER_EXPENSE) return tr("Dix pièces au plus par dépense.", "Ten receipts at most per expense.");
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;
}

/** Dépenses sans aucun justificatif (pour l'alerte du récapitulatif). */
export function expensesWithoutReceipt(expenses: Expense[], receipts: Receipt[]): Expense[] {
  const covered = new Set(receipts.map((receipt) => receipt.expense_id));
  return expenses.filter((expense) => !covered.has(expense.id));
}

/** Coût demandé : par unité de Fréquence 2, sinon par Unité 1, sinon « unitaire ». */
export function costLabel(category: BudgetCategory, second: DurationUnit | null): string {
  const unit = second ? durationLabel(second, 1) : isUnit(category) ? unitLabel(category, 1) : null;
  return unit ? tr(`Coût par ${unit}`, `Cost per ${unit}`) : tr("Coût unitaire", "Unit cost");
}
