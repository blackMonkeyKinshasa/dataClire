"use client";

/**
 * Dessin des graphiques avancés du rapport. Les calculs et contrôles sont dans
 * lib/engine/report-advanced.ts ; ici, seulement le dessin.
 *
 * Règles (skill dataviz) : couleurs par rôle (--series-N, ordre fixe), un seul axe
 * des valeurs par graphique, traits fins, info-bulle au survol, tableau consultable.
 * Les SVG maison portent `data-report-chart` : l'export (Word, PDF…) les capture.
 */
import { useMemo, type ReactNode } from "react";
import { AlertTriangle, Info, OctagonAlert } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { computeChart, type ChartData, type ChartIssue, type ChartTable } from "@/lib/engine/report-advanced";
import { formatNumber, tr } from "@/lib/i18n";
import type { Project, ReportBlock } from "@/types";

const INK = "var(--foreground)";
const MUTED = "var(--muted-foreground)";
const GRID = "var(--border)";
const series = (index: number) => `var(--series-${(index % 8) + 1})`;
/** « Autres » et « Non renseigné » restent en gris : jamais une couleur de série. */
const colorFor = (groups: string[], group: string | undefined) => {
  if (group === undefined) return series(0);
  const index = groups.indexOf(group);
  return index < 0 || group === tr("Autres", "Other") || group === tr("Non renseigné", "Not given") ? "var(--series-other)" : series(index);
};
const fmt = (value: number, digits = 1) => formatNumber(value, { maximumFractionDigits: digits });
const tick = { fontSize: 11, fill: MUTED };
/** Légende Recharts : le texte garde l'encre du texte, la pastille porte la couleur. */
const legendText = (value: string) => <span style={{ color: INK }}>{value}</span>;

/** Graduation « ronde » entre deux bornes. */
function niceTicks(min: number, max: number, count = 5) {
  if (!(max > min)) return [min];
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= raw) ?? power * 10;
  const start = Math.floor(min / step) * step;
  const out: number[] = [];
  for (let value = start; value <= max + step * 1e-9; value += step) out.push(Number(value.toPrecision(12)));
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + step);
  return out;
}

const clip = (text: string, length: number) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);

function Frame({ label, width = 640, height, children }: { label: string; width?: number; height: number; children: ReactNode }) {
  return (
    <svg data-report-chart viewBox={`0 0 ${width} ${height}`} width="100%" style={{ maxWidth: Math.round(width * 1.15) }} role="img" aria-label={label} className="block h-auto max-w-full overflow-visible" fontFamily="var(--font-geist-sans), system-ui, sans-serif">
      {children}
    </svg>
  );
}

function SvgLegend({ items, width, y = 4 }: { items: Array<{ label: string; color: string; dashed?: boolean }>; width: number; y?: number }) {
  if (items.length < 2) return null;
  const labelsShown = items.map((item) => clip(item.label, 24));
  const offsets = labelsShown.reduce<number[]>((all, label, index) => [...all, (all[index] ?? 0) + 30 + label.length * 6.2], [0]);
  const x = offsets[offsets.length - 1];
  const placed = items.map((item, index) => {
    const label = labelsShown[index];
    return (
      <g key={item.label} transform={`translate(${offsets[index]},0)`}>
        {item.dashed ? <line x1={0} x2={14} y1={6} y2={6} stroke={item.color} strokeWidth={2} strokeDasharray="4 3" /> : <rect width={10} height={10} y={1} rx={2} fill={item.color} />}
        <text x={item.dashed ? 18 : 14} y={10} fontSize={11} fill={INK}>
          {label}
        </text>
      </g>
    );
  });
  return <g transform={`translate(${Math.max(0, (width - x) / 2)},${y})`}>{placed}</g>;
}

// ---------------------------------------------------------------------------

function BoxplotChart({ data }: { data: Extract<ChartData, { kind: "boxplot" }> }) {
  const width = 640;
  const height = 280;
  const margin = { top: 16, right: 16, bottom: 44, left: 56 };
  const values = data.groups.flatMap((group) => [group.low, group.high, ...group.outliers]);
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const y = (value: number) => margin.top + (height - margin.top - margin.bottom) * (1 - (value - lo) / (hi - lo || 1));
  const band = (width - margin.left - margin.right) / data.groups.length;
  const boxWidth = Math.min(56, band * 0.5);
  return (
    <Frame label={tr("Boîte à moustaches", "Box plot")} height={height}>
      {ticks.map((value) => (
        <g key={value}>
          <line x1={margin.left} x2={width - margin.right} y1={y(value)} y2={y(value)} stroke={GRID} strokeDasharray="3 3" />
          <text x={margin.left - 8} y={y(value) + 4} textAnchor="end" fontSize={11} fill={MUTED}>
            {fmt(value, 2)}
          </text>
        </g>
      ))}
      {data.groups.map((group, index) => {
        const cx = margin.left + band * (index + 0.5);
        return (
          <g key={group.group}>
            <title>
              {`${group.group} — n = ${formatNumber(group.n)}\n${tr("Médiane", "Median")} ${fmt(group.median, 2)} · Q1 ${fmt(group.q1, 2)} · Q3 ${fmt(group.q3, 2)}\n${tr("Moustaches", "Whiskers")} ${fmt(group.low, 2)} – ${fmt(group.high, 2)} · ${tr("points isolés", "outliers")} ${group.outlierCount}`}
            </title>
            <rect x={cx - band / 2} y={margin.top} width={band} height={height - margin.top - margin.bottom} fill="transparent" />
            <line x1={cx} x2={cx} y1={y(group.high)} y2={y(group.q3)} stroke={INK} strokeWidth={1.5} />
            <line x1={cx} x2={cx} y1={y(group.q1)} y2={y(group.low)} stroke={INK} strokeWidth={1.5} />
            <line x1={cx - boxWidth / 4} x2={cx + boxWidth / 4} y1={y(group.high)} y2={y(group.high)} stroke={INK} strokeWidth={1.5} />
            <line x1={cx - boxWidth / 4} x2={cx + boxWidth / 4} y1={y(group.low)} y2={y(group.low)} stroke={INK} strokeWidth={1.5} />
            <rect x={cx - boxWidth / 2} y={y(group.q3)} width={boxWidth} height={Math.max(1, y(group.q1) - y(group.q3))} rx={4} fill={series(0)} fillOpacity={0.25} stroke={series(0)} strokeWidth={2} />
            <line x1={cx - boxWidth / 2} x2={cx + boxWidth / 2} y1={y(group.median)} y2={y(group.median)} stroke={INK} strokeWidth={2.5} />
            {group.outliers.map((value, position) => (
              <circle key={position} cx={cx} cy={y(value)} r={3.5} fill="none" stroke={series(1)} strokeWidth={1.5} />
            ))}
            <text x={cx} y={height - margin.bottom + 18} textAnchor="middle" fontSize={11} fill={INK}>
              {clip(group.group, Math.max(6, Math.floor(band / 7)))}
            </text>
            <text x={cx} y={height - margin.bottom + 32} textAnchor="middle" fontSize={10} fill={MUTED}>
              n = {formatNumber(group.n)}
            </text>
          </g>
        );
      })}
    </Frame>
  );
}

function MeansChart({ data }: { data: Extract<ChartData, { kind: "means" }> }) {
  const width = 640;
  const row = 30;
  const margin = { top: 12, right: 24, bottom: 32, left: 150 };
  const height = margin.top + margin.bottom + row * data.groups.length;
  const ticks = niceTicks(Math.min(...data.groups.map((group) => group.low)), Math.max(...data.groups.map((group) => group.high)));
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const x = (value: number) => margin.left + (width - margin.left - margin.right) * ((value - lo) / (hi - lo || 1));
  return (
    <Frame label={tr("Moyennes et intervalles de confiance à 95 %", "Means and 95% confidence intervals")} height={height}>
      {ticks.map((value) => (
        <g key={value}>
          <line x1={x(value)} x2={x(value)} y1={margin.top} y2={height - margin.bottom} stroke={GRID} strokeDasharray="3 3" />
          <text x={x(value)} y={height - margin.bottom + 16} textAnchor="middle" fontSize={11} fill={MUTED}>
            {fmt(value, 2)}
          </text>
        </g>
      ))}
      {data.groups.map((group, index) => {
        const cy = margin.top + row * (index + 0.5);
        return (
          <g key={group.group}>
            <title>{`${group.group} — ${tr("moyenne", "mean")} ${fmt(group.mean, 2)} (IC 95 % ${fmt(group.low, 2)} – ${fmt(group.high, 2)}), n = ${formatNumber(group.n)}`}</title>
            <rect x={0} y={cy - row / 2} width={width} height={row} fill="transparent" />
            <text x={margin.left - 10} y={cy + 4} textAnchor="end" fontSize={11} fill={INK}>
              {clip(group.group, 20)} <tspan fill={MUTED}>(n = {formatNumber(group.n)})</tspan>
            </text>
            <line x1={x(group.low)} x2={x(group.high)} y1={cy} y2={cy} stroke={series(0)} strokeWidth={2} />
            <line x1={x(group.low)} x2={x(group.low)} y1={cy - 5} y2={cy + 5} stroke={series(0)} strokeWidth={2} />
            <line x1={x(group.high)} x2={x(group.high)} y1={cy - 5} y2={cy + 5} stroke={series(0)} strokeWidth={2} />
            <circle cx={x(group.mean)} cy={cy} r={5} fill={series(0)} stroke="var(--card)" strokeWidth={2} />
          </g>
        );
      })}
    </Frame>
  );
}

function ScatterPlot({ data, xName, yName }: { data: Extract<ChartData, { kind: "scatter" }>; xName: string; yName: string }) {
  const groups = data.groups.length ? data.groups : [undefined];
  const fit = data.fit;
  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 8, right: 16, bottom: 24, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
          <XAxis type="number" dataKey="x" name={xName} domain={["auto", "auto"]} tick={tick} label={{ value: xName, position: "insideBottom", offset: -12, fontSize: 11, fill: MUTED }} />
          <YAxis type="number" dataKey="y" name={yName} domain={["auto", "auto"]} tick={tick} label={{ value: yName, angle: -90, position: "insideLeft", fontSize: 11, fill: MUTED }} />
          <Tooltip cursor={{ strokeDasharray: "3 3" }} formatter={(value) => fmt(Number(value), 3)} />
          {data.groups.length > 1 && <Legend verticalAlign="top" height={24} wrapperStyle={{ fontSize: 11 }} formatter={legendText} />}
          {groups.map((group) => (
            <Scatter
              key={group ?? "all"}
              name={group ?? yName}
              data={group === undefined ? data.points : data.points.filter((point) => point.group === group)}
              fill={colorFor(data.groups, group)}
              fillOpacity={0.7}
              isAnimationActive={false}
            />
          ))}
          {fit && (
            <ReferenceLine
              segment={[
                { x: data.xDomain[0], y: fit.intercept + fit.slope * data.xDomain[0] },
                { x: data.xDomain[1], y: fit.intercept + fit.slope * data.xDomain[1] },
              ]}
              stroke={INK}
              strokeWidth={2}
              strokeDasharray="6 4"
              ifOverflow="extendDomain"
            />
          )}
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Deux panneaux superposés (jamais deux axes sur le même graphique). */
function TimelineChart({ data, meanName }: { data: Extract<ChartData, { kind: "timeline" }>; meanName?: string }) {
  const width = 640;
  const margin = { left: 56, right: 16 };
  const panel = 150;
  const withMean = data.withMean && data.periods.some((period) => period.mean !== null);
  const height = 24 + panel + 40 + (withMean ? panel + 32 : 0);
  const count = data.periods.length;
  const plotWidth = width - margin.left - margin.right;
  const band = plotWidth / count;
  const x = (index: number) => margin.left + band * (index + 0.5);
  const every = Math.max(1, Math.ceil(count / 8));
  const countTicks = niceTicks(0, Math.max(1, ...data.periods.map((period) => period.count)), 4);
  const countTop = countTicks[countTicks.length - 1];
  const y1 = (value: number) => 24 + panel * (1 - value / countTop);
  const means = data.periods.map((period) => period.mean).filter((value): value is number => value !== null);
  const meanTicks = withMean ? niceTicks(Math.min(...means), Math.max(...means), 4) : [];
  const top2 = 24 + panel + 40 + 16;
  const y2 = (value: number) => top2 + panel * (1 - (value - meanTicks[0]) / (meanTicks[meanTicks.length - 1] - meanTicks[0] || 1));
  const path = data.periods
    .map((period, index) => (period.mean === null ? null : `${x(index)},${y2(period.mean)}`))
    .reduce<string[]>((parts, point, index, all) => {
      if (point) parts.push(`${index === 0 || all[index - 1] === null ? "M" : "L"}${point}`);
      return parts;
    }, [])
    .join(" ");
  const barWidth = Math.max(1, Math.min(28, band - 2));
  return (
    <Frame label={tr("Fiches dans le temps", "Records over time")} height={height}>
      <text x={margin.left} y={14} fontSize={11} fontWeight={600} fill={INK}>
        {tr("Fiches par période", "Records per period")}
      </text>
      {countTicks.map((value) => (
        <g key={`c${value}`}>
          <line x1={margin.left} x2={width - margin.right} y1={y1(value)} y2={y1(value)} stroke={GRID} strokeDasharray="3 3" />
          <text x={margin.left - 8} y={y1(value) + 4} textAnchor="end" fontSize={11} fill={MUTED}>
            {fmt(value, 0)}
          </text>
        </g>
      ))}
      {data.periods.map((period, index) => (
        <g key={period.key}>
          <title>{`${period.label} : ${formatNumber(period.count)} ${tr("fiche(s)", "record(s)")}${period.mean !== null ? ` · ${tr("moyenne", "mean")} ${fmt(period.mean, 2)}` : ""}`}</title>
          <rect x={x(index) - band / 2} y={24} width={band} height={panel} fill="transparent" />
          {period.count > 0 && <rect x={x(index) - barWidth / 2} y={y1(period.count)} width={barWidth} height={24 + panel - y1(period.count)} rx={Math.min(4, barWidth / 2)} fill={series(0)} />}
          {index % every === 0 && (
            <text x={x(index)} y={24 + panel + 16} textAnchor="middle" fontSize={10} fill={MUTED}>
              {period.label}
            </text>
          )}
        </g>
      ))}
      {withMean && (
        <g>
          <text x={margin.left} y={top2 - 6} fontSize={11} fontWeight={600} fill={INK}>
            {tr(`Moyenne de ${meanName ?? ""} par période`, `Mean of ${meanName ?? ""} per period`)}
          </text>
          {meanTicks.map((value) => (
            <g key={`m${value}`}>
              <line x1={margin.left} x2={width - margin.right} y1={y2(value)} y2={y2(value)} stroke={GRID} strokeDasharray="3 3" />
              <text x={margin.left - 8} y={y2(value) + 4} textAnchor="end" fontSize={11} fill={MUTED}>
                {fmt(value, 2)}
              </text>
            </g>
          ))}
          <path d={path} fill="none" stroke={series(1)} strokeWidth={2} />
          {data.periods.map((period, index) =>
            period.mean === null ? null : (
              <circle key={period.key} cx={x(index)} cy={y2(period.mean)} r={count > 60 ? 2 : 4} fill={series(1)} stroke="var(--card)" strokeWidth={1.5}>
                <title>{`${period.label} : ${fmt(period.mean, 2)}`}</title>
              </circle>
            ),
          )}
        </g>
      )}
    </Frame>
  );
}

function StackedChart({ data }: { data: Extract<ChartData, { kind: "stacked" }> }) {
  const rows = data.bars.map((bar) => ({ bar: bar.bar, n: bar.n, ...bar.shares, counts: bar.counts }));
  return (
    <div style={{ height: Math.max(180, 64 + data.bars.length * 34) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} horizontal={false} />
          <XAxis type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} unit=" %" tick={tick} />
          <YAxis type="category" dataKey="bar" width={110} tick={tick} />
          <Tooltip
            formatter={(value, name, item) => {
              const counts = (item?.payload as { counts?: Record<string, number> } | undefined)?.counts ?? {};
              return [`${fmt(Number(value))} % (${formatNumber(counts[String(name)] ?? 0)})`, String(name)];
            }}
          />
          <Legend verticalAlign="top" height={28} wrapperStyle={{ fontSize: 11 }} formatter={legendText} />
          {data.parts.map((part, index) => (
            <Bar key={part} dataKey={part} name={part} stackId="all" fill={part === tr("Autres", "Other") ? "var(--series-other)" : series(index)} stroke="var(--card)" strokeWidth={1} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function PyramidChart({ data }: { data: Extract<ChartData, { kind: "pyramid" }> }) {
  const rows = data.bands.toReversed().map((band) => ({ band: band.band, [data.left]: -band.left, [data.right]: band.right }));
  const max = Math.max(1, ...data.bands.map((band) => Math.max(band.left, band.right)));
  const ticks = niceTicks(0, max, 3);
  const top = ticks[ticks.length - 1];
  return (
    <div style={{ height: Math.max(200, 70 + data.bands.length * 22) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" stackOffset="sign" margin={{ top: 4, right: 16, bottom: 4, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} horizontal={false} />
          <XAxis type="number" domain={[-top, top]} ticks={[...ticks.slice(1).map((value) => -value).toReversed(), ...ticks]} tickFormatter={(value: number) => formatNumber(Math.abs(value))} tick={tick} />
          <YAxis type="category" dataKey="band" width={72} tick={tick} />
          <ReferenceLine x={0} stroke={MUTED} />
          <Tooltip formatter={(value, name) => [formatNumber(Math.abs(Number(value))), String(name)]} />
          <Legend verticalAlign="top" height={28} wrapperStyle={{ fontSize: 11 }} formatter={legendText} />
          <Bar dataKey={data.left} name={data.left} stackId="p" fill={series(0)} stroke="var(--card)" strokeWidth={1} isAnimationActive={false} />
          <Bar dataKey={data.right} name={data.right} stackId="p" fill={series(1)} stroke="var(--card)" strokeWidth={1} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function MapChart({ data }: { data: Extract<ChartData, { kind: "map" }> }) {
  const width = 640;
  const margin = { top: 28, right: 16, bottom: 36, left: 56 };
  const { minLat, maxLat, minLon, maxLon } = data.bounds;
  const padLat = Math.max((maxLat - minLat) * 0.08, 0.01);
  const padLon = Math.max((maxLon - minLon) * 0.08, 0.01);
  const lat0 = minLat - padLat;
  const lat1 = maxLat + padLat;
  const lon0 = minLon - padLon;
  const lon1 = maxLon + padLon;
  // Équirectangulaire corrigée par cos(latitude moyenne) : distances lisibles à l'échelle d'une région.
  const kx = Math.cos((((lat0 + lat1) / 2) * Math.PI) / 180);
  const plotWidth = width - margin.left - margin.right;
  const aspect = (lat1 - lat0) / ((lon1 - lon0) * kx || 1);
  const plotHeight = Math.min(420, Math.max(160, plotWidth * aspect));
  const height = margin.top + plotHeight + margin.bottom;
  const scale = Math.min(plotWidth / ((lon1 - lon0) * kx), plotHeight / (lat1 - lat0));
  const offsetX = margin.left + (plotWidth - (lon1 - lon0) * kx * scale) / 2;
  const offsetY = margin.top + (plotHeight - (lat1 - lat0) * scale) / 2;
  const px = (lon: number) => offsetX + (lon - lon0) * kx * scale;
  const py = (lat: number) => offsetY + (lat1 - lat) * scale;
  const latTicks = niceTicks(lat0, lat1, 4).filter((value) => value >= lat0 && value <= lat1);
  const lonTicks = niceTicks(lon0, lon1, 5).filter((value) => value >= lon0 && value <= lon1);
  const maxN = Math.max(...data.points.map((point) => point.n));
  const radius = (n: number) => 3 + 9 * Math.sqrt(n / maxN);
  const digits = (step: number[]) => (step.length > 1 ? Math.min(4, Math.max(0, Math.ceil(-Math.log10(Math.abs(step[1] - step[0]))))) : 2);
  return (
    <Frame label={tr("Carte des fiches", "Map of records")} height={height}>
      <SvgLegend items={data.groups.map((group) => ({ label: group, color: colorFor(data.groups, group) }))} width={width} />
      <rect x={margin.left} y={margin.top} width={plotWidth} height={plotHeight} fill="none" stroke={GRID} />
      {latTicks.map((value) => (
        <g key={`lat${value}`}>
          <line x1={margin.left} x2={width - margin.right} y1={py(value)} y2={py(value)} stroke={GRID} strokeDasharray="3 3" />
          <text x={margin.left - 6} y={py(value) + 4} textAnchor="end" fontSize={10} fill={MUTED}>
            {fmt(value, digits(latTicks))}°
          </text>
        </g>
      ))}
      {lonTicks.map((value) => (
        <g key={`lon${value}`}>
          <line x1={px(value)} x2={px(value)} y1={margin.top} y2={margin.top + plotHeight} stroke={GRID} strokeDasharray="3 3" />
          <text x={px(value)} y={margin.top + plotHeight + 14} textAnchor="middle" fontSize={10} fill={MUTED}>
            {fmt(value, digits(lonTicks))}°
          </text>
        </g>
      ))}
      {data.points.map((point, index) => (
        <circle key={index} cx={px(point.lon)} cy={py(point.lat)} r={radius(point.n)} fill={colorFor(data.groups, point.group)} fillOpacity={0.85} stroke="var(--card)" strokeWidth={1.5}>
          <title>{`${fmt(point.lat, data.precision)} ; ${fmt(point.lon, data.precision)} — ${formatNumber(point.n)} ${tr("fiche(s)", "record(s)")}${point.group ? ` · ${point.group}` : ""}`}</title>
        </circle>
      ))}
      <text x={width - margin.right} y={height - 6} textAnchor="end" fontSize={10} fill={MUTED}>
        {tr(`Coordonnées arrondies à ${data.precision} décimale(s) · sans fond de carte`, `Coordinates rounded to ${data.precision} decimal(s) · no base map`)}
      </text>
    </Frame>
  );
}

function ZscoreChart({ data }: { data: Extract<ChartData, { kind: "zscore" }> }) {
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data.bins} margin={{ top: 4, right: 16, bottom: 16, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
          <XAxis dataKey="label" tick={tick} interval={1} label={{ value: "z", position: "insideBottom", offset: -8, fontSize: 11, fill: MUTED }} />
          <YAxis tick={tick} allowDecimals={false} />
          <Tooltip formatter={(value, name) => [fmt(Number(value)), String(name)]} />
          <Legend verticalAlign="top" height={28} wrapperStyle={{ fontSize: 11 }} formatter={legendText} />
          <Bar dataKey="observed" name={tr("Observé", "Observed")} fill={series(0)} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Line dataKey="expected" name={tr("Référence OMS (attendu)", "WHO reference (expected)")} stroke={series(1)} strokeWidth={2} dot={false} type="monotone" isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function SurvivalChart({ data }: { data: Extract<ChartData, { kind: "survival" }> }) {
  const width = 640;
  const height = 300;
  const margin = { top: 32, right: 16, bottom: 40, left: 56 };
  const maxT = Math.max(...data.curves.flatMap((curve) => curve.steps.map((step) => step.t)), 1);
  const tTicks = niceTicks(0, maxT, 6);
  const tTop = tTicks[tTicks.length - 1];
  const x = (t: number) => margin.left + (width - margin.left - margin.right) * (t / tTop);
  const y = (s: number) => margin.top + (height - margin.top - margin.bottom) * (1 - s);
  const groups = data.curves.map((curve) => curve.group);
  return (
    <Frame label={tr("Courbe de survie de Kaplan-Meier", "Kaplan-Meier survival curve")} height={height}>
      <SvgLegend items={data.curves.map((curve, index) => ({ label: curve.group, color: series(index) }))} width={width} />
      {[0, 0.25, 0.5, 0.75, 1].map((value) => (
        <g key={value}>
          <line x1={margin.left} x2={width - margin.right} y1={y(value)} y2={y(value)} stroke={GRID} strokeDasharray={value === 0.5 ? "6 3" : "3 3"} />
          <text x={margin.left - 8} y={y(value) + 4} textAnchor="end" fontSize={11} fill={MUTED}>
            {fmt(value * 100, 0)} %
          </text>
        </g>
      ))}
      {tTicks.map((value) => (
        <text key={value} x={x(value)} y={height - margin.bottom + 16} textAnchor="middle" fontSize={11} fill={MUTED}>
          {fmt(value, 2)}
        </text>
      ))}
      {data.curves.map((curve, index) => {
        let d = `M${x(0)},${y(1)}`;
        let previous = 1;
        for (const step of curve.steps.slice(1)) {
          d += ` L${x(step.t)},${y(previous)} L${x(step.t)},${y(step.s)}`;
          previous = step.s;
        }
        return (
          <g key={curve.group}>
            <path d={d} fill="none" stroke={series(index)} strokeWidth={2}>
              <title>{`${curve.group} — n = ${formatNumber(curve.n)}, ${formatNumber(curve.events)} ${tr("événement(s)", "event(s)")}, ${tr("médiane", "median")} ${curve.median === null ? tr("non atteinte", "not reached") : fmt(curve.median, 2)}`}</title>
            </path>
            {curve.median !== null && <line x1={x(curve.median)} x2={x(curve.median)} y1={y(0.5)} y2={y(0)} stroke={series(index)} strokeWidth={1} strokeDasharray="2 3" />}
          </g>
        );
      })}
      {groups.length < 2 && null}
    </Frame>
  );
}

/** Bleu (r > 0) ↔ rouge (r < 0), gris au milieu : palette divergente. */
function divergingColor(r: number) {
  const t = Math.min(1, Math.abs(r));
  const pole = r >= 0 ? [0x25, 0x7d, 0xe0] : [0xec, 0x46, 0x47];
  const mid = [0xef, 0xef, 0xef];
  const mix = pole.map((value, index) => Math.round(mid[index] + (value - mid[index]) * t));
  return `rgb(${mix.join(",")})`;
}

function CorrelationChart({ data }: { data: Extract<ChartData, { kind: "correlation" }> }) {
  const size = data.names.length;
  const label = Math.min(120, 12 + Math.max(...data.names.map((name) => clip(name, 16).length)) * 6.4);
  const cell = Math.max(28, Math.min(56, (640 - label - 8) / size));
  const width = label + cell * size + 8;
  const height = label + cell * size + 8;
  return (
    <Frame label={tr("Matrice de corrélations", "Correlation matrix")} width={width} height={height}>
      {data.names.map((name, index) => (
        <g key={name}>
          <text x={label - 6} y={label + cell * (index + 0.5) + 4} textAnchor="end" fontSize={11} fill={INK}>
            {clip(name, 16)}
          </text>
          <text transform={`translate(${label + cell * (index + 0.5) + 4},${label - 6}) rotate(-45)`} fontSize={11} fill={INK}>
            {clip(name, 16)}
          </text>
        </g>
      ))}
      {data.matrix.map((row, i) =>
        row.map((value, j) => {
          const r = value.r;
          const fill = r === null ? "var(--muted)" : divergingColor(r);
          const dark = r !== null && Math.abs(r) > 0.55;
          return (
            <g key={`${i}-${j}`}>
              <rect x={label + cell * j + 1} y={label + cell * i + 1} width={cell - 2} height={cell - 2} rx={4} fill={fill}>
                <title>{`${data.names[i]} × ${data.names[j]} : ${r === null ? "—" : `r = ${fmt(r, 2)}`} (n = ${formatNumber(value.n)})`}</title>
              </rect>
              {cell >= 32 && (
                <text x={label + cell * (j + 0.5)} y={label + cell * (i + 0.5) + 4} textAnchor="middle" fontSize={10} fill={dark ? "#ffffff" : "#191919"} pointerEvents="none">
                  {r === null ? "—" : fmt(r, 2)}
                </text>
              )}
            </g>
          );
        }),
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------------------

export function ChartIssues({ issues, compact = false }: { issues: ChartIssue[]; compact?: boolean }) {
  if (!issues.length) return null;
  return (
    <ul className={compact ? "mb-2 space-y-1" : "mb-3 space-y-1"} data-testid="chart-issues">
      {issues.map((issue) => {
        const Icon = issue.level === "error" ? OctagonAlert : issue.level === "warning" ? AlertTriangle : Info;
        const tone =
          issue.level === "error"
            ? "border-destructive/40 bg-destructive/10 text-destructive"
            : issue.level === "warning"
              ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
              : "no-print border-border bg-muted/50 text-muted-foreground";
        return (
          <li key={issue.text} className={`flex items-start gap-2 rounded-lg border px-3 py-1.5 text-xs ${tone}`} data-level={issue.level}>
            <Icon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              <span className="sr-only">{issue.level === "error" ? tr("Erreur : ", "Error: ") : issue.level === "warning" ? tr("Attention : ", "Warning: ") : tr("Information : ", "Note: ")}</span>
              {issue.text}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function DataTable({ table }: { table: ChartTable }) {
  return (
    <details className="no-print mt-2 text-xs">
      <summary className="min-h-9 cursor-pointer py-2 font-semibold text-muted-foreground hover:text-foreground">{tr("Voir le tableau des chiffres", "Show the table of figures")}</summary>
      <div className="max-h-72 overflow-auto rounded-lg border border-border">
        <table className="w-full text-left">
          <thead className="sticky top-0 bg-muted">
            <tr>
              {table.headers.map((header, index) => (
                <th key={`${header}-${index}`} scope="col" className="px-2 py-1.5 font-semibold">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, index) => (
              <tr key={index} className="border-t border-border">
                {row.map((value, column) => (
                  <td key={column} className={column ? "px-2 py-1 font-mono" : "px-2 py-1 font-semibold"}>
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function AdvancedChartBlock({ project, block }: { project: Project; block: ReportBlock }) {
  const result = useMemo(() => computeChart(project, block), [project, block]);
  const data = result.data;
  return (
    <div data-testid="advanced-chart" data-kind={block.kind}>
      <ChartIssues issues={result.issues} />
      {data?.kind === "boxplot" && <BoxplotChart data={data} />}
      {data?.kind === "means" && <MeansChart data={data} />}
      {data?.kind === "scatter" && <ScatterPlot data={data} xName={block.variable ?? "x"} yName={block.variable2 ?? "y"} />}
      {data?.kind === "timeline" && <TimelineChart data={data} meanName={block.variable2} />}
      {data?.kind === "stacked" && <StackedChart data={data} />}
      {data?.kind === "pyramid" && <PyramidChart data={data} />}
      {data?.kind === "map" && <MapChart data={data} />}
      {data?.kind === "zscore" && <ZscoreChart data={data} />}
      {data?.kind === "survival" && <SurvivalChart data={data} />}
      {data?.kind === "correlation" && <CorrelationChart data={data} />}
      {data && result.summary.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-xl border-l-4 border-cyan-500 bg-cyan-500/5 px-4 py-3 text-sm leading-6" data-testid="chart-summary">
          {result.summary.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {data && result.table && <DataTable table={result.table} />}
    </div>
  );
}
