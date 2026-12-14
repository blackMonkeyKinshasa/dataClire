/**
 * hCaptcha devant Supabase Auth (envoi du code par e-mail, puis sessions anonymes de la
 * collecte). Sans clé de site, aucun CAPTCHA : développement local, ou protection
 * désactivée dans Supabase (Authentication → Attack Protection).
 *
 * La clé de site est publique ; la clé secrète se règle seulement dans Supabase.
 */
export function captchaSiteKey(): string | null {
  return process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY?.trim() || null;
}

/** Origines hCaptcha à autoriser dans la CSP (script, iframe, style, appels). */
export const HCAPTCHA_ORIGINS = ["https://hcaptcha.com", "https://*.hcaptcha.com"];

/** Erreurs de `execute()` que la personne provoque elle-même (fenêtre fermée…). */
export function isCaptchaCancelled(error: unknown) {
  return error === "challenge-closed" || error === "challenge-expired";
}
