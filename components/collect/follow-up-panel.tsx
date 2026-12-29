"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  CircleDashed,
  Clock,
  Download,
  FileUp,
  HeartPulse,
  Loader2,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ApiError, apiErrorMessage } from "@/components/collect/admin-api";
import { useAdminApi } from "@/components/collect/collect-api";
import { toCsv } from "@/lib/collect/census";
import {
  caseSeries,
  changeSummary,
  cohortEvolution,
  dueOf,
  FOLLOW_UP_MAX_KEYS,
  numeric,
  parseFollowUpRows,
  todayIso,
  type DueTone,
  type ParsedFollowUp,
  type SeriesPoint,
} from "@/lib/collect/follow-up";
import { readSheets } from "@/lib/collect/import-questions";
import type { Question } from "@/lib/collect/form";
import type { FollowUpCase, FollowUpData, FollowUpVisit } from "@/lib/collect/types";
import { formatNumber, tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const selectClass = "h-10 w-full min-w-0 rounded-lg border border-input bg-card px-2 text-sm pointer-coarse:h-11";
const TEMPLATE =
  "code;nom;sexe;age;type_diabete;infirmiere;date_visite;glycemie;hba1c;poids;tension_sys\nP001;Mbuyi Thérèse;F;54;Type 2;Marie;01/06/2026;2,1;8,4;82;150\nP001;Mbuyi Thérèse;F;54;Type 2;Marie;01/09/2026;1,6;7,6;79;138\nP002;Kalala Jean;M;61;Type 2;;15/08/2026;1,9;8,0;90;145\n";
const LIST_STEP = 200;

const DUE: Record<DueTone, { icon: typeof CheckCircle2; word: () => string; text: string }> = {
  late: { icon: AlertTriangle, word: () => tr("En retard", "Overdue"), text: "text-rose-700 dark:text-rose-400" },
  soon: { icon: Clock, word: () => tr("Cette semaine", "This week"), text: "text-amber-700 dark:text-amber-400" },
  ok: { icon: CheckCircle2, word: () => tr("À jour", "Up to date"), text: "text-emerald-700 dark:text-emerald-400" },
  none: { icon: CircleDashed, word: () => tr("Sans échéance", "No due date"), text: "text-muted-foreground" },
  closed: { icon: Archive, word: () => tr("Clos", "Closed"), text: "text-muted-foreground" },
};

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const shortDate = (iso: string | null | undefined) =>
  iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";
const show = (value: unknown) => {
  const number = numeric(value);
  if (number !== undefined) return formatNumber(number, { maximumFractionDigits: 2 });
  if (value === null || value === undefined || value === "") return "—";
  return Array.isArray(value) ? value.join(", ") : typeof value === "object" ? "…" : String(value);
};

function DueBadge({ info }: { info: ReturnType<typeof dueOf> }) {
  const style = DUE[info.tone];
  const Icon = style.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap", style.text)}>
      <Icon className="size-3.5" aria-hidden />
      {style.word()}
      {info.tone === "late" && info.days ? ` · ${tr(`${info.days} j`, `${info.days} d`)}` : ""}
      {(info.tone === "soon" || info.tone === "ok") && info.due ? ` · ${shortDate(info.due)}` : ""}
    </span>
  );
}

/** Première → dernière valeur, avec le sens (mot + flèche, jamais la couleur seule). */
function Trend({ first, last }: { first: unknown; last: unknown }) {
  const a = numeric(first);
  const b = numeric(last);
  if (a === undefined || b === undefined || a === b) return <span>{show(last)}</span>;
  const Icon = b < a ? ArrowDownRight : ArrowUpRight;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap" title={tr(`Première valeur : ${show(first)}`, `First value: ${show(first)}`)}>
      <span className="text-muted-foreground">{show(first)}</span>
      <ArrowRight className="size-3 text-muted-foreground" aria-hidden />
      <span className="font-semibold">{show(last)}</span>
      <Icon className="size-3.5 text-muted-foreground" aria-label={b < a ? tr("en baisse", "down") : tr("en hausse", "up")} />
    </span>
  );
}

/**
 * Courbe simple : une série, axe du temps (mois de suivi ou dates), point survolable avec
 * la valeur exacte. Le tableau sous la courbe donne les mêmes chiffres.
 */
function LineChart({
  points,
  label,
  xLabel,
  testId,
}: {
  points: Array<{ x: number; y: number; title: string }>;
  label: string;
  xLabel: (x: number) => string;
  testId?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return null;
  const width = 560;
  const height = 200;
  const pad = { left: 44, right: 12, top: 12, bottom: 26 };
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const [minX, maxX] = [Math.min(...xs), Math.max(...xs)];
  let [minY, maxY] = [Math.min(...ys), Math.max(...ys)];
  if (minY === maxY) [minY, maxY] = [minY - 1, maxY + 1];
  const spanY = maxY - minY;
  minY -= spanY * 0.1;
  maxY += spanY * 0.1;
  const x = (value: number) => pad.left + ((value - minX) / Math.max(maxX - minX, 1e-9)) * (width - pad.left - pad.right);
  const y = (value: number) => pad.top + ((maxY - value) / (maxY - minY)) * (height - pad.top - pad.bottom);
  const ticks = [minY + (maxY - minY) * 0.1, (minY + maxY) / 2, maxY - (maxY - minY) * 0.1];
  const path = points.map((point, index) => `${index ? "L" : "M"}${x(point.x).toFixed(1)},${y(point.y).toFixed(1)}`).join(" ");
  const active = hover === null ? null : points[hover];
  return (
    <figure className="relative max-w-2xl" data-testid={testId}>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} className="stroke-border" strokeWidth={1} />
            <text x={pad.left - 6} y={y(tick) + 4} textAnchor="end" className="fill-muted-foreground text-[11px]">
              {formatNumber(tick, { maximumFractionDigits: 2 })}
            </text>
          </g>
        ))}
        <text x={pad.left} y={height - 6} className="fill-muted-foreground text-[11px]">
          {xLabel(minX)}
        </text>
        <text x={width - pad.right} y={height - 6} textAnchor="end" className="fill-muted-foreground text-[11px]">
          {xLabel(maxX)}
        </text>
        <path d={path} fill="none" stroke="#0891b2" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {points.map((point, index) => (
          <g key={index}>
            <circle cx={x(point.x)} cy={y(point.y)} r={hover === index ? 5 : 4} fill="#0891b2" stroke="var(--card)" strokeWidth={2} />
            <circle
              cx={x(point.x)}
              cy={y(point.y)}
              r={14}
              fill="transparent"
              tabIndex={0}
              role="button"
              aria-label={point.title}
              onMouseEnter={() => setHover(index)}
              onFocus={() => setHover(index)}
              onBlur={() => setHover(null)}
            />
          </g>
        ))}
      </svg>
      {active && (
        <div
          className="pointer-events-none absolute rounded-md border border-[#c5ceda] bg-[#fbfcfd] px-2 py-1 text-xs shadow-sm dark:border-border dark:bg-card"
          style={{ left: `${(x(active.x) / width) * 100}%`, top: `${(y(active.y) / height) * 100}%`, transform: "translate(-50%, calc(-100% - 10px))" }}
          role="status"
        >
          {active.title}
        </div>
      )}
    </figure>
  );
}

export function FollowUpPanel({ surveyId, questions }: { surveyId: string; questions: Question[] }) {
  const adminApi = useAdminApi();
  const ids = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [confirmDialog, confirm] = useConfirm();
  const [data, setData] = useState<FollowUpData | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [series, setSeries] = useState<SeriesPoint[] | null>(null);
  const [parsed, setParsed] = useState<(ParsedFollowUp & { file: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState<{ enabled: boolean; days: string; keys: string[] } | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "late" | "soon" | "closed">("all");
  const [shown, setShown] = useState(LIST_STEP);
  const [openCase, setOpenCase] = useState<string | null>(null);
  const [metric, setMetric] = useState<string>("");

  const fields = useMemo(() => questions.filter((question) => question.type !== "note"), [questions]);
  const labelOf = useMemo(
    () => new Map(fields.map((question) => [question.name, question.unit ? `${question.label} (${question.unit})` : question.label])),
    [fields],
  );

  const load = useCallback(async () => {
    try {
      const loaded = await adminApi<FollowUpData>(`surveys/${surveyId}/follow-up`);
      setData(loaded);
      setSettings(
        (current) =>
          current ?? { enabled: loaded.settings.enabled, days: loaded.settings.days ? String(loaded.settings.days) : "", keys: loaded.settings.keys },
      );
      if (loaded.cases.length) {
        const { points } = await adminApi<{ points: SeriesPoint[] }>(`surveys/${surveyId}/follow-up/series`);
        setSeries(points);
      } else setSeries([]);
    } catch (error) {
      if (error instanceof ApiError && error.code === "follow_up_unavailable") setUnavailable(true);
      else {
        toast.error(apiErrorMessage(error));
        setFailed(apiErrorMessage(error));
      }
    }
  }, [adminApi, surveyId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const today = todayIso();
  const keys = data?.settings.keys ?? [];
  const activeMetric = keys.includes(metric) ? metric : (keys[0] ?? "");
  const agentName = useMemo(() => new Map((data?.agents ?? []).map((agent) => [agent.id, agent.name])), [data]);
  const withDue = useMemo(() => (data?.cases ?? []).map((item) => ({ item, due: dueOf(item, data?.settings.days, today) })), [data, today]);
  const counts = useMemo(() => {
    const out = { active: 0, late: 0, soon: 0, closed: 0, visits: 0 };
    for (const { item, due } of withDue) {
      out.visits += item.visits;
      if (item.status === "closed") out.closed += 1;
      else out.active += 1;
      if (due.tone === "late") out.late += 1;
      if (due.tone === "soon") out.soon += 1;
    }
    return out;
  }, [withDue]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return withDue
      .filter(({ item, due }) => (filter === "all" ? true : filter === "closed" ? item.status === "closed" : due.tone === filter))
      .filter(({ item }) => !needle || item.code.toLowerCase().includes(needle) || item.label.toLowerCase().includes(needle))
      .toSorted(
        (a, b) =>
          (b.due.tone === "late" ? 1 : 0) - (a.due.tone === "late" ? 1 : 0) ||
          (b.due.days ?? -1e9) - (a.due.days ?? -1e9) ||
          a.item.code.localeCompare(b.item.code),
      );
  }, [withDue, filter, query]);
  const evolution = useMemo(() => (series && activeMetric ? cohortEvolution(series, activeMetric) : []), [series, activeMetric]);
  const change = useMemo(() => (data && activeMetric ? changeSummary(data.cases, activeMetric) : null), [data, activeMetric]);

  async function readFile(file: File) {
    try {
      const sheets = await readSheets(file, 100_000);
      const rows = sheets.find((sheet) => sheet.rows.length > 1)?.rows ?? sheets[0]?.rows ?? [];
      setParsed({
        ...parseFollowUpRows(
          rows,
          fields.map((question) => question.name),
          data?.agents ?? [],
        ),
        file: file.name,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tr("Fichier illisible.", "Unreadable file."));
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function runImport() {
    if (!parsed?.cases.length) return;
    setBusy(true);
    try {
      const result = await adminApi<FollowUpData & { outcome: { created: number; updated: number; visitsAdded: number; unknown: string[] } }>(
        `surveys/${surveyId}/follow-up`,
        {
          body: { action: "import", cases: parsed.cases, visits: parsed.visits },
        },
      );
      const { outcome } = result;
      toast.success(
        tr(
          `${formatNumber(outcome.created)} patient(s) ajouté(s), ${formatNumber(outcome.updated)} mis à jour, ${formatNumber(outcome.visitsAdded)} visite(s) passée(s) importée(s).`,
          `${formatNumber(outcome.created)} patient(s) added, ${formatNumber(outcome.updated)} updated, ${formatNumber(outcome.visitsAdded)} past visit(s) imported.`,
        ),
      );
      setParsed(null);
      await load();
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function saveSettings() {
    if (!settings) return;
    const days = settings.days.trim() ? Number(settings.days) : null;
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 366)) {
      toast.error(tr("Rythme des visites : un nombre de jours entre 1 et 366.", "Visit interval: a number of days between 1 and 366."));
      return;
    }
    setBusy(true);
    try {
      setData(
        await adminApi<FollowUpData>(`surveys/${surveyId}/follow-up`, { body: { action: "settings", enabled: settings.enabled, days, keys: settings.keys } }),
      );
      const { points } = await adminApi<{ points: SeriesPoint[] }>(`surveys/${surveyId}/follow-up/series`);
      setSeries(points);
      toast.success(tr("Réglages du suivi enregistrés.", "Follow-up settings saved."));
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function act(body: Record<string, unknown>, done?: string) {
    try {
      setData(await adminApi<FollowUpData>(`surveys/${surveyId}/follow-up`, { body }));
      if (done) toast.success(done);
    } catch (error) {
      toast.error(apiErrorMessage(error));
    }
  }

  function exportList() {
    const attributeNames = [...new Set((data?.cases ?? []).flatMap((item) => Object.keys(item.attributes)))];
    const table = {
      columns: [
        "code",
        "nom",
        "etat",
        "infirmiere",
        "visites",
        "derniere_visite",
        "prochaine_visite",
        "retard_jours",
        ...attributeNames,
        ...keys.flatMap((key) => [`${key}_premiere`, `${key}_derniere`]),
      ],
      rows: filtered.map(({ item, due }) => [
        item.code,
        item.label || null,
        item.status === "closed" ? "clos" : "actif",
        item.agentId ? (agentName.get(item.agentId) ?? null) : null,
        String(item.visits),
        item.lastVisit,
        due.due ?? null,
        due.tone === "late" && due.days ? String(due.days) : null,
        ...attributeNames.map((name) => item.attributes[name] ?? null),
        ...keys.flatMap((key) => [item.firstValues[key], item.lastValues[key]].map((value) => (value === undefined || value === null ? null : String(value)))),
      ]),
    };
    download(`suivi-patients-${today}.csv`, new Blob([toCsv(table)], { type: "text/csv;charset=utf-8" }));
  }

  if (unavailable) {
    return (
      <Card className="p-4 text-sm">
        <p className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
          <AlertTriangle className="size-4" aria-hidden />
          {tr("Suivi non activé", "Follow-up not enabled")}
        </p>
        <p className="mt-1 text-muted-foreground">{apiErrorMessage(new ApiError("follow_up_unavailable", 501))}</p>
      </Card>
    );
  }
  if (failed && !data) {
    return (
      <Card className="space-y-2 p-4 text-sm">
        <p className="flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-400">
          <XCircle className="size-4" aria-hidden />
          {tr("Suivi illisible", "Follow-up unavailable")}
        </p>
        <p className="text-muted-foreground">{failed}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setFailed(null);
            void load();
          }}
        >
          <RotateCcw className="size-4" aria-hidden />
          {tr("Réessayer", "Retry")}
        </Button>
      </Card>
    );
  }
  if (!data || !settings) {
    return (
      <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden />
        {tr("Chargement du suivi…", "Loading follow-up…")}
      </p>
    );
  }

  const opened = openCase ? data.cases.find((item) => item.id === openCase) : undefined;
  const dirty =
    settings.enabled !== data.settings.enabled ||
    (settings.days || "") !== (data.settings.days ? String(data.settings.days) : "") ||
    settings.keys.join() !== data.settings.keys.join();

  const settingsCard = (
    <Card className="space-y-3 p-4" data-testid="follow-up-settings">
      <div>
        <h2 className="text-base font-semibold">{tr("Réglages du suivi", "Follow-up settings")}</h2>
        <DismissibleHint id="follow-up-settings" variant="inline">
          {tr(
            "Chaque fiche de cette enquête devient une visite d'un patient : l'infirmière choisit le patient sur le téléphone avant la première question.",
            "Each record of this survey becomes a patient visit: the nurse picks the patient on the phone before the first question.",
          )}
        </DismissibleHint>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
        <input
          type="checkbox"
          className="size-5 accent-cyan-600"
          checked={settings.enabled}
          onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })}
        />
        {tr("Suivi de patients activé pour cette enquête", "Patient follow-up enabled for this survey")}
      </label>
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <div className="space-y-1">
          <Label htmlFor={`${ids}-days`}>{tr("Une visite tous les (jours)", "One visit every (days)")}</Label>
          <Input
            id={`${ids}-days`}
            inputMode="numeric"
            placeholder={tr("ex. 30", "e.g. 30")}
            value={settings.days}
            onChange={(event) => setSettings({ ...settings, days: event.target.value.replace(/[^0-9]/g, "") })}
          />
          <p className="text-xs text-muted-foreground">{tr("Vide : pas d'échéance ni de retard.", "Empty: no due dates or delays.")}</p>
        </div>
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">
            {tr(`Variables suivies (${FOLLOW_UP_MAX_KEYS} au plus)`, `Tracked variables (${FOLLOW_UP_MAX_KEYS} max)`)}
          </legend>
          {fields.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {tr("Ajoutez d'abord les questions de la visite (glycémie, poids…).", "First add the visit questions (blood sugar, weight…).")}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {fields.map((question) => {
                const checked = settings.keys.includes(question.name);
                return (
                  <label
                    key={question.name}
                    className={cn(
                      "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-sm",
                      checked ? "border-cyan-600 bg-cyan-50 font-semibold dark:bg-cyan-950/40" : "border-border bg-soft hover:bg-soft-hover",
                    )}
                  >
                    <input
                      type="checkbox"
                      className="size-4 accent-cyan-600"
                      checked={checked}
                      disabled={!checked && settings.keys.length >= FOLLOW_UP_MAX_KEYS}
                      onChange={() =>
                        setSettings({ ...settings, keys: checked ? settings.keys.filter((key) => key !== question.name) : [...settings.keys, question.name] })
                      }
                    />
                    {question.label || question.name}
                  </label>
                );
              })}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {tr(
              "Montrées à l'infirmière (dernière valeur) et tracées ici d'une visite à l'autre.",
              "Shown to the nurse (latest value) and plotted here from visit to visit.",
            )}
          </p>
        </fieldset>
      </div>
      <Button type="button" onClick={() => void saveSettings()} disabled={busy || !dirty}>
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />}
        {tr("Enregistrer les réglages", "Save settings")}
      </Button>
    </Card>
  );

  const importCard = (
    <Card className="space-y-3 p-4" data-testid="follow-up-import">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{tr("Importer les patients et leurs visites passées", "Import patients and their past visits")}</h2>
          <p className="text-sm text-muted-foreground">
            {tr(
              "Un fichier Excel ou CSV, une ligne par patient ou une ligne par visite. Colonnes reconnues : « code » (obligatoire), « nom », « infirmiere », « date_entree », « date_visite ». Une colonne qui porte le nom d'une question (glycemie, poids…) devient une valeur de visite ; les autres (sexe, âge, type de diabète) sont les données de départ. Réimporter met à jour sans doublon.",
              "An Excel or CSV file, one row per patient or one row per visit. Recognised columns: “code” (required), “nom” (name), “infirmiere” (nurse), “date_entree” (enrolment), “date_visite” (visit date). A column named after a question (glycemie, poids…) becomes a visit value; the others (sex, age, diabetes type) are baseline data. Re-importing updates without duplicates.",
            )}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => download("modele-suivi-patients.csv", new Blob([`\uFEFF${TEMPLATE}`], { type: "text/csv;charset=utf-8" }))}
        >
          <Download className="size-4" aria-hidden />
          {tr("Modèle", "Template")}
        </Button>
      </div>
      <label
        htmlFor={`${ids}-file`}
        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-soft px-4 text-sm font-semibold hover:bg-soft-hover"
      >
        <FileUp className="size-4" aria-hidden />
        {tr("Choisir le fichier", "Choose the file")}
      </label>
      <input
        ref={fileInput}
        id={`${ids}-file`}
        type="file"
        accept=".csv,.tsv,.txt,.xlsx,.xls,.ods,text/csv"
        className="sr-only"
        onChange={(event) => event.target.files?.[0] && void readFile(event.target.files[0])}
      />
      {parsed && (
        <div className="space-y-2 rounded-lg border border-[#c5ceda] bg-[#fbfcfd] p-3 text-sm dark:border-border dark:bg-card" data-testid="follow-up-preview">
          <p>
            <span className="font-semibold">{parsed.file}</span> ·{" "}
            {tr(
              `${formatNumber(parsed.cases.length)} patient(s), ${formatNumber(parsed.visits.length)} visite(s) passée(s)`,
              `${formatNumber(parsed.cases.length)} patient(s), ${formatNumber(parsed.visits.length)} past visit(s)`,
            )}
          </p>
          <ul className="flex flex-wrap gap-1.5 text-xs">
            {parsed.columns
              .filter((column) => column.role !== "ignored")
              .map((column) => (
                <li key={column.header} className="rounded-md border border-border bg-card px-2 py-1">
                  <span className="font-semibold">{column.header}</span> →{" "}
                  {
                    {
                      code: tr("code patient", "patient code"),
                      label: tr("nom", "name"),
                      agent: tr("infirmière", "nurse"),
                      enrolled: tr("date d'entrée", "enrolment date"),
                      date: tr("date de visite", "visit date"),
                      question: tr("valeur de visite", "visit value"),
                      attribute: tr("donnée de départ", "baseline data"),
                      ignored: "",
                    }[column.role]
                  }
                </li>
              ))}
          </ul>
          {parsed.unknownAgents.length > 0 && (
            <p className="flex items-start gap-1 text-xs text-amber-800 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {tr(
                `Infirmière(s) introuvable(s) dans l'enquête, patients laissés à toute l'équipe : ${parsed.unknownAgents.slice(0, 6).join(", ")}${parsed.unknownAgents.length > 6 ? "…" : ""}. Ajoutez-les dans « Équipe de terrain » puis réimportez.`,
                `Nurse(s) not found in the survey, patients left to the whole team: ${parsed.unknownAgents.slice(0, 6).join(", ")}${parsed.unknownAgents.length > 6 ? "…" : ""}. Add them under “Field team” and re-import.`,
              )}
            </p>
          )}
          {parsed.errors.length > 0 && (
            <ul className="space-y-0.5 text-xs text-rose-700 dark:text-rose-400">
              {parsed.errors.slice(0, 8).map((error) => (
                <li key={error} className="flex items-start gap-1">
                  <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  {error}
                </li>
              ))}
              {parsed.errors.length > 8 && <li>{tr(`… et ${parsed.errors.length - 8} autre(s)`, `… and ${parsed.errors.length - 8} more`)}</li>}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void runImport()} disabled={busy || !parsed.cases.length}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FileUp className="size-4" aria-hidden />}
              {tr(`Importer ${formatNumber(parsed.cases.length)} patient(s)`, `Import ${formatNumber(parsed.cases.length)} patient(s)`)}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setParsed(null)}>
              {tr("Annuler", "Cancel")}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );

  if (!data.cases.length) {
    return (
      <div className="space-y-4">
        {settingsCard}
        <EmptyState
          compact
          title={tr("Aucun patient pour l'instant", "No patients yet")}
          description={tr(
            "Importez la liste de vos patients (et leurs visites passées si vous les avez), ou laissez les infirmières inscrire les nouveaux patients depuis le téléphone.",
            "Import your patient list (and their past visits if you have them), or let nurses enrol new patients from the phone.",
          )}
        />
        {importCard}
        {confirmDialog}
      </div>
    );
  }

  const tiles: Array<[string, number, typeof CheckCircle2, string]> = [
    [tr("Patients suivis", "Patients followed"), counts.active, HeartPulse, "text-foreground"],
    [tr("En retard de visite", "Overdue"), counts.late, AlertTriangle, DUE.late.text],
    [tr("À voir cette semaine", "Due this week"), counts.soon, Clock, DUE.soon.text],
    [tr("Visites enregistrées", "Visits recorded"), counts.visits, CheckCircle2, "text-foreground"],
  ];

  return (
    <div className="space-y-4">
      {!data.settings.enabled && (
        <p className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {tr(
            "Suivi désactivé : le téléphone ne propose pas les patients. Activez-le dans les réglages ci-dessous.",
            "Follow-up disabled: the phone does not offer patients. Enable it in the settings below.",
          )}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="follow-up-tiles">
        {tiles.map(([label, value, Icon, tone]) => (
          <Card key={label} className="p-3">
            <p className={cn("flex items-center gap-1.5 text-xs font-semibold", tone)}>
              <Icon className="size-3.5" aria-hidden />
              {label}
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{formatNumber(value)}</p>
          </Card>
        ))}
      </div>

      {keys.length > 0 && (
        <Card className="space-y-3 p-4" data-testid="follow-up-evolution">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">{tr("Évolution des patients", "Patient progress")}</h2>
              <DismissibleHint id="follow-up-evolution" variant="inline">
                {tr(
                  "Moyenne de la cohorte par mois de suivi (mois 0 = première visite de chaque patient), visites passées importées comprises. Un mois suivi par moins de 3 patients n'est pas tracé.",
                  "Cohort mean by month of follow-up (month 0 = each patient's first visit), imported past visits included. A month with fewer than 3 patients is not plotted.",
                )}
              </DismissibleHint>
            </div>
            <div className="w-56 space-y-1">
              <Label htmlFor={`${ids}-metric`}>{tr("Variable", "Variable")}</Label>
              <select id={`${ids}-metric`} className={selectClass} value={activeMetric} onChange={(event) => setMetric(event.target.value)}>
                {keys.map((key) => (
                  <option key={key} value={key}>
                    {labelOf.get(key) ?? key}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {change && (
            <div className="grid gap-2 text-sm sm:grid-cols-4">
              <p className="rounded-lg border border-border p-2">
                <span className="block text-xs text-muted-foreground">{tr("Première → dernière valeur (moyenne)", "First → last value (mean)")}</span>
                <span className="font-semibold tabular-nums">
                  {formatNumber(change.firstMean, { maximumFractionDigits: 2 })} → {formatNumber(change.lastMean, { maximumFractionDigits: 2 })}
                </span>
              </p>
              {(
                [
                  [tr("En baisse", "Down"), change.down, ArrowDownRight],
                  [tr("Stables (± 5 %)", "Stable (± 5%)"), change.stable, ArrowRight],
                  [tr("En hausse", "Up"), change.up, ArrowUpRight],
                ] as const
              ).map(([label, value, Icon]) => (
                <p key={label} className="rounded-lg border border-border p-2">
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Icon className="size-3.5" aria-hidden />
                    {label}
                  </span>
                  <span className="font-semibold tabular-nums">
                    {formatNumber(value)} <span className="text-xs font-normal text-muted-foreground">/ {formatNumber(change.patients)}</span>
                  </span>
                </p>
              ))}
            </div>
          )}
          {evolution.length >= 2 ? (
            <>
              <LineChart
                testId="follow-up-chart"
                label={tr(
                  `Moyenne de ${labelOf.get(activeMetric) ?? activeMetric} par mois de suivi (détail dans le tableau)`,
                  `Mean ${labelOf.get(activeMetric) ?? activeMetric} by month of follow-up (details in the table)`,
                )}
                points={evolution.map((bucket) => ({
                  x: bucket.month,
                  y: bucket.mean,
                  title: tr(
                    `Mois ${bucket.month} : moyenne ${formatNumber(bucket.mean, { maximumFractionDigits: 2 })}, ${bucket.patients} patients`,
                    `Month ${bucket.month}: mean ${formatNumber(bucket.mean, { maximumFractionDigits: 2 })}, ${bucket.patients} patients`,
                  ),
                }))}
                xLabel={(month) => tr(`mois ${month}`, `month ${month}`)}
              />
              <details className="text-sm">
                <summary className="min-h-11 cursor-pointer py-2 font-semibold">{tr("Voir le tableau", "Show the table")}</summary>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-96 text-left text-sm">
                    <thead className="text-xs text-muted-foreground">
                      <tr>
                        <th className="py-1 pr-3 font-medium">{tr("Mois de suivi", "Follow-up month")}</th>
                        <th className="py-1 pr-3 font-medium">{tr("Patients", "Patients")}</th>
                        <th className="py-1 pr-3 font-medium">{tr("Moyenne", "Mean")}</th>
                        <th className="py-1 font-medium">{tr("Médiane", "Median")}</th>
                      </tr>
                    </thead>
                    <tbody className="tabular-nums">
                      {evolution.map((bucket) => (
                        <tr key={bucket.month} className="border-t border-border">
                          <td className="py-1 pr-3">{bucket.month}</td>
                          <td className="py-1 pr-3">{formatNumber(bucket.patients)}</td>
                          <td className="py-1 pr-3">{formatNumber(bucket.mean, { maximumFractionDigits: 2 })}</td>
                          <td className="py-1">{formatNumber(bucket.median, { maximumFractionDigits: 2 })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              {tr(
                "Pas encore assez de visites pour tracer une courbe (2 mois suivis par 3 patients au moins).",
                "Not enough visits yet to draw a curve (2 months followed by at least 3 patients).",
              )}
            </p>
          )}
        </Card>
      )}

      <Card className="space-y-3 p-4" data-testid="follow-up-list">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-base font-semibold">{tr(`Patients (${formatNumber(data.cases.length)})`, `Patients (${formatNumber(data.cases.length)})`)}</h2>
          <Button type="button" variant="outline" size="sm" onClick={exportList}>
            <Download className="size-4" aria-hidden />
            {tr("Exporter la liste (CSV)", "Export the list (CSV)")}
          </Button>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="relative min-w-52 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              aria-label={tr("Rechercher un patient (code ou nom)", "Search a patient (code or name)")}
              placeholder={tr("Code ou nom du patient", "Patient code or name")}
              className="pl-8"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setShown(LIST_STEP);
              }}
            />
          </div>
          <div role="group" aria-label={tr("Filtrer", "Filter")} className="flex flex-wrap gap-1">
            {(
              [
                ["all", tr("Tous", "All"), data.cases.length],
                ["late", DUE.late.word(), counts.late],
                ["soon", DUE.soon.word(), counts.soon],
                ["closed", tr("Clos", "Closed"), counts.closed],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => {
                  setFilter(id);
                  setShown(LIST_STEP);
                }}
                className={cn(
                  "min-h-11 rounded-lg border px-3 text-sm font-semibold",
                  filter === id
                    ? "border-cyan-600 bg-cyan-50 text-foreground dark:bg-cyan-950/40"
                    : "border-border bg-soft text-muted-foreground hover:bg-soft-hover",
                )}
              >
                {label} · {formatNumber(count)}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-2 pr-3 font-medium">{tr("Patient", "Patient")}</th>
                <th className="py-2 pr-3 font-medium">{tr("Prochaine visite", "Next visit")}</th>
                <th className="py-2 pr-3 font-medium">{tr("Visites", "Visits")}</th>
                <th className="py-2 pr-3 font-medium">{tr("Infirmière", "Nurse")}</th>
                {keys.slice(0, 3).map((key) => (
                  <th key={key} className="py-2 pr-3 font-medium">
                    {labelOf.get(key) ?? key}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, shown).map(({ item, due }) => (
                <tr key={item.id} className="border-t border-border align-top">
                  <td className="py-2 pr-3">
                    <button
                      type="button"
                      className="min-h-11 text-left font-semibold text-cyan-800 hover:underline dark:text-cyan-300"
                      onClick={() => setOpenCase(item.id)}
                    >
                      {item.code}
                      {item.label && <span className="block text-xs font-normal text-muted-foreground">{item.label}</span>}
                    </button>
                  </td>
                  <td className="py-2 pr-3">
                    <DueBadge info={due} />
                  </td>
                  <td className="py-2 pr-3 tabular-nums">
                    {formatNumber(item.visits)}
                    <span className="block text-xs text-muted-foreground">{shortDate(item.lastVisit)}</span>
                  </td>
                  <td className="py-2 pr-3">
                    <select
                      aria-label={tr(`Infirmière de ${item.code}`, `Nurse of ${item.code}`)}
                      className={cn(selectClass, "w-40")}
                      value={item.agentId ?? ""}
                      onChange={(event) => void act({ action: "agent", caseId: item.id, agentId: event.target.value || null })}
                    >
                      <option value="">{tr("Toute l'équipe", "Whole team")}</option>
                      {data.agents.map((agent) => (
                        <option key={agent.id} value={agent.id}>
                          {agent.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  {keys.slice(0, 3).map((key) => (
                    <td key={key} className="py-2 pr-3 tabular-nums">
                      <Trend first={item.firstValues[key]} last={item.lastValues[key]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && <p className="py-3 text-sm text-muted-foreground">{tr("Aucun patient ne correspond.", "No matching patient.")}</p>}
        </div>
        {filtered.length > shown && (
          <Button type="button" variant="outline" onClick={() => setShown(shown + LIST_STEP)}>
            {tr(`Afficher ${Math.min(LIST_STEP, filtered.length - shown)} de plus`, `Show ${Math.min(LIST_STEP, filtered.length - shown)} more`)}
          </Button>
        )}
      </Card>

      {opened && (
        <CaseDetail
          key={opened.id}
          surveyId={surveyId}
          item={opened}
          keys={keys}
          labelOf={labelOf}
          agentName={agentName}
          due={dueOf(opened, data.settings.days, today)}
          onClose={() => setOpenCase(null)}
          onStatus={(status) =>
            void act(
              { action: "status", caseId: opened.id, status },
              status === "closed" ? tr("Dossier clos.", "Record closed.") : tr("Dossier rouvert.", "Record reopened."),
            )
          }
          onDelete={async () => {
            const ok = await confirm({
              title: tr(`Supprimer le dossier ${opened.code} ?`, `Delete record ${opened.code}?`),
              body: tr(
                "Seulement pour un dossier importé par erreur, sans visite reçue du téléphone. Les visites passées importées sont supprimées avec lui.",
                "Only for a record imported by mistake, with no visit received from the phone. Imported past visits are deleted with it.",
              ),
              confirmLabel: tr("Supprimer", "Delete"),
              destructive: true,
            });
            if (!ok) return;
            setOpenCase(null);
            await act({ action: "delete", caseId: opened.id }, tr("Dossier supprimé.", "Record deleted."));
          }}
        />
      )}

      <DismissibleHint id="suivi-patients" icon={HeartPulse} variant="inline">
        {tr(
          "Les visites passées importées et les fiches reçues du téléphone forment l'historique de chaque patient. Une fiche dont le patient est inconnu, clos ou suivi par une autre infirmière est reçue « à vérifier », jamais perdue. Dans « Données reçues », la colonne _patient regroupe les visites d'un même patient pour l'analyse.",
          "Imported past visits and records received from the phone form each patient's history. A record whose patient is unknown, closed or followed by another nurse is received “to review”, never lost. In “Received data”, the _patient column groups a patient's visits for analysis.",
        )}
      </DismissibleHint>
      {settingsCard}
      {importCard}
      {confirmDialog}
    </div>
  );
}

function CaseDetail({
  surveyId,
  item,
  keys,
  labelOf,
  agentName,
  due,
  onClose,
  onStatus,
  onDelete,
}: {
  surveyId: string;
  item: FollowUpCase;
  keys: string[];
  labelOf: Map<string, string>;
  agentName: Map<string, string>;
  due: ReturnType<typeof dueOf>;
  onClose: () => void;
  onStatus: (status: "active" | "closed") => void;
  onDelete: () => void;
}) {
  const adminApi = useAdminApi();
  const [visits, setVisits] = useState<FollowUpVisit[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    adminApi<{ visits: FollowUpVisit[] }>(`surveys/${surveyId}/follow-up/cases/${item.id}`)
      .then((result) => alive && setVisits(result.visits))
      .catch((error) => toast.error(apiErrorMessage(error)));
    ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    return () => {
      alive = false;
    };
  }, [adminApi, surveyId, item.id]);

  const columns = useMemo(() => {
    const seen = new Set(keys);
    for (const visit of visits ?? []) for (const key of Object.keys(visit.values)) seen.add(key);
    return [...seen];
  }, [visits, keys]);

  return (
    <Card ref={ref} className="scroll-mt-4 space-y-4 p-4" data-testid="follow-up-case">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">
            {item.code}
            {item.label && <span className="font-normal text-muted-foreground"> · {item.label}</span>}
          </h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <DueBadge info={due} />
            <span>
              {item.agentId
                ? tr(`Infirmière : ${agentName.get(item.agentId) ?? "—"}`, `Nurse: ${agentName.get(item.agentId) ?? "—"}`)
                : tr("Toute l'équipe", "Whole team")}
            </span>
            {item.enrolledOn && <span>{tr(`Entrée : ${shortDate(item.enrolledOn)}`, `Enrolled: ${shortDate(item.enrolledOn)}`)}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {item.status === "active" ? (
            <Button type="button" variant="outline" size="sm" onClick={() => onStatus("closed")}>
              <Archive className="size-4" aria-hidden />
              {tr("Clore le dossier", "Close the record")}
            </Button>
          ) : (
            <Button type="button" variant="outline" size="sm" onClick={() => onStatus("active")}>
              <RotateCcw className="size-4" aria-hidden />
              {tr("Rouvrir", "Reopen")}
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={onDelete}>
            <Trash2 className="size-4" aria-hidden />
            {tr("Supprimer", "Delete")}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label={tr("Fermer la fiche du patient", "Close the patient record")}>
            <X className="size-4" aria-hidden />
          </Button>
        </div>
      </div>
      {Object.keys(item.attributes).length > 0 && (
        <dl className="flex flex-wrap gap-2 text-sm">
          {Object.entries(item.attributes).map(([name, value]) => (
            <div key={name} className="rounded-lg border border-border px-2 py-1">
              <dt className="text-xs text-muted-foreground">{name}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {!visits ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {tr("Chargement de l'historique…", "Loading history…")}
        </p>
      ) : visits.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tr("Aucune visite pour l'instant.", "No visits yet.")}</p>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {keys.map((key) => {
              const points = caseSeries(visits, key);
              if (points.length < 2) return null;
              const start = Date.parse(points[0].date);
              return (
                <div key={key}>
                  <h3 className="text-sm font-semibold">{labelOf.get(key) ?? key}</h3>
                  <LineChart
                    label={tr(
                      `${labelOf.get(key) ?? key} de ${item.code} à chaque visite (détail dans le tableau)`,
                      `${labelOf.get(key) ?? key} of ${item.code} at each visit (details in the table)`,
                    )}
                    points={points.map((point) => ({
                      x: (Date.parse(point.date) - start) / 86_400_000,
                      y: point.value,
                      title: `${shortDate(point.date)} : ${show(point.value)}`,
                    }))}
                    xLabel={(days) => shortDate(new Date(start + days * 86_400_000).toISOString())}
                  />
                </div>
              );
            })}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3 font-medium">{tr("Date", "Date")}</th>
                  <th className="py-1 pr-3 font-medium">{tr("Source", "Source")}</th>
                  {columns.map((key) => (
                    <th key={key} className="py-1 pr-3 font-medium">
                      {labelOf.get(key) ?? key}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {visits.toReversed().map((visit, index) => (
                  <tr key={`${visit.date}-${index}`} className="border-t border-border">
                    <td className="py-1 pr-3 whitespace-nowrap">{shortDate(visit.date)}</td>
                    <td className="py-1 pr-3 whitespace-nowrap">
                      {visit.source === "import" ? (
                        <span className="text-muted-foreground">{tr("Importée", "Imported")}</span>
                      ) : (
                        <span className={cn("inline-flex items-center gap-1", visit.review && "text-amber-700 dark:text-amber-400")}>
                          {visit.review ? <AlertTriangle className="size-3.5" aria-hidden /> : <CheckCircle2 className="size-3.5" aria-hidden />}
                          {visit.agentId ? (agentName.get(visit.agentId) ?? tr("Téléphone", "Phone")) : tr("Téléphone", "Phone")}
                          {visit.review && ` · ${tr("à vérifier", "to review")}`}
                        </span>
                      )}
                    </td>
                    {columns.map((key) => (
                      <td key={key} className="py-1 pr-3">
                        {show(visit.values[key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}
