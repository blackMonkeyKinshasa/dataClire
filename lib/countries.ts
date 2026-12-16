import { getLocale } from "@/lib/i18n";

/**
 * Pays du profil : code ISO 3166-1 alpha-2 enregistré (« CD », « FR »…), nom affiché
 * dans la langue de l'interface par `Intl.DisplayNames`. Une liste fermée évite les
 * variantes de saisie (« RDC », « Congo-Kinshasa », « DR Congo »…).
 */
export const COUNTRY_CODES = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
  "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT " +
  "MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
  "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG " +
  "UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW"
).split(" ");

const CODES = new Set(COUNTRY_CODES);

function names(locale: string) {
  return new Intl.DisplayNames([locale], { type: "region", fallback: "code" });
}

export function countryName(code: string, locale: string = getLocale()) {
  return CODES.has(code) ? names(locale).of(code) ?? code : code;
}

/** Pays triés par nom dans la langue donnée. */
export function countryOptions(locale: string = getLocale()) {
  const display = names(locale);
  const collator = new Intl.Collator(locale);
  return COUNTRY_CODES.map((code) => ({ code, name: display.of(code) ?? code })).sort((a, b) =>
    collator.compare(a.name, b.name),
  );
}

function fold(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/gi, " ")
    .trim()
    .toLowerCase();
}

const ALIASES: Record<string, string> = {
  rdc: "CD",
  "rd congo": "CD",
  "dr congo": "CD",
  drc: "CD",
  "congo kinshasa": "CD",
  "republique democratique du congo": "CD",
  "congo brazzaville": "CG",
  usa: "US",
  "etats unis": "US",
  uk: "GB",
  "royaume uni": "GB",
};

/**
 * Code ISO d'une ancienne saisie libre (« France », « RDC », « fr »), ou "" si inconnue.
 * Sert à reprendre les profils enregistrés avant la liste déroulante.
 */
export function toCountryCode(value: string | null | undefined) {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  if (CODES.has(raw.toUpperCase()) && raw.length === 2) return raw.toUpperCase();
  const key = fold(raw);
  if (ALIASES[key]) return ALIASES[key];
  for (const locale of ["fr", "en"]) {
    const display = names(locale);
    const hit = COUNTRY_CODES.find((code) => fold(display.of(code) ?? "") === key);
    if (hit) return hit;
  }
  return "";
}
