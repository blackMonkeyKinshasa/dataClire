/**
 * Correcteur orthographique des champs de saisie (ADR 0027).
 *
 * Le correcteur est celui du navigateur ou du téléphone : gratuit, hors ligne, dans la
 * langue de l'interface (attribut `lang` de la page, français ou anglais). Les mots
 * douteux sont soulignés ; un clic droit (ou un appui long) propose les corrections.
 *
 * Règle : texte rédigé (notes, motifs, rapports, commentaires, libellés) → correcteur ;
 * champ technique (e-mail, mot de passe, code, nombre, adresse web, nom de variable en
 * police à chasse fixe) → aucun. Un `spellcheck` posé à la main sur un champ l'emporte.
 */

export type FieldTraits = {
  tag: "input" | "textarea";
  type: string;
  autocomplete: string;
  inputMode: string;
  className: string;
  readOnly: boolean;
  placeholder?: string;
  /** Le champ porte déjà un attribut `spellcheck` : on n'y touche pas. */
  explicit: boolean;
};

const TEXT_TYPES = new Set(["", "text", "search"]);
const TECHNICAL_AUTOCOMPLETE = /\b(email|username|current-password|new-password|one-time-code|tel|url|postal-code|cc-[a-z-]+|street-address|address-line\d)\b/;
const TECHNICAL_INPUTMODE = new Set(["numeric", "decimal", "tel", "email", "url"]);

/** Vrai si le champ reçoit le correcteur. */
export function wantsSpellcheck(field: FieldTraits): boolean {
  if (field.explicit || field.readOnly) return false;
  if (field.tag === "input" && !TEXT_TYPES.has(field.type.toLowerCase())) return false;
  if (TECHNICAL_AUTOCOMPLETE.test(field.autocomplete.toLowerCase())) return false;
  if (TECHNICAL_INPUTMODE.has(field.inputMode.toLowerCase())) return false;
  if (/\bfont-mono\b/.test(field.className)) return false;
  // Exemple d'adresse web, d'e-mail ou de nom de variable (« poids_kg ») : champ technique.
  const example = (field.placeholder ?? "").trim();
  if (/^https?:|@/.test(example) || /^[A-Za-z][A-Za-z0-9]*(_[A-Za-z0-9]+)+$/.test(example)) return false;
  return true;
}
