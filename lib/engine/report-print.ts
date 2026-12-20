/**
 * Rapport imprimable (PDF) et HTML autonome, construits à partir du même modèle
 * que Word / PowerPoint / Excel : titres, textes, vrais tableaux et graphiques SVG.
 * Indépendant du thème de l'application (toujours sur fond blanc).
 */
import { APP_NAME } from "@/lib/brand";
import { formatNumber, getLocale, tr } from "@/lib/i18n";
import { CHART_COLORS, type ChartSpec } from "@/lib/engine/office-chart";
import type { ReportModel, ReportSection } from "@/lib/engine/report-export";

const INK = "#334155";
const MUTED = "#64748b";
const GRID = "#e2e8f0";

function esc(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Graduation « ronde » de l'axe des valeurs (1, 2, 2,5, 5 × 10^k). */
function niceAxis(max: number, percent: boolean) {
  if (percent) return { top: 100, step: 20 };
  const target = Math.max(1, max) / 5;
  const power = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= target) ?? power * 10;
  return { top: Math.max(step, Math.ceil(max / step) * step), step };
}

const fmt = (value: number, percent = false) =>
  `${formatNumber(value, { maximumFractionDigits: 1 })}${percent ? " %" : ""}`;

const clip = (text: string, length: number) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);

function legend(spec: ChartSpec, width: number) {
  if (spec.series.length < 2) return "";
  let x = 0;
  const items = spec.series.map((serie, index) => {
    const label = clip(serie.name, 28);
    const item = `<rect x="${x}" y="0" width="10" height="10" rx="2" fill="#${CHART_COLORS[index % CHART_COLORS.length]}"/><text x="${x + 14}" y="9" font-size="11" fill="${INK}">${esc(label)}</text>`;
    x += 26 + label.length * 6.2;
    return item;
  });
  return `<g transform="translate(${Math.max(0, (width - x) / 2)},28)">${items.join("")}</g>`;
}

/** Graphique en barres (horizontales) ou colonnes (verticales), en SVG. */
export function chartSvg(spec: ChartSpec) {
  const width = 640;
  const multi = spec.series.length > 1;
  const top = multi ? 52 : 34;
  const max = Math.max(0, ...spec.series.flatMap((serie) => serie.values));
  const axis = niceAxis(max, Boolean(spec.percent));
  const ticks = Array.from({ length: Math.round(axis.top / axis.step) + 1 }, (_, index) => index * axis.step);
  const title = `<text x="${width / 2}" y="16" text-anchor="middle" font-size="13" font-weight="700" fill="#0f172a">${esc(clip(spec.title, 90))}</text>`;

  if (spec.direction === "bar") {
    const longest = Math.max(...spec.categories.map((category) => clip(category, 26).length), 4);
    const left = Math.min(180, 12 + longest * 6.4);
    const right = 48;
    const band = 10 + 16 * spec.series.length;
    const height = top + spec.categories.length * band + 34;
    const plotWidth = width - left - right;
    const x = (value: number) => left + (value / axis.top) * plotWidth;
    const bottom = height - 26;
    const grid = ticks
      .map(
        (tick) =>
          `<line x1="${x(tick)}" x2="${x(tick)}" y1="${top}" y2="${bottom}" stroke="${GRID}"/><text x="${x(tick)}" y="${bottom + 16}" text-anchor="middle" font-size="10" fill="${MUTED}">${fmt(tick, spec.percent)}</text>`,
      )
      .join("");
    const bars = spec.categories
      .map((category, row) => {
        const y0 = top + row * band + 5;
        const label = `<text x="${left - 8}" y="${y0 + (band - 10) / 2 + 4}" text-anchor="end" font-size="11" fill="${INK}">${esc(clip(category, 26))}</text>`;
        const rects = spec.series
          .map((serie, index) => {
            const value = serie.values[row] ?? 0;
            const y = y0 + index * 16;
            const w = Math.max(0, x(value) - left);
            const color = CHART_COLORS[index % CHART_COLORS.length];
            const valueLabel = multi
              ? ""
              : `<text x="${left + w + 4}" y="${y + 11}" font-size="10" fill="${INK}">${fmt(value, spec.percent)}</text>`;
            return `<rect x="${left}" y="${y}" width="${w}" height="14" rx="2" fill="#${color}"><title>${esc(`${category} · ${serie.name} : ${fmt(value, spec.percent)}`)}</title></rect>${valueLabel}`;
          })
          .join("");
        return label + rects;
      })
      .join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="${esc(spec.title)}" font-family="Calibri, Arial, sans-serif">${title}${legend(spec, width)}${grid}<line x1="${left}" x2="${left}" y1="${top}" y2="${bottom}" stroke="#cbd5e1"/>${bars}</svg>`;
  }

  // Colonnes verticales (histogramme, tableau croisé).
  const height = 320;
  const left = 44;
  const right = 12;
  const bottom = height - 44;
  const plotWidth = width - left - right;
  const y = (value: number) => bottom - (value / axis.top) * (bottom - top);
  const slot = plotWidth / Math.max(1, spec.categories.length);
  const groupWidth = slot * 0.72;
  const barWidth = groupWidth / spec.series.length;
  const grid = ticks
    .map(
      (tick) =>
        `<line x1="${left}" x2="${width - right}" y1="${y(tick)}" y2="${y(tick)}" stroke="${GRID}"/><text x="${left - 6}" y="${y(tick) + 4}" text-anchor="end" font-size="10" fill="${MUTED}">${fmt(tick, spec.percent)}</text>`,
    )
    .join("");
  const labelLength = Math.max(4, Math.floor(slot / 6));
  const columns = spec.categories
    .map((category, col) => {
      const x0 = left + col * slot + (slot - groupWidth) / 2;
      const label = `<text x="${left + col * slot + slot / 2}" y="${bottom + 16}" text-anchor="middle" font-size="10" fill="${INK}">${esc(clip(category, labelLength))}</text>`;
      const rects = spec.series
        .map((serie, index) => {
          const value = serie.values[col] ?? 0;
          const x = x0 + index * barWidth + 1;
          const h = Math.max(0, bottom - y(value));
          const color = CHART_COLORS[index % CHART_COLORS.length];
          const valueLabel = multi
            ? ""
            : `<text x="${x + (barWidth - 2) / 2}" y="${y(value) - 4}" text-anchor="middle" font-size="10" fill="${INK}">${fmt(value, spec.percent)}</text>`;
          return `<rect x="${x}" y="${y(value)}" width="${Math.max(1, barWidth - 2)}" height="${h}" rx="2" fill="#${color}"><title>${esc(`${category} · ${serie.name} : ${fmt(value, spec.percent)}`)}</title></rect>${valueLabel}`;
        })
        .join("");
      return label + rects;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="${esc(spec.title)}" font-family="Calibri, Arial, sans-serif">${title}${legend(spec, width)}${grid}<line x1="${left}" x2="${width - right}" y1="${bottom}" y2="${bottom}" stroke="#cbd5e1"/>${columns}</svg>`;
}

function base64(bytes: Uint8Array) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

const NUMERIC = /^-?[\d\s  ]+(?:[.,]\d+)?\s?%?$/;

function sectionHtml(section: ReportSection) {
  const paragraphs = section.paragraphs.map((paragraph) => `<p>${esc(paragraph)}</p>`).join("");
  const visual = section.chart
    ? `<figure>${chartSvg(section.chart)}</figure>`
    : section.image
      ? `<figure><img alt="${esc(section.title)}" src="data:image/png;base64,${base64(section.image.png)}"/></figure>`
      : "";
  const table = section.table
    ? `<table><thead><tr>${section.table.headers.map((header) => `<th>${esc(header)}</th>`).join("")}</tr></thead><tbody>${section.table.rows
        .map(
          (row) =>
            `<tr>${section.table!.headers
              .map((_, index) => {
                const cell = row[index] ?? "";
                return `<td${NUMERIC.test(cell.trim()) && cell.trim() ? ' class="num"' : ""}>${esc(cell)}</td>`;
              })
              .join("")}</tr>`,
        )
        .join("")}</tbody></table>`
    : "";
  return `<section><h2>${esc(section.title)}</h2>${paragraphs}${visual}${table}</section>`;
}

/** Document HTML complet, mis en page pour l'impression A4 (et lisible tel quel). */
export function reportPrintHtml(model: ReportModel) {
  const meta = [model.subtitle, model.authors].filter(Boolean).map((line) => `<p class="meta">${esc(line)}</p>`).join("");
  return `<!DOCTYPE html>
<html lang="${getLocale()}"><head><meta charset="utf-8"><title>${esc(model.title)}</title>
<style>
  @page { size: A4; margin: 16mm 15mm; }
  * { box-sizing: border-box; }
  html { background: #fff; }
  body { font-family: Calibri, "Segoe UI", Arial, sans-serif; color: ${INK}; font-size: 10.5pt; line-height: 1.5; max-width: 820px; margin: 24px auto; padding: 0 20px; background: #fff; }
  h1 { color: #0f766e; font-size: 20pt; line-height: 1.2; margin: 0 0 4px; }
  h2 { color: #0f172a; font-size: 13.5pt; margin: 22px 0 8px; break-after: avoid; page-break-after: avoid; }
  p { margin: 0 0 8px; }
  .meta { color: ${MUTED}; margin: 0; }
  header { border-bottom: 2px solid #0f766e; padding-bottom: 10px; margin-bottom: 8px; }
  header.with-logo { display: flex; gap: 16px; align-items: center; }
  header .logo { max-height: 64px; max-width: 180px; object-fit: contain; flex: none; }
  section { break-inside: auto; }
  figure { margin: 6px 0 10px; break-inside: avoid; page-break-inside: avoid; }
  figure img { max-width: 100%; }
  table { border-collapse: collapse; width: auto; min-width: 55%; max-width: 100%; margin: 4px 0 10px; font-size: 9.5pt; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th { background: #e2e8f0; color: #0f172a; text-align: left; font-weight: 700; }
  th, td { border: 1px solid #cbd5e1; padding: 3px 7px; vertical-align: top; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  footer { color: ${MUTED}; font-size: 8.5pt; margin-top: 24px; border-top: 1px solid ${GRID}; padding-top: 6px; }
  @media print { body { margin: 0; padding: 0; max-width: none; } }
</style></head>
<body>
${
  model.logo
    ? `<header class="with-logo"><img class="logo" alt="${esc(tr("Logo", "Logo"))}" src="data:image/png;base64,${base64(model.logo.png)}"/><div><h1>${esc(model.title)}</h1>${meta}</div></header>`
    : `<header><h1>${esc(model.title)}</h1>${meta}</header>`
}
${model.sections.map(sectionHtml).join("\n")}
<footer>${esc(model.footer ?? tr(`Généré avec ${APP_NAME} — traitement local, aucune donnée envoyée à un serveur.`, `Made with ${APP_NAME} — local processing, no data sent to a server.`))}</footer>
</body></html>`;
}

/**
 * Ouvre la boîte d'impression du navigateur sur le document (« Enregistrer en PDF »),
 * via un cadre invisible : la page de l'application n'est pas imprimée.
 */
export function printReportHtml(html: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(frame);
  const cleanup = () => setTimeout(() => frame.remove(), 1000);
  frame.onload = () => {
    const view = frame.contentWindow;
    if (!view) return cleanup();
    view.addEventListener("afterprint", cleanup, { once: true });
    view.focus();
    view.print();
  };
  frame.srcdoc = html;
}
