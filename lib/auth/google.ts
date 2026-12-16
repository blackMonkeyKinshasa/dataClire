/**
 * Bouton officiel « Sign in with Google » (Google Identity Services), selon la doc Supabase
 * « Sign in with Google → Google pre-built » : le jeton d'identité Google est passé à
 * `signInWithIdToken`, avec un nonce (haché en SHA-256 pour Google, brut pour Supabase).
 *
 * L'ID client (type « Application Web ») est public : `NEXT_PUBLIC_GOOGLE_CLIENT_ID`.
 * Sans lui, on garde la redirection OAuth classique (`signInWithOAuth`).
 */
export function googleClientId(): string | null {
  return process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() || null;
}

/** Origines Google à autoriser dans la CSP (script, iframe du bouton, style, appels FedCM). */
export const GOOGLE_GSI_ORIGINS = ["https://accounts.google.com/gsi/"];
export const GOOGLE_GSI_SCRIPT = "https://accounts.google.com/gsi/client";

function toHex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Nonce aléatoire : `raw` pour Supabase, `hashed` (SHA-256, hexadécimal) pour Google. */
export async function createNonce() {
  const raw = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const hashed = toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)));
  return { raw, hashed };
}
