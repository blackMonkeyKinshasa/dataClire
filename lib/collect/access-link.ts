/**
 * Code d'accès d'un enquêteur transmis par QR code.
 *
 * Le QR code contient l'adresse de l'application avec le code dans le fragment :
 * `https://…/collect#code=K7Q2-M9XA-3FHT`. Le fragment n'est jamais envoyé au serveur
 * (ni journaux, ni en-tête Referer) et l'application l'efface de l'historique dès la
 * lecture. Le même QR code marche avec l'appareil photo du téléphone (ouvre l'application)
 * ou avec le bouton « Scanner un QR code » de l'écran de connexion.
 */

/** 12 caractères de l'alphabet des codes (sans 0, O, 1, I, L), tirets facultatifs. */
const CODE = /^[2-9A-HJKMNP-Z]{4}-?[2-9A-HJKMNP-Z]{4}-?[2-9A-HJKMNP-Z]{4}$/;

/** « k7q2m9xa3fht » → « K7Q2-M9XA-3FHT » ; null si ce n'est pas un code d'accès. */
export function cleanAccessCode(input: string): string | null {
  const compact = input.trim().toUpperCase().replace(/[\s-]/g, "");
  if (!CODE.test(compact)) return null;
  return `${compact.slice(0, 4)}-${compact.slice(4, 8)}-${compact.slice(8)}`;
}

export function accessLink(origin: string, code: string) {
  return `${origin.replace(/\/+$/, "")}/collect#code=${encodeURIComponent(code)}`;
}

/** Code contenu dans un fragment d'adresse (« #code=… »), ou null. */
export function codeFromHash(hash: string): string | null {
  const value = new URLSearchParams(hash.replace(/^#/, "")).get("code");
  return value ? cleanAccessCode(value) : null;
}

/**
 * Texte lu dans un QR code → code d'accès, ou null. Accepte le lien de l'application
 * (`…/collect#code=…`) ou le code seul.
 */
export function codeFromScan(text: string): string | null {
  const raw = text.trim();
  const direct = cleanAccessCode(raw);
  if (direct) return direct;
  try {
    const url = new URL(raw);
    if (!/^https?:$/.test(url.protocol) || !/\/collect\/?$/.test(url.pathname)) return null;
    return codeFromHash(url.hash);
  } catch {
    return null;
  }
}
