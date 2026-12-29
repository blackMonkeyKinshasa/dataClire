/**
 * hCaptcha devant Supabase Auth (envoi du code par e-mail, puis sessions anonymes de la
 * collecte). Éteint par défaut : il faut `NEXT_PUBLIC_HCAPTCHA_ENABLED=true` et la clé de site.
 * À allumer en même temps que dans Supabase (Authentication → Attack Protection), sinon les
 * connexions sont refusées.
 *
 * La clé de site est publique ; la clé secrète se règle seulement dans Supabase.
 */
export function captchaSiteKey(): string | null {
  if (process.env.NEXT_PUBLIC_HCAPTCHA_ENABLED !== "true") return null;
  return process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY?.trim() || null;
}

/** Origines hCaptcha à autoriser dans la CSP (script, iframe, style, appels). */
export const HCAPTCHA_ORIGINS = ["https://hcaptcha.com", "https://*.hcaptcha.com"];

/** Erreurs de `execute()` que la personne provoque elle-même (fenêtre fermée…). */
export function isCaptchaCancelled(error: unknown) {
  return error === "challenge-closed" || error === "challenge-expired";
}
