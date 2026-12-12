/**
 * Offre SaaS (plans, tarifs, facturation) — en pause par défaut.
 * Phase actuelle : l'application se concentre sur sa fonction première (nettoyage
 * des données de malnutrition infantile) ; aucune limite de plan, tous les langages
 * de script sont disponibles. Le code des plans est conservé.
 * Pour réactiver : NEXT_PUBLIC_SAAS_ENABLED=true.
 */
export function isSaasEnabled() {
  return process.env.NEXT_PUBLIC_SAAS_ENABLED === "true";
}
