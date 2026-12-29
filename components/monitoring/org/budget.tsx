"use client";

import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, BadgeCheck, CheckCircle2, Download, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ChartCard, EmptyChart, Kpi, KpiStrip, RankBars } from "@/components/monitoring/charts";
import { StatusPill } from "@/components/monitoring/ui";
import { Tabs } from "@/components/ui/tabs";
import { MissionsPanel } from "@/components/monitoring/org/missions";
import { FinancePilot, FundingPanel, PlanningPanel, ReportsPanel, today } from "@/components/monitoring/org/finance";
import { DEMO_PROJECT_ID } from "@/lib/auth/account";
import { useAppStore } from "@/lib/store/app-store";
import { financeAnalysis } from "@/lib/budget/finance";
import { attachReceipts, ReceiptsPanel, ReceiptsToggle } from "@/components/monitoring/org/budget-receipts";
import {
  BUDGET_CATEGORIES,
  BUDGET_UNITS,
  COMMON_CURRENCIES,
  budgetSummary,
  categoryLabel,
  expensesCsv,
  formatMoney,
  DURATION_UNITS,
  TIME_UNITS,
  durationLabel,
  lineAmount,
  lineQuantity,
  quantityLabel,
  type DurationUnit,
  parseAmount,
  expensesWithoutReceipt,
  RECEIPT_ACCEPT,
  RECEIPTS_PER_EXPENSE,
  receiptProblem,
  type BudgetCategory,
  type BudgetUnit,
  type ExpenseStatus,
  type Part,
} from "@/lib/budget/budget";
import {
  addBudgetLine,
  addExpense,
  approveExpense,
  budgetError,
  createBudgetProject,
  currentUserId,
  setExpenseStatus,
  budgetProjects,
  deleteBudgetLine,
  deleteExpense,
  loadProjectBudget,
  openBudget,
  setBudgetCurrency,
  setBudgetSurvey,
  type BudgetProject,
  type ProjectBudget,
} from "@/lib/budget/client";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const selectClass = "h-11 w-full rounded-lg border border-input bg-card px-3 text-sm";

/**
 * Budget par projet (ADR 0017) : prévisions et dépenses, salaires compris, dans des tables
 * à part des enquêtes. Récapitulatif par catégorie, enquête, mois et agent (pseudonyme).
 */
export function OrgBudget({ orgId, orgName = "", isAdmin = false, initialProject = "" }: { orgId: string; orgName?: string; isAdmin?: boolean; /** Projet à ouvrir : id cloud, ou `local:<id>` pour un projet de cet appareil. */ initialProject?: string }) {
  const id = useId();
  const [projects, setProjects] = useState<BudgetProject[] | null>(null);
  const [selected, setSelected] = useState(initialProject);
  const [creating, setCreating] = useState(false);
  const [data, setData] = useState<ProjectBudget | null | undefined>(undefined);
  const deviceProjects = useAppStore((state) => state.projects);
  const updateProject = useAppStore((state) => state.updateProject);

  const refresh = useCallback(() => budgetProjects(orgId).then(setProjects), [orgId]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Projets restés sur cet appareil, sans budget : on peut leur en ouvrir un sans envoyer leurs données.
  const localProjects = useMemo(
    () => deviceProjects.filter((project) => project.id !== DEMO_PROJECT_ID && project.storage !== "cloud" && !project.budget),
    [deviceProjects],
  );
  const known = projects?.some((project) => project.id === selected) || localProjects.some((project) => localKey(project.id) === selected);
  const current = known ? selected : (projects?.[0]?.id ?? (localProjects[0] ? localKey(localProjects[0].id) : ""));
  const local = localProjects.find((project) => localKey(project.id) === current);
  const projectId = local ? "" : current;

  const load = useCallback(async () => {
    if (!projectId) return;
    setData(await loadProjectBudget(projectId));
  }, [projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setData(undefined);
    void load();
  }, [load]);

  if (projects === null) return <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>;

  /** Crée le projet cloud (nom seulement) puis son budget, dans la devise choisie. */
  async function createWithBudget(source: { name: string; discipline?: string }, currency: string, deviceId?: string) {
    const created = await createBudgetProject(orgId, source);
    if (created.error || !created.id) {
      toast.error(budgetError(created.error));
      return false;
    }
    if (deviceId) updateProject(deviceId, (project) => ({ ...project, budget: { orgId, projectId: created.id! } }));
    // Budget non ouvert (réseau) : le projet existe, l'écran repropose « Ouvrir le budget ».
    const { error } = await openBudget(orgId, created.id, currency);
    if (error) toast.error(budgetError(error));
    else toast.success(tr("Budget ouvert.", "Budget opened."));
    await refresh();
    setSelected(created.id);
    setCreating(false);
    return true;
  }

  const none = projects.length === 0 && !local;
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        {none ? null : (
          <div className="flex flex-wrap items-center gap-3">
            <Label htmlFor={`${id}-project`} className="mb-0 text-sm">
              {tr("Projet", "Project")}
            </Label>
            <select
              id={`${id}-project`}
              value={current}
              onChange={(event) => setSelected(event.target.value)}
              className="h-10 w-full max-w-sm rounded-lg border border-input bg-card px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-80"
            >
              {projects.map((project) => (
                <option key={project.id} value={project.id}>{project.name}</option>
              ))}
              {localProjects.length ? (
                <optgroup label={tr("Sur cet appareil, sans budget", "On this device, no budget yet")}>
                  {localProjects.map((project) => (
                    <option key={project.id} value={localKey(project.id)}>{project.name}</option>
                  ))}
                </optgroup>
              ) : null}
            </select>
            <Button type="button" variant="outline" tip={tr("Créer un projet pour en suivre le budget, avec ou sans collecte de terrain", "Create a project to track its budget, with or without field collection")} aria-expanded={creating} onClick={() => setCreating((open) => !open)}>
              <Plus aria-hidden />
              {tr("Nouveau projet", "New project")}
            </Button>
          </div>
        )}
        <DismissibleHint id="budget-separe" icon={ShieldCheck} testId="budget-hint">
          {tr(
            "Le budget est rangé à part des enquêtes et des fiches : il ne touche jamais aux données collectées. Visible des chercheurs, administrateurs et propriétaires seulement.",
            "The budget is stored apart from surveys and submissions: it never touches collected data. Visible to researchers, admins and owners only.",
          )}
        </DismissibleHint>
      </div>
      {creating || none ? <NewBudgetProject onCreate={createWithBudget} onCancel={none ? undefined : () => setCreating(false)} /> : null}
      {none ? null : local ? (
        <OpenBudget
          key={local.id}
          note={tr(
            `« ${local.name} » est sur cet appareil. Seuls son nom et son budget seront enregistrés dans le cloud : vos données restent ici.`,
            `“${local.name}” is on this device. Only its name and budget will be saved to the cloud: your data stays here.`,
          )}
          onOpen={(currency) => createWithBudget({ name: local.name, discipline: local.discipline }, currency, local.id)}
        />
      ) : data === undefined ? (
        <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>
      ) : data === null ? (
        <EmptyState compact title={tr("Budget indisponible", "Budget unavailable")} description={tr("Vous n'avez pas accès au budget de ce projet, ou le serveur ne le propose pas encore.", "You cannot access this project's budget, or the server does not offer it yet.")} />
      ) : !data.budget ? (
        <OpenBudget
          key={projectId}
          surveys={data.units ? data.surveys : []}
          onOpen={async (currency, survey) => {
            const { error } = await openBudget(orgId, projectId, currency, survey);
            if (error) {
              toast.error(budgetError(error));
              return;
            }
            toast.success(tr("Budget ouvert.", "Budget opened."));
            await load();
          }}
        />
      ) : (
        <FinanceTabs
          orgId={orgId}
          orgName={orgName}
          projectId={projectId}
          projectName={projects.find((project) => project.id === projectId)?.name ?? ""}
          isAdmin={isAdmin}
          data={data}
          onChanged={load}
        />
      )}
    </div>
  );
}

const localKey = (id: string) => `local:${id}`;

/** Projet créé depuis le budget : un nom et une devise, ni fichier ni enquête. */
function NewBudgetProject({ onCreate, onCancel }: { onCreate: (project: { name: string }, currency: string) => Promise<boolean>; onCancel?: () => void }) {
  const id = useId();
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setPending(true);
    const created = await onCreate({ name }, currency);
    if (!created) setPending(false);
  }
  return (
    <form onSubmit={submit} aria-labelledby={`${id}-title`} className="space-y-3 rounded-xl border border-border bg-card p-5">
      <h3 id={`${id}-title`} className="text-base font-semibold">{tr("Nouveau projet avec budget", "New project with a budget")}</h3>
      <p className="text-sm text-muted-foreground">
        {tr("Pour toute étude, avec ou sans collecte de terrain : ni fichier ni enquête à fournir.", "For any study, with or without field collection: no file or survey needed.")}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <Label htmlFor={`${id}-name`}>{tr("Nom du projet", "Project name")}</Label>
          <Input id={`${id}-name`} required maxLength={200} className="h-11" value={name} onChange={(event) => setName(event.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${id}-currency`}>{tr("Devise", "Currency")}</Label>
          <CurrencySelect id={`${id}-currency`} value={currency} onChange={setCurrency} />
        </div>
        <Button type="submit" className="min-h-11" disabled={pending || !name.trim()}>
          {pending ? tr("Création…", "Creating…") : tr("Créer et ouvrir le budget", "Create and open the budget")}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" className="min-h-11" onClick={onCancel}>
            {tr("Annuler", "Cancel")}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

type FinanceTab = "pilot" | "budget" | "funding" | "missions" | "planning" | "reports";

/**
 * Gestion financière (ADR 0021) : pilotage (alertes et actions), budget et dépenses,
 * financement, planification et rapports. Sans la migration financière sur le serveur,
 * seul le budget de l'ADR 0017 s'affiche.
 */
function FinanceTabs({
  orgId,
  orgName,
  projectId,
  projectName,
  isAdmin,
  data,
  onChanged,
}: {
  orgId: string;
  orgName: string;
  projectId: string;
  projectName: string;
  isAdmin: boolean;
  data: ProjectBudget;
  onChanged: () => Promise<void>;
}) {
  const [tab, setTab] = useState<FinanceTab>("pilot");
  const [me, setMe] = useState<string | null>(null);
  useEffect(() => {
    void currentUserId().then(setMe);
  }, []);
  const currency = data.budget!.currency;
  const money = useCallback((value: number) => formatMoney(value, currency), [currency]);
  const analysis = useMemo(
    () =>
      financeAnalysis(
        {
          settings: data.budget!,
          lines: data.lines,
          expenses: data.expenses,
          sources: data.sources,
          tranches: data.tranches,
          withReceipt: new Set(data.receipts.map((receipt) => receipt.expense_id)),
        },
        { today: today() },
      ),
    [data],
  );

  if (!data.finance) return <BudgetView orgId={orgId} projectId={projectId} data={data} onChanged={onChanged} isAdmin={isAdmin} me={me} />;

  const pending = analysis.alerts.filter((alert) => alert.level !== "info").length;
  return (
    <Tabs<FinanceTab>
      label={tr("Gestion financière du projet", "Project financial management")}
      value={tab}
      onChange={setTab}
      items={[
        { key: "pilot", label: tr("Pilotage", "Overview"), badge: pending || undefined },
        { key: "budget", label: tr("Budget et dépenses", "Budget and expenses") },
        { key: "funding", label: tr("Financement", "Funding"), badge: data.sources.length || undefined },
        { key: "missions", label: tr("Missions terrain", "Field missions") },
        { key: "planning", label: tr("Planification", "Planning") },
        { key: "reports", label: tr("Rapports", "Reports") },
      ]}
    >
      {tab === "pilot" ? (
        <FinancePilot analysis={analysis} money={money} />
      ) : tab === "budget" ? (
        <BudgetView orgId={orgId} projectId={projectId} data={data} onChanged={onChanged} isAdmin={isAdmin} me={me} />
      ) : tab === "funding" ? (
        <FundingPanel orgId={orgId} projectId={projectId} data={data} analysis={analysis} money={money} onChanged={onChanged} />
      ) : tab === "missions" ? (
        <MissionsPanel
          key={projectId}
          orgId={orgId}
          orgName={orgName}
          projectId={projectId}
          projectName={projectName}
          currency={currency}
          data={data}
          money={money}
          today={today()}
          onChanged={onChanged}
        />
      ) : tab === "planning" ? (
        <PlanningPanel key={projectId} projectId={projectId} data={data} analysis={analysis} money={money} onChanged={onChanged} />
      ) : (
        <ReportsPanel orgId={orgId} orgName={orgName} projectName={projectName} data={data} />
      )}
    </Tabs>
  );
}

function CurrencySelect({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  const options = COMMON_CURRENCIES.includes(value) ? COMMON_CURRENCIES : [value, ...COMMON_CURRENCIES];
  return (
    <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={cn(selectClass, "w-32")}>
      {options.map((code) => (
        <option key={code} value={code}>{code}</option>
      ))}
    </select>
  );
}

function OpenBudget({ note, surveys = [], onOpen }: { note?: string; surveys?: ProjectBudget["surveys"]; onOpen: (currency: string, survey: string) => Promise<unknown> }) {
  const id = useId();
  // Une seule enquête : c'est elle, sauf avis contraire.
  const [survey, setSurvey] = useState(surveys.length === 1 ? surveys[0].id : "");
  const [currency, setCurrency] = useState("USD");
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    await onOpen(currency, survey);
    setPending(false);
  }
  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-border bg-card p-5">
      <h3 className="text-base font-semibold">{tr("Ouvrir le budget de ce projet", "Open this project's budget")}</h3>
      <p className="text-sm text-muted-foreground">
        {tr(
          "Prévoyez les postes (salaires, per diem, transport…), puis enregistrez chaque dépense : le récapitulatif compare le prévu et le dépensé, par catégorie et par mois.",
          "Plan the items (salaries, per diem, transport…), then record each expense: the summary compares planned and spent, per category and per month.",
        )}
      </p>
      {note ? <p className="text-sm font-medium">{note}</p> : null}
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <Label htmlFor={`${id}-currency`}>{tr("Devise du projet", "Project currency")}</Label>
          <div className="mt-1">
            <CurrencySelect id={`${id}-currency`} value={currency} onChange={setCurrency} />
          </div>
        </div>
        {surveys.length ? (
          <div className="w-full max-w-sm sm:w-72">
            <Label htmlFor={`${id}-survey`}>{tr("Enquête", "Survey")}</Label>
            <div className="mt-1">
              <SurveySelect id={`${id}-survey`} surveys={surveys} value={survey} onChange={setSurvey} describedBy={`${id}-survey-hint`} />
            </div>
          </div>
        ) : null}
        <Button type="submit" disabled={pending} tip={tr("Commencer le suivi : prévisions, dépenses, rapports", "Start tracking: planned items, expenses, reports")}>{tr("Ouvrir le budget", "Open the budget")}</Button>
      </div>
      {surveys.length ? (
        <p id={`${id}-survey-hint`} className="text-xs text-muted-foreground">
          {tr("L'enquête est reprise automatiquement dans chaque prévision et chaque dépense. Modifiable ensuite.", "The survey is filled in automatically on every planned item and expense. You can change it later.")}
        </p>
      ) : null}
    </form>
  );
}

function BudgetView({
  orgId,
  projectId,
  data,
  onChanged,
  isAdmin,
  me,
}: {
  orgId: string;
  projectId: string;
  data: ProjectBudget;
  onChanged: () => Promise<void>;
  isAdmin: boolean;
  me: string | null;
}) {
  const id = useId();
  const currency = data.budget!.currency;
  const money = useCallback((value: number) => formatMoney(value, currency), [currency]);
  const surveyNames = useMemo(() => Object.fromEntries(data.surveys.map((survey) => [survey.id, survey.title])), [data.surveys]);
  // Les récapitulatifs et l'export désignent les agents par leur pseudonyme.
  const agentLabels = useMemo(() => Object.fromEntries(data.agents.map((agent) => [agent.id, agent.pseudonym ?? agent.name])), [data.agents]);
  const summary = useMemo(() => budgetSummary(data.lines, data.expenses, surveyNames, agentLabels), [data, surveyNames, agentLabels]);
  const [confirmDialog, confirm] = useConfirm();
  const [receiptsOf, setReceiptsOf] = useState<string | null>(null);
  const receiptsByExpense = useMemo(() => {
    const map: Record<string, ProjectBudget["receipts"]> = {};
    for (const receipt of data.receipts) (map[receipt.expense_id] ??= []).push(receipt);
    return map;
  }, [data.receipts]);
  const missingReceipts = useMemo(() => expensesWithoutReceipt(data.expenses, data.receipts), [data.expenses, data.receipts]);

  async function changeCurrency(next: string) {
    const ok = await confirm({
      title: tr("Changer la devise ?", "Change the currency?"),
      body: tr(
        `Les montants ne sont pas convertis : ils s'afficheront en ${next}. À faire seulement si la devise choisie était une erreur.`,
        `Amounts are not converted: they will show in ${next}. Only do this if the chosen currency was a mistake.`,
      ),
      confirmLabel: tr("Changer la devise", "Change currency"),
    });
    if (!ok) return;
    const { error } = await setBudgetCurrency(projectId, next);
    if (error) return toast.error(budgetError(error));
    await onChanged();
  }

  async function changeSurvey(next: string) {
    const { error } = await setBudgetSurvey(projectId, next || null);
    if (error) return toast.error(budgetError(error));
    toast.success(tr("Enquête du budget enregistrée.", "Budget survey saved."));
    await onChanged();
  }

  async function remove(kind: "line" | "expense", rowId: string, label: string) {
    const ok = await confirm({
      title: kind === "line" ? tr("Supprimer cette prévision ?", "Delete this planned item?") : tr("Supprimer cette dépense ?", "Delete this expense?"),
      body:
        kind === "expense" && receiptsByExpense[rowId]?.length
          ? tr(
              `« ${label} » et ses ${receiptsByExpense[rowId].length} justificatif(s) seront supprimés. La suppression est journalisée.`,
              `“${label}” and its ${receiptsByExpense[rowId].length} receipt(s) will be deleted. The deletion is logged.`,
            )
          : tr(`« ${label} » sera supprimée. La suppression est journalisée.`, `“${label}” will be deleted. The deletion is logged.`),
      confirmLabel: tr("Supprimer", "Delete"),
      destructive: true,
    });
    if (!ok) return;
    const { error } = kind === "line" ? await deleteBudgetLine(rowId) : await deleteExpense(rowId, data.receipts);
    if (error) return toast.error(budgetError(error));
    toast.success(tr("Supprimé.", "Deleted."));
    await onChanged();
  }

  const threshold = data.budget!.approval_threshold;
  const sourceNames = useMemo(() => Object.fromEntries(data.sources.map((source) => [source.id, source.name])), [data.sources]);

  async function markPaid(expenseId: string, status: ExpenseStatus) {
    const { error } = await setExpenseStatus(expenseId, status);
    if (error) return toast.error(budgetError(error));
    toast.success(status === "paid" ? tr("Dépense marquée payée.", "Expense marked paid.") : tr("Dépense repassée en engagée.", "Expense back to committed."));
    await onChanged();
  }

  async function approve(expenseId: string, label: string) {
    const ok = await confirm({
      title: tr("Approuver cette dépense ?", "Approve this expense?"),
      body: tr(
        `Vous attestez avoir vérifié « ${label} » et ses justificatifs. L'approbation est journalisée ; toute modification du montant l'annulera.`,
        `You confirm you checked “${label}” and its receipts. The approval is logged; any change to the amount cancels it.`,
      ),
      confirmLabel: tr("Approuver", "Approve"),
    });
    if (!ok) return;
    const { error } = await approveExpense(expenseId);
    if (error) return toast.error(budgetError(error));
    toast.success(tr("Dépense approuvée.", "Expense approved."));
    await onChanged();
  }

  function download() {
    const counts = Object.fromEntries(Object.entries(receiptsByExpense).map(([expense, list]) => [expense, list.length]));
    const csv = expensesCsv(data.expenses, currency, surveyNames, agentLabels, counts);
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `depenses-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const usedPct = summary.used == null ? null : Math.round(summary.used * 100);

  return (
    <div className="space-y-6">
      <KpiStrip label={tr("Chiffres clés du budget", "Budget key figures")}>
        <Kpi label={tr("Prévu", "Planned")} value={money(summary.planned)} hint={tr(`${data.lines.length} poste(s)`, `${data.lines.length} item(s)`)} />
        <Kpi
          label={tr("Dépensé", "Spent")}
          value={money(summary.spent)}
          hint={usedPct == null ? tr("aucune prévision", "no plan yet") : tr(`${usedPct} % du prévu`, `${usedPct}% of plan`)}
          status={usedPct == null ? undefined : usedPct > 100 ? "critical" : usedPct > 90 ? "warning" : "ok"}
        />
        <Kpi label={tr("Reste", "Remaining")} value={money(summary.remaining)} status={summary.remaining < 0 ? "critical" : undefined} />
        <Kpi
          label={tr("Salaires", "Salaries")}
          value={money(summary.salaries)}
          hint={summary.salaryShare == null ? undefined : tr(`${Math.round(summary.salaryShare * 100)} % des dépenses`, `${Math.round(summary.salaryShare * 100)}% of spend`)}
        />
      </KpiStrip>

      {summary.overruns.length || summary.unplanned.length || missingReceipts.length ? (
        <div className="space-y-1 rounded-xl border border-border bg-card px-4 py-3 text-sm" role="status">
          {summary.overruns.length ? (
            <p className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-700 dark:text-rose-400" aria-hidden />
              <span>
                <span className="font-semibold">{tr("Dépassement : ", "Overrun: ")}</span>
                {summary.overruns.map(categoryLabel).join(", ")}
              </span>
            </p>
          ) : null}
          {summary.unplanned.length ? (
            <p className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
              <span>
                <span className="font-semibold">{tr("Dépenses sans prévision : ", "Unplanned spend: ")}</span>
                {summary.unplanned.map(categoryLabel).join(", ")}
              </span>
            </p>
          ) : null}
          {missingReceipts.length ? (
            <p className="flex items-start gap-2" data-testid="missing-receipts">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
              <span>
                <span className="font-semibold">{tr("Sans justificatif : ", "No receipt: ")}</span>
                {tr(
                  `${missingReceipts.length} dépense(s) pour ${money(missingReceipts.reduce((total, item) => total + item.amount, 0))}`,
                  `${missingReceipts.length} expense(s) totalling ${money(missingReceipts.reduce((total, item) => total + item.amount, 0))}`,
                )}
              </span>
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={tr("Prévu et dépensé par catégorie", "Planned and spent by category")}
          why={tr("Repérer tôt le poste qui dérape, avant la fin de la collecte.", "Spot the drifting item early, before collection ends.")}
          table={{ columns: [tr("Catégorie", "Category"), tr("Prévu", "Planned"), tr("Dépensé", "Spent")], rows: summary.byCategory.map((part) => [part.label, money(part.planned), money(part.spent)]) }}
        >
          {summary.byCategory.length ? <PlanSpendBars parts={summary.byCategory} money={money} /> : <EmptyChart>{tr("Aucun montant pour l'instant.", "No amount yet.")}</EmptyChart>}
        </ChartCard>
        {data.surveys.length ? (
          <ChartCard
            title={tr("Par enquête", "By survey")}
            why={tr("Coût de chaque enquête du projet ; « commun » pour ce qui sert à tout le projet.", "Cost of each survey in the project; “shared” for what serves the whole project.")}
            table={{ columns: [tr("Enquête", "Survey"), tr("Prévu", "Planned"), tr("Dépensé", "Spent")], rows: summary.bySurvey.map((part) => [part.label, money(part.planned), money(part.spent)]) }}
          >
            {summary.bySurvey.length ? <PlanSpendBars parts={summary.bySurvey} money={money} /> : <EmptyChart>{tr("Aucun montant pour l'instant.", "No amount yet.")}</EmptyChart>}
          </ChartCard>
        ) : null}
        <ChartCard title={tr("Dépenses par mois", "Spend by month")} why={tr("Rythme des décaissements.", "Pace of disbursements.")}>
          {summary.byMonth.length ? <RankBars rows={summary.byMonth.map((row) => ({ label: row.month, value: row.spent }))} format={money} /> : <EmptyChart>{tr("Aucune dépense.", "No expense.")}</EmptyChart>}
        </ChartCard>
        {data.agents.length ? (
          <ChartCard title={tr("Salaires par agent (pseudonyme)", "Salaries by agent (pseudonym)")} why={tr("Paiements rattachés à un enquêteur ou superviseur du projet.", "Payments linked to a project enumerator or supervisor.")}>
            {summary.byAgent.length ? <RankBars rows={summary.byAgent.map((row) => ({ label: row.label, value: row.spent }))} format={money} /> : <EmptyChart>{tr("Aucun salaire rattaché à un agent.", "No salary linked to an agent.")}</EmptyChart>}
          </ChartCard>
        ) : null}
      </div>

      {data.units && data.surveys.length ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Label htmlFor={`${id}-budget-survey`} className="mb-0 text-sm">{tr("Enquête du budget", "Budget survey")}</Label>
          <div className="w-full sm:w-72">
            <SurveySelect id={`${id}-budget-survey`} surveys={data.surveys} value={data.budget!.default_survey_id ?? ""} onChange={(next) => void changeSurvey(next)} describedBy={`${id}-budget-survey-hint`} />
          </div>
          <p id={`${id}-budget-survey-hint`} className="text-xs text-muted-foreground">
            {tr("Reprise automatiquement dans les nouvelles prévisions et dépenses.", "Filled in automatically on new planned items and expenses.")}
          </p>
        </div>
      ) : null}
      <LineForm orgId={orgId} projectId={projectId} data={data} money={money} onAdded={onChanged} />
      <section aria-labelledby={`${id}-lines`} className="space-y-2">
        <h3 id={`${id}-lines`} className="text-base font-semibold">{tr("Prévisions", "Planned items")}</h3>
        {data.lines.length ? (
          <div className="overflow-x-auto rounded-xl border border-border bg-card" tabIndex={0} role="region" aria-label={tr("Tableau des prévisions", "Planned items table")}>
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b border-border">
                  <th scope="col" className="px-4 py-2 font-semibold">{tr("Poste", "Item")}</th>
                  <th scope="col" className="px-3 py-2 font-semibold">{tr("Unité 1", "Unit 1")}</th>
                  {data.surveys.length ? <th scope="col" className="px-3 py-2 font-semibold">{tr("Enquête", "Survey")}</th> : null}
                  {data.finance ? <th scope="col" className="px-3 py-2 font-semibold">{tr("Source · période", "Source · period")}</th> : null}
                  <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("Quantité × coût", "Quantity × cost")}</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("Coût total", "Total cost")}</th>
                  <th scope="col" className="px-4 py-2"><span className="sr-only">{tr("Actions", "Actions")}</span></th>
                </tr>
              </thead>
              <tbody>
                {data.lines.map((line) => (
                  <tr key={line.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-2">{line.label}</td>
                    <td className="px-3 py-2">{categoryLabel(line.category)}</td>
                    {data.surveys.length ? <td className="px-3 py-2 text-muted-foreground">{line.survey_id ? (surveyNames[line.survey_id] ?? "—") : tr("Commun", "Shared")}</td> : null}
                    {data.finance ? (
                      <td className="px-3 py-2 text-xs text-muted-foreground">
                        {[line.funding_id ? sourceNames[line.funding_id] : tr("Sans source", "No source"), line.starts_on ? `${line.starts_on} → ${line.ends_on ?? "…"}` : tr("période du projet", "project period")].join(" · ")}
                      </td>
                    ) : null}
                    <td className="px-3 py-2 text-right tabular-nums">{quantityLabel(line)} × {money(line.unit_cost)}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{money(line.amount)}</td>
                    <td className="px-4 py-2 text-right">
                      <Button size="sm" variant="ghost" tip={tr("Supprimer cette prévision, après confirmation", "Delete this planned item, after confirmation")} onClick={() => void remove("line", line.id, line.label)} aria-label={tr(`Supprimer ${line.label}`, `Delete ${line.label}`)}>
                        <Trash2 aria-hidden />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{tr("Aucune prévision : ajoutez les postes attendus ci-dessus.", "No planned item: add the expected items above.")}</p>
        )}
      </section>

      <ExpenseForm orgId={orgId} projectId={projectId} data={data} onAdded={onChanged} />
      <section aria-labelledby={`${id}-expenses`} className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h3 id={`${id}-expenses`} className="text-base font-semibold">{tr("Dépenses", "Expenses")}</h3>
          <div className="flex items-end gap-2">
            <Label htmlFor={`${id}-cur`} className="pb-3 text-xs text-muted-foreground">{tr("Devise", "Currency")}</Label>
            <CurrencySelect id={`${id}-cur`} value={currency} onChange={(next) => void changeCurrency(next)} />
            <Button
              variant="outline"
              disabled={!data.expenses.length}
              onClick={download}
              tip={
                data.expenses.length
                  ? tr(
                      "Télécharger toutes les dépenses du projet (date, montant, enquête, bénéficiaire…) dans un fichier CSV, à ouvrir avec Excel",
                      "Download all the project's expenses (date, amount, survey, payee…) as a CSV file, to open in Excel",
                    )
                  : tr(
                      "Télécharge la liste des dépenses pour Excel. Disponible dès la première dépense enregistrée.",
                      "Downloads the list of expenses for Excel. Available once the first expense is recorded.",
                    )
              }
            >
              <Download aria-hidden />
              {tr("Exporter les dépenses (CSV)", "Export expenses (CSV)")}
            </Button>
          </div>
        </div>
        {data.expenses.length ? (
          <div className="overflow-x-auto rounded-xl border border-border bg-card" tabIndex={0} role="region" aria-label={tr("Tableau des dépenses", "Expenses table")}>
            <table className="w-full min-w-[48rem] text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b border-border">
                  <th scope="col" className="px-4 py-2 font-semibold">{tr("Date", "Date")}</th>
                  <th scope="col" className="px-3 py-2 font-semibold">{tr("Libellé", "Label")}</th>
                  <th scope="col" className="px-3 py-2 font-semibold">{tr("Catégorie", "Category")}</th>
                  {data.surveys.length ? <th scope="col" className="px-3 py-2 font-semibold">{tr("Enquête", "Survey")}</th> : null}
                  <th scope="col" className="px-3 py-2 font-semibold">{tr("Agent", "Agent")}</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("Montant", "Amount")}</th>
                  {data.finance ? <th scope="col" className="px-3 py-2 font-semibold">{tr("Statut", "Status")}</th> : null}
                  <th scope="col" className="px-3 py-2 font-semibold">{tr("Justificatifs", "Receipts")}</th>
                  <th scope="col" className="px-4 py-2"><span className="sr-only">{tr("Actions", "Actions")}</span></th>
                </tr>
              </thead>
              <tbody>
                {data.expenses.map((expense) => (
                  <Fragment key={expense.id}>
                  <tr className="border-b border-border last:border-0">
                    <td className="px-4 py-2 whitespace-nowrap tabular-nums">{expense.spent_on}</td>
                    <td className="px-3 py-2">
                      {expense.label}
                      {expense.payee || expense.reference ? (
                        <span className="block text-xs text-muted-foreground">{[expense.payee, expense.reference && tr(`pièce ${expense.reference}`, `ref ${expense.reference}`)].filter(Boolean).join(" · ")}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">{categoryLabel(expense.category)}</td>
                    {data.surveys.length ? <td className="px-3 py-2 text-muted-foreground">{expense.survey_id ? (surveyNames[expense.survey_id] ?? "—") : tr("Commun", "Shared")}</td> : null}
                    <td className="px-3 py-2 font-mono text-xs">{expense.field_agent_id ? (agentLabels[expense.field_agent_id] ?? "—") : ""}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {money(expense.amount)}
                      {expense.funding_id && sourceNames[expense.funding_id] ? <span className="block text-xs font-normal text-muted-foreground">{sourceNames[expense.funding_id]}</span> : null}
                    </td>
                    {data.finance ? (
                      <td className="px-3 py-2">
                        <ExpenseStatusCell
                          expense={expense}
                          threshold={threshold}
                          canApprove={isAdmin && !!me && expense.created_by !== me}
                          onPaid={() => void markPaid(expense.id, "paid")}
                          onApprove={() => void approve(expense.id, expense.label)}
                        />
                      </td>
                    ) : null}
                    <td className="px-3 py-2">
                      <ReceiptsToggle
                        count={receiptsByExpense[expense.id]?.length ?? 0}
                        open={receiptsOf === expense.id}
                        label={expense.label}
                        controls={`${id}-receipts-${expense.id}`}
                        onToggle={() => setReceiptsOf(receiptsOf === expense.id ? null : expense.id)}
                      />
                    </td>
                    <td className="px-4 py-2 text-right">
                      <Button size="sm" variant="ghost" tip={tr("Supprimer cette dépense et ses justificatifs, après confirmation", "Delete this expense and its receipts, after confirmation")} onClick={() => void remove("expense", expense.id, expense.label)} aria-label={tr(`Supprimer ${expense.label}`, `Delete ${expense.label}`)}>
                        <Trash2 aria-hidden />
                      </Button>
                    </td>
                  </tr>
                  {receiptsOf === expense.id && (
                    <tr id={`${id}-receipts-${expense.id}`} className="border-b border-border last:border-0">
                      <td colSpan={9} className="px-4 pb-3">
                        <ReceiptsPanel
                          target={{ org: orgId, project: projectId, expense: expense.id }}
                          label={expense.label}
                          receipts={receiptsByExpense[expense.id] ?? []}
                          onChanged={onChanged}
                          onClose={() => setReceiptsOf(null)}
                        />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{tr("Aucune dépense enregistrée.", "No expense recorded.")}</p>
        )}
      </section>
      {confirmDialog}
    </div>
  );
}

function ExpenseStatusCell({
  expense,
  threshold,
  canApprove,
  onPaid,
  onApprove,
}: {
  expense: ProjectBudget["expenses"][number];
  threshold: number | null;
  canApprove: boolean;
  onPaid: () => void;
  onApprove: () => void;
}) {
  const committed = (expense.status ?? "paid") === "committed";
  const needsApproval = threshold != null && expense.amount >= threshold;
  return (
    <div className="flex flex-col items-start gap-1 text-xs">
      {committed ? (
        <>
          <StatusPill status="info" label={tr("Engagée", "Committed")} />
          <Button size="sm" variant="outline" tip={tr("Indiquer que cette dépense a été réglée : elle sort de la trésorerie", "Record that this expense has been settled: it leaves the cash balance")} onClick={onPaid} aria-label={tr(`Marquer payée : ${expense.label}`, `Mark paid: ${expense.label}`)}>
            <CheckCircle2 aria-hidden />
            {tr("Payée", "Paid")}
          </Button>
        </>
      ) : (
        <span className="text-muted-foreground">{tr("Payée", "Paid")}</span>
      )}
      {expense.approved_at ? (
        <StatusPill status="ok" label={tr("Approuvée", "Approved")} />
      ) : needsApproval ? (
        canApprove ? (
          <Button size="sm" variant="outline" tip={tr("Attester que la dépense et ses justificatifs ont été vérifiés", "Confirm that the expense and its receipts have been checked")} onClick={onApprove} aria-label={tr(`Approuver : ${expense.label}`, `Approve: ${expense.label}`)}>
            <BadgeCheck aria-hidden />
            {tr("Approuver", "Approve")}
          </Button>
        ) : (
          <StatusPill status="warning" label={tr("À approuver", "To approve")} />
        )
      ) : null}
    </div>
  );
}

/** Deux barres par ligne : prévu (contour) et dépensé (plein) ; dépassement signalé en clair. */
function PlanSpendBars({ parts, money }: { parts: Part[]; money: (value: number) => string }) {
  const max = Math.max(...parts.map((part) => Math.max(part.planned, part.spent)), 1);
  return (
    <ul className="space-y-3">
      <li className="flex gap-4 text-xs text-muted-foreground" aria-hidden>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm border-2 border-[var(--series-1)]" />{tr("Prévu", "Planned")}</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[var(--series-2)]" />{tr("Dépensé", "Spent")}</span>
      </li>
      {parts.map((part) => {
        const over = part.planned > 0 && part.spent > part.planned;
        return (
          <li key={part.key} className="space-y-1 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="truncate" title={part.label}>{part.label}</span>
              <span className="text-xs tabular-nums">
                <span className="font-semibold">{money(part.spent)}</span>
                <span className="text-muted-foreground"> / {money(part.planned)}</span>
                {over ? <span className="ml-2"><StatusPill status="critical" label={tr("dépassé", "over")} /></span> : null}
              </span>
            </div>
            <span className="block h-2 rounded-full border border-[var(--series-1)]" style={{ width: `${(part.planned / max) * 100}%`, minWidth: part.planned ? 4 : 0 }} aria-hidden />
            <span className="block h-2 rounded-full bg-[var(--series-2)]" style={{ width: `${(part.spent / max) * 100}%`, minWidth: part.spent ? 4 : 0 }} aria-hidden />
          </li>
        );
      })}
    </ul>
  );
}

function SurveySelect({ id, surveys, value, onChange, describedBy }: { id: string; surveys: ProjectBudget["surveys"]; value: string; onChange: (value: string) => void; describedBy?: string }) {
  return (
    <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={selectClass} aria-describedby={describedBy}>
      <option value="">{tr("Commun au projet", "Shared by the project")}</option>
      {surveys.map((survey) => (
        <option key={survey.id} value={survey.id}>{survey.title}</option>
      ))}
    </select>
  );
}

function SourceSelect({ id, data, value, onChange, emptyLabel }: { id: string; data: ProjectBudget; value: string; onChange: (value: string) => void; emptyLabel?: string }) {
  return (
    <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={selectClass}>
      <option value="">{emptyLabel ?? tr("Aucune source", "No source")}</option>
      {data.sources.map((source) => (
        <option key={source.id} value={source.id}>{source.name}</option>
      ))}
    </select>
  );
}

function CategorySelect({ id, units, value, onChange }: { id: string; /** Personne, forfait, litre, pièce proposés. */ units: boolean; value: BudgetCategory; onChange: (value: BudgetCategory) => void }) {
  const options = BUDGET_CATEGORIES.filter((category) => !BUDGET_UNITS.includes(category as BudgetUnit)).map((category) => (
    <option key={category} value={category}>{categoryLabel(category)}</option>
  ));
  return (
    <select id={id} value={value} onChange={(event) => onChange(event.target.value as BudgetCategory)} className={selectClass}>
      {units ? (
        <>
          <optgroup label={tr("Unités", "Units")}>
            {BUDGET_UNITS.map((unit) => (
              <option key={unit} value={unit}>{categoryLabel(unit)}</option>
            ))}
          </optgroup>
          <optgroup label={tr("Catégories", "Categories")}>{options}</optgroup>
        </>
      ) : (
        options
      )}
    </select>
  );
}

function LineForm({ orgId, projectId, data, money, onAdded }: { orgId: string; projectId: string; data: ProjectBudget; money: (value: number) => string; onAdded: () => Promise<void> }) {
  const id = useId();
  const [category, setCategory] = useState<BudgetCategory>(data.units ? "person" : "salary");
  const [label, setLabel] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [duration, setDuration] = useState("");
  const [durationUnit, setDurationUnit] = useState<DurationUnit>("day");
  const [unitCost, setUnitCost] = useState("");
  const [survey, setSurvey] = useState("");
  const [source, setSource] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [pending, setPending] = useState(false);
  const units = parseAmount(quantity);
  // Fréquence 2 facultative : vide = Fréquence 1 seule (matériel, forfait…).
  const time = data.durations && duration.trim() ? parseAmount(duration) : null;
  const badTime = data.durations && duration.trim() !== "" && (time == null || time <= 0);
  const q = units == null || badTime ? null : lineQuantity(units, time);
  const cost = parseAmount(unitCost);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!label.trim() || q == null || q <= 0 || cost == null) return toast.error(tr("Renseignez le poste, la fréquence 1 et un coût. La fréquence 2, si elle est remplie, doit être positive.", "Fill in the item, frequency 1 and a cost. Frequency 2, if filled in, must be positive."));
    if (startsOn && endsOn && endsOn < startsOn) return toast.error(tr("La fin de la période précède son début.", "The period ends before it starts."));
    setPending(true);
    const finance = data.finance ? { funding_id: source || null, starts_on: startsOn || null, ends_on: endsOn || startsOn || null } : {};
    const { error } = await addBudgetLine(orgId, projectId, { category, label: label.trim(), quantity: q, unit_cost: cost, survey_id: data.units ? data.budget!.default_survey_id : survey || null, ...finance, ...(time != null ? { units, duration: time, duration_unit: durationUnit } : {}) });
    setPending(false);
    if (error) return toast.error(budgetError(error));
    setLabel("");
    setUnitCost("");
    setQuantity("1");
    setDuration("");
    toast.success(tr("Prévision ajoutée.", "Planned item added."));
    await onAdded();
  }

  const planned = time != null && q != null && units != null && cost != null ? `${quantityLabel({ category, quantity: q, units, duration: time, duration_unit: durationUnit })} × ${money(cost)}.` : "";

  return (
    <form onSubmit={submit} aria-labelledby={`${id}-title`} className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h3 id={`${id}-title`} className="text-base font-semibold">{tr("Ajouter une prévision", "Add a planned item")}</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <div className="lg:col-span-2">
          <Label htmlFor={`${id}-label`}>{tr("Poste", "Item")}</Label>
          <Input id={`${id}-label`} maxLength={160} placeholder={tr("Ex. Enquêteurs", "E.g. Enumerators")} value={label} onChange={(event) => setLabel(event.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${id}-category`}>{tr("Unité 1", "Unit 1")}</Label>
          <CategorySelect id={`${id}-category`} units={data.units} value={category} onChange={setCategory} />
        </div>
        {data.surveys.length && !data.units ? (
          <div>
            <Label htmlFor={`${id}-survey`}>{tr("Enquête", "Survey")}</Label>
            <SurveySelect id={`${id}-survey`} surveys={data.surveys} value={survey} onChange={setSurvey} />
          </div>
        ) : null}
        <div>
          <Label htmlFor={`${id}-qty`}>{tr("Fréquence 1", "Frequency 1")}</Label>
          <Input id={`${id}-qty`} inputMode="decimal" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
        </div>
        {data.durations ? (
          <>
            <div>
              <Label htmlFor={`${id}-unit2`}>{tr("Unité 2", "Unit 2")}</Label>
              <select id={`${id}-unit2`} value={durationUnit} onChange={(event) => setDurationUnit(event.target.value as DurationUnit)} className={selectClass}>
                {(data.units ? DURATION_UNITS : TIME_UNITS).map((unit) => (
                  <option key={unit} value={unit}>{durationLabel(unit)}</option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor={`${id}-duration`}>{tr("Fréquence 2", "Frequency 2")}</Label>
              <Input id={`${id}-duration`} inputMode="decimal" placeholder={tr("Facultatif", "Optional")} value={duration} onChange={(event) => setDuration(event.target.value)} />
            </div>
          </>
        ) : null}
        <div>
          <Label htmlFor={`${id}-cost`}>{tr("Coût unitaire", "Unit cost")}</Label>
          <Input id={`${id}-cost`} inputMode="decimal" value={unitCost} onChange={(event) => setUnitCost(event.target.value)} />
        </div>
        {data.finance ? (
          <>
            <div className="lg:col-span-2">
              <Label htmlFor={`${id}-source`}>{tr("Financé par", "Funded by")}</Label>
              <SourceSelect id={`${id}-source`} data={data} value={source} onChange={setSource} />
            </div>
            <div>
              <Label htmlFor={`${id}-start`}>{tr("Décaissé à partir du", "Disbursed from")}</Label>
              <Input id={`${id}-start`} type="date" value={startsOn} onChange={(event) => setStartsOn(event.target.value)} aria-describedby={`${id}-period-hint`} />
            </div>
            <div>
              <Label htmlFor={`${id}-end`}>{tr("Jusqu'au", "Until")}</Label>
              <Input id={`${id}-end`} type="date" value={endsOn} onChange={(event) => setEndsOn(event.target.value)} aria-describedby={`${id}-period-hint`} />
            </div>
            <p id={`${id}-period-hint`} className="text-xs text-muted-foreground sm:col-span-full">
              {tr("Sans dates, le montant est réparti sur toute la durée du projet.", "Without dates, the amount is spread over the whole project.")}
            </p>
          </>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {q != null && cost != null ? tr(`${planned} Coût total : ${money(lineAmount(q, cost))}`, `${planned} Total cost: ${money(lineAmount(q, cost))}`) : null}
        </p>
        <Button type="submit" disabled={pending} tip={tr("Ajouter ce poste au budget prévu", "Add this item to the planned budget")}>
          <Plus aria-hidden />
          {tr("Ajouter la prévision", "Add planned item")}
        </Button>
      </div>
    </form>
  );
}

function ExpenseForm({ orgId, projectId, data, onAdded }: { orgId: string; projectId: string; data: ProjectBudget; onAdded: () => Promise<void> }) {
  const id = useId();
  const [category, setCategory] = useState<BudgetCategory>("salary");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [spentOn, setSpentOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [survey, setSurvey] = useState("");
  const [line, setLine] = useState("");
  const [agent, setAgent] = useState("");
  const [payee, setPayee] = useState("");
  const [reference, setReference] = useState("");
  const [source, setSource] = useState("");
  const [status, setStatus] = useState<ExpenseStatus>("paid");
  const [files, setFiles] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);

  const planned = data.lines.find((item) => item.id === line);

  // La dépense suit sa prévision : même catégorie, pour que prévu et dépensé se comparent.
  function chooseLine(next: string) {
    setLine(next);
    const item = data.lines.find((entry) => entry.id === next);
    if (item) setCategory(item.category);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = parseAmount(amount);
    if (!label.trim() || value == null || value <= 0) return toast.error(tr("Renseignez un libellé et un montant positif.", "Fill in a label and a positive amount."));
    setPending(true);
    const { error, id: created } = await addExpense(orgId, projectId, {
      category,
      label: label.trim(),
      amount: value,
      spent_on: spentOn,
      // Enquête de la prévision choisie, sinon celle du budget.
      survey_id: data.units ? (planned ? planned.survey_id : data.budget!.default_survey_id) : survey || null,
      line_id: line || null,
      field_agent_id: agent || null,
      payee: payee.trim() || null,
      reference: reference.trim() || null,
      ...(data.finance ? { funding_id: source || (planned?.funding_id ?? null), status } : {}),
    });
    if (error || !created) {
      setPending(false);
      return toast.error(budgetError(error));
    }
    const chosen = files;
    setLabel("");
    setAmount("");
    setPayee("");
    setReference("");
    setFiles([]);
    if (fileInput.current) fileInput.current.value = "";
    const attached = chosen.length ? await attachReceipts({ org: orgId, project: projectId, expense: created }, chosen, 0) : 0;
    setPending(false);
    toast.success(
      attached
        ? tr(`Dépense enregistrée avec ${attached} justificatif(s).`, `Expense recorded with ${attached} receipt(s).`)
        : tr("Dépense enregistrée.", "Expense recorded."),
    );
    await onAdded();
  }

  return (
    <form onSubmit={submit} aria-labelledby={`${id}-title`} className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h3 id={`${id}-title`} className="text-base font-semibold">{tr("Enregistrer une dépense", "Record an expense")}</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-2">
          <Label htmlFor={`${id}-label`}>{tr("Libellé", "Label")}</Label>
          <Input id={`${id}-label`} maxLength={160} placeholder={tr("Ex. Salaire semaine 1", "E.g. Week 1 salary")} value={label} onChange={(event) => setLabel(event.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${id}-amount`}>{tr(`Montant (${data.budget!.currency})`, `Amount (${data.budget!.currency})`)}</Label>
          <Input id={`${id}-amount`} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${id}-date`}>{tr("Date", "Date")}</Label>
          <Input id={`${id}-date`} type="date" value={spentOn} onChange={(event) => setSpentOn(event.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${id}-category`}>{tr("Catégorie", "Category")}</Label>
          <CategorySelect id={`${id}-category`} units={data.units} value={category} onChange={setCategory} />
        </div>
        {data.surveys.length && !data.units ? (
          <div>
            <Label htmlFor={`${id}-survey`}>{tr("Enquête", "Survey")}</Label>
            <SurveySelect id={`${id}-survey`} surveys={data.surveys} value={survey} onChange={setSurvey} />
          </div>
        ) : null}
        <div>
          <Label htmlFor={`${id}-line`}>{tr("Prévision (facultatif)", "Planned item (optional)")}</Label>
          <select id={`${id}-line`} value={line} onChange={(event) => chooseLine(event.target.value)} className={selectClass}>
            <option value="">{tr("Aucune", "None")}</option>
            {data.lines.map((item) => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </select>
        </div>
        {data.agents.length ? (
          <div>
            <Label htmlFor={`${id}-agent`}>{tr("Agent de terrain (facultatif)", "Field agent (optional)")}</Label>
            <select id={`${id}-agent`} value={agent} onChange={(event) => setAgent(event.target.value)} className={selectClass}>
              <option value="">{tr("Aucun", "None")}</option>
              {data.agents.map((item) => (
                <option key={item.id} value={item.id}>{item.pseudonym ? `${item.pseudonym} · ${item.name}` : item.name}</option>
              ))}
            </select>
          </div>
        ) : null}
        <div>
          <Label htmlFor={`${id}-payee`}>{tr("Bénéficiaire (facultatif)", "Payee (optional)")}</Label>
          <Input id={`${id}-payee`} maxLength={160} value={payee} onChange={(event) => setPayee(event.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${id}-ref`}>{tr("N° de pièce (facultatif)", "Receipt no. (optional)")}</Label>
          <Input id={`${id}-ref`} maxLength={80} value={reference} onChange={(event) => setReference(event.target.value)} />
        </div>
        {data.finance ? (
          <>
            <div>
              <Label htmlFor={`${id}-source`}>{tr("Imputée à", "Charged to")}</Label>
              <SourceSelect id={`${id}-source`} data={data} value={source} onChange={setSource} emptyLabel={tr("Source de la prévision, sinon aucune", "Planned item's source, else none")} />
            </div>
            <div>
              <Label htmlFor={`${id}-status`}>{tr("Statut", "Status")}</Label>
              <select id={`${id}-status`} value={status} onChange={(event) => setStatus(event.target.value as ExpenseStatus)} className={selectClass} aria-describedby={`${id}-status-hint`}>
                <option value="paid">{tr("Payée", "Paid")}</option>
                <option value="committed">{tr("Engagée (commande, contrat, à payer)", "Committed (order, contract, to pay)")}</option>
              </select>
            </div>
            <p id={`${id}-status-hint`} className="self-end pb-1 text-xs text-muted-foreground sm:col-span-2">
              {tr("Une dépense engagée réserve le budget sans sortir de trésorerie, jusqu'à son paiement.", "A committed expense reserves budget without leaving cash, until it is paid.")}
            </p>
          </>
        ) : null}
        <div className="sm:col-span-2 lg:col-span-4">
          <Label htmlFor={`${id}-files`}>{tr("Pièces justificatives (facultatif)", "Receipts (optional)")}</Label>
          <input
            ref={fileInput}
            id={`${id}-files`}
            type="file"
            multiple
            accept={RECEIPT_ACCEPT}
            aria-describedby={`${id}-files-hint`}
            onChange={(event) => {
              const picked = [...(event.target.files ?? [])];
              const refused = picked.map((file) => [file, receiptProblem(file)] as const).filter(([, problem]) => problem);
              for (const [file, problem] of refused) toast.error(`${file.name} : ${problem}`);
              setFiles(picked.filter((file) => !receiptProblem(file)).slice(0, RECEIPTS_PER_EXPENSE));
            }}
            className="mt-1 block w-full text-sm file:mr-3 file:min-h-10 file:rounded-lg file:border file:border-border file:bg-background file:px-3 file:text-sm file:font-semibold hover:file:bg-muted"
          />
          <p id={`${id}-files-hint`} className="mt-1 text-xs text-muted-foreground">
            {files.length
              ? tr(`${files.length} fichier(s) : ${files.map((file) => file.name).join(", ")}`, `${files.length} file(s): ${files.map((file) => file.name).join(", ")}`)
              : tr("Facture, reçu ou photo du bon de caisse · PDF, JPEG, PNG, WebP · 10 Mo au plus, 10 pièces", "Invoice, receipt or photo of the cash voucher · PDF, JPEG, PNG, WebP · 10 MB max, 10 files")}
          </p>
        </div>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} tip={tr("Enregistrer cette dépense et la déduire du budget", "Record this expense and deduct it from the budget")}>
          <Plus aria-hidden />
          {tr("Enregistrer la dépense", "Record expense")}
        </Button>
      </div>
    </form>
  );
}
