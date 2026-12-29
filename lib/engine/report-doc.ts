import { completeness, frequencyTable } from "@/lib/engine/stats";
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
import { defaultSlots, isAdvancedKind } from "@/lib/engine/report-advanced";
import { bilingual, formatNumber, tr } from "@/lib/i18n";

const ROLE_LABEL_FR: Record<VariableRole, string> = {
  ID: "Identifiants",
  Anthropometry: "Anthropométrie",
  Demographic: "Démographie",
  Economic: "Économie",
  Socioeconomic: "Socio-économie",
  Outcome: "Indicateurs de résultat",
  Experimental: "Plan expérimental",
  Ethics: "Éthique",
  Other: "Autres",
};

const ROLE_LABEL = bilingual(ROLE_LABEL_FR, {
  ID: "Identifiers",
  Anthropometry: "Anthropometry",
  Demographic: "Demographics",
  Economic: "Economics",
  Socioeconomic: "Socio-economics",
  Outcome: "Outcome indicators",
  Experimental: "Study design",
  Ethics: "Ethics",
  Other: "Other",
});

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
        name: group.name.trim() || tr("Groupe sans nom", "Unnamed group"),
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
  const ranked = project.codebook.toSorted((a, b) => {
    const roleScore = (variable: CodebookVariable) =>
      variable.role === "Outcome" ? 0 : variable.role === "ID" ? 3 : variable.type === "numeric" ? 1 : 2;
    const completenessDelta = completeness(project.clean.table, a) - completeness(project.clean.table, b);
    return roleScore(a) - roleScore(b) || completenessDelta;
  });
  return ranked.filter((variable) => variable.role !== "ID").slice(0, limit);
}

/** Colonne de statut MAS / MAM calculée par les moteurs nutrition (si présente). */
function nutritionStatusVar(project: Project) {
  const item = (project.derived ?? []).find((derived) => derived.kind === "cmam_status");
  return item && project.codebook.some((variable) => variable.name === item.name) ? item.name : undefined;
}

/** Prévalences MAS / MAM parmi les enfants classés (PB, WHZ ou œdèmes renseignés). */
export function nutritionPrevalence(project: Project) {
  const name = nutritionStatusVar(project);
  if (!name) return null;
  const counts = new Map(frequencyTable(project.clean.table, name, 10).map((item) => [item.label, item.count]));
  const mas = counts.get("MAS") ?? 0;
  const mam = counts.get("MAM") ?? 0;
  const normal = counts.get("Normal") ?? 0;
  const classified = mas + mam + normal;
  if (!classified) return null;
  const pct = (value: number) => Number(((value / classified) * 100).toFixed(1));
  return { variable: name, classified, mas, mam, normal, masPct: pct(mas), mamPct: pct(mam), gamPct: pct(mas + mam) };
}

function prevalenceSentence(project: Project) {
  const prevalence = nutritionPrevalence(project);
  if (!prevalence) return "";
  const fr = (value: number) => formatNumber(value);
  return tr(
    ` Parmi les ${fr(prevalence.classified)} enfants classés (seuils OMS / CMAM), ${fr(prevalence.mas)} présentent une malnutrition aiguë sévère (MAS, ${fr(prevalence.masPct)} %) et ${fr(prevalence.mam)} une malnutrition aiguë modérée (MAM, ${fr(prevalence.mamPct)} %), soit une malnutrition aiguë globale de ${fr(prevalence.gamPct)} % — avant exclusion des lignes encore signalées.`,
    ` Of the ${fr(prevalence.classified)} children classified (WHO / CMAM cut-offs), ${fr(prevalence.mas)} have severe acute malnutrition (SAM, ${fr(prevalence.masPct)}%) and ${fr(prevalence.mam)} moderate acute malnutrition (MAM, ${fr(prevalence.mamPct)}%), i.e. global acute malnutrition of ${fr(prevalence.gamPct)}% — before excluding rows still flagged.`,
  );
}

export function draftNarrative(project: Project) {
  const valid = cleanRowCount(project.clean);
  const rows = project.clean.table.rowCount;
  // Nombres écrits selon la langue (2 000 et 96,7 en français ; 2,000 et 96.7 en anglais).
  const n = (value: number) => formatNumber(value);
  const rate = formatNumber(rows ? (valid / rows) * 100 : 0, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const { summaries } = summarizeGroups(project, project.report?.groups);
  const weakest = summaries.toSorted((a, b) => a.avgCompleteness - b.avgCompleteness)[0];
  const groupNames = summaries.map((group) => group.name).join(", ");
  const plural = summaries.length > 1 ? "s" : "";
  return `${tr(
    `L'étude « ${project.name} » (${project.discipline}) porte sur ${n(rows)} observations et ${n(project.codebook.length)} variables. ${n(valid)} lignes (${rate} %) ne présentent plus d'anomalie ouverte après le pipeline de nettoyage.`,
    `The study “${project.name}” (${project.discipline}) covers ${n(rows)} records and ${n(project.codebook.length)} variables. ${n(valid)} rows (${rate}%) have no open issue left after the cleaning pipeline.`,
  )}${
    summaries.length
      ? tr(
          ` ${summaries.length} groupe${plural} condensé${plural} allègent la lecture : ${groupNames}.`,
          ` ${summaries.length} condensed group${plural} make it easier to read: ${groupNames}.`,
        )
      : ""
  }${
    weakest
      ? tr(
          ` Le groupe le moins complet est « ${weakest.name} » (${n(weakest.avgCompleteness)} % en moyenne).`,
          ` The least complete group is “${weakest.name}” (${n(weakest.avgCompleteness)}% on average).`,
        )
      : ""
  }${prevalenceSentence(project)}`;
}

export function newBlock(kind: ReportBlockKind, project: Project): ReportBlock {
  const featured = featuredVariables(project, 6);
  const factors = project.codebook.filter(
    (variable) => variable.type === "categorical" || variable.type === "binary",
  );
  const base: ReportBlock = { id: uid("blk"), kind };
  if (kind === "heading") return { ...base, body: project.name };
  if (kind === "text") return { ...base, title: tr("Commentaire", "Comment"), body: "" };
  if (kind === "histogram") return { ...base, variable: featured.find((item) => item.type === "numeric")?.name };
  if (kind === "frequencies") return { ...base, variable: factors[0]?.name };
  if (kind === "crosstab") return { ...base, variable: factors[0]?.name, variable2: factors[1]?.name };
  if (isAdvancedKind(kind)) return { ...base, ...defaultSlots(project, kind) };
  return base;
}

export function defaultReport(project: Project): ReportDocument {
  const featured = featuredVariables(project, 6);
  const factors = project.codebook.filter(
    (variable) => variable.type === "categorical" || variable.type === "binary",
  );
  const id = (key: string) => `blk_${project.id}_${key}`;
  // Focus malnutrition : statut MAS / MAM, croisé par sexe, et distribution du WHZ.
  const status = nutritionStatusVar(project);
  const sex = project.codebook.find(
    (variable) => variable.name !== status && (variable.type === "categorical" || variable.type === "binary") && /sex|genre|gender/i.test(variable.name),
  )?.name;
  // Histogramme du PB (codes 999 déjà retirés) ; le WHZ garde les valeurs aberrantes signalées
  // (ex. poids saisi en grammes) qui écraseraient l'échelle.
  const muac = (project.derived ?? []).find((derived) => derived.kind === "cmam_status")?.muacVar;
  const distribution = muac ?? project.codebook.find((variable) => variable.name === "whz")?.name;
  if (status) {
    return {
      title: tr(`Rapport nutritionnel — ${project.name}`, `Nutrition report — ${project.name}`),
      subtitle: project.discipline,
      authors: "",
      groups: [],
      featuredVars: featured.map((variable) => variable.name),
      blocks: [
        { id: id("heading"), kind: "heading", body: tr("Résultats du dépistage", "Screening results") },
        { id: id("synth"), kind: "text", title: tr("Synthèse", "Summary"), body: draftNarrative(project) },
        { id: id("kpis"), kind: "kpis" },
        { id: id("status"), kind: "frequencies", variable: status },
        ...(sex ? [{ id: id("status_sex"), kind: "crosstab" as const, variable: status, variable2: sex }] : []),
        ...(distribution ? [{ id: id("distribution"), kind: "histogram" as const, variable: distribution }] : []),
        { id: id("completeness"), kind: "completeness" },
        { id: id("codebook"), kind: "codebook" },
        {
          id: id("reading"),
          kind: "text",
          title: tr("Lecture des résultats", "Reading the results"),
          body: tr("Seuils appliqués (enfants de 6 à 59 mois) : MAS si PB < 115 mm, WHZ < −3 ou œdèmes bilatéraux ; MAM si PB entre 115 et 124 mm ou WHZ entre −3 et −2. Z-scores : standards de croissance OMS 2006 ; valeurs hors des limites OMS (WHZ hors [−5 ; 5]) exclues de la classification. Complétez ici l'interprétation : couverture du dépistage, limites, décisions de nettoyage conservées.", "Cut-offs applied (children aged 6 to 59 months): SAM if MUAC < 115 mm, WHZ < −3 or bilateral oedema; MAM if MUAC between 115 and 124 mm or WHZ between −3 and −2. Z-scores: WHO 2006 growth standards; values outside the WHO limits (WHZ outside [−5; 5]) are left out of the classification. Add your interpretation here: screening coverage, limits, cleaning decisions kept."),
        },
      ],
    };
  }
  return {
    title: tr(`Rapport d'analyse — ${project.name}`, `Analysis report — ${project.name}`),
    subtitle: project.discipline,
    authors: "",
    groups: [],
    featuredVars: featured.map((variable) => variable.name),
    blocks: [
      { id: id("heading"), kind: "heading", body: tr(`Rapport d'analyse — ${project.name}`, `Analysis report — ${project.name}`) },
      { id: id("synth"), kind: "text", title: tr("Synthèse", "Summary"), body: draftNarrative(project) },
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
        title: tr("Lecture des résultats", "Reading the results"),
        body: tr("Complétez ici l'interprétation pour le comité de relecture : ce que les graphiques montrent, les limites, et les décisions de nettoyage conservées.", "Add here the interpretation for the review committee: what the charts show, the limits, and the cleaning decisions kept."),
      },
    ],
  };
}

export function ensureReport(project: Project): ReportDocument {
  const report = project.report ?? defaultReport(project);
  return { ...report, groups: report.groups ?? [] };
}
