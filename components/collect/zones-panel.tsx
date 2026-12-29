"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, Copy, Download, FileUp, Loader2, MapPin, Trash2, UserPlus, X, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ApiError, apiErrorMessage } from "@/components/collect/admin-api";
import { useAdminApi } from "@/components/collect/collect-api";
import { IMPORT_MAX } from "@/components/collect/large-submissions";
import { coverageOf, coverageTotals, exportTable, parseZonesCsv, toCsv, type Coverage, type CoverageItem, type CoverageTone, type ParsedZones } from "@/lib/collect/census";
import { IMPORT_PAGE, recordsPath, type RecordsPage } from "@/lib/collect/large";
import type { Question } from "@/lib/collect/form";
import { formatNumber, tr } from "@/lib/i18n";
import { cn, formatDateTime } from "@/lib/utils";
import { readTextFile } from "@/lib/text-encoding";

type Assignments = { assignments: Array<{ zoneId: string; agentId: string; path: string; name: string }>; agents: Array<{ id: string; name: string }> };
type DuplicatePair = { a: string; b: string; reason: "gps" | "keys"; distance?: number; zonePath?: string; aAgent?: string; bAgent?: string; aReceivedAt: string; bReceivedAt: string };

const selectClass = "h-10 w-full min-w-0 rounded-lg border border-input bg-card px-2 text-sm pointer-coarse:h-11";
const TEMPLATE = "province_code;province;commune_code;commune;zd_code;zd;menages;lat;lng\nKN;Kinshasa;LIM;Limete;01;Zone 01;120;-4.35;15.34\nKN;Kinshasa;LIM;Limete;02;Zone 02;80;;\n";

const TONES: Record<CoverageTone, { icon: typeof CheckCircle2; word: () => string; text: string; bar: string; dot: string }> = {
  emerald: { icon: CheckCircle2, word: () => tr("Couverte", "Covered"), text: "text-emerald-700 dark:text-emerald-400", bar: "bg-emerald-600", dot: "#059669" },
  amber: { icon: AlertTriangle, word: () => tr("Partielle", "Partial"), text: "text-amber-700 dark:text-amber-400", bar: "bg-amber-500", dot: "#d97706" },
  rose: { icon: XCircle, word: () => tr("Faible", "Low"), text: "text-rose-700 dark:text-rose-400", bar: "bg-rose-600", dot: "#e11d48" },
  none: { icon: CircleDashed, word: () => tr("Sans objectif", "No target"), text: "text-muted-foreground", bar: "bg-slate-400", dot: "#64748b" },
};

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function CoverageCell({ item }: { item: { expected?: number; received: number } }) {
  const { rate, tone } = coverageOf(item);
  const style = TONES[tone];
  const Icon = style.icon;
  const word = rate !== undefined && rate > 1.1 ? tr("Dépassée", "Exceeded") : style.word();
  return (
    <div className="min-w-32 space-y-1">
      <span className={cn("inline-flex items-center gap-1 text-xs font-semibold", style.text)}>
        <Icon className="size-3.5" aria-hidden />
        {word}
        {rate !== undefined && ` · ${formatNumber(rate * 100, { maximumFractionDigits: 0 })} %`}
      </span>
      {rate !== undefined && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className={cn("h-full rounded-full", style.bar)} style={{ width: `${Math.min(rate, 1) * 100}%` }} />
        </div>
      )}
    </div>
  );
}

/** Carte de points : une zone par point (centre donné à l'import), couleur selon la couverture. */
function DotMap({ items, onOpen }: { items: CoverageItem[]; onOpen: (item: CoverageItem) => void }) {
  const placed = items.filter((item) => item.lat !== undefined && item.lng !== undefined);
  if (placed.length < 2) return null;
  const lats = placed.map((item) => item.lat!);
  const lngs = placed.map((item) => item.lng!);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const width = 320;
  const height = 200;
  const pad = 14;
  const spanLng = Math.max(maxLng - minLng, 1e-6);
  const spanLat = Math.max(maxLat - minLat, 1e-6);
  const x = (lng: number) => pad + ((lng - minLng) / spanLng) * (width - 2 * pad);
  const y = (lat: number) => pad + ((maxLat - lat) / spanLat) * (height - 2 * pad);
  return (
    <figure className="space-y-2">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full max-w-md rounded-lg border border-[#c5ceda] bg-[#fbfcfd] dark:border-border dark:bg-card" role="img" aria-label={tr("Carte des zones (détail dans le tableau)", "Map of areas (details in the table)")}>
        {placed.map((item) => {
          const { tone, rate } = coverageOf(item);
          return (
            <g key={item.id} className={item.children ? "cursor-pointer" : undefined} onClick={() => item.children && onOpen(item)}>
              <circle cx={x(item.lng!)} cy={y(item.lat!)} r={12} fill="transparent" />
              <circle cx={x(item.lng!)} cy={y(item.lat!)} r={5} fill={TONES[tone].dot} stroke="#fbfcfd" strokeWidth={2} />
              <title>{`${item.name} : ${formatNumber(item.received)}${item.expected ? ` / ${formatNumber(item.expected)}` : ""}${rate !== undefined ? ` (${formatNumber(rate * 100, { maximumFractionDigits: 0 })} %)` : ""}`}</title>
            </g>
          );
        })}
      </svg>
      <figcaption className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {(["emerald", "amber", "rose", "none"] as const).map((tone) => (
          <span key={tone} className="inline-flex items-center gap-1">
            <svg className="size-2.5" viewBox="0 0 10 10" aria-hidden>
              <circle cx="5" cy="5" r="5" fill={TONES[tone].dot} />
            </svg>
            {TONES[tone].word()}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/**
 * Onglet « Zones » d'une enquête (recensement, ADR 0032) : découpage géographique importé
 * d'un fichier, couverture niveau par niveau (calculée par la base), zones confiées aux
 * enquêteurs, doublons de ménages, export CSV ou Parquet d'une zone.
 */
export function ZonesPanel({ surveyId, questions }: { surveyId: string; questions: Question[] }) {
  const adminApi = useAdminApi();
  const ids = useId();
  const [confirmDialog, confirm] = useConfirm();
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [team, setTeam] = useState<Assignments | null>(null);
  const [parsed, setParsed] = useState<ParsedZones | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState<{ path: string; done: number } | null>(null);
  const cancelExportRef = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(
    async (target: string | null) => {
      try {
        const { coverage: loaded } = await adminApi<{ coverage: Coverage }>(`surveys/${surveyId}/zones${target ? `?parent=${target}` : ""}`);
        setCoverage(loaded);
      } catch (error) {
        if (error instanceof ApiError && error.code === "census_unavailable") setUnavailable(true);
        else toast.error(apiErrorMessage(error));
      }
    },
    [adminApi, surveyId],
  );
  const loadTeam = useCallback(async () => {
    try {
      setTeam(await adminApi<Assignments>(`surveys/${surveyId}/zones/assignments`));
    } catch {
      setTeam(null);
    }
  }, [adminApi, surveyId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(null);
    void loadTeam();
  }, [load, loadTeam]);

  const hasZones = Boolean(coverage?.levels?.length);
  const totals = useMemo(() => coverageTotals(coverage?.items ?? []), [coverage]);
  const agentName = useMemo(() => new Map((team?.agents ?? []).map((agent) => [agent.id, agent.name])), [team]);

  async function readFile(file: File) {
    const result = parseZonesCsv(await readTextFile(file));
    setParsed(result);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function importZones() {
    if (!parsed?.rows.length) return;
    setBusy(true);
    try {
      const result = await adminApi<{ zones: number; created: number }>(`surveys/${surveyId}/zones`, { body: { levels: parsed.levels, rows: parsed.rows } });
      toast.success(tr(`${formatNumber(result.zones)} zones (dont ${formatNumber(result.created)} nouvelles).`, `${formatNumber(result.zones)} areas (${formatNumber(result.created)} new).`));
      setParsed(null);
      await load(null);
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function clearZones() {
    const ok = await confirm({
      title: tr("Effacer toutes les zones ?", "Clear all areas?"),
      body: tr("Possible seulement si aucune fiche n'y est encore rangée. Les affectations des enquêteurs sont aussi effacées.", "Only possible while no record is filed in them. Enumerator assignments are cleared too."),
      confirmLabel: tr("Effacer", "Clear"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await adminApi(`surveys/${surveyId}/zones`, { method: "DELETE" });
      setCoverage(null);
      await load(null);
      await loadTeam();
    } catch (error) {
      toast.error(apiErrorMessage(error));
    }
  }

  async function assign(zoneId: string, agentId: string, assigned: boolean) {
    try {
      setTeam(await adminApi<Assignments>(`surveys/${surveyId}/zones/assignments`, { body: { zoneId, agentId, assigned } }));
    } catch (error) {
      toast.error(apiErrorMessage(error));
    }
  }

  async function exportZone(path: string | undefined, format: "csv" | "parquet") {
    cancelExportRef.current = false;
    setExporting({ path: path ?? "", done: 0 });
    try {
      const collected: RecordsPage["submissions"] = [];
      const names: Record<string, string> = {};
      let before: number | undefined;
      do {
        const page = await adminApi<RecordsPage & { enumerators: Record<string, string> }>(recordsPath(surveyId, path ? { zone: path } : {}, before, IMPORT_PAGE));
        collected.push(...page.submissions);
        Object.assign(names, page.enumerators);
        before = page.next;
        setExporting({ path: path ?? "", done: collected.length });
      } while (before !== undefined && !cancelExportRef.current && collected.length < IMPORT_MAX);
      if (cancelExportRef.current) {
        toast.info(tr("Export annulé.", "Export cancelled."));
        return;
      }
      collected.reverse();
      const table = exportTable(collected, { levels: coverage?.levels ?? [], questions: questions.filter((question) => question.type !== "note"), enumerators: names });
      const base = `recensement-${(path || "tout").replace(/\//g, "-")}`;
      if (format === "csv") download(`${base}.csv`, new Blob([toCsv(table)], { type: "text/csv;charset=utf-8" }));
      else {
        const { parquetWriteBuffer } = await import("hyparquet-writer");
        const buffer = parquetWriteBuffer({
          columnData: table.columns.map((name, index) => ({ name, data: table.rows.map((row) => row[index]), type: "STRING" as const })),
        });
        download(`${base}.parquet`, new Blob([buffer], { type: "application/vnd.apache.parquet" }));
      }
      if (before !== undefined && collected.length >= IMPORT_MAX) {
        toast.warning(tr(`Export limité à ${formatNumber(IMPORT_MAX)} fiches : exportez zone par zone.`, `Export limited to ${formatNumber(IMPORT_MAX)} records: export area by area.`));
      } else toast.success(tr(`${formatNumber(collected.length)} fiche(s) exportée(s).`, `${formatNumber(collected.length)} record(s) exported.`));
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setExporting(null);
    }
  }

  if (unavailable) {
    return (
      <Card className="p-4 text-sm">
        <p className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
          <AlertTriangle className="size-4" aria-hidden />
          {tr("Zones non activées", "Areas not enabled")}
        </p>
        <p className="mt-1 text-muted-foreground">{apiErrorMessage(new ApiError("census_unavailable", 501))}</p>
      </Card>
    );
  }
  if (!coverage) {
    return (
      <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden />
        {tr("Chargement des zones…", "Loading areas…")}
      </p>
    );
  }

  const importCard = (
    <Card className="space-y-3 p-4" data-testid="zones-import">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{hasZones ? tr("Mettre à jour le découpage", "Update the areas") : tr("Découpage géographique", "Geographic areas")}</h2>
          <p className="text-sm text-muted-foreground">
            {tr(
              "Un fichier CSV : une colonne « niveau_code » par niveau, du plus large au plus fin (province_code, commune_code, zd_code…), avec ou sans colonne de nom, puis « menages » (attendus), « lat » et « lng » si vous les avez. Réimporter met à jour sans créer de doublon.",
              "A CSV file: one “level_code” column per level, broadest first (province_code, commune_code, zd_code…), with or without a name column, then “menages” (expected), “lat” and “lng” if you have them. Re-importing updates without duplicates.",
            )}
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => download("modele-zones.csv", new Blob([`\uFEFF${TEMPLATE}`], { type: "text/csv;charset=utf-8" }))}>
          <Download className="size-4" aria-hidden />
          {tr("Modèle", "Template")}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`${ids}-file`} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-soft px-4 text-sm font-semibold hover:bg-soft-hover">
          <FileUp className="size-4" aria-hidden />
          {tr("Choisir le fichier", "Choose the file")}
        </label>
        <input ref={fileInput} id={`${ids}-file`} type="file" accept=".csv,text/csv" className="sr-only" onChange={(event) => event.target.files?.[0] && void readFile(event.target.files[0])} />
        {hasZones && (
          <Button type="button" variant="ghost" size="sm" onClick={() => void clearZones()}>
            <Trash2 className="size-4" aria-hidden />
            {tr("Effacer les zones", "Clear areas")}
          </Button>
        )}
      </div>
      {parsed && (
        <div className="space-y-2 rounded-lg border border-[#c5ceda] bg-[#fbfcfd] p-3 text-sm dark:border-border dark:bg-card" data-testid="zones-preview">
          <p>
            {tr(`${formatNumber(parsed.rows.length)} ligne(s) · niveaux : `, `${formatNumber(parsed.rows.length)} row(s) · levels: `)}
            <span className="font-semibold">{parsed.levels.join(" › ")}</span>
          </p>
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
          <div className="flex gap-2">
            <Button type="button" onClick={() => void importZones()} disabled={busy || !parsed.rows.length}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FileUp className="size-4" aria-hidden />}
              {tr(`Importer ${formatNumber(parsed.rows.length)} ligne(s)`, `Import ${formatNumber(parsed.rows.length)} row(s)`)}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setParsed(null)}>
              {tr("Annuler", "Cancel")}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );

  if (!hasZones) {
    return (
      <div className="space-y-4">
        <EmptyState
          compact
          title={tr("Aucune zone pour l'instant", "No areas yet")}
          description={tr(
            "Pour un recensement : importez le découpage (provinces, villes, communes, zones de dénombrement), confiez des zones aux enquêteurs, puis suivez la couverture zone par zone.",
            "For a census: import the areas (provinces, cities, districts, enumeration areas), give areas to enumerators, then follow coverage area by area.",
          )}
        />
        {importCard}
        {confirmDialog}
      </div>
    );
  }

  const currentPath = coverage.parent?.path;
  const levelName = coverage.levels[(coverage.parent?.level ?? 0)] ?? tr("Zone", "Area");
  const assignedHere = (zoneId: string) => (team?.assignments ?? []).filter((row) => row.zoneId === zoneId);

  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-4" data-testid="zones-coverage">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <nav aria-label={tr("Niveau affiché", "Level shown")} className="flex flex-wrap items-center gap-1 text-sm">
            {coverage.parent ? (
              <>
                <Button type="button" variant="ghost" size="sm" onClick={() => void load(coverage.parent?.parentId ?? null)}>
                  <ChevronLeft className="size-4" aria-hidden />
                  {tr("Niveau supérieur", "Up one level")}
                </Button>
                <span className="font-semibold">{coverage.parent.label}</span>
              </>
            ) : (
              <span className="font-semibold">{tr("Toutes les zones", "All areas")}</span>
            )}
          </nav>
          <div className="flex flex-wrap gap-2">
            {exporting ? (
              <Button type="button" variant="outline" size="sm" onClick={() => (cancelExportRef.current = true)}>
                <Loader2 className="size-4 animate-spin" aria-hidden />
                {tr(`Export : ${formatNumber(exporting.done)} fiche(s) · Annuler`, `Export: ${formatNumber(exporting.done)} record(s) · Cancel`)}
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" size="sm" onClick={() => void exportZone(currentPath, "csv")}>
                  <Download className="size-4" aria-hidden />
                  {tr("Exporter en CSV", "Export as CSV")}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => void exportZone(currentPath, "parquet")}>
                  <Download className="size-4" aria-hidden />
                  {tr("Exporter en Parquet", "Export as Parquet")}
                </Button>
              </>
            )}
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            [tr("Attendus", "Expected"), totals.expected !== undefined ? formatNumber(totals.expected) : "—"],
            [tr("Recensés", "Counted"), formatNumber(totals.received)],
            [tr("À vérifier", "To review"), formatNumber(totals.review)],
            ...(!coverage.parent ? [[tr("Fiches sans zone", "Records without area"), formatNumber(coverage.unzoned)]] : []),
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-[#c5ceda] bg-[#fbfcfd] p-3 dark:border-border dark:bg-card">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-lg font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>

        <DotMap items={coverage.items} onOpen={(item) => void load(item.id)} />

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="zones-table">
            <caption className="sr-only">{tr(`Couverture par ${levelName}`, `Coverage by ${levelName}`)}</caption>
            <thead className="border-b border-border text-xs text-muted-foreground">
              <tr>
                <th className="px-2 py-2">{levelName}</th>
                <th className="px-2 py-2 text-right">{tr("Attendus", "Expected")}</th>
                <th className="px-2 py-2 text-right">{tr("Recensés", "Counted")}</th>
                <th className="px-2 py-2">{tr("Couverture", "Coverage")}</th>
                <th className="px-2 py-2 text-right">{tr("À vérifier", "To review")}</th>
                <th className="px-2 py-2">{tr("Enquêteurs", "Enumerators")}</th>
                <th className="px-2 py-2">
                  <span className="sr-only">{tr("Actions", "Actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {coverage.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-2 py-2">
                    <span className="font-semibold">{item.name}</span> <span className="text-xs text-muted-foreground">{item.code}</span>
                    {item.lastReceivedAt && <span className="block text-xs text-muted-foreground">{tr(`dernière fiche ${formatDateTime(item.lastReceivedAt)}`, `last record ${formatDateTime(item.lastReceivedAt)}`)}</span>}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{item.expected !== undefined ? formatNumber(item.expected) : "—"}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{formatNumber(item.received)}</td>
                  <td className="px-2 py-2">
                    <CoverageCell item={item} />
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{formatNumber(item.review)}</td>
                  <td className="px-2 py-2">
                    <div className="flex flex-wrap items-center gap-1">
                      {assignedHere(item.id).map((row) => (
                        <span key={row.agentId} className="inline-flex items-center gap-0.5 rounded-full border border-border px-2 py-0.5 text-xs">
                          {agentName.get(row.agentId) ?? row.agentId}
                          <button
                            type="button"
                            className="inline-flex size-6 items-center justify-center rounded-full hover:bg-muted pointer-coarse:size-9"
                            aria-label={tr(`Retirer ${agentName.get(row.agentId) ?? ""} de ${item.name}`, `Remove ${agentName.get(row.agentId) ?? ""} from ${item.name}`)}
                            onClick={() => void assign(item.id, row.agentId, false)}
                          >
                            <X className="size-3" aria-hidden />
                          </button>
                        </span>
                      ))}
                      {team && team.agents.length > 0 && (
                        <span className="relative inline-flex items-center">
                          <UserPlus className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" aria-hidden />
                          <select
                            className="h-9 rounded-lg border border-input bg-card pr-2 pl-7 text-xs pointer-coarse:h-11"
                            aria-label={tr(`Confier ${item.name} à`, `Give ${item.name} to`)}
                            value=""
                            onChange={(event) => event.target.value && void assign(item.id, event.target.value, true)}
                          >
                            <option value="">{tr("Confier…", "Assign…")}</option>
                            {team.agents
                              .filter((agent) => !assignedHere(item.id).some((row) => row.agentId === agent.id))
                              .map((agent) => (
                                <option key={agent.id} value={agent.id}>
                                  {agent.name}
                                </option>
                              ))}
                          </select>
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-2 py-2 text-right">
                    {item.children > 0 && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => void load(item.id)} aria-label={tr(`Détail de ${item.name}`, `Details of ${item.name}`)}>
                        {tr(`${formatNumber(item.children)} sous-zone(s)`, `${formatNumber(item.children)} sub-area(s)`)}
                        <ChevronRight className="size-4" aria-hidden />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <DismissibleHint id="zones-chiffres" icon={MapPin} variant="inline">
          {tr(
            "Chiffres tenus par la base à chaque fiche reçue : cet écran reste rapide même à des millions de fiches. Une zone confiée couvre toutes ses sous-zones ; l'enquêteur choisit sa zone sur le téléphone avant chaque fiche.",
            "Figures kept by the database at each record received: this screen stays fast even with millions of records. An assigned area covers all its sub-areas; the enumerator picks the area on the phone before each record.",
          )}
        </DismissibleHint>
      </Card>

      <DuplicatesCard surveyId={surveyId} questions={questions} zone={coverage.parent ? { id: coverage.parent.id, label: coverage.parent.label } : null} names={agentName} />
      {importCard}
      {confirmDialog}
    </div>
  );
}

function DuplicatesCard({ surveyId, questions, zone, names }: { surveyId: string; questions: Question[]; zone: { id: string; label: string } | null; names: Map<string, string> }) {
  const adminApi = useAdminApi();
  const ids = useId();
  const gpsQuestions = questions.filter((question) => question.type === "geopoint");
  const keyQuestions = questions.filter((question) => question.type === "text" || question.type === "select_one" || question.type === "integer");
  const [gps, setGps] = useState(gpsQuestions[0]?.name ?? "");
  const [keys, setKeys] = useState<string[]>([]);
  const [meters, setMeters] = useState(15);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ pairs: DuplicatePair[]; enumerators: Record<string, string> } | null>(null);

  async function search() {
    if (!gps && !keys.length) {
      toast.error(tr("Choisissez une position GPS ou au moins une question clé.", "Choose a GPS position or at least one key question."));
      return;
    }
    setBusy(true);
    try {
      const params = new URLSearchParams({ meters: String(meters) });
      if (zone) params.set("zone", zone.id);
      if (gps) params.set("gps", gps);
      if (keys.length) params.set("keys", keys.join(","));
      setResult(await adminApi(`surveys/${surveyId}/zones/duplicates?${params.toString()}`));
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const who = (id?: string) => (id ? (result?.enumerators[id] ?? names.get(id) ?? id) : "—");

  return (
    <Card className="space-y-3 p-4" data-testid="duplicates-card">
      <div>
        <h2 className="text-base font-semibold">{tr("Ménages en double", "Duplicate households")}</h2>
        <p className="text-sm text-muted-foreground">
          {zone
            ? tr(`Dans ${zone.label} : fiches de la même zone à la même position, ou avec les mêmes réponses clés.`, `In ${zone.label}: records of the same area at the same position, or with the same key answers.`)
            : tr("Sur toute l'enquête (jusqu'à 200 000 fiches ; au-delà, ouvrez d'abord une zone).", "On the whole survey (up to 200,000 records; beyond, open an area first).")}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <div className="space-y-1">
          <label className="block text-xs font-medium" htmlFor={`${ids}-gps`}>
            {tr("Position GPS", "GPS position")}
          </label>
          <select id={`${ids}-gps`} className={selectClass} value={gps} onChange={(event) => setGps(event.target.value)}>
            <option value="">{tr("Ne pas comparer", "Do not compare")}</option>
            {gpsQuestions.map((question) => (
              <option key={question.id} value={question.name}>
                {question.label || question.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="block text-xs font-medium" htmlFor={`${ids}-meters`}>
            {tr("Distance (m)", "Distance (m)")}
          </label>
          <input id={`${ids}-meters`} type="number" min={1} max={500} className={selectClass} value={meters} onChange={(event) => setMeters(Math.min(500, Math.max(1, Number(event.target.value) || 15)))} />
        </div>
      </div>
      {keyQuestions.length > 0 && (
        <fieldset className="space-y-1">
          <legend className="text-xs font-medium">{tr("Questions clés (mêmes réponses = même ménage), 5 au plus", "Key questions (same answers = same household), 5 at most")}</legend>
          <div className="flex flex-wrap gap-2">
            {keyQuestions.slice(0, 40).map((question) => (
              <label key={question.id} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm">
                <input
                  type="checkbox"
                  checked={keys.includes(question.name)}
                  disabled={!keys.includes(question.name) && keys.length >= 5}
                  onChange={(event) => setKeys((current) => (event.target.checked ? [...current, question.name] : current.filter((name) => name !== question.name)))}
                />
                {question.label || question.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Button type="button" variant="outline" onClick={() => void search()} disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Copy className="size-4" aria-hidden />}
        {tr("Chercher les doublons", "Find duplicates")}
      </Button>
      {result &&
        (result.pairs.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs" data-testid="duplicates-table">
              <caption className="px-1 pb-2 text-left text-xs text-muted-foreground">
                {tr(`${formatNumber(result.pairs.length)} paire(s) à vérifier${result.pairs.length >= 500 ? " (500 premières)" : ""}`, `${formatNumber(result.pairs.length)} pair(s) to check${result.pairs.length >= 500 ? " (first 500)" : ""}`)}
              </caption>
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="px-2 py-2">{tr("Zone", "Area")}</th>
                  <th className="px-2 py-2">{tr("Motif", "Reason")}</th>
                  <th className="px-2 py-2">{tr("Fiche 1", "Record 1")}</th>
                  <th className="px-2 py-2">{tr("Fiche 2", "Record 2")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.pairs.map((pair) => (
                  <tr key={`${pair.a}-${pair.b}-${pair.reason}`}>
                    <td className="px-2 py-2">{pair.zonePath ?? "—"}</td>
                    <td className="px-2 py-2">
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="size-3.5" aria-hidden />
                        {pair.reason === "gps"
                          ? tr(`Même position (${formatNumber(pair.distance ?? 0, { maximumFractionDigits: 0 })} m)`, `Same position (${formatNumber(pair.distance ?? 0, { maximumFractionDigits: 0 })} m)`)
                          : tr("Mêmes réponses clés", "Same key answers")}
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      <span className="font-mono">{pair.a.slice(0, 8)}</span> · {who(pair.aAgent)} · {formatDateTime(pair.aReceivedAt)}
                    </td>
                    <td className="px-2 py-2">
                      <span className="font-mono">{pair.b.slice(0, 8)}</span> · {who(pair.bAgent)} · {formatDateTime(pair.bReceivedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400" role="status">
            <CheckCircle2 className="size-4" aria-hidden />
            {tr("Aucun doublon trouvé.", "No duplicate found.")}
          </p>
        ))}
    </Card>
  );
}
