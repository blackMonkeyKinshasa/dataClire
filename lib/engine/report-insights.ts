/**
 * Lecture automatique des graphiques du rapport : quelques phrases tirées des données
 * (« 48 % des enfants sont de sexe féminin »), adaptées au type de recherche :
 * enfants (nutrition), patients (clinique), personnes enquêtées, échantillons…
 * Les seuils OMS / CMAM ne sont lus que pour la malnutrition infantile.
 */
import { anthroKindFromName, OEDEMA_YES_VALUES } from "@/lib/engine/anthropometry";
import { usesChildNutritionDefaults } from "@/lib/engine/research-types";
import { crosstab, describeNumeric, histogramBins, numericValues } from "@/lib/engine/stats";
import { cellOf, getColumn } from "@/lib/engine/table";
import { formatNumber, getLocale, tr } from "@/lib/i18n";
import type { Project, ReportBlock, ResearchType } from "@/types";

/** Ce qu'une ligne représente, selon le type de recherche. */
export function subjectNoun(type: ResearchType | undefined, count = 2) {
  const many = count !== 1;
  switch (type ?? "nutrition") {
    case "nutrition":
      return many ? tr("enfants", "children") : tr("enfant", "child");
    case "clinique":
      return many ? tr("patients", "patients") : tr("patient", "patient");
    case "enquete":
      return many ? tr("personnes enquêtées", "respondents") : tr("personne enquêtée", "respondent");
    case "laboratoire":
      return many ? tr("échantillons", "samples") : tr("échantillon", "sample");
    default:
      return many ? tr("observations", "records") : tr("observation", "record");
  }
}

/** « 48 % » : entier dès 10 %, une décimale en dessous. */
export function pct(part: number, total: number) {
  if (!total) return "—";
  const value = (part / total) * 100;
  const digits = value > 0 && value < 10 && value !== Math.round(value) ? 1 : 0;
  const text = formatNumber(value, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
  return getLocale() === "en" ? `${text}%` : `${text} %`;
}

function num(value: number | null | undefined, digits = 1) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return formatNumber(value, { maximumFractionDigits: digits });
}

function fold(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

function variableLabel(project: Project, name: string) {
  const label = project.codebook.find((variable) => variable.name === name)?.label;
  return label && label !== name ? label : name;
}

/** Comptes de toutes les modalités (manquants à part). */
function counts(project: Project, name: string) {
  const column = getColumn(project.clean.table, name);
  const map = new Map<string, number>();
  let missing = 0;
  for (let index = 0; index < project.clean.table.rowCount; index += 1) {
    const value = column ? cellOf(column, index) : null;
    if (value === null || value === undefined || value === "") {
      missing += 1;
      continue;
    }
    const key = String(value);
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  const entries = [...map.entries()].sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  return { entries, total, missing };
}

type Sex = "f" | "m";
function sexOf(value: string): Sex | null {
  const folded = fold(value);
  if (["f", "fem", "feminin", "female", "femme", "fille", "girl", "2"].includes(folded)) return "f";
  if (["m", "h", "masc", "masculin", "male", "homme", "garcon", "boy", "1"].includes(folded)) return "m";
  return null;
}

function isYes(value: string) {
  return OEDEMA_YES_VALUES.includes(fold(value));
}

function missingNote(missing: number) {
  if (!missing) return "";
  return tr(` (${formatNumber(missing)} valeur${missing > 1 ? "s" : ""} manquante${missing > 1 ? "s" : ""} non comptée${missing > 1 ? "s" : ""})`, ` (${formatNumber(missing)} missing value${missing > 1 ? "s" : ""} not counted)`);
}

/** Phrases pour une variable qualitative (diagramme des fréquences). */
export function frequencyInsights(project: Project, name: string): string[] {
  const { entries, total, missing } = counts(project, name);
  if (!total) return [];
  const who = subjectNoun(project.researchType);
  const label = variableLabel(project, name);
  const kind = anthroKindFromName(name);
  const nutrition = usesChildNutritionDefaults(project.researchType);

  if (kind === "sex") {
    let female = 0;
    let male = 0;
    for (const [value, count] of entries) {
      const sex = sexOf(value);
      if (sex === "f") female += count;
      if (sex === "m") male += count;
    }
    if (female + male >= total * 0.9) {
      const lines = [
        tr(
          `Sur ${formatNumber(total)} ${who}, ${pct(female, total)} sont de sexe féminin (${formatNumber(female)}) et ${pct(male, total)} de sexe masculin (${formatNumber(male)})${missingNote(missing)}.`,
          `Of ${formatNumber(total)} ${who}, ${pct(female, total)} are female (${formatNumber(female)}) and ${pct(male, total)} male (${formatNumber(male)})${missingNote(missing)}.`,
        ),
      ];
      if (female && male) {
        const ratio = male / female;
        const balanced = ratio > 0.8 && ratio < 1.2;
        const judged = total >= 100;
        const children = usesChildNutritionDefaults(project.researchType);
        lines.push(
          tr(
            `Rapport de masculinité : ${num(ratio, 2)} ${children ? "garçon pour une fille" : "homme pour une femme"}${!judged ? "" : balanced ? ", proche de l'équilibre attendu" : ", à vérifier (loin de l'équilibre attendu)"}.`,
            `Sex ratio: ${num(ratio, 2)} ${children ? "boys per girl" : "males per female"}${!judged ? "" : balanced ? ", close to the expected balance" : ", worth checking (far from the expected balance)"}.`,
          ),
        );
      }
      return lines;
    }
  }

  if (kind === "oedema") {
    const yes = entries.filter(([value]) => isYes(value)).reduce((sum, [, count]) => sum + count, 0);
    return [
      tr(
        `${pct(yes, total)} des ${who} présentent des œdèmes bilatéraux (${formatNumber(yes)} sur ${formatNumber(total)})${missingNote(missing)}.`,
        `${pct(yes, total)} of ${who} have bilateral oedema (${formatNumber(yes)} of ${formatNumber(total)})${missingNote(missing)}.`,
      ),
      ...(nutrition && yes
        ? [tr("Selon l'OMS, tout œdème bilatéral classe l'enfant en malnutrition aiguë sévère (MAS).", "Under WHO criteria, any bilateral oedema classifies the child as severe acute malnutrition (SAM).")]
        : []),
    ];
  }

  // Statut nutritionnel (MAS / MAM / Normal) : phrase dédiée.
  const statusKeys = entries.map(([value]) => fold(value));
  if (nutrition && statusKeys.some((key) => key === "mas" || key === "mam")) {
    const share = (key: string) => entries.filter(([value]) => fold(value) === key).reduce((sum, [, count]) => sum + count, 0);
    const mas = share("mas");
    const mam = share("mam");
    return [
      tr(
        `Sur ${formatNumber(total)} enfants classés, ${pct(mas, total)} sont en malnutrition aiguë sévère (MAS, ${formatNumber(mas)}) et ${pct(mam, total)} en malnutrition aiguë modérée (MAM, ${formatNumber(mam)}).`,
        `Of ${formatNumber(total)} classified children, ${pct(mas, total)} have severe acute malnutrition (SAM, ${formatNumber(mas)}) and ${pct(mam, total)} moderate acute malnutrition (MAM, ${formatNumber(mam)}).`,
      ),
      tr(
        `Prévalence de la malnutrition aiguë globale (MAG = MAS + MAM) : ${pct(mas + mam, total)}${missingNote(missing)}.`,
        `Global acute malnutrition prevalence (GAM = SAM + MAM): ${pct(mas + mam, total)}${missingNote(missing)}.`,
      ),
    ];
  }

  const [first, second, third] = entries;
  const lines = [
    tr(
      `Pour « ${label} », la réponse la plus fréquente est « ${first[0]} » : ${pct(first[1], total)} des ${who} (${formatNumber(first[1])} sur ${formatNumber(total)})${missingNote(missing)}.`,
      `For “${label}”, the most frequent answer is “${first[0]}”: ${pct(first[1], total)} of ${who} (${formatNumber(first[1])} of ${formatNumber(total)})${missingNote(missing)}.`,
    ),
  ];
  if (second) {
    lines.push(
      third
        ? tr(
            `Viennent ensuite « ${second[0]} » (${pct(second[1], total)}) et « ${third[0]} » (${pct(third[1], total)})${entries.length > 3 ? `, puis ${entries.length - 3} autre(s) réponse(s)` : ""}.`,
            `Next come “${second[0]}” (${pct(second[1], total)}) and “${third[0]}” (${pct(third[1], total)})${entries.length > 3 ? `, then ${entries.length - 3} other answer(s)` : ""}.`,
          )
        : tr(`L'autre réponse, « ${second[0]} », concerne ${pct(second[1], total)} des ${who}.`, `The other answer, “${second[0]}”, covers ${pct(second[1], total)} of ${who}.`),
    );
  }
  return lines;
}

interface Threshold {
  /** Part des valeurs vérifiant le test. */
  test: (value: number) => boolean;
  text: (share: string, count: string) => string;
}

/** Seuils lus selon la nature de la variable et le type de recherche. */
function thresholdsFor(project: Project, name: string, median: number | null): Threshold[] {
  const nutrition = usesChildNutritionDefaults(project.researchType);
  const kind = anthroKindFromName(name);
  const folded = fold(name);
  const who = subjectNoun(project.researchType);
  if (nutrition) {
    if (kind === "muac") {
      const cm = median !== null && median < 40;
      const sam = cm ? 11.5 : 115;
      const mam = cm ? 12.5 : 125;
      const unit = cm ? "cm" : "mm";
      return [
        { test: (v) => v < sam, text: (s, c) => tr(`${s} des enfants ont un PB < ${num(sam)} ${unit} (MAS par PB, ${c}).`, `${s} of children have MUAC < ${num(sam)} ${unit} (SAM by MUAC, ${c}).`) },
        { test: (v) => v >= sam && v < mam, text: (s, c) => tr(`${s} ont un PB entre ${num(sam)} et ${num(mam)} ${unit} (MAM par PB, ${c}).`, `${s} have MUAC between ${num(sam)} and ${num(mam)} ${unit} (MAM by MUAC, ${c}).`) },
      ];
    }
    if (kind === "whz") {
      return [
        { test: (v) => v < -2, text: (s, c) => tr(`${s} des enfants ont un poids-pour-taille < −2 z (émaciation, ${c})`, `${s} of children have weight-for-height < −2 z (wasting, ${c})`) },
        { test: (v) => v < -3, text: (s, c) => tr(`dont ${s} < −3 z (émaciation sévère, ${c}).`, `including ${s} < −3 z (severe wasting, ${c}).`) },
      ];
    }
    if (kind === "haz") {
      return [
        { test: (v) => v < -2, text: (s, c) => tr(`${s} des enfants ont une taille-pour-âge < −2 z (retard de croissance, ${c})`, `${s} of children have height-for-age < −2 z (stunting, ${c})`) },
        { test: (v) => v < -3, text: (s, c) => tr(`dont ${s} < −3 z (retard sévère, ${c}).`, `including ${s} < −3 z (severe stunting, ${c}).`) },
      ];
    }
    if (kind === "waz") {
      return [
        { test: (v) => v < -2, text: (s, c) => tr(`${s} des enfants ont un poids-pour-âge < −2 z (insuffisance pondérale, ${c})`, `${s} of children have weight-for-age < −2 z (underweight, ${c})`) },
        { test: (v) => v < -3, text: (s, c) => tr(`dont ${s} < −3 z (sévère, ${c}).`, `including ${s} < −3 z (severe, ${c}).`) },
      ];
    }
    if (kind === "age" && median !== null && median > 5 && median < 72) {
      return [
        { test: (v) => v >= 6 && v < 24, text: (s, c) => tr(`${s} des enfants ont 6 à 23 mois (${c}) ; les autres sont plus âgés.`, `${s} of children are 6 to 23 months old (${c}); the others are older.`) },
      ];
    }
  }
  if (project.researchType === "clinique" || project.researchType === "laboratoire") {
    if (/systol|^pas$|^tas$|^sbp/.test(folded)) {
      return [{ test: (v) => v >= 140, text: (s, c) => tr(`${s} des ${who} ont une pression systolique ≥ 140 mmHg (${c}).`, `${s} of ${who} have systolic pressure ≥ 140 mmHg (${c}).`) }];
    }
    if (/^temp|temperature/.test(folded)) {
      return [{ test: (v) => v >= 38, text: (s, c) => tr(`${s} des ${who} ont une température ≥ 38 °C (fièvre, ${c}).`, `${s} of ${who} have a temperature ≥ 38 °C (fever, ${c}).`) }];
    }
    if (/hemoglobin|^hb$|^hgb/.test(folded)) {
      return [{ test: (v) => v < 11, text: (s, c) => tr(`${s} des ${who} ont une hémoglobine < 11 g/dL (${c}).`, `${s} of ${who} have haemoglobin < 11 g/dL (${c}).`) }];
    }
  }
  return [];
}

/** Phrases pour une variable numérique (histogramme). */
export function histogramInsights(project: Project, name: string): string[] {
  const stats = describeNumeric(project.clean.table, name);
  if (!stats.n) return [];
  const who = subjectNoun(project.researchType, stats.n);
  const label = variableLabel(project, name);
  const lines = [
    tr(
      `Pour ${formatNumber(stats.n)} ${who}, « ${label} » vaut en moyenne ${num(stats.mean)} (médiane ${num(stats.median)}, écart-type ${num(stats.sd)}), de ${num(stats.min)} à ${num(stats.max)}${missingNote(stats.missing)}.`,
      `For ${formatNumber(stats.n)} ${who}, “${label}” averages ${num(stats.mean)} (median ${num(stats.median)}, SD ${num(stats.sd)}), from ${num(stats.min)} to ${num(stats.max)}${missingNote(stats.missing)}.`,
    ),
  ];
  if (stats.q1 !== null && stats.q3 !== null && stats.min !== null && stats.max !== null) {
    const spread = Math.max(stats.q3 - stats.q1, Math.abs(stats.median ?? 0) * 0.05, 1e-9);
    const extreme = stats.max > stats.q3 + 6 * spread || stats.min < stats.q1 - 6 * spread;
    if (extreme) {
      lines.push(
        tr(
          `Attention : des valeurs extrêmes (de ${num(stats.min)} à ${num(stats.max)}) tirent la moyenne ; la médiane est plus fiable. Vérifiez les anomalies (unités, saisie) avant d'interpréter.`,
          `Warning: extreme values (from ${num(stats.min)} to ${num(stats.max)}) pull the mean; the median is more reliable. Check the issues (units, entry) before interpreting.`,
        ),
      );
    }
  }
  const bins = histogramBins(project.clean.table, name);
  if (bins.length > 1) {
    const top = bins.reduce((best, bin) => (bin.count > best.count ? bin : best), bins[0]);
    lines.push(
      tr(
        `La classe la plus fréquente est ${top.label} (${pct(top.count, stats.n)} des ${who}).`,
        `The most frequent class is ${top.label} (${pct(top.count, stats.n)} of ${who}).`,
      ),
    );
  }
  const thresholds = thresholdsFor(project, name, stats.median);
  if (thresholds.length) {
    const values = numericValues(project.clean.table, name);
    const parts = thresholds.map((threshold) => {
      const count = values.filter(threshold.test).length;
      return threshold.text(pct(count, values.length), `n = ${formatNumber(count)}`);
    });
    // « … < −2 z (…), » + « dont … » forment une seule phrase.
    lines.push(parts.join(parts[0].endsWith(".") ? " " : ", "));
  }
  return lines;
}

/** Phrases pour un tableau croisé : la répartition de la 2ᵉ variable dans chaque groupe. */
export function crosstabInsights(project: Project, rowVar: string, colVar: string): string[] {
  const table = crosstab(project.clean.table, rowVar, colVar);
  const columns = table.columns.filter((col) => col !== "Manquant");
  const rows = table.data.filter((row) => row.row !== "Manquant");
  if (!columns.length || rows.length < 2) return [];
  const totals = rows.map((row) => columns.reduce((sum, col) => sum + Number(row[col] ?? 0), 0));
  const grand = totals.reduce((a, b) => a + b, 0);
  if (!grand) return [];
  // Modalité suivie : la plus rare au total (souvent celle qui intéresse : MAS, « oui »…), sauf s'il n'y en a que deux.
  const colTotals = columns.map((col) => rows.reduce((sum, row) => sum + Number(row[col] ?? 0), 0));
  // Modalités marginales (< 5 %, souvent des codes mal saisis) écartées du choix.
  const eligible = colTotals.filter((value) => value >= grand * 0.05);
  if (!eligible.length) return [];
  const focusIndex = colTotals.indexOf(Math.min(...eligible));
  const focus = columns[focusIndex];
  const shares = rows
    .map((row, index) => ({ group: String(row.row), share: totals[index] ? Number(row[focus] ?? 0) / totals[index] : 0, n: totals[index] }))
    .filter((item) => item.n > 0)
    .sort((a, b) => b.share - a.share);
  if (shares.length < 2) return [];
  const high = shares[0];
  const low = shares[shares.length - 1];
  const rowLabel = variableLabel(project, rowVar);
  const colLabel = variableLabel(project, colVar);
  const fmt = (share: number) => pct(Math.round(share * 1000), 1000);
  const lines = [
    tr(
      `« ${colLabel} = ${focus} » concerne ${pct(colTotals[focusIndex], grand)} des ${subjectNoun(project.researchType)} au total.`,
      `“${colLabel} = ${focus}” covers ${pct(colTotals[focusIndex], grand)} of ${subjectNoun(project.researchType)} overall.`,
    ),
    tr(
      `Selon « ${rowLabel} », cette part va de ${fmt(low.share)} (${low.group}, n = ${formatNumber(low.n)}) à ${fmt(high.share)} (${high.group}, n = ${formatNumber(high.n)}).`,
      `By “${rowLabel}”, this share ranges from ${fmt(low.share)} (${low.group}, n = ${formatNumber(low.n)}) to ${fmt(high.share)} (${high.group}, n = ${formatNumber(high.n)}).`,
    ),
  ];
  if (Math.min(high.n, low.n) < 30) {
    lines.push(tr("Effectifs faibles dans certains groupes : interpréter l'écart avec prudence.", "Small counts in some groups: interpret the gap with caution."));
  }
  return lines;
}

/** Interprétation d'un bloc du rapport (vide si le bloc ne s'y prête pas ou si elle est désactivée). */
export function blockInsights(project: Project, block: ReportBlock): string[] {
  if (block.insights === false) return [];
  if (block.kind === "histogram") {
    const name = block.variable || project.codebook.find((item) => item.type === "numeric")?.name;
    return name ? histogramInsights(project, name) : [];
  }
  if (block.kind === "frequencies") {
    const name = block.variable || project.codebook.find((item) => item.type === "categorical" || item.type === "binary")?.name;
    return name ? frequencyInsights(project, name) : [];
  }
  if (block.kind === "crosstab" && block.variable && block.variable2) {
    return crosstabInsights(project, block.variable, block.variable2);
  }
  return [];
}

/** Libellé de l'encadré : « Lecture » au-dessus des phrases. */
export function insightsHeading() {
  return tr("Lecture des données", "Reading the data");
}
