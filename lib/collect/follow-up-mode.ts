/**
 * Suivi de patients (ADR 0035) — en pause par défaut : onglet « Suivi », choix du
 * patient sur le téléphone et fiche FAQ masqués. La base (clera_prod) et le code
 * sont conservés. Pour réactiver : NEXT_PUBLIC_FOLLOW_UP_ENABLED=true.
 */
export function isFollowUpEnabled() {
  return process.env.NEXT_PUBLIC_FOLLOW_UP_ENABLED === "true";
}
