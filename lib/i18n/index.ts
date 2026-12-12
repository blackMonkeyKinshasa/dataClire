/**
 * Traduction français / anglais.
 *
 * Le français est la langue source : chaque texte est écrit en paire,
 * `tr("Nom du projet", "Project name")`, au plus près de son usage. Pas de clés à
 * maintenir, pas de texte orphelin, et la paire se relit d'un coup d'œil.
 *
 * La langue choisie est gardée dans le navigateur (localStorage). Le rendu serveur
 * et la première hydratation sont toujours en français (même HTML des deux côtés) ;
 * `LocaleProvider` passe ensuite à la langue choisie et re-monte l'arbre, si bien
 * que `tr()` fonctionne partout, composants comme code du moteur.
 */
export type Locale = "fr" | "en";

export const LOCALES: Locale[] = ["fr", "en"];
const STORAGE_KEY = "dataclira.locale";

let current: Locale = "fr";
let ready = false;
const listeners = new Set<() => void>();

function stored(): Locale | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "fr" || value === "en" ? value : null;
  } catch {
    return null;
  }
}

/** Langue du navigateur si rien n'est choisi : anglais si le navigateur est en anglais, sinon français. */
function preferred(): Locale {
  const choice = stored();
  if (choice) return choice;
  if (typeof navigator !== "undefined" && /^en\b/i.test(navigator.language ?? "")) return "en";
  return "fr";
}

export function getLocale(): Locale {
  return current;
}

/** Appelé une fois après l'hydratation : applique la langue mémorisée. */
export function initLocale() {
  if (ready) return;
  ready = true;
  apply(preferred(), false);
}

export function setLocale(locale: Locale) {
  apply(locale, true);
}

function apply(locale: Locale, remember: boolean) {
  if (remember) {
    try {
      localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // stockage indisponible : la langue vaut pour cette visite
    }
  }
  if (typeof document !== "undefined") document.documentElement.lang = locale;
  if (locale === current) return;
  current = locale;
  for (const listener of listeners) listener();
}

export function subscribeLocale(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Texte dans la langue courante. */
export function tr(fr: string, en: string): string {
  return current === "en" ? en : fr;
}

/** Locale des nombres et des dates (« 1 234,5 » / « 1,234.5 »). */
export function numberLocale() {
  return current === "en" ? "en-US" : "fr-FR";
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions) {
  return value.toLocaleString(numberLocale(), options);
}

/** Pluriel simple : `plural(n, "ligne", "lignes", "row", "rows")`. */
export function plural(count: number, frOne: string, frMany: string, enOne: string, enMany: string) {
  const one = current === "en" ? count === 1 : Math.abs(count) < 2;
  return current === "en" ? (one ? enOne : enMany) : one ? frOne : frMany;
}

/** Même forme qu'un objet de textes, valeurs en `string` (traduction typée). */
export type Copy<T> = { [K in keyof T]: T[K] extends string ? string : Copy<T[K]> };

/**
 * Objet de textes bilingue : chaque lecture renvoie la langue courante.
 * `bilingual(HELP_FR, HELP_EN).engines.catalog` → texte FR ou EN au moment du rendu.
 */
export function bilingual<T extends object>(fr: T, en: Copy<T>): T {
  const out = {} as T;
  for (const key of Object.keys(fr) as Array<keyof T>) {
    const frValue = fr[key];
    const enValue = (en as T)[key];
    if (typeof frValue === "object" && frValue !== null) {
      Object.defineProperty(out, key, {
        value: bilingual(frValue as object, enValue as Copy<object>),
        enumerable: true,
      });
    } else {
      Object.defineProperty(out, key, {
        get: () => (current === "en" && enValue !== undefined ? enValue : frValue),
        enumerable: true,
      });
    }
  }
  return out;
}

/** Rend certains champs d'un objet bilingues (le français est la valeur d'origine). */
export function withEnglish<T extends object>(item: T, en: Partial<Record<keyof T, string>>): T {
  for (const key of Object.keys(en) as Array<keyof T>) {
    const frValue = item[key];
    const enValue = en[key];
    Object.defineProperty(item, key, {
      get: () => (current === "en" && enValue !== undefined ? enValue : frValue),
      enumerable: true,
      configurable: true,
    });
  }
  return item;
}

/** Pour les tests : force la langue sans passer par le navigateur. */
export function setLocaleForTests(locale: Locale) {
  current = locale;
}

/** Langue reçue d'un autre contexte (worker) : sans mémorisation ni notification. */
export function adoptLocale(locale: Locale | undefined) {
  if (locale === "fr" || locale === "en") current = locale;
}
