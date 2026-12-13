import { anthroKindFromName } from "@/lib/engine/anthropometry";
import { WHO_LIMITS } from "@/lib/engine/panel";
import type { CleaningRule, RuleAction, RuleKind } from "@/types";

/**
 * Relier un message d'anomalie (« Âge hors population cible … : age_mois=4 ») à la
 * règle qui l'a produit, pour proposer « Exclure ces lignes » / « Mettre en manquant »
 * directement depuis la liste des types d'anomalies. Les gabarits suivent ceux du
 * moteur (wrangle.ts), en français et en anglais.
 */
function matchScore(rule: CleaningRule, message: string): number {
  const target = rule.targetVar;
  switch (rule.kind) {
    case "required":
      return message === `${rule.name || "Champ obligatoire"}: ${target} manquant` ||
        message === `${rule.name || "Required field"}: ${target} missing`
        ? 1000
        : 0;
    case "sentinel":
      return message === `Sentinelle sur ${target}` || message === `Sentinel code on ${target}` ? 1000 : 0;
    case "outlier_iqr":
    case "outlier_z": {
      const method = rule.kind === "outlier_iqr" ? "IQR" : "ZSCORE";
      return message === `Outlier ${method} sur ${target}` || message === `${method} outlier on ${target}` ? 1000 : 0;
    }
    case "duplicate":
      return message === "Doublon détecté" || message === "Duplicate found" ? 1000 : 0;
    case "who_flag": {
      const index = String(rule.params.index ?? "whz") as keyof typeof WHO_LIMITS;
      const label = (WHO_LIMITS[index] ?? WHO_LIMITS.whz).label;
      return message.startsWith(`${label} hors plage OMS (`) || message.startsWith(`${label} outside the WHO range (`) ? 1000 : 0;
    }
    default:
      if (!rule.name) return 0;
      // Nom exact, ou « Nom: détail » : la règle au nom le plus long l'emporte.
      return message === rule.name || message.startsWith(`${rule.name}:`) ? rule.name.length : 0;
  }
}

export function ruleForAnomaly(rules: CleaningRule[], message: string): CleaningRule | undefined {
  let best: CleaningRule | undefined;
  let bestScore = 0;
  for (const rule of rules) {
    if (!rule.active || rule.action !== "flag") continue;
    const score = matchScore(rule, message);
    if (score > bestScore) {
      best = rule;
      bestScore = score;
    }
  }
  return best;
}

/** « Mettre en manquant » n'a de sens que si la valeur fautive peut être vidée. */
const RECODABLE: RuleKind[] = [
  "range",
  "who_flag",
  "outlier_iqr",
  "outlier_z",
  "sentinel",
  "repeat_diff",
  "cross_compare",
  "diff_range",
  "below_lod",
  "digit_heaping",
  "panel_delta",
];

/**
 * Actions proposées pour une règle, la conseillée en premier : un âge hors cible est un
 * critère d'exclusion (le vider casserait les z-scores) ; un z-score ou une mesure
 * aberrante se met plutôt en manquant (pratique OMS / SMART) ; le reste s'exclut.
 */
export function anomalyActions(rule: CleaningRule): RuleAction[] {
  if (rule.kind === "duplicate") return ["dedupe"];
  if (anthroKindFromName(rule.targetVar) === "age") return ["drop"];
  return RECODABLE.includes(rule.kind) ? ["recode_missing", "drop"] : ["drop"];
}

/** Regroupe les types d'anomalies par règle : combien de signalements chaque action traiterait. */
export function anomaliesByRule(rules: CleaningRule[], summary: Array<{ message: string; count: number }>) {
  const byRule = new Map<string, { rule: CleaningRule; count: number; messages: number }>();
  for (const item of summary) {
    const rule = ruleForAnomaly(rules, item.message);
    if (!rule) continue;
    const entry = byRule.get(rule.id) ?? { rule, count: 0, messages: 0 };
    entry.count += item.count;
    entry.messages += 1;
    byRule.set(rule.id, entry);
  }
  return byRule;
}
