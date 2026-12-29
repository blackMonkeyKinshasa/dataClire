"use client";

import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CheckCircle2, Download, FileSpreadsheet, FileText, ImagePlus, Plus, Printer, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ChartCard, EmptyChart, Kpi, KpiStrip, SERIES } from "@/components/monitoring/charts";
import { StatusPill, type Status } from "@/components/monitoring/ui";
import { parseAmount } from "@/lib/budget/budget";
import {
  FUNDING_KINDS,
  formatDate,
  formatPercent,
  fundingKindLabel,
  monthLabel,
  type AlertLevel,
  type FinanceAnalysis,
  type FundingKind,
} from "@/lib/budget/finance";
import {
  FINANCE_REPORTS,
  financeReportModel,
  PERIODLESS_REPORTS,
  levelLabel,
  portfolioReportModel,
  reportKindHint,
  reportKindLabel,
  type FinanceReportKind,
} from "@/lib/budget/finance-report";
import {
  addFundingSource,
  addTranche,
  budgetError,
  budgetProjects,
  currentUserName,
  deleteFundingSource,
  deleteTranche,
  loadProjectBudget,
  receiveTranche,
  setBudgetSettings,
  type ProjectBudget,
} from "@/lib/budget/client";
import { financeAnalysis } from "@/lib/budget/finance";
import { reportDocx, reportXlsx, type ReportImage, type ReportModel } from "@/lib/engine/report-export";
import { reportLogo, reportLogoFromUrl } from "@/lib/engine/report-logo";
import { orgLogoPath, orgLogoUrl } from "@/lib/organisations/logo";
import { printReportHtml, reportPrintHtml } from "@/lib/engine/report-print";
import { formatNumber, tr } from "@/lib/i18n";
import { cn, downloadBlob } from "@/lib/utils";

const selectClass = "h-11 w-full rounded-lg border border-input bg-card px-3 text-sm";
const GRID = "var(--border)";
const tick = { fontSize: 11, fill: "var(--muted-foreground)" };

const LEVEL_STATUS: Record<AlertLevel, Status> = { critical: "critical", warning: "warning", info: "info" };

export const today = () => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Pilotage : indicateurs, alertes et actions, trésorerie
// ---------------------------------------------------------------------------

export function FinancePilot({ analysis: a, money }: { analysis: FinanceAnalysis; money: (value: number) => string }) {
  const gap = a.execution != null && a.elapsed != null ? a.execution - a.elapsed : null;
  const asOfMonth = a.asOf.slice(0, 7);
  const cashData = a.cashflow.map((row) => ({
    month: row.month,
    balance: row.balance,
    projected: row.projected,
    planned: row.cumulativePlanned,
    paid: row.cumulativePaid,
  }));
  return (
    <div className="space-y-6">
      <KpiStrip label={tr("Indicateurs de pilotage", "Management indicators")}>
        <Kpi
          label={tr("Exécution", "Execution")}
          value={formatPercent(a.execution)}
          hint={
            a.elapsed == null
              ? tr("payé / prévu · dates du projet à saisir", "paid / planned · set project dates")
              : tr(`payé / prévu · ${formatPercent(a.elapsed)} du temps écoulé`, `paid / planned · ${formatPercent(a.elapsed)} of time elapsed`)
          }
          status={gap == null ? undefined : gap > 0.15 || gap < -0.25 ? "warning" : "ok"}
        />
        <Kpi
          label={tr("Disponible", "Available")}
          value={money(a.available)}
          hint={tr(`après ${money(a.committed)} d'engagements`, `after ${money(a.committed)} of commitments`)}
          status={a.available < 0 ? "critical" : undefined}
        />
        <Kpi
          label={tr("Trésorerie", "Cash")}
          value={money(a.cash)}
          hint={
            a.runOutDate
              ? tr(
                  `reçu − payé · tient jusqu'au ${formatDate(a.runOutDate)} au rythme actuel`,
                  `received − paid · lasts until ${formatDate(a.runOutDate)} at current pace`,
                )
              : tr(`reçu − payé · ${money(a.toReceive)} à recevoir`, `received − paid · ${money(a.toReceive)} to receive`)
          }
          status={a.cash < 0 ? "critical" : a.firstNegative ? "warning" : undefined}
        />
        <Kpi
          label={tr("Coût final estimé", "Estimated final cost")}
          value={a.forecast == null ? "—" : money(a.forecast)}
          hint={
            a.forecast == null
              ? tr("disponible après 15 % du temps écoulé", "available after 15% of time elapsed")
              : tr(`tendance · prévu ${money(a.planned)}`, `trend · planned ${money(a.planned)}`)
          }
          status={a.forecast == null ? undefined : a.forecast > a.planned * 1.05 ? "warning" : "ok"}
        />
      </KpiStrip>

      <section aria-labelledby="finance-alerts" className="space-y-2">
        <h3 id="finance-alerts" className="text-base font-semibold">
          {tr("Alertes et actions recommandées", "Alerts and recommended actions")}
        </h3>
        {a.alerts.length ? (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card" data-testid="finance-alerts">
            {a.alerts.map((alert) => (
              <li key={alert.code} className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[8.5rem_1fr]">
                <StatusPill status={LEVEL_STATUS[alert.level]} label={levelLabel(alert.level)} />
                <div className="space-y-0.5">
                  <p className="font-semibold">{alert.title}</p>
                  <p className="text-muted-foreground">{alert.detail}</p>
                  <p>
                    <span className="font-semibold">{tr("Action : ", "Action: ")}</span>
                    {alert.action}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm">
            <CheckCircle2 className="size-4 text-emerald-700 dark:text-emerald-400" aria-hidden />
            {tr("Aucune alerte : budget, trésorerie et contrôles sont en ordre.", "No alert: budget, cash and controls are in order.")}
          </p>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={tr("Trésorerie mois par mois", "Cash month by month")}
          why={tr(
            "Solde réel jusqu'à aujourd'hui, puis projeté si le plan et l'échéancier des versements se réalisent.",
            "Actual balance to date, then projected if the plan and the payment schedule hold.",
          )}
          table={{
            columns: [tr("Mois", "Month"), tr("Solde réel", "Actual"), tr("Solde projeté", "Projected")],
            rows: a.cashflow.map((row) => [
              monthLabel(row.month),
              row.balance == null ? "—" : money(row.balance),
              row.projected == null ? "—" : money(row.projected),
            ]),
          }}
        >
          {a.cashflow.length > 1 ? (
            <MonthLines
              data={cashData}
              keys={[
                { key: "balance", label: tr("Solde réel", "Actual balance") },
                { key: "projected", label: tr("Solde projeté", "Projected balance"), dashed: true },
              ]}
              money={money}
              marker={asOfMonth}
              zero
            />
          ) : (
            <EmptyChart>{tr("Saisissez les dates du projet et l'échéancier des versements.", "Enter the project dates and the payment schedule.")}</EmptyChart>
          )}
        </ChartCard>
        <ChartCard
          title={tr("Courbe d'exécution : prévu et payé cumulés", "Execution curve: cumulative planned and paid")}
          why={tr(
            "Le payé sous le prévu signale un retard d'activité ; au-dessus, une dépense en avance ou une dérive.",
            "Paid below plan signals delayed activity; above, early spending or drift.",
          )}
          table={{
            columns: [tr("Mois", "Month"), tr("Prévu cumulé", "Cumulative plan"), tr("Payé cumulé", "Cumulative paid")],
            rows: a.cashflow.map((row) => [monthLabel(row.month), money(row.cumulativePlanned), row.cumulativePaid == null ? "—" : money(row.cumulativePaid)]),
          }}
        >
          {a.cashflow.length > 1 && a.planned > 0 ? (
            <MonthLines
              data={cashData}
              keys={[
                { key: "planned", label: tr("Prévu cumulé", "Cumulative plan"), dashed: true },
                { key: "paid", label: tr("Payé cumulé", "Cumulative paid") },
              ]}
              money={money}
              marker={asOfMonth}
            />
          ) : (
            <EmptyChart>{tr("Ajoutez des prévisions avec une période pour tracer le plan.", "Add planned items with a period to draw the plan.")}</EmptyChart>
          )}
        </ChartCard>
      </div>
    </div>
  );
}

function MonthLines({
  data,
  keys,
  money,
  marker,
  zero,
}: {
  data: Array<Record<string, unknown>>;
  keys: Array<{ key: string; label: string; dashed?: boolean }>;
  money: (value: number) => string;
  marker?: string;
  zero?: boolean;
}) {
  const compact = (value: number) => formatNumber(value, { notation: "compact", maximumFractionDigits: 1 });
  return (
    <div style={{ height: 240 }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="3 3" />
          <XAxis
            dataKey="month"
            tickFormatter={(month) => monthLabel(String(month))}
            tick={tick}
            tickLine={false}
            axisLine={{ stroke: GRID }}
            minTickGap={24}
          />
          <YAxis tick={tick} tickLine={false} axisLine={false} width={52} tickFormatter={compact} />
          <Tooltip
            labelFormatter={(month) => monthLabel(String(month))}
            formatter={(value, name) => [typeof value === "number" ? money(value) : "—", name]}
            contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--foreground)", fontSize: 12 }}
          />
          <Legend verticalAlign="top" align="left" height={28} iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
          {zero ? <ReferenceLine y={0} stroke="var(--muted-foreground)" /> : null}
          {marker ? (
            <ReferenceLine
              x={marker}
              stroke="var(--muted-foreground)"
              strokeDasharray="2 4"
              label={{ value: tr("aujourd'hui", "today"), position: "insideTopLeft", fontSize: 11, fill: "var(--muted-foreground)" }}
            />
          ) : null}
          {keys.map((key, index) => (
            <Line
              key={key.key}
              type="monotone"
              dataKey={key.key}
              name={key.label}
              stroke={SERIES[index]}
              strokeWidth={2}
              strokeDasharray={key.dashed ? "6 4" : undefined}
              dot={false}
              activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Financement : sources et échéancier des versements
// ---------------------------------------------------------------------------

export function FundingPanel({
  orgId,
  projectId,
  data,
  analysis: a,
  money,
  onChanged,
}: {
  orgId: string;
  projectId: string;
  data: ProjectBudget;
  analysis: FinanceAnalysis;
  money: (value: number) => string;
  onChanged: () => Promise<void>;
}) {
  const id = useId();
  const [confirmDialog, confirm] = useConfirm();
  const [receiving, setReceiving] = useState<string | null>(null);

  async function removeSource(sourceId: string, name: string) {
    const count = data.tranches.filter((tranche) => tranche.funding_id === sourceId).length;
    const ok = await confirm({
      title: tr("Supprimer cette source ?", "Delete this source?"),
      body: tr(
        `« ${name} » et ses ${count} versement(s) seront supprimés. Les prévisions et dépenses restent, sans source. La suppression est journalisée.`,
        `“${name}” and its ${count} payment(s) will be deleted. Planned items and expenses stay, without a source. The deletion is logged.`,
      ),
      confirmLabel: tr("Supprimer", "Delete"),
      destructive: true,
    });
    if (!ok) return;
    const { error } = await deleteFundingSource(sourceId);
    if (error) return toast.error(budgetError(error));
    toast.success(tr("Source supprimée.", "Source deleted."));
    await onChanged();
  }

  async function removeTranche(trancheId: string) {
    const ok = await confirm({
      title: tr("Supprimer ce versement ?", "Delete this payment?"),
      body: tr("La suppression est journalisée.", "The deletion is logged."),
      confirmLabel: tr("Supprimer", "Delete"),
      destructive: true,
    });
    if (!ok) return;
    const { error } = await deleteTranche(trancheId);
    if (error) return toast.error(budgetError(error));
    await onChanged();
  }

  async function undoReceipt(trancheId: string) {
    const { error } = await receiveTranche(trancheId, null);
    if (error) return toast.error(budgetError(error));
    await onChanged();
  }

  return (
    <div className="space-y-6">
      <KpiStrip label={tr("Chiffres du financement", "Funding figures")}>
        <Kpi label={tr("Accordé", "Agreed")} value={money(a.agreed)} hint={tr(`${data.sources.length} source(s)`, `${data.sources.length} source(s)`)} />
        <Kpi
          label={tr("Reçu", "Received")}
          value={money(a.receivedTotal)}
          hint={
            a.agreed > 0 ? tr(`${formatPercent(a.receivedTotal / a.agreed)} de l'accordé`, `${formatPercent(a.receivedTotal / a.agreed)} of agreed`) : undefined
          }
        />
        <Kpi
          label={tr("À recevoir", "To receive")}
          value={money(a.toReceive)}
          hint={a.lateTranches.length ? tr(`${a.lateTranches.length} versement(s) en retard`, `${a.lateTranches.length} late payment(s)`) : undefined}
          status={a.lateTranches.length ? "warning" : undefined}
        />
        <Kpi
          label={tr("Besoin non couvert", "Unfunded need")}
          value={money(a.fundingGap)}
          hint={tr(`budget ${money(a.planned)}`, `budget ${money(a.planned)}`)}
          status={a.fundingGap > 0 ? "warning" : a.planned > 0 ? "ok" : undefined}
        />
      </KpiStrip>

      <SourceForm orgId={orgId} projectId={projectId} onAdded={onChanged} />

      <section aria-labelledby={`${id}-sources`} className="space-y-3">
        <h3 id={`${id}-sources`} className="text-base font-semibold">
          {tr("Sources et échéancier", "Sources and schedule")}
        </h3>
        {data.sources.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {tr(
              "Aucune source : ajoutez chaque bailleur, contrat ou apport de fonds propres.",
              "No source: add each donor, contract or own-funds contribution.",
            )}
          </p>
        ) : null}
        {a.bySource.map((row) => {
          const tranches = data.tranches.filter((tranche) => tranche.funding_id === row.id);
          return (
            <article key={row.id} className="space-y-3 rounded-xl border border-border bg-card p-4" aria-labelledby={`${id}-${row.id}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 id={`${id}-${row.id}`} className="font-semibold">
                    {row.name}
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    {[
                      fundingKindLabel(row.kind),
                      row.reference && tr(`réf. ${row.reference}`, `ref. ${row.reference}`),
                      row.indirectRate
                        ? tr(
                            `frais de gestion ≤ ${row.indirectRate} % (${money(row.indirectAllowed)})`,
                            `overhead ≤ ${row.indirectRate}% (${money(row.indirectAllowed)})`,
                          )
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void removeSource(row.id, row.name)}
                  aria-label={tr(`Supprimer ${row.name}`, `Delete ${row.name}`)}
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
              <dl className="grid gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
                {[
                  [tr("Accordé", "Agreed"), row.agreed],
                  [tr("Reçu", "Received"), row.received],
                  [tr("À recevoir", "To receive"), row.toReceive],
                  [tr("Payé", "Paid"), row.paid],
                  [tr("Engagé", "Committed"), row.committed],
                  [tr("Solde", "Balance"), row.balance],
                ].map(([label, value]) => (
                  <div key={String(label)}>
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className={cn("font-semibold tabular-nums", Number(value) < 0 && "text-rose-700 dark:text-rose-400")}>{money(Number(value))}</dd>
                  </div>
                ))}
              </dl>
              {tranches.length ? (
                <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={tr(`Versements de ${row.name}`, `Payments from ${row.name}`)}>
                  <table className="w-full min-w-[36rem] text-sm">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr className="border-b border-border">
                        <th scope="col" className="py-2 pr-3 font-semibold">
                          {tr("Versement", "Payment")}
                        </th>
                        <th scope="col" className="px-3 py-2 font-semibold">
                          {tr("Attendu", "Due")}
                        </th>
                        <th scope="col" className="px-3 py-2 text-right font-semibold">
                          {tr("Montant", "Amount")}
                        </th>
                        <th scope="col" className="px-3 py-2 font-semibold">
                          {tr("État", "Status")}
                        </th>
                        <th scope="col" className="py-2 pl-3">
                          <span className="sr-only">{tr("Actions", "Actions")}</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {tranches.map((tranche) => {
                        const late = !tranche.received_on && tranche.expected_on < a.asOf;
                        return (
                          <tr key={tranche.id} className="border-b border-border last:border-0 align-top">
                            <td className="py-2 pr-3">{tranche.label || "—"}</td>
                            <td className="px-3 py-2 whitespace-nowrap tabular-nums">{tranche.expected_on}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{money(tranche.amount)}</td>
                            <td className="px-3 py-2">
                              {tranche.received_on ? (
                                <StatusPill
                                  status="ok"
                                  label={tr(
                                    `Reçu le ${tranche.received_on} · ${money(tranche.received_amount ?? 0)}`,
                                    `Received ${tranche.received_on} · ${money(tranche.received_amount ?? 0)}`,
                                  )}
                                />
                              ) : late ? (
                                <StatusPill status="warning" label={tr("En retard", "Late")} />
                              ) : (
                                <span className="text-muted-foreground">{tr("À venir", "Upcoming")}</span>
                              )}
                              {receiving === tranche.id ? (
                                <ReceiveForm
                                  trancheId={tranche.id}
                                  amount={tranche.amount}
                                  onDone={async () => {
                                    setReceiving(null);
                                    await onChanged();
                                  }}
                                  onCancel={() => setReceiving(null)}
                                />
                              ) : null}
                            </td>
                            <td className="py-2 pl-3 text-right whitespace-nowrap">
                              {tranche.received_on ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => void undoReceipt(tranche.id)}
                                  aria-label={tr(
                                    `Annuler la réception de ${tranche.label || "ce versement"}`,
                                    `Undo receipt of ${tranche.label || "this payment"}`,
                                  )}
                                >
                                  <Undo2 aria-hidden />
                                </Button>
                              ) : receiving !== tranche.id ? (
                                <Button size="sm" variant="outline" tip={tr("Saisir la date et le montant réellement reçus du bailleur", "Enter the date and amount actually received from the funder")} onClick={() => setReceiving(tranche.id)}>
                                  {tr("Marquer reçu", "Mark received")}
                                </Button>
                              ) : null}
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => void removeTranche(tranche.id)}
                                aria-label={tr(`Supprimer ${tranche.label || "ce versement"}`, `Delete ${tranche.label || "this payment"}`)}
                              >
                                <Trash2 aria-hidden />
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{tr("Aucun versement prévu pour cette source.", "No payment scheduled for this source.")}</p>
              )}
            </article>
          );
        })}
      </section>

      {data.sources.length ? <TrancheForm orgId={orgId} projectId={projectId} data={data} onAdded={onChanged} /> : null}
      {confirmDialog}
    </div>
  );
}

function SourceForm({ orgId, projectId, onAdded }: { orgId: string; projectId: string; onAdded: () => Promise<void> }) {
  const id = useId();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<FundingKind>("grant");
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState("0");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = parseAmount(amount);
    const indirect = parseAmount(rate || "0");
    if (!name.trim() || value == null || value <= 0)
      return toast.error(tr("Renseignez le nom et le montant accordé.", "Fill in the name and the agreed amount."));
    if (indirect == null || indirect > 50) return toast.error(tr("Frais de gestion : entre 0 et 50 %.", "Overhead: between 0 and 50%."));
    setPending(true);
    const { error } = await addFundingSource(orgId, projectId, {
      name: name.trim(),
      kind,
      reference: reference.trim() || null,
      amount: value,
      indirect_rate: indirect,
    });
    setPending(false);
    if (error) return toast.error(budgetError(error));
    setName("");
    setReference("");
    setAmount("");
    setRate("0");
    toast.success(tr("Source de financement ajoutée.", "Funding source added."));
    await onAdded();
  }

  return (
    <form onSubmit={submit} aria-labelledby={`${id}-title`} className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h3 id={`${id}-title`} className="text-base font-semibold">
        {tr("Ajouter une source de financement", "Add a funding source")}
      </h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <Label htmlFor={`${id}-name`}>{tr("Bailleur ou financeur", "Donor or funder")}</Label>
          <Input
            id={`${id}-name`}
            maxLength={160}
            placeholder={tr("Ex. Fondation Santé Plus", "E.g. Health Plus Foundation")}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor={`${id}-kind`}>{tr("Type", "Type")}</Label>
          <select id={`${id}-kind`} value={kind} onChange={(event) => setKind(event.target.value as FundingKind)} className={selectClass}>
            {FUNDING_KINDS.map((item) => (
              <option key={item} value={item}>
                {fundingKindLabel(item)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor={`${id}-amount`}>{tr("Montant accordé", "Agreed amount")}</Label>
          <Input id={`${id}-amount`} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${id}-rate`}>{tr("Frais de gestion autorisés (%)", "Allowed overhead (%)")}</Label>
          <Input id={`${id}-rate`} inputMode="decimal" value={rate} onChange={(event) => setRate(event.target.value)} aria-describedby={`${id}-rate-hint`} />
        </div>
        <div className="lg:col-span-2">
          <Label htmlFor={`${id}-ref`}>{tr("N° de convention (facultatif)", "Agreement no. (optional)")}</Label>
          <Input id={`${id}-ref`} maxLength={80} value={reference} onChange={(event) => setReference(event.target.value)} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id={`${id}-rate-hint`} className="text-xs text-muted-foreground">
          {tr(
            "Les frais de gestion sont un pourcentage des coûts directs ; le plafond est contrôlé sur la catégorie « Frais administratifs ».",
            "Overhead is a percentage of direct costs; the ceiling is checked against the “Admin fees” category.",
          )}
        </p>
        <Button type="submit" disabled={pending} tip={tr("Ajouter ce bailleur ou ces fonds au projet", "Add this funder or these funds to the project")}>
          <Plus aria-hidden />
          {tr("Ajouter la source", "Add source")}
        </Button>
      </div>
    </form>
  );
}

function TrancheForm({ orgId, projectId, data, onAdded }: { orgId: string; projectId: string; data: ProjectBudget; onAdded: () => Promise<void> }) {
  const id = useId();
  const [source, setSource] = useState(data.sources[0]?.id ?? "");
  const [label, setLabel] = useState("");
  const [expected, setExpected] = useState(today);
  const [amount, setAmount] = useState("");
  const [already, setAlready] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = parseAmount(amount);
    if (!source || value == null || value <= 0 || !expected)
      return toast.error(tr("Choisissez la source, la date et le montant.", "Pick the source, the date and the amount."));
    setPending(true);
    const { error } = await addTranche(orgId, projectId, {
      funding_id: source,
      label: label.trim(),
      expected_on: expected,
      amount: value,
      received_on: already ? expected : null,
      received_amount: already ? value : null,
      reference: null,
    });
    setPending(false);
    if (error) return toast.error(budgetError(error));
    setLabel("");
    setAmount("");
    setAlready(false);
    toast.success(
      already ? tr("Versement reçu enregistré.", "Received payment recorded.") : tr("Versement ajouté à l'échéancier.", "Payment added to the schedule."),
    );
    await onAdded();
  }

  return (
    <form onSubmit={submit} aria-labelledby={`${id}-title`} className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h3 id={`${id}-title`} className="text-base font-semibold">
        {tr("Ajouter un versement à l'échéancier", "Add a payment to the schedule")}
      </h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Label htmlFor={`${id}-source`}>{tr("Source", "Source")}</Label>
          <select id={`${id}-source`} value={source} onChange={(event) => setSource(event.target.value)} className={selectClass}>
            {data.sources.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor={`${id}-label`}>{tr("Libellé", "Label")}</Label>
          <Input
            id={`${id}-label`}
            maxLength={160}
            placeholder={tr("Ex. Tranche 1 (60 %)", "E.g. Instalment 1 (60%)")}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor={`${id}-date`}>{tr("Date attendue", "Due date")}</Label>
          <Input id={`${id}-date`} type="date" value={expected} onChange={(event) => setExpected(event.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${id}-amount`}>{tr("Montant", "Amount")}</Label>
          <Input id={`${id}-amount`} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={already} onChange={(event) => setAlready(event.target.checked)} />
          {tr("Déjà reçu à cette date", "Already received on that date")}
        </label>
        <Button type="submit" disabled={pending} tip={tr("Ajouter ce versement attendu au plan de trésorerie", "Add this expected payment to the cash plan")}>
          <Plus aria-hidden />
          {tr("Ajouter le versement", "Add payment")}
        </Button>
      </div>
    </form>
  );
}

function ReceiveForm({ trancheId, amount, onDone, onCancel }: { trancheId: string; amount: number; onDone: () => Promise<void>; onCancel: () => void }) {
  const id = useId();
  const [date, setDate] = useState(today);
  const [value, setValue] = useState(String(amount));
  const [reference, setReference] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    const received = parseAmount(value);
    if (received == null || received <= 0) return toast.error(tr("Montant reçu invalide.", "Invalid amount received."));
    const { error } = await receiveTranche(trancheId, { received_on: date, received_amount: received, reference: reference.trim() || null });
    if (error) return toast.error(budgetError(error));
    toast.success(tr("Versement reçu.", "Payment received."));
    await onDone();
  }
  return (
    <form onSubmit={submit} className="mt-2 grid gap-2 sm:grid-cols-[auto_auto_auto_auto]" aria-label={tr("Réception du versement", "Payment receipt")}>
      <div>
        <Label htmlFor={`${id}-date`} className="text-xs">
          {tr("Reçu le", "Received on")}
        </Label>
        <Input id={`${id}-date`} type="date" value={date} onChange={(event) => setDate(event.target.value)} />
      </div>
      <div>
        <Label htmlFor={`${id}-amount`} className="text-xs">
          {tr("Montant reçu", "Amount received")}
        </Label>
        <Input id={`${id}-amount`} inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} className="w-32" />
      </div>
      <div>
        <Label htmlFor={`${id}-ref`} className="text-xs">
          {tr("Réf. bancaire", "Bank ref.")}
        </Label>
        <Input id={`${id}-ref`} maxLength={80} value={reference} onChange={(event) => setReference(event.target.value)} className="w-32" />
      </div>
      <div className="flex items-end gap-1">
        <Button type="submit" size="sm">
          {tr("Valider", "Confirm")}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          {tr("Annuler", "Cancel")}
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Planification : période, seuil d'approbation, plan de décaissement
// ---------------------------------------------------------------------------

export function PlanningPanel({
  projectId,
  data,
  analysis: a,
  money,
  onChanged,
}: {
  projectId: string;
  data: ProjectBudget;
  analysis: FinanceAnalysis;
  money: (value: number) => string;
  onChanged: () => Promise<void>;
}) {
  const id = useId();
  const budget = data.budget!;
  const [start, setStart] = useState(budget.starts_on ?? "");
  const [end, setEnd] = useState(budget.ends_on ?? "");
  const [threshold, setThreshold] = useState(budget.approval_threshold == null ? "" : String(budget.approval_threshold));
  const [pending, setPending] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    const limit = threshold.trim() ? parseAmount(threshold) : null;
    if (threshold.trim() && (limit == null || limit <= 0)) return toast.error(tr("Seuil d'approbation invalide.", "Invalid approval threshold."));
    if (start && end && end < start) return toast.error(tr("La fin précède le début.", "The end is before the start."));
    setPending(true);
    const { error } = await setBudgetSettings(projectId, { starts_on: start || null, ends_on: end || null, approval_threshold: limit });
    setPending(false);
    if (error) return toast.error(budgetError(error));
    toast.success(tr("Planification enregistrée.", "Planning saved."));
    await onChanged();
  }

  const asOfMonth = a.asOf.slice(0, 7);
  return (
    <div className="space-y-6">
      <form onSubmit={save} aria-labelledby={`${id}-title`} className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h3 id={`${id}-title`} className="text-base font-semibold">
          {tr("Calendrier et règles du projet", "Project calendar and rules")}
        </h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <Label htmlFor={`${id}-start`}>{tr("Début du projet", "Project start")}</Label>
            <Input id={`${id}-start`} type="date" value={start} onChange={(event) => setStart(event.target.value)} />
          </div>
          <div>
            <Label htmlFor={`${id}-end`}>{tr("Fin du projet", "Project end")}</Label>
            <Input id={`${id}-end`} type="date" value={end} onChange={(event) => setEnd(event.target.value)} />
          </div>
          <div>
            <Label htmlFor={`${id}-threshold`}>{tr(`Seuil d'approbation (${budget.currency})`, `Approval threshold (${budget.currency})`)}</Label>
            <Input
              id={`${id}-threshold`}
              inputMode="decimal"
              placeholder={tr("Aucun", "None")}
              value={threshold}
              onChange={(event) => setThreshold(event.target.value)}
              aria-describedby={`${id}-threshold-hint`}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p id={`${id}-threshold-hint`} className="max-w-2xl text-xs text-muted-foreground">
            {tr(
              "Les dates servent au temps écoulé, au plan de décaissement et à la prévision. Au-dessus du seuil, une dépense doit être approuvée par un administrateur qui ne l'a pas saisie.",
              "Dates drive time elapsed, the disbursement plan and the forecast. Above the threshold, an expense must be approved by an admin who did not record it.",
            )}
          </p>
          <Button type="submit" disabled={pending}>
            {tr("Enregistrer", "Save")}
          </Button>
        </div>
      </form>

      {a.unscheduled > 0 ? (
        <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm" role="status">
          <StatusPill status="info" label={tr("À planifier", "To schedule")} />{" "}
          {tr(
            `${money(a.unscheduled)} de prévisions n'ont pas de période : saisissez les dates du projet ou celles de chaque poste.`,
            `${money(a.unscheduled)} of planned items have no period: enter the project dates or each item's dates.`,
          )}
        </p>
      ) : null}

      <section aria-labelledby={`${id}-plan`} className="space-y-2">
        <h3 id={`${id}-plan`} className="text-base font-semibold">
          {tr("Plan de trésorerie mensuel", "Monthly cash flow plan")}
        </h3>
        <p className="text-sm text-muted-foreground">
          {tr(
            "Chaque prévision est répartie à parts égales sur ses mois (sa période, sinon celle du projet). Les mois passés montrent le réel ; les mois à venir, la projection.",
            "Each planned item is spread evenly over its months (its own period, else the project's). Past months show actuals; future months, the projection.",
          )}
        </p>
        {a.cashflow.length ? (
          <div
            className="overflow-x-auto rounded-xl border border-border bg-card"
            tabIndex={0}
            role="region"
            aria-label={tr("Plan de trésorerie", "Cash flow plan")}
          >
            <table className="w-full min-w-[52rem] text-sm" data-testid="cashflow-table">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b border-border">
                  <th scope="col" className="px-4 py-2 font-semibold">
                    {tr("Mois", "Month")}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    {tr("Plan de décaissement", "Disbursement plan")}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    {tr("Payé", "Paid")}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    {tr("Engagé", "Committed")}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    {tr("Versements attendus", "Expected payments")}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    {tr("Reçu", "Received")}
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-semibold">
                    {tr("Solde", "Balance")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {a.cashflow.map((row) => {
                  const value = row.month < asOfMonth ? row.balance : row.projected;
                  return (
                    <tr key={row.month} className={cn("border-b border-border last:border-0", row.month === asOfMonth && "bg-muted/60")}>
                      <th scope="row" className="px-4 py-2 text-left font-normal whitespace-nowrap">
                        {monthLabel(row.month)}
                        {row.month === asOfMonth ? <span className="ml-2 text-xs text-muted-foreground">{tr("(en cours)", "(current)")}</span> : null}
                      </th>
                      <td className="px-3 py-2 text-right tabular-nums">{money(row.plannedOut)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{row.month <= asOfMonth ? money(row.paidOut) : "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{row.committedOut ? money(row.committedOut) : "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{row.expectedIn ? money(row.expectedIn) : "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{row.receivedIn ? money(row.receivedIn) : "—"}</td>
                      <td className={cn("px-4 py-2 text-right font-semibold tabular-nums", value != null && value < 0 && "text-rose-700 dark:text-rose-400")}>
                        {value == null ? "—" : money(value)}
                        <span className="ml-1 text-xs font-normal text-muted-foreground">
                          {row.month < asOfMonth ? tr("réel", "actual") : tr("projeté", "projected")}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{tr("Rien à planifier pour l'instant.", "Nothing to plan yet.")}</p>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Rapports : choix, période, export PDF / Word / Excel ; portefeuille
// ---------------------------------------------------------------------------

type Preset = "all" | "month" | "quarter" | "year" | "custom";

function presetRange(preset: Preset, now: string): { from: string; to: string } | null {
  const [y, m] = now.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (preset === "month") {
    const py = m === 1 ? y - 1 : y;
    const pm = m === 1 ? 12 : m - 1;
    return { from: `${py}-${pad(pm)}-01`, to: `${py}-${pad(pm)}-${lastDay(py, pm)}` };
  }
  if (preset === "quarter") {
    const q = Math.floor((m - 1) / 3);
    const qy = q === 0 ? y - 1 : y;
    const start = q === 0 ? 10 : (q - 1) * 3 + 1;
    return { from: `${qy}-${pad(start)}-01`, to: `${qy}-${pad(start + 2)}-${lastDay(qy, start + 2)}` };
  }
  if (preset === "year") return { from: `${y}-01-01`, to: now };
  return null;
}

export function ReportsPanel({ orgId, orgName, projectName, data }: { orgId: string; orgName: string; projectName: string; data: ProjectBudget }) {
  const id = useId();
  const now = today();
  const [kind, setKind] = useState<FinanceReportKind>("management");
  const [preset, setPreset] = useState<Preset>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState(now);
  const [sourceId, setSourceId] = useState(data.sources[0]?.id ?? "");
  const [author, setAuthor] = useState("");
  const [busy, setBusy] = useState(false);
  // Logo : celui de l'organisation par défaut, ou une image choisie pour ce rapport.
  const [orgLogo, setOrgLogo] = useState<ReportImage | null>(null);
  const [customLogo, setCustomLogo] = useState<{ image: ReportImage; name: string } | null>(null);
  const [withLogo, setWithLogo] = useState(true);
  const [operationsSource, setOperationsSource] = useState("");

  useEffect(() => {
    void currentUserName().then((name) => setAuthor(name ?? ""));
  }, []);

  useEffect(() => {
    let live = true;
    void orgLogoPath(orgId)
      .then((path) => reportLogoFromUrl(orgLogoUrl(path)))
      .then((image) => {
        if (live) setOrgLogo(image);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [orgId]);

  const logo = withLogo ? (customLogo?.image ?? orgLogo) : null;

  async function chooseLogo(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return toast.error(tr("Choisissez une image PNG, JPEG ou WebP.", "Choose a PNG, JPEG or WebP image."));
    try {
      setCustomLogo({ image: await reportLogo(file), name: file.name });
      setWithLogo(true);
    } catch {
      toast.error(tr("Image illisible.", "Unreadable image."));
    }
  }

  const range = preset === "all" ? { from: null, to: now } : preset === "custom" ? { from: from || null, to: to || now } : presetRange(preset, now)!;
  const surveys = useMemo(() => Object.fromEntries(data.surveys.map((survey) => [survey.id, survey.title])), [data.surveys]);
  const agents = useMemo(() => Object.fromEntries(data.agents.map((agent) => [agent.id, agent.pseudonym ?? agent.name])), [data.agents]);
  const receipts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const receipt of data.receipts) counts[receipt.expense_id] = (counts[receipt.expense_id] ?? 0) + 1;
    return counts;
  }, [data.receipts]);

  function model(): ReportModel {
    const analysis = financeAnalysis(
      {
        settings: { ...data.budget!, currency: data.budget!.currency },
        lines: data.lines,
        expenses: data.expenses,
        sources: data.sources,
        tranches: data.tranches,
        withReceipt: new Set(Object.keys(receipts)),
      },
      { today: now, from: range.from, to: range.to },
    );
    return financeReportModel({
      kind,
      orgName,
      projectName,
      author: author || tr("—", "—"),
      analysis,
      sources: data.sources,
      tranches: data.tranches,
      expenses: data.expenses,
      surveys,
      agents,
      receipts,
      sourceId: kind === "operations" ? operationsSource || null : sourceId,
      lines: data.lines,
      projectStart: data.budget?.starts_on ?? null,
      projectEnd: data.budget?.ends_on ?? null,
      logo,
      generatedOn: now,
    });
  }

  const fileBase = `${kind}-${projectName}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

  function exportAs(format: "pdf" | "docx" | "xlsx", build: () => ReportModel, base: string) {
    try {
      const m = build();
      if (format === "pdf") printReportHtml(reportPrintHtml(m));
      else downloadBlob(`${base}-${now}.${format}`, format === "docx" ? reportDocx(m) : reportXlsx(m));
    } catch {
      toast.error(tr("Génération du rapport impossible.", "Could not generate the report."));
    }
  }

  async function portfolioModel(): Promise<ReportModel | null> {
    setBusy(true);
    try {
      const projects = await budgetProjects(orgId);
      const loaded = await Promise.all(projects.map(async (project) => ({ project, budget: await loadProjectBudget(project.id) })));
      const rows = loaded
        .filter(({ budget }) => budget?.budget)
        .map(({ project, budget }) => {
          const counts = new Set(budget!.receipts.map((receipt) => receipt.expense_id));
          return {
            id: project.id,
            name: project.name,
            analysis: financeAnalysis(
              {
                settings: budget!.budget!,
                lines: budget!.lines,
                expenses: budget!.expenses,
                sources: budget!.sources,
                tranches: budget!.tranches,
                withReceipt: counts,
              },
              { today: now },
            ),
          };
        });
      if (!rows.length) {
        toast.error(tr("Aucun projet n'a de budget ouvert.", "No project has an open budget."));
        return null;
      }
      return portfolioReportModel({ orgName, author: author || "—", generatedOn: now, asOf: now, projects: rows, logo });
    } finally {
      setBusy(false);
    }
  }

  async function exportPortfolio(format: "pdf" | "docx" | "xlsx") {
    const m = await portfolioModel();
    if (m) exportAs(format, () => m, `portefeuille-${orgName}`.toLowerCase().replace(/[^a-z0-9]+/g, "-"));
  }

  const kinds = FINANCE_REPORTS.filter((item) => item !== "donor" || data.sources.length > 0);
  const periodless = PERIODLESS_REPORTS.includes(kind);
  return (
    <div className="space-y-6">
      <section aria-labelledby={`${id}-title`} className="space-y-4 rounded-xl border border-border bg-card p-4">
        <h3 id={`${id}-title`} className="text-base font-semibold">
          {tr("Rapport du projet", "Project report")}
        </h3>
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">{tr("Type de rapport", "Report type")}</legend>
          {kinds.map((item) => (
            <label
              key={item}
              className={cn(
                "flex min-h-11 cursor-pointer gap-3 rounded-lg border border-border p-3 text-sm",
                kind === item && "border-cyan-600 bg-cyan-50/60 dark:border-cyan-400 dark:bg-cyan-950/30",
              )}
            >
              <input type="radio" name={`${id}-kind`} value={item} checked={kind === item} onChange={() => setKind(item)} className="mt-0.5 size-4" />
              <span>
                <span className="block font-semibold">{reportKindLabel(item)}</span>
                <span className="block text-muted-foreground">{reportKindHint(item)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {periodless ? null : (
            <div>
              <Label htmlFor={`${id}-preset`}>{tr("Période", "Period")}</Label>
              <select id={`${id}-preset`} value={preset} onChange={(event) => setPreset(event.target.value as Preset)} className={selectClass}>
                <option value="all">{tr("Depuis le début (cumul à aujourd'hui)", "Since the start (cumulative to today)")}</option>
                <option value="month">{tr("Mois précédent", "Previous month")}</option>
                <option value="quarter">{tr("Trimestre précédent", "Previous quarter")}</option>
                <option value="year">{tr("Année en cours", "Current year")}</option>
                <option value="custom">{tr("Période choisie ou date d'arrêté", "Custom period or cut-off date")}</option>
              </select>
            </div>
          )}
          {!periodless && preset === "custom" ? (
            <>
              <div>
                <Label htmlFor={`${id}-from`}>{tr("Du (vide : depuis le début)", "From (empty: since the start)")}</Label>
                <Input id={`${id}-from`} type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
              </div>
              <div>
                <Label htmlFor={`${id}-to`}>{tr("Au (date d'arrêté)", "To (cut-off date)")}</Label>
                <Input id={`${id}-to`} type="date" value={to} onChange={(event) => setTo(event.target.value)} />
              </div>
            </>
          ) : null}
          {kind === "donor" ? (
            <div>
              <Label htmlFor={`${id}-source`}>{tr("Source de financement", "Funding source")}</Label>
              <select id={`${id}-source`} value={sourceId} onChange={(event) => setSourceId(event.target.value)} className={selectClass}>
                {data.sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {kind === "operations" && data.sources.length > 0 ? (
            <div>
              <Label htmlFor={`${id}-ops-source`}>{tr("Source de financement", "Funding source")}</Label>
              <select id={`${id}-ops-source`} value={operationsSource} onChange={(event) => setOperationsSource(event.target.value)} className={selectClass}>
                <option value="">{tr("Toutes les sources", "All sources")}</option>
                {data.sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
        <ReportLogoPicker
          id={id}
          logo={customLogo?.image ?? orgLogo}
          custom={customLogo?.name ?? null}
          enabled={withLogo}
          onToggle={setWithLogo}
          onChoose={(event) => void chooseLogo(event)}
          onReset={() => setCustomLogo(null)}
        />
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {periodless
            ? tr(
                "Le budget prévisionnel présente le plan entier, quelle que soit la période.",
                "The budget forecast shows the whole plan, whatever the period.",
              )
            : range.from
              ? tr(
                  `Du ${formatDate(range.from)} au ${formatDate(range.to)} : dépenses de la période et cumul à la fin de période.`,
                  `From ${formatDate(range.from)} to ${formatDate(range.to)}: period spend and cumulative to period end.`,
                )
              : tr(`Cumul au ${formatDate(range.to)}.`, `Cumulative to ${formatDate(range.to)}.`)}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button tip={tr("Ouvrir le rapport prêt à imprimer ou à enregistrer en PDF", "Open the report, ready to print or save as PDF")} onClick={() => exportAs("pdf", model, fileBase)}>
            <Printer aria-hidden />
            {tr("PDF (imprimer)", "PDF (print)")}
          </Button>
          <Button variant="outline" tip={tr("Télécharger le rapport dans un document Word modifiable", "Download the report as an editable Word document")} onClick={() => exportAs("docx", model, fileBase)}>
            <FileText aria-hidden />
            {tr("Word", "Word")}
          </Button>
          <Button variant="outline" tip={tr("Télécharger les tableaux du rapport dans un classeur Excel", "Download the report tables as an Excel workbook")} onClick={() => exportAs("xlsx", model, fileBase)}>
            <FileSpreadsheet aria-hidden />
            {tr("Excel", "Excel")}
          </Button>
        </div>
      </section>

      <section aria-labelledby={`${id}-portfolio`} className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h3 id={`${id}-portfolio`} className="text-base font-semibold">
          {reportKindLabel("portfolio")}
        </h3>
        <p className="text-sm text-muted-foreground">{reportKindHint("portfolio")}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} tip={tr("Ouvrir la synthèse de tous les projets, à imprimer ou enregistrer en PDF", "Open the summary of all projects, to print or save as PDF")} onClick={() => void exportPortfolio("pdf")}>
            <Printer aria-hidden />
            {tr("PDF", "PDF")}
          </Button>
          <Button variant="outline" disabled={busy} tip={tr("Télécharger la synthèse de tous les projets dans un classeur Excel", "Download the summary of all projects as an Excel workbook")} onClick={() => void exportPortfolio("xlsx")}>
            <Download aria-hidden />
            {tr("Excel", "Excel")}
          </Button>
        </div>
      </section>
    </div>
  );
}

/** Logo en tête des rapports : celui de l'organisation, ou une image choisie pour ce rapport. */
function ReportLogoPicker({
  id,
  logo,
  custom,
  enabled,
  onToggle,
  onChoose,
  onReset,
}: {
  id: string;
  logo: ReportImage | null;
  custom: string | null;
  enabled: boolean;
  onToggle: (value: boolean) => void;
  onChoose: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onReset: () => void;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!logo) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(new Blob([logo.png.slice()], { type: "image/png" }));
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [logo]);

  return (
    <fieldset className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3" aria-describedby={`${id}-logo-hint`}>
      <legend className="px-1 text-sm font-semibold">{tr("Logo en tête du rapport", "Logo at the top of the report")}</legend>
      {preview ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt={tr("Logo du rapport", "Report logo")} className="h-12 max-w-40 rounded bg-white object-contain p-1" />
      ) : null}
      {logo ? (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={enabled} onChange={(event) => onToggle(event.target.checked)} />
          {custom ? tr(`Ajouter ce logo (${custom})`, `Add this logo (${custom})`) : tr("Ajouter le logo de l'organisation", "Add the organisation's logo")}
        </label>
      ) : null}
      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-input bg-card px-3 text-sm font-semibold focus-within:ring-2 focus-within:ring-ring hover:bg-muted">
        <ImagePlus className="size-4" aria-hidden />
        {logo ? tr("Choisir une autre image", "Choose another image") : tr("Choisir un logo", "Choose a logo")}
        <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={onChoose} />
      </label>
      {custom ? (
        <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={onReset}>
          {tr("Revenir au logo de l'organisation", "Back to the organisation's logo")}
        </Button>
      ) : null}
      <p id={`${id}-logo-hint`} className="w-full text-xs text-muted-foreground">
        {logo
          ? tr("Le logo apparaît en haut du PDF et du document Word.", "The logo appears at the top of the PDF and the Word document.")
          : tr(
              "Aucun logo d'organisation : ajoutez-le dans les réglages de l'organisation, ou choisissez une image pour ce rapport.",
              "No organisation logo: add it in the organisation settings, or choose an image for this report.",
            )}
      </p>
    </fieldset>
  );
}
