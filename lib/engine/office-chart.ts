import * as XLSX from "xlsx";

/**
 * Graphiques natifs Office (DrawingML) pour les rapports Word et PowerPoint.
 * Ils ne dépendent pas d'une capture d'écran : un rapport généré hors navigateur
 * (ou avant l'affichage de l'aperçu) contient quand même ses graphiques, et
 * « Modifier les données » ouvre le classeur Excel embarqué.
 */

export type ChartSpec = {
  /** « bar » : barres horizontales (modalités) ; « column » : colonnes (classes, croisements). */
  direction: "bar" | "column";
  title: string;
  categories: string[];
  series: Array<{ name: string; values: number[] }>;
  /** Axe des valeurs en pourcentage (0–100). */
  percent?: boolean;
};

/** Palette catégorielle validée (ordre fixe, jamais recyclé) ; une seule série = bleu. */
export const CHART_COLORS = ["257DE0", "F47230", "00B894", "F2A600", "EE7FAC", "008A17"];
const INK = "334155";
const GRID = "E2E8F0";

function xml(value: string) {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function column(index: number) {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rest = (n - 1) % 26;
    out = String.fromCharCode(65 + rest) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function strCache(values: string[]) {
  return `<c:strCache><c:ptCount val="${values.length}"/>${values
    .map((value, index) => `<c:pt idx="${index}"><c:v>${xml(value)}</c:v></c:pt>`)
    .join("")}</c:strCache>`;
}

function numCache(values: number[]) {
  return `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${values.length}"/>${values
    .map((value, index) =>
      Number.isFinite(value) ? `<c:pt idx="${index}"><c:v>${value}</c:v></c:pt>` : "",
    )
    .join("")}</c:numCache>`;
}

const TEXT = (size: number) =>
  `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}"><a:solidFill><a:srgbClr val="${INK}"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="fr-FR"/></a:p></c:txPr>`;

/**
 * Où lire les données du graphique. Par défaut : feuille « Feuil1 » du classeur
 * embarqué (catégories en A2:A…, séries en B, C… avec leur nom en ligne 1).
 * Dans un rapport Excel, le graphique lit directement le tableau de la feuille.
 */
export interface ChartSource {
  /** Nom de feuille déjà prêt pour une formule (entre apostrophes si besoin). */
  sheet: string;
  categories: string;
  values: string[];
  names: string[];
}

function defaultSource(spec: ChartSpec): ChartSource {
  const last = spec.categories.length + 1;
  return {
    sheet: "Feuil1",
    categories: `$A$2:$A$${last}`,
    values: spec.series.map((_, index) => `$${column(index + 1)}$2:$${column(index + 1)}$${last}`),
    names: spec.series.map((_, index) => `$${column(index + 1)}$1`),
  };
}

/** Partie `chartN.xml`. `withWorkbook` : référence au classeur embarqué (rId1). */
export function chartXml(spec: ChartSpec, withWorkbook = true, source: ChartSource = defaultSource(spec)) {
  const ref = (range: string) => xml(`${source.sheet}!${range}`);
  const horizontal = spec.direction === "bar";
  const single = spec.series.length === 1;
  // « 94 % » : guillemets échappés (attribut XML).
  const numberFormat = spec.percent ? "0&quot; %&quot;" : "General";
  const series = spec.series
    .map((item, index) => {
      const color = CHART_COLORS[index % CHART_COLORS.length];
      return `<c:ser>
      <c:idx val="${index}"/><c:order val="${index}"/>
      <c:tx><c:strRef><c:f>${ref(source.names[index])}</c:f>${strCache([item.name])}</c:strRef></c:tx>
      <c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:ln w="19050"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></c:spPr>
      <c:invertIfNegative val="0"/>
      ${
        single
          ? `<c:dLbls><c:numFmt formatCode="${numberFormat}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${TEXT(900)}<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`
          : ""
      }
      <c:cat><c:strRef><c:f>${ref(source.categories)}</c:f>${strCache(spec.categories)}</c:strRef></c:cat>
      <c:val><c:numRef><c:f>${ref(source.values[index])}</c:f>${numCache(item.values)}</c:numRef></c:val>
    </c:ser>`;
    })
    .join("");

  const valueAxis = `<c:valAx>
      <c:axId val="2002"/>
      <c:scaling><c:orientation val="minMax"/>${spec.percent ? `<c:max val="100"/><c:min val="0"/>` : `<c:min val="0"/>`}</c:scaling>
      <c:delete val="0"/>
      <c:axPos val="${horizontal ? "b" : "l"}"/>
      <c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="${GRID}"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>
      <c:numFmt formatCode="${numberFormat}" sourceLinked="0"/>
      <c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>
      <c:spPr><a:ln><a:noFill/></a:ln></c:spPr>
      ${TEXT(900)}
      <c:crossAx val="2001"/><c:crosses val="${horizontal ? "max" : "autoZero"}"/><c:crossBetween val="between"/>
    </c:valAx>`;
  const categoryAxis = `<c:catAx>
      <c:axId val="2001"/>
      <c:scaling><c:orientation val="${horizontal ? "maxMin" : "minMax"}"/></c:scaling>
      <c:delete val="0"/>
      <c:axPos val="${horizontal ? "l" : "b"}"/>
      <c:numFmt formatCode="General" sourceLinked="0"/>
      <c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>
      <c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:ln></c:spPr>
      ${TEXT(900)}
      <c:crossAx val="2002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/>
    </c:catAx>`;

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <c:lang val="fr-FR"/>
  <c:roundedCorners val="0"/>
  <c:chart>
    <c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200" b="1"/></a:pPr><a:r><a:rPr lang="fr-FR" sz="1200" b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:rPr><a:t>${xml(spec.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>
    <c:autoTitleDeleted val="0"/>
    <c:plotArea>
      <c:layout/>
      <c:barChart>
        <c:barDir val="${horizontal ? "bar" : "col"}"/>
        <c:grouping val="clustered"/>
        <c:varyColors val="0"/>
        ${series}
        <c:gapWidth val="${single ? 60 : 80}"/>
        ${single ? "" : `<c:overlap val="-8"/>`}
        <c:axId val="2001"/><c:axId val="2002"/>
      </c:barChart>
      ${categoryAxis}
      ${valueAxis}
      <c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>
    </c:plotArea>
    ${single ? "" : `<c:legend><c:legendPos val="t"/><c:overlay val="0"/>${TEXT(900)}</c:legend>`}
    <c:plotVisOnly val="1"/>
    <c:dispBlanksAs val="gap"/>
  </c:chart>
  <c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr>
  ${withWorkbook ? `<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData>` : ""}
</c:chartSpace>`;
}

/** Classeur embarqué : « Modifier les données » dans Word / PowerPoint. */
export function chartWorkbook(spec: ChartSpec): Uint8Array {
  const rows: Array<Array<string | number>> = [
    ["", ...spec.series.map((item) => item.name)],
    ...spec.categories.map((category, index) => [category, ...spec.series.map((item) => item.values[index] ?? "")]),
  ];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "Feuil1");
  return new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
}

export const CHART_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.drawingml.chart+xml";
export const CHART_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart";
export const PACKAGE_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/package";

/** Relations de `chartN.xml` vers son classeur embarqué. */
export function chartRels(workbookTarget: string) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${PACKAGE_REL_TYPE}" Target="${workbookTarget}"/></Relationships>`;
}

/** Hauteur conseillée (EMU) selon le nombre de modalités, pour des barres lisibles. */
export function chartHeightEmu(spec: ChartSpec, width: number) {
  if (spec.direction === "bar") {
    const rows = spec.categories.length * Math.max(1, spec.series.length);
    return Math.min(Math.round(width * 1.1), Math.max(Math.round(width * 0.4), 640000 + rows * 260000));
  }
  return Math.round(width * 0.55);
}

/**
 * Barres en texte pour le Markdown : « MAS   ████████░░░░  4 (25 %) ».
 * Lisible partout (GitHub, éditeurs, impression), sans image.
 */
export function textBars(spec: ChartSpec, width = 24) {
  if (spec.series.length !== 1) return "";
  const values = spec.series[0].values;
  const max = Math.max(1, ...values.filter(Number.isFinite));
  const total = values.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
  const labelWidth = Math.min(28, Math.max(...spec.categories.map((label) => label.length)));
  return spec.categories
    .map((label, index) => {
      const value = values[index] ?? 0;
      const filled = Math.round((value / (spec.percent ? 100 : max)) * width);
      const bar = `${"█".repeat(filled)}${"░".repeat(Math.max(0, width - filled))}`;
      const suffix = spec.percent
        ? `${value} %`
        : `${value}${total ? ` (${((value / total) * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %)` : ""}`;
      const name = label.length > labelWidth ? `${label.slice(0, labelWidth - 1)}…` : label.padEnd(labelWidth);
      return `${name}  ${bar}  ${suffix}`;
    })
    .join("\n");
}
