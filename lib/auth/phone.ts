/** Même règle que la base : +, indicatif, 7 à 15 chiffres (espaces, points, tirets tolérés). */
export function normalizePhone(value: string) {
  return value.replace(/[\s.()-]/g, "");
}
export function isValidPhone(value: string) {
  return /^\+[1-9][0-9]{6,14}$/.test(normalizePhone(value));
}
