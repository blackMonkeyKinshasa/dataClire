import { completeness } from "@/lib/engine/stats";
import { uid } from "@/lib/utils";
import type {
  CodebookVariable,
  Project,
  ReportBlock,
  ReportBlockKind,
  ReportCondensedGroup,
  ReportDocument,
  VariableRole,
} from "@/types";
import { cleanRowCount } from "@/lib/engine/result";

const ROLE_LABEL: Record<VariableRole, string> = {
  ID: "Identifiants",
  Demographic: "Démographie",
  Economic: "Économie",
  Socioeconomic: "Socio-économie",
  Outcome: "Indicateurs de résultat",
  Experimental: "Plan expérimental",
  Ethics: "Éthique",
  Other: "Autres",
};

export function roleLabel(role: VariableRole) {
  return ROLE_LABEL[role] ?? role;
}

export function newCondensedGroup(name = ""): ReportCondensedGroup {
  return { id: uid("grp"), name, variables: [] };
}

export function summarizeGroups(project: Project, groups: ReportCondensedGroup[] = []) {
  const byName = new Map(project.codebook.map((variable) => [variable.name, variable]));
  const used = new Set<string>();
  const summaries = groups
    .map((group) => {
      const names = group.variables.filter((name) => byName.has(name));
      for (const name of names) used.add(name);
      const variables = names.map((name) => byName.get(name)!);
      const rates = variables.map((variable) => completeness(project.clean.table, variable));
      const avg = variables.length
        ? Math.round(rates.reduce((sum, value) => sum + value, 0) / variables.length)
        : 0;
      const weak = variables.filter((_, index) => rates[index] < 80).map((variable) => variable.name);
      return {
        id: group.id,
        name: group.name.trim() || "Groupe sans nom",
        count: variables.length,
        names,
        avgCompleteness: avg,
        weak,
      };
    })
    .filter((group) => group.count > 0);
  const leftover = project.codebook.filter((variable) => !used.has(variable.name));
  return { summaries, leftover, usedCount: used.size };
}

export function featuredVariables(project: Project, limit = 6) {
  const ranked = [...project.codebook].sort((a, b) => {
    const roleScore = (variable: CodebookVariable) =>
      variable.role === "Outcome" ? 0 : variable.role === "ID" ? 3 : variable.type === "numeric" ? 1 : 2;
    const completenessDelta = completeness(project.clean.table, a) - completeness(project.clean.table, b);
    return roleScore(a) - roleScore(b) || completenessDelta;
  });
  return ranked.filter((variable) => variable.role !== "ID").slice(0, limit);
}

export function draftNarrative(project: Project) {
  const valid = cleanRowCount(project.clean);
  const rate = project.clean.table.rowCount ? ((valid / project.clean.table.rowCount) * 100).toFixed(1) : "0.0";
  const { summaries } = summarizeGroups(project, project.report?.groups);
  const weakest = [...summaries].sort((a, b) => a.avgCompleteness - b.avgCompleteness)[0];
  return `L'étude « ${project.name} » (${project.discipline}) porte sur ${project.clean.table.rowCount} observations et ${project.codebook.length} variables. ${valid} lignes (${rate} %) ne présentent plus d'anomalie ouverte après le pipeline de nettoyage.${
    summaries.length
      ? ` ${summaries.length} groupe${summaries.length > 1 ? "s" : ""} condensé${summaries.length > 1 ? "s" : ""} allègent la lecture : ${summaries.map((group) => group.name).join(", ")}.`
      : ""
  }${
    weakest
      ? ` Le groupe le moins complet est « ${weakest.name} » (${weakest.avgCompleteness} % en moyenne).`
      : ""
  }`;
}

export function newBlock(kind: ReportBlockKind, project: Project): ReportBlock {
  const featured = featuredVariables(project, 6);
  const factors = project.codebook.filter(
    (variable) => variable.type === "categorical" || variable.type === "binary",
  );
  const base: ReportBlock = { id: uid("blk"), kind };
  if (kind === "heading") return { ...base, body: project.name };
  if (kind === "text") return { ...base, title: "Commentaire", body: "" };
  if (kind === "histogram") return { ...base, variable: featured.find((item) => item.type === "numeric")?.name };
  if (kind === "frequencies") return { ...base, variable: factors[0]?.name };
  if (kind === "crosstab") return { ...base, variable: factors[0]?.name, variable2: factors[1]?.name ?? factors[0]?.name };
  return base;
}

export function defaultReport(project: Project): ReportDocument {
  const featured = featuredVariables(project, 6);
  const factors = project.codebook.filter(
    (variable) => variable.type === "categorical" || variable.type === "binary",
  );
  const id = (key: string) => `blk_${project.id}_${key}`;
  return {
    title: `Rapport d'analyse — ${project.name}`,
    subtitle: project.discipline,
    authors: "",
    groups: [],
    featuredVars: featured.map((variable) => variable.name),
    blocks: [
      { id: id("heading"), kind: "heading", body: `Rapport d'analyse — ${project.name}` },
      { id: id("synth"), kind: "text", title: "Synthèse", body: draftNarrative(project) },
      { id: id("kpis"), kind: "kpis" },
      { id: id("completeness"), kind: "completeness" },
      {
        id: id("histogram"),
        kind: "histogram",
        variable: featured.find((item) => item.type === "numeric")?.name,
      },
      { id: id("frequencies"), kind: "frequencies", variable: factors[0]?.name },
      ...(factors.length > 1
        ? [
            {
              id: id("crosstab"),
              kind: "crosstab" as const,
              variable: factors[0]?.name,
              variable2: factors[1]?.name,
            },
          ]
        : []),
      { id: id("codebook"), kind: "codebook" },
      {
        id: id("reading"),
        kind: "text",
        title: "Lecture des résultats",
        body: "Complétez ici l'interprétation pour le comité de relecture : ce que les graphiques montrent, les limites, et les décisions de nettoyage conservées.",
      },
    ],
  };
}

export function ensureReport(project: Project): ReportDocument {
  const report = project.report ?? defaultReport(project);
  return { ...report, groups: report.groups ?? [] };
}
