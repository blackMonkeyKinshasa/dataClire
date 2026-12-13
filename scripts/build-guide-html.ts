/**
 * Version HTML du guide du cas d'exemple, lisible dans le navigateur depuis l'application :
 *
 *   npx tsx scripts/build-guide-html.ts
 *
 * docs/GUIDE_CAS_TEST_2000.md → public/samples/cas-test-2000/guide.html
 * Convertisseur volontairement minimal (titres, paragraphes, listes, tableaux, code, citations,
 * gras, code en ligne) : suffisant pour ce guide, sans dépendance.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const SOURCE = path.join(process.cwd(), "docs", "GUIDE_CAS_TEST_2000.md");
const TARGET = path.join(process.cwd(), "public", "samples", "cas-test-2000", "guide.html");

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = (text: string) =>
  escape(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

function convert(markdown: string) {
  const lines = markdown.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  let paragraph: string[] = [];
  let list: "ul" | "ol" | null = null;
  const flush = () => {
    if (paragraph.length) out.push(`<p>${inline(paragraph.join(" "))}</p>`);
    paragraph = [];
  };
  const closeList = () => {
    if (list) out.push(`</li></${list}>`);
    list = null;
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) {
      flush();
      const code: string[] = [];
      for (i += 1; i < lines.length && !lines[i].trim().startsWith("```"); i += 1) code.push(lines[i].trim());
      out.push(`<pre><code>${escape(code.join("\n"))}</code></pre>`);
      continue;
    }
    if (!trimmed) {
      flush();
      continue;
    }
    const heading = /^(#{1,3}) (.*)$/.exec(trimmed);
    if (heading) {
      flush();
      closeList();
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }
    if (trimmed === "---") {
      flush();
      closeList();
      out.push("<hr>");
      continue;
    }
    if (trimmed.startsWith("|")) {
      flush();
      closeList();
      const rows: string[][] = [];
      for (; i < lines.length && lines[i].trim().startsWith("|"); i += 1) {
        rows.push(lines[i].trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim()));
      }
      i -= 1;
      const align = rows[1].map((cell) => (cell.endsWith(":") ? ' class="num"' : ""));
      out.push("<table><thead><tr>" + rows[0].map((cell, k) => `<th${align[k]}>${inline(cell)}</th>`).join("") + "</tr></thead><tbody>");
      for (const row of rows.slice(2)) out.push("<tr>" + row.map((cell, k) => `<td${align[k]}>${inline(cell)}</td>`).join("") + "</tr>");
      out.push("</tbody></table>");
      continue;
    }
    if (trimmed.startsWith(">")) {
      flush();
      closeList();
      const quote: string[] = [];
      for (; i < lines.length && lines[i].trim().startsWith(">"); i += 1) quote.push(lines[i].trim().replace(/^>\s?/, ""));
      i -= 1;
      out.push(`<blockquote>${inline(quote.join(" "))}</blockquote>`);
      continue;
    }
    const item = /^(-|\d+\.) (.*)$/.exec(trimmed);
    if (item && !line.startsWith("   ")) {
      flush();
      const kind = item[1] === "-" ? "ul" : "ol";
      if (list !== kind) {
        closeList();
        out.push(`<${kind}><li>`);
        list = kind;
      } else out.push("</li><li>");
      out.push(inline(item[2]));
      continue;
    }
    if (list && line.startsWith("  ")) {
      flush();
      out.push(` ${inline(trimmed)}`);
      continue;
    }
    closeList();
    paragraph.push(trimmed);
  }
  flush();
  closeList();
  return out.join("\n");
}

const markdown = readFileSync(SOURCE, "utf8");
const title = /^# (.*)$/m.exec(markdown)?.[1] ?? "Guide";
const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>
  body { font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1e293b; background: #fff; max-width: 920px; margin: 0 auto; padding: 32px 20px 64px; }
  h1 { font-size: 28px; line-height: 1.25; margin: 0 0 16px; }
  h2 { font-size: 21px; margin: 40px 0 12px; padding-top: 8px; border-top: 1px solid #e2e8f0; }
  h3 { font-size: 17px; margin: 24px 0 8px; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0 20px; font-size: 14px; }
  th, td { border: 1px solid #e2e8f0; padding: 6px 10px; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  code { background: #f1f5f9; border-radius: 4px; padding: 1px 5px; font-size: 0.92em; }
  pre { background: #0f172a; color: #e2e8f0; border-radius: 10px; padding: 14px 16px; overflow-x: auto; }
  pre code { background: none; padding: 0; color: inherit; }
  blockquote { margin: 16px 0; padding: 10px 16px; background: #ecfeff; border-left: 4px solid #0891b2; border-radius: 6px; }
  hr { border: 0; margin: 0; }
  li { margin: 4px 0; }
  @media print { body { padding: 0; } h2 { break-after: avoid; } table, pre { break-inside: avoid; } }
</style>
</head>
<body>
<!-- Généré par scripts/build-guide-html.ts depuis docs/GUIDE_CAS_TEST_2000.md : ne pas modifier à la main. -->
${convert(markdown)}
</body>
</html>
`;
writeFileSync(TARGET, html);
console.log(`${path.relative(process.cwd(), TARGET)} (${html.length} octets)`);
