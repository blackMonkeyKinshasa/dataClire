import * as XLSX from "xlsx";
import { APP_NAME } from "@/lib/brand";
import { completeness, crosstab, frequencyTable, histogramBins } from "@/lib/engine/stats";
import { ensureReport, roleLabel, summarizeGroups } from "@/lib/engine/report-doc";
import { zipBlob, type ZipEntry } from "@/lib/engine/office-zip";
import {
  CHART_CONTENT_TYPE,
  CHART_REL_TYPE,
  chartHeightEmu,
  chartRels,
  chartWorkbook,
  chartXml,
  type ChartSpec,
} from "@/lib/engine/office-chart";
import type { Project, ReportBlock } from "@/types";
import { cleanRowCount } from "@/lib/engine/result";

export type ReportTable = { headers: string[]; rows: string[][] };
export type ReportImage = { png: Uint8Array; width: number; height: number };
export type ReportSection = {
  id: string;
  title: string;
  paragraphs: string[];
  table?: ReportTable;
  image?: ReportImage;
  /** Graphique natif (Word / PowerPoint), calculé à partir des données : pas de capture. */
  chart?: ChartSpec;
};

export type ReportModel = {
  title: string;
  subtitle: string;
  authors: string;
  sections: ReportSection[];
};

function xml(value: string) {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function cell(value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

/** Libellé lisible d'une variable (« Statut nutritionnel… ») plutôt que son nom technique. */
function labelOf(project: Project, name: string) {
  const label = project.codebook.find((variable) => variable.name === name)?.label;
  return label && label !== name ? label : name;
}

function blockTitle(block: ReportBlock) {
  const labels: Record<ReportBlock["kind"], string> = {
    heading: block.body || "Titre",
    text: block.title || "Commentaire",
    kpis: "Indicateurs",
    completeness: "Complétude",
    histogram: `Histogramme${block.variable ? ` — ${block.variable}` : ""}`,
    frequencies: `Fréquences${block.variable ? ` — ${block.variable}` : ""}`,
    crosstab: `Tableau croisé${block.variable && block.variable2 ? ` — ${block.variable} × ${block.variable2}` : ""}`,
    codebook: "Dictionnaire",
    rules: "Pipeline",
  };
  return labels[block.kind];
}

function sectionFromBlock(project: Project, block: ReportBlock): ReportSection {
  const title = blockTitle(block);
  if (block.kind === "heading") {
    return { id: block.id, title, paragraphs: [] };
  }
  if (block.kind === "text") {
    return { id: block.id, title, paragraphs: block.body ? [block.body] : [] };
  }
  if (block.kind === "kpis") {
    const valid = cleanRowCount(project.clean);
    const rate = project.clean.table.rowCount ? ((valid / project.clean.table.rowCount) * 100).toFixed(1) : "0.0";
    return {
      id: block.id,
      title,
      paragraphs: [],
      table: {
        headers: ["Indicateur", "Valeur"],
        rows: [
          ["N", String(project.clean.table.rowCount)],
          ["P", String(project.codebook.length)],
          ["Sans anomalie", `${rate} %`],
          ["Règles actives", String(project.rules.filter((rule) => rule.active).length)],
        ],
      },
    };
  }
  if (block.kind === "completeness") {
    const { summaries, leftover } = summarizeGroups(project, project.report?.groups);
    const bars = [
      ...summaries.map((group) => ({ label: group.name, value: group.avgCompleteness })),
      ...leftover.map((variable) => ({ label: variable.name, value: completeness(project.clean.table, variable) })),
    ].slice(0, 30);
    return {
      chart: bars.length
        ? {
            direction: "bar" as const,
            title: "Complétude par variable (% de cellules renseignées)",
            categories: bars.map((bar) => bar.label),
            series: [{ name: "Complétude", values: bars.map((bar) => bar.value) }],
            percent: true,
          }
        : undefined,
      id: block.id,
      title,
      paragraphs: summaries.length
        ? [
            `${summaries.reduce((sum, group) => sum + group.count, 0)} variables regroupées en ${summaries.length} groupe${summaries.length > 1 ? "s" : ""}.`,
          ]
        : [],
      table: {
        headers: ["Groupe / variable", "N", "Complétude"],
        rows: [
          ...summaries.map((group) => [group.name, String(group.count), `${group.avgCompleteness} %`]),
          ...leftover.map((variable) => [
            variable.name,
            "1",
            `${completeness(project.clean.table, variable)} %`,
          ]),
        ],
      },
    };
  }
  if (block.kind === "histogram") {
    const name = block.variable || project.codebook.find((item) => item.type === "numeric")?.name;
    const data = name ? histogramBins(project.clean.table, name) : [];
    return {
      id: block.id,
      title,
      paragraphs: name ? [] : ["Aucune variable numérique."],
      table: name
        ? { headers: ["Classe", "Effectif"], rows: data.map((row) => [row.label, String(row.count)]) }
        : undefined,
      chart:
        name && data.length
          ? {
              direction: "column",
              title: `Distribution — ${labelOf(project, name)}`,
              categories: data.map((row) => row.label),
              series: [{ name: "Effectif", values: data.map((row) => row.count) }],
            }
          : undefined,
    };
  }
  if (block.kind === "frequencies") {
    const name =
      block.variable ||
      project.codebook.find((item) => item.type === "categorical" || item.type === "binary")?.name;
    const data = name ? frequencyTable(project.clean.table, name) : [];
    return {
      id: block.id,
      title,
      paragraphs: name ? [] : ["Aucune variable catégorielle."],
      table: name
        ? { headers: ["Modalité", "Effectif"], rows: data.map((row) => [row.label, String(row.count)]) }
        : undefined,
      chart:
        name && data.length
          ? {
              direction: "bar",
              title: `Effectifs — ${labelOf(project, name)}`,
              categories: data.map((row) => row.label),
              series: [{ name: "Effectif", values: data.map((row) => row.count) }],
            }
          : undefined,
    };
  }
  if (block.kind === "crosstab") {
    if (!block.variable || !block.variable2) {
      return { id: block.id, title, paragraphs: ["Choisissez deux variables."] };
    }
    const table = crosstab(project.clean.table, block.variable, block.variable2);
    // Au-delà de 6 séries, la palette se répéterait : tableau seul.
    const chartable = table.columns.length > 0 && table.columns.length <= 6 && table.data.length <= 20;
    return {
      id: block.id,
      title,
      paragraphs: [],
      table: {
        headers: [block.variable, ...table.columns],
        rows: table.data.map((row) => [cell(row.row), ...table.columns.map((col) => cell(row[col]))]),
      },
      chart: chartable
        ? {
            direction: "column",
            title: `${labelOf(project, block.variable)} selon ${labelOf(project, block.variable2)}`,
            categories: table.data.map((row) => String(row.row)),
            series: table.columns.map((col) => ({
              name: `${block.variable2} = ${col}`,
              values: table.data.map((row) => Number(row[col] ?? 0)),
            })),
          }
        : undefined,
    };
  }
  if (block.kind === "codebook") {
    const { summaries, leftover } = summarizeGroups(project, project.report?.groups);
    if (summaries.length) {
      return {
        id: block.id,
        title,
        paragraphs: [],
        table: {
          headers: ["Groupe / variable", "N var.", "Complétude moy.", "Contenu"],
          rows: [
            ...summaries.map((group) => [
              group.name,
              String(group.count),
              `${group.avgCompleteness} %`,
              group.names.slice(0, 8).join(", "),
            ]),
            ...leftover.map((variable) => [
              variable.name,
              "1",
              `${completeness(project.clean.table, variable)} %`,
              variable.label,
            ]),
          ],
        },
      };
    }
    return {
      id: block.id,
      title,
      paragraphs: [],
      table: {
        headers: ["Variable", "Libellé", "Type", "Rôle"],
        rows: project.codebook.map((variable) => [
          variable.name,
          variable.label,
          variable.type,
          roleLabel(variable.role),
        ]),
      },
    };
  }
  const active = project.rules.filter((rule) => rule.active);
  return {
    id: block.id,
    title,
    paragraphs: [],
    table: {
      headers: ["Règle", "Action"],
      rows: active.map((rule) => [`${rule.id} — ${rule.name}`, rule.action]),
    },
  };
}

export function buildReportModel(project: Project, images: Record<string, ReportImage> = {}): ReportModel {
  const report = ensureReport(project);
  return {
    title: report.title,
    subtitle: report.subtitle,
    authors: report.authors,
    sections: report.blocks.map((block) => {
      const section = sectionFromBlock(project, block);
      return images[block.id] ? { ...section, image: images[block.id] } : section;
    }),
  };
}

function replaceCssVars(markup: string) {
  return markup
    .replace(/var\(--border\)/g, "#e2e8f0")
    .replace(/var\(--muted\)/g, "#f1f5f9")
    .replace(/var\(--foreground\)/g, "#0f172a")
    .replace(/var\(--muted-foreground\)/g, "#475569")
    .replace(/var\(--background\)/g, "#ffffff")
    .replace(/var\(--card\)/g, "#ffffff");
}

export async function capturePreviewImages(blockIds: string[]): Promise<Record<string, ReportImage>> {
  if (typeof document === "undefined") return {};
  const root = document.getElementById("report-preview");
  if (!root) return {};
  const articles = [...root.querySelectorAll("article")];
  const images: Record<string, ReportImage> = {};
  for (let index = 0; index < articles.length; index += 1) {
    const id = blockIds[index];
    const svg = articles[index]?.querySelector("svg");
    if (!id || !svg) continue;
    const image = await svgToPng(svg);
    if (image) images[id] = image;
  }
  return images;
}

async function svgToPng(svg: SVGElement): Promise<ReportImage | null> {
  const clone = svg.cloneNode(true) as SVGElement;
  const box = svg.getBoundingClientRect();
  const width = Math.max(1, Math.round(box.width) || Number(svg.getAttribute("width")) || 640);
  const height = Math.max(1, Math.round(box.height) || Number(svg.getAttribute("height")) || 280);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  const markup = replaceCssVars(new XMLSerializer().serializeToString(clone));
  const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("svg"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width * 2;
    canvas.height = height * 2;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) return null;
    return { png: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function isoNow() {
  return new Date().toISOString().replace(/\.\d+Z$/, "Z");
}

function coreProps(title: string) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${xml(title)}</dc:title>
  <dc:creator>${APP_NAME}</dc:creator>
  <cp:lastModifiedBy>${APP_NAME}</cp:lastModifiedBy>
  <dcterms:created xsi:type="dcterms:W3CDTF">${isoNow()}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${isoNow()}</dcterms:modified>
</cp:coreProperties>`;
}

function wordParagraph(text: string, style = "Normal") {
  const lines = text.split(/\n+/).filter((line) => line.trim());
  if (!lines.length) return "";
  return lines
    .map(
      (line) =>
        `<w:p><w:pPr><w:pStyle w:val="${style}"/>${style.startsWith("Heading") ? "<w:keepNext/>" : ""}</w:pPr><w:r><w:t xml:space="preserve">${xml(line)}</w:t></w:r></w:p>`,
    )
    .join("");
}

function wordTable(table: ReportTable) {
  const width = Math.floor(5000 / Math.max(1, table.headers.length));
  const rowXml = (cells: string[], header = false) =>
    `<w:tr>${cells
      .map(
        (item) =>
          `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="pct"/></w:tcPr><w:p><w:r>${
            header ? "<w:rPr><w:b/></w:rPr>" : ""
          }<w:t xml:space="preserve">${xml(item)}</w:t></w:r></w:p></w:tc>`,
      )
      .join("")}</w:tr>`;
  return `<w:tbl>
    <w:tblPr>
      <w:tblW w:w="5000" w:type="pct"/>
      <w:tblBorders>
        <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
        <w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
        <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
        <w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
        <w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>
        <w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>
      </w:tblBorders>
    </w:tblPr>
    ${rowXml(table.headers, true)}
    ${table.rows.map((row) => rowXml(row)).join("")}
  </w:tbl><w:p/>`;
}

function wordImage(relId: string, image: ReportImage) {
  const maxCx = 5486400;
  const ratio = image.height / Math.max(1, image.width);
  const cx = maxCx;
  const cy = Math.round(maxCx * ratio);
  const docId = relId.replace(/\D/g, "") || "1";
  return `<w:p><w:pPr><w:keepNext/></w:pPr><w:r>
    <w:drawing>
      <wp:inline distT="0" distB="0" distL="0" distR="0">
        <wp:extent cx="${cx}" cy="${cy}"/>
        <wp:effectExtent l="0" t="0" r="0" b="0"/>
        <wp:docPr id="${docId}" name="${relId}"/>
        <wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>
        <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
          <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
            <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
              <pic:nvPicPr>
                <pic:cNvPr id="${docId}" name="${relId}"/>
                <pic:cNvPicPr/>
              </pic:nvPicPr>
              <pic:blipFill>
                <a:blip r:embed="${relId}"/>
                <a:stretch><a:fillRect/></a:stretch>
              </pic:blipFill>
              <pic:spPr>
                <a:xfrm>
                  <a:off x="0" y="0"/>
                  <a:ext cx="${cx}" cy="${cy}"/>
                </a:xfrm>
                <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
              </pic:spPr>
            </pic:pic>
          </a:graphicData>
        </a:graphic>
      </wp:inline>
    </w:drawing>
  </w:r></w:p>`;
}

function wordChart(index: number, spec: ChartSpec) {
  const cx = 5943600;
  const cy = chartHeightEmu(spec, cx);
  return `<w:p><w:pPr><w:keepNext/></w:pPr><w:r>
    <w:drawing>
      <wp:inline distT="0" distB="0" distL="0" distR="0">
        <wp:extent cx="${cx}" cy="${cy}"/>
        <wp:effectExtent l="0" t="0" r="0" b="0"/>
        <wp:docPr id="${1000 + index}" name="Graphique ${index}" descr="${xml(spec.title)}"/>
        <wp:cNvGraphicFramePr/>
        <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
          <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">
            <c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rIdChart${index}"/>
          </a:graphicData>
        </a:graphic>
      </wp:inline>
    </w:drawing>
  </w:r></w:p>`;
}

export function reportDocx(model: ReportModel) {
  // Graphique natif prioritaire ; la capture d'écran ne sert qu'aux blocs sans graphique.
  const charts = model.sections.filter((section) => section.chart);
  const images = model.sections.filter((section) => section.image && !section.chart);
  const body = [
    wordParagraph(model.title, "Title"),
    wordParagraph([model.subtitle, model.authors].filter(Boolean).join(" · ") || APP_NAME, "Subtitle"),
    ...model.sections.flatMap((section, index) => {
      const relId = section.image ? `rIdImg${index + 1}` : "";
      const chartIndex = charts.indexOf(section) + 1;
      return [
        wordParagraph(section.title, "Heading1"),
        ...section.paragraphs.map((paragraph) => wordParagraph(paragraph)),
        section.chart ? wordChart(chartIndex, section.chart) : "",
        section.table ? wordTable(section.table) : "",
        section.image && !section.chart ? wordImage(relId, section.image) : "",
      ];
    }),
  ].join("");

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    ${body}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const rels = [
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    ...images.map(
      (section) =>
        `<Relationship Id="rIdImg${model.sections.indexOf(section) + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${section.id}.png"/>`,
    ),
    ...charts.map(
      (_, index) => `<Relationship Id="rIdChart${index + 1}" Type="${CHART_REL_TYPE}" Target="charts/chart${index + 1}.xml"/>`,
    ),
  ].join("");

  const contentTypes = [
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`,
    `<Default Extension="xml" ContentType="application/xml"/>`,
    `<Default Extension="png" ContentType="image/png"/>`,
    `<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>`,
    ...charts.map((_, index) => `<Override PartName="/word/charts/chart${index + 1}.xml" ContentType="${CHART_CONTENT_TYPE}"/>`),
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>`,
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>`,
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>`,
    `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>`,
  ].join("");

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Normal" w:default="1"><w:name w:val="Normal"/><w:rPr><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="40"/><w:szCs w:val="40"/><w:color w:val="0E7490"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:rPr><w:sz w:val="20"/><w:color w:val="475569"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:color w:val="0F172A"/></w:rPr></w:style>
</w:styles>`;

  const files: ZipEntry[] = [
    {
      path: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${contentTypes}</Types>`,
    },
    {
      path: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`,
    },
    { path: "docProps/core.xml", data: coreProps(model.title) },
    {
      path: "docProps/app.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>${APP_NAME}</Application></Properties>`,
    },
    { path: "word/document.xml", data: document },
    { path: "word/styles.xml", data: styles },
    {
      path: "word/_rels/document.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`,
    },
    ...images.map((section) => ({ path: `word/media/${section.id}.png`, data: section.image!.png })),
    ...charts.flatMap((section, index) => [
      { path: `word/charts/chart${index + 1}.xml`, data: chartXml(section.chart!) },
      {
        path: `word/charts/_rels/chart${index + 1}.xml.rels`,
        data: chartRels(`../embeddings/Microsoft_Excel_Worksheet${index + 1}.xlsx`),
      },
      { path: `word/embeddings/Microsoft_Excel_Worksheet${index + 1}.xlsx`, data: chartWorkbook(section.chart!) },
    ]),
  ];

  return zipBlob(files, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
}

const PPT_THEME = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="DataClira">
  <a:themeElements>
    <a:clrScheme name="DataClira">
      <a:dk1><a:srgbClr val="0F172A"/></a:dk1>
      <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="1E293B"/></a:dk2>
      <a:lt2><a:srgbClr val="F8FAFC"/></a:lt2>
      <a:accent1><a:srgbClr val="0891B2"/></a:accent1>
      <a:accent2><a:srgbClr val="4F46E5"/></a:accent2>
      <a:accent3><a:srgbClr val="059669"/></a:accent3>
      <a:accent4><a:srgbClr val="D97706"/></a:accent4>
      <a:accent5><a:srgbClr val="E11D48"/></a:accent5>
      <a:accent6><a:srgbClr val="6366F1"/></a:accent6>
      <a:hlink><a:srgbClr val="0891B2"/></a:hlink>
      <a:folHlink><a:srgbClr val="0E7490"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="DataClira">
      <a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>
      <a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="DataClira">
      <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
      <a:lnStyleLst>
        <a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>
        <a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>
        <a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>
      </a:lnStyleLst>
      <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
      <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
</a:theme>`;

function pptTxBody(lines: string[], size = 1600, bold = false) {
  const paragraphs = (lines.length ? lines : [""]).map(
    (line, index) =>
      `<a:p>${index === 0 ? '<a:pPr algn="l"/>' : ""}<a:r><a:rPr lang="fr-FR" sz="${size}"${bold ? ' b="1"' : ""} dirty="0"><a:solidFill><a:srgbClr val="${bold ? "0F172A" : "334155"}"/></a:solidFill><a:latin typeface="Calibri"/></a:rPr><a:t>${xml(line.slice(0, 2000))}</a:t></a:r></a:p>`,
  );
  return `<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"/><a:lstStyle/>${paragraphs.join("")}</p:txBody>`;
}

function pptShape(id: number, name: string, x: number, y: number, cx: number, cy: number, body: string) {
  return `<p:sp>
    <p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
    <p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>
    ${body}
  </p:sp>`;
}

function pptPicture(id: number, relId: string, image: ReportImage, x: number, y: number, maxCx: number, maxCy: number) {
  const ratio = image.width / Math.max(1, image.height);
  let cx = maxCx;
  let cy = Math.round(maxCx / ratio);
  if (cy > maxCy) {
    cy = maxCy;
    cx = Math.round(maxCy * ratio);
  }
  return `<p:pic>
    <p:nvPicPr><p:cNvPr id="${id}" name="${relId}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
    <p:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
    <p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
  </p:pic>`;
}

function pptChart(id: number, relId: string, x: number, y: number, cx: number, cy: number) {
  return `<p:graphicFrame>
    <p:nvGraphicFramePr><p:cNvPr id="${id}" name="Graphique"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>
    <p:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></p:xfrm>
    <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${relId}"/></a:graphicData></a:graphic>
  </p:graphicFrame>`;
}

/** Hauteur d'une ligne de tableau PowerPoint (EMU), police 11 pt. */
const PPT_ROW_HEIGHT = 300000;

function pptCell(text: string, header: boolean, size: number) {
  const fill = header ? "E2E8F0" : "FFFFFF";
  const border = (tag: string) =>
    `<a:${tag} w="6350"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:${tag}>`;
  return `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="fr-FR" sz="${size}"${header ? ' b="1"' : ""} dirty="0"><a:solidFill><a:srgbClr val="${header ? "0F172A" : "334155"}"/></a:solidFill><a:latin typeface="Calibri"/></a:rPr><a:t>${xml(text.slice(0, 200))}</a:t></a:r></a:p></a:txBody><a:tcPr marL="72000" marR="72000" marT="36000" marB="36000" anchor="ctr">${border("lnL")}${border("lnR")}${border("lnT")}${border("lnB")}<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill></a:tcPr></a:tc>`;
}

/** Vrai tableau PowerPoint (a:tbl) : cellules, en-tête en gras, bordures — comme dans Word. */
function pptTable(id: number, headers: string[], rows: string[][], x: number, y: number, cx: number) {
  const columns = Math.max(1, headers.length);
  const size = columns > 5 ? 900 : 1100;
  const colWidth = Math.floor(cx / columns);
  const grid = headers.map(() => `<a:gridCol w="${colWidth}"/>`).join("");
  const rowXml = (cells: string[], header = false) =>
    `<a:tr h="${PPT_ROW_HEIGHT}">${headers.map((_, index) => pptCell(cells[index] ?? "", header, size)).join("")}</a:tr>`;
  const height = PPT_ROW_HEIGHT * (rows.length + 1);
  return `<p:graphicFrame>
    <p:nvGraphicFramePr><p:cNvPr id="${id}" name="Tableau"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>
    <p:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${colWidth * columns}" cy="${height}"/></p:xfrm>
    <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${grid}</a:tblGrid>${rowXml(headers, true)}${rows.map((row) => rowXml(row)).join("")}</a:tbl></a:graphicData></a:graphic>
  </p:graphicFrame>`;
}

function pptSlideXml(shapes: string) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      ${shapes}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`;
}

const PPT_LAYOUT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
  <p:cSld name="Blank">
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`;

const PPT_MASTER = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`;

export function reportPptx(model: ReportModel) {
  const slides: Array<{ xml: string; image?: ReportImage; imageName?: string; chart?: ChartSpec }> = [];
  slides.push({
    xml: pptSlideXml(
      pptShape(2, "Title", 457200, 1400000, 11277600, 1200000, pptTxBody([model.title], 3600, true)) +
        pptShape(
          3,
          "Sub",
          457200,
          2800000,
          11277600,
          1600000,
          pptTxBody(
            [model.subtitle, model.authors, APP_NAME].filter(Boolean),
            1800,
            false,
          ),
        ),
    ),
  });

  // Zone utile sous le titre : y 1 143 000 → 6 400 000 EMU.
  const TOP = 1143000;
  const BOTTOM = 6400000;
  const MAX_CONTINUATION_SLIDES = 5;
  for (const section of model.sections) {
    const image = section.chart ? undefined : section.image;
    const visual = Boolean(section.chart || image);
    const table = section.table && !image ? section.table : undefined;
    const width = visual ? 4800000 : 11277600;
    // Texte au-dessus du tableau : ~0,25 pouce par ligne de 11–14 pt.
    const textHeight = section.paragraphs.length
      ? Math.min(2400000, 240000 * section.paragraphs.reduce((sum, line) => sum + Math.ceil(line.length / (visual ? 60 : 130)), 0) + 120000)
      : 0;
    const tableTop = TOP + textHeight;
    const firstCapacity = Math.max(3, Math.floor((BOTTOM - tableTop) / PPT_ROW_HEIGHT) - 1);
    const nextCapacity = Math.floor((BOTTOM - TOP) / PPT_ROW_HEIGHT) - 1;
    const rows = table?.rows ?? [];
    const shapes = [pptShape(2, "Title", 457200, 274638, 11277600, 800000, pptTxBody([section.title], 2400, true))];
    if (section.paragraphs.length) {
      shapes.push(
        pptShape(3, "Body", 457200, TOP, width, textHeight || 800000, pptTxBody(section.paragraphs, visual ? 1100 : 1400)),
      );
    }
    if (table) shapes.push(pptTable(5, table.headers, rows.slice(0, firstCapacity), 457200, tableTop, width));
    if (section.chart) {
      shapes.push(pptChart(4, "rId2", 5486400, TOP, 6248400, 5257800));
    } else if (image) {
      shapes.push(pptPicture(4, "rId2", image, 6400800, 1200000, 5200000, 4800000));
    }
    slides.push({
      xml: pptSlideXml(shapes.join("")),
      image,
      imageName: image ? `${section.id}.png` : undefined,
      chart: section.chart,
    });
    // Tableau long : la suite sur des diapositives dédiées, pleine largeur.
    let offset = firstCapacity;
    let continuation = 0;
    while (table && offset < rows.length && continuation < MAX_CONTINUATION_SLIDES) {
      const chunk = rows.slice(offset, offset + nextCapacity);
      offset += chunk.length;
      continuation += 1;
      const rest = rows.length - offset;
      const last = continuation === MAX_CONTINUATION_SLIDES && rest > 0;
      const continued = [
        pptShape(2, "Title", 457200, 274638, 11277600, 800000, pptTxBody([`${section.title} (suite)`], 2400, true)),
        pptTable(5, table.headers, last ? chunk.slice(0, -1) : chunk, 457200, TOP, 11277600),
      ];
      if (last) {
        continued.push(
          pptShape(3, "Note", 457200, BOTTOM, 11277600, 300000, pptTxBody([`… ${rest + 1} ligne(s) de plus : voir le rapport Excel.`], 1100)),
        );
      }
      slides.push({ xml: pptSlideXml(continued.join("")) });
    }
  }
  const chartSlides = slides.filter((slide) => slide.chart);

  const presentationRels = [
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>`,
    ...slides.map(
      (_, index) =>
        `<Relationship Id="rId${index + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${index + 1}.xml"/>`,
    ),
  ].join("");

  const sldIdLst = slides
    .map((_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 2}"/>`)
    .join("");

  const files: ZipEntry[] = [
    {
      path: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>
  ${chartSlides.map((_, index) => `<Override PartName="/ppt/charts/chart${index + 1}.xml" ContentType="${CHART_CONTENT_TYPE}"/>`).join("")}
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  ${slides
    .map(
      (_, index) =>
        `<Override PartName="/ppt/slides/slide${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    )
    .join("")}
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`,
    },
    {
      path: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`,
    },
    { path: "docProps/core.xml", data: coreProps(model.title) },
    {
      path: "docProps/app.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>${APP_NAME}</Application><Slides>${slides.length}</Slides></Properties>`,
    },
    {
      path: "ppt/presentation.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>${sldIdLst}</p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`,
    },
    {
      path: "ppt/_rels/presentation.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${presentationRels}</Relationships>`,
    },
    { path: "ppt/theme/theme1.xml", data: PPT_THEME },
    { path: "ppt/slideMasters/slideMaster1.xml", data: PPT_MASTER },
    {
      path: "ppt/slideMasters/_rels/slideMaster1.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`,
    },
    { path: "ppt/slideLayouts/slideLayout1.xml", data: PPT_LAYOUT },
    {
      path: "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`,
    },
  ];

  slides.forEach((slide, index) => {
    const n = index + 1;
    files.push({ path: `ppt/slides/slide${n}.xml`, data: slide.xml });
    const rels = [
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`,
    ];
    if (slide.image && slide.imageName) {
      rels.push(
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${slide.imageName}"/>`,
      );
      files.push({ path: `ppt/media/${slide.imageName}`, data: slide.image.png });
    }
    if (slide.chart) {
      const c = chartSlides.indexOf(slide) + 1;
      rels.push(`<Relationship Id="rId2" Type="${CHART_REL_TYPE}" Target="../charts/chart${c}.xml"/>`);
      files.push({ path: `ppt/charts/chart${c}.xml`, data: chartXml(slide.chart) });
      files.push({
        path: `ppt/charts/_rels/chart${c}.xml.rels`,
        data: chartRels(`../embeddings/Microsoft_Excel_Worksheet${c}.xlsx`),
      });
      files.push({ path: `ppt/embeddings/Microsoft_Excel_Worksheet${c}.xlsx`, data: chartWorkbook(slide.chart) });
    }
    files.push({
      path: `ppt/slides/_rels/slide${n}.xml.rels`,
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`,
    });
  });

  return zipBlob(files, "application/vnd.openxmlformats-officedocument.presentationml.presentation");
}

function sheetName(title: string, used: Set<string>) {
  const base = title.replace(/[\\/?*[\]]/g, " ").slice(0, 28).trim() || "Feuille";
  let name = base;
  let i = 2;
  while (used.has(name.toLowerCase())) {
    name = `${base.slice(0, 26)}_${i}`;
    i += 1;
  }
  used.add(name.toLowerCase());
  return name;
}

export function reportXlsx(model: ReportModel) {
  const workbook = XLSX.utils.book_new();
  const used = new Set<string>();
  const cover = [
    [model.title],
    [model.subtitle],
    [model.authors],
    [APP_NAME],
    [],
    ["Section"],
    ...model.sections.map((section) => [section.title]),
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(cover), sheetName("Couverture", used));
  for (const section of model.sections) {
    const aoa: string[][] = [[section.title], ...section.paragraphs.map((paragraph) => [paragraph])];
    if (section.table) {
      aoa.push([]);
      aoa.push(section.table.headers);
      aoa.push(...section.table.rows);
    }
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(aoa), sheetName(section.title, used));
  }
  const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
