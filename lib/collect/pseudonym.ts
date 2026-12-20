/**
 * Pseudonymes des personnes de terrain (ADR 0017).
 *
 * ENQ-XXXX pour un enquêteur, SUP-XXXX pour un superviseur : quatre caractères tirés au
 * hasard (générateur cryptographique), sans lien avec le nom. Ils remplacent le nom dans
 * les données importées, les rapports et les publications ; la correspondance avec le nom
 * reste dans l'écran de collecte, réservé aux chercheurs. Même format que la base
 * (supabase/migrations/20261222090000_team_support_budget.sql).
 */

/** Sans 0/O ni 1/I/L : lisible au téléphone et sur papier. */
export const PSEUDONYM_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const PSEUDONYM_PATTERN = /^(ENQ|SUP)-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/;

export type FieldRole = "enumerator" | "supervisor";

function randomBytes(count: number): Uint8Array {
  const bytes = new Uint8Array(count);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

/** Tire un pseudonyme absent de `taken` (insensible à la casse). */
export function newPseudonym(role: FieldRole, taken: Iterable<string> = [], random: (count: number) => Uint8Array = randomBytes): string {
  const used = new Set(Array.from(taken, (value) => value.toUpperCase()));
  const prefix = role === "supervisor" ? "SUP-" : "ENQ-";
  for (let attempt = 0; attempt < 200; attempt++) {
    const bytes = random(4);
    let candidate = prefix;
    for (const byte of bytes) candidate += PSEUDONYM_ALPHABET[byte % PSEUDONYM_ALPHABET.length];
    if (!used.has(candidate)) return candidate;
  }
  throw new Error("pseudonym_exhausted");
}

/**
 * Donne un pseudonyme aux personnes qui n'en ont pas encore (données créées avant les
 * pseudonymes) ; ceux qui existent ne changent jamais. Renvoie `changed` pour savoir s'il
 * faut réenregistrer la liste.
 */
export function withPseudonyms<T extends { pseudonym?: string; role?: FieldRole }>(list: T[], random?: (count: number) => Uint8Array) {
  const taken = new Set(list.map((item) => item.pseudonym).filter((value): value is string => Boolean(value)));
  let changed = false;
  const next = list.map((item) => {
    if (item.pseudonym && PSEUDONYM_PATTERN.test(item.pseudonym)) return item;
    const pseudonym = newPseudonym(item.role ?? "enumerator", taken, random);
    taken.add(pseudonym);
    changed = true;
    return { ...item, pseudonym };
  });
  return { list: next, changed };
}

/** Nom affiché dans les données : le pseudonyme, sinon l'identifiant technique (jamais le nom). */
export function dataLabel(pseudonyms: Record<string, string>, id: string): string {
  return pseudonyms[id] ?? id;
}
