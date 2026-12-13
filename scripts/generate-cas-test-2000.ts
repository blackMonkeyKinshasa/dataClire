/**
 * Cas d'exemple « 2000 enfants » : données SYNTHÉTIQUES (aucun enfant réel) pour tester
 * DataClira de A à Z. Toujours le même fichier : générateur à graine fixe.
 *
 *   npx tsx scripts/generate-cas-test-2000.ts
 *
 * Écrit dans public/samples/cas-test-2000/ :
 * - depistage_2000_brut.csv : 2000 lignes, avec des erreurs de terrain en nombre connu ;
 * - zones_sante.csv         : village → zone de santé, aire de santé, population (à fusionner) ;
 * - corrections.csv         : corrections ligne par ligne (identifiants, codes du sexe) ;
 * - cle_des_erreurs.json    : la liste exacte des erreurs introduites (corrigé).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import lhfa from "@/lib/engine/who-lms/day_lhfa.json";
import wfl from "@/lib/engine/who-lms/day_wfl.json";
import wfh from "@/lib/engine/who-lms/day_wfh.json";

type Lms = { i: number[]; l: number[]; m: number[]; s: number[] };
type Sex = "M" | "F";

const OUT = path.join(process.cwd(), "public", "samples", "cas-test-2000");
const TOTAL_ROWS = 2000;
const DUPLICATES = 30;
const CHILDREN = TOTAL_ROWS - DUPLICATES;

// --- Hasard reproductible (mulberry32) ---------------------------------------
let seed = 20260313;
function random() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
function normal(mean = 0, sd = 1) {
  const u = Math.max(random(), 1e-12);
  const v = random();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const round = (x: number, digits: number) => Math.round(x * 10 ** digits) / 10 ** digits;

/** Valeur dont le z-score LMS vaut z (inverse de la formule OMS). */
function fromZ(table: Lms, key: number, z: number) {
  const index = table.i.findIndex((value) => value >= key);
  const at = index < 0 ? table.i.length - 1 : index;
  const L = table.l[at];
  const M = table.m[at];
  const S = table.s[at];
  return Math.abs(L) < 1e-9 ? M * Math.exp(S * z) : M * (1 + L * S * z) ** (1 / L);
}

// --- Terrain fictif ------------------------------------------------------------
const ZONES = [
  { zone: "Kimpese", aires: [["Kimpese-Centre", "Kimpese"], ["Lukala", "Lukala"], ["Kiasungua", "Kiasungua"], ["Nkondo", "Nkondo"]] },
  { zone: "Luozi", aires: [["Luozi-Centre", "Luozi"], ["Mbanza-Mona", "Mbanza-Mona"], ["Kingoyi", "Kingoyi"], ["Sundi-Lutete", "Sundi-Lutete"]] },
  { zone: "Mbanza-Ngungu", aires: [["Ngungu-Centre", "Mbanza-Ngungu"], ["Kwilu-Ngongo", "Kwilu-Ngongo"], ["Gombe-Matadi", "Gombe-Matadi"], ["Lufu", "Lufu"]] },
] as const;
const VILLAGES = ZONES.flatMap((zone) =>
  zone.aires.map(([aire, village]) => ({ village, aire, zone: zone.zone })),
);
const ENUMERATORS = ["E01", "E02", "E03", "E04", "E05", "E06", "E07", "E08"];
/** L'enquêteur qui arrondit le PB à 0 ou 5 (exercice « mesures arrondies »). */
const ROUNDING_ENUMERATOR = "E07";

const DAYS_PER_MONTH = 30.4375;

type Row = {
  child_id: string;
  date_enquete: string;
  village: string;
  enqueteur: string;
  sexe: string;
  age_mois: number | string;
  poids_kg: number | string;
  taille_cm: number | string;
  position_mesure: string;
  pb_mm: number | string;
  oedemes: string;
  consentement: number;
};

const rows: Row[] = [];
for (let n = 1; n <= CHILDREN; n += 1) {
  const sex: Sex = random() < 0.5 ? "M" : "F";
  const age = 6 + Math.floor(random() * 54); // 6 à 59 mois révolus
  const days = Math.round((age + random()) * DAYS_PER_MONTH);
  const haz = Math.max(-4.5, Math.min(2.5, normal(-1.4, 1.1))); // retard de croissance fréquent
  const height = fromZ(lhfa[sex] as Lms, days, haz);
  const young = days < 731;
  const whz = Math.max(-4.2, Math.min(2.5, normal(-0.55, 1.0)));
  const weight = fromZ((young ? wfl : wfh)[sex] as Lms, round(height, 1), whz);
  const muac = Math.round(Math.max(85, Math.min(185, normal(138 + 9 * whz + age * 0.15, 7))));
  const oedema = random() < 0.012;
  const enumerator = pick(ENUMERATORS);
  const site = pick(VILLAGES);
  const day = 2 + Math.floor(random() * 19);
  rows.push({
    child_id: `ENF-${String(n).padStart(4, "0")}`,
    date_enquete: `2026-03-${String(day).padStart(2, "0")}`,
    village: site.village,
    enqueteur: enumerator,
    sexe: sex,
    age_mois: age,
    poids_kg: round(weight, 1),
    taille_cm: round(height, 1),
    position_mesure: young ? "couché" : "debout",
    pb_mm: enumerator === ROUNDING_ENUMERATOR ? Math.round(muac / 5) * 5 : muac,
    oedemes: oedema ? "oui" : "non",
    consentement: 1,
  });
}

// --- Erreurs introduites, sur des lignes toutes différentes ---------------------
const free = rows.map((_, index) => index).filter((index) => rows[index].enqueteur !== ROUNDING_ENUMERATOR);
function take(count: number) {
  const out: number[] = [];
  while (out.length < count) {
    const at = Math.floor(random() * free.length);
    out.push(free.splice(at, 1)[0]);
  }
  return out.sort((a, b) => a - b);
}
const key: Record<string, { description: string; lignes: string[] }> = {};
function note(name: string, description: string, indexes: number[]) {
  key[name] = { description, lignes: indexes.map((index) => rows[index].child_id || `(ligne ${index + 2})`) };
}

const ageCode = take(24);
for (const index of ageCode) rows[index].age_mois = 99;
note("age_99", "Âge saisi 99 = code « ne sait pas » → doit devenir vide", ageCode);

const ageOut = take(16);
ageOut.forEach((index, k) => (rows[index].age_mois = k % 2 ? 60 + (k % 13) : 2 + (k % 4)));
note("age_hors_6_59", "Âge hors de la population cible (moins de 6 ou plus de 59 mois)", ageOut);

const grams = take(12);
for (const index of grams) rows[index].poids_kg = Math.round(Number(rows[index].poids_kg) * 1000);
note("poids_en_grammes", "Poids saisi en grammes au lieu de kg (ex. 8100)", grams);

const tallX10 = take(4);
for (const index of tallX10) rows[index].taille_cm = round(Number(rows[index].taille_cm) * 10, 0);
const tallTiny = take(4);
for (const index of tallTiny) rows[index].taille_cm = round(Number(rows[index].taille_cm) / 4, 1);
note("taille_aberrante", "Taille impossible (virgule oubliée ou erreur de saisie)", [...tallX10, ...tallTiny].sort((a, b) => a - b));

const weightMissing = take(8);
for (const index of weightMissing) rows[index].poids_kg = "";
note("poids_vide", "Poids non mesuré (case vide)", weightMissing);

const muacCode = take(20);
for (const index of muacCode) rows[index].pb_mm = 999;
note("pb_999", "PB saisi 999 = code « non mesuré » → doit devenir vide", muacCode);

const muacCm = take(10);
for (const index of muacCm) rows[index].pb_mm = round(Number(rows[index].pb_mm) / 10, 1);
note("pb_en_cm", "PB saisi en cm au lieu de mm (ex. 12.4)", muacCm);

const muacMissing = take(15);
for (const index of muacMissing) rows[index].pb_mm = "";
note("pb_vide", "PB non mesuré (case vide)", muacMissing);

const refusal = take(14);
for (const index of refusal) rows[index].consentement = 0;
note("refus_consentement", "Consentement refusé (0) : la ligne ne doit pas être analysée", refusal);

const sexVariants = take(60);
sexVariants.forEach((index, k) => {
  const male = rows[index].sexe === "M";
  rows[index].sexe = male ? (k % 2 ? "Masculin" : "Garçon") : k % 2 ? "Féminin" : "Fille";
});
note("sexe_ecrit_en_toutes_lettres", "Sexe écrit en toutes lettres au lieu de M / F (à recoder)", sexVariants);

// Seulement des identifiants qui contiennent un zéro (ENF-0301 → ENF-O301, ENF-1015 → ENF-1O15).
const idTypos: number[] = [];
while (idTypos.length < 5) {
  const [index] = take(1);
  if (rows[index].child_id.slice(4).includes("0")) idTypos.push(index);
}
idTypos.sort((a, b) => a - b);
const corrections: string[][] = [["match_var", "match_value", "set_var", "set_value", "note"]];
for (const index of idTypos) {
  const good = rows[index].child_id;
  const bad = good.replace(/^(ENF-\d*?)0/, "$1O");
  rows[index].child_id = bad;
  corrections.push(["child_id", bad, "child_id", good, "lettre O tapée au lieu du chiffre 0"]);
}
note("identifiant_lettre_O", "Identifiant avec la lettre O au lieu du chiffre 0 (corrigé par corrections.csv)", idTypos);
// Poids en grammes : vérifiés sur la fiche papier, corrigés en kg (après les identifiants).
for (const index of grams) {
  corrections.push(["child_id", rows[index].child_id, "poids_kg", String(Number(rows[index].poids_kg) / 1000), "poids saisi en grammes, vérifié sur la fiche"]);
}
for (const [variant, code] of [["Masculin", "M"], ["Garçon", "M"], ["Féminin", "F"], ["Fille", "F"]]) {
  corrections.push(["sexe", variant, "sexe", code, "même codage M / F pour tous"]);
}

const idMissing = take(6);
note("identifiant_vide", "Identifiant de l'enfant oublié (identifiant d'origine indiqué ici)", idMissing);
for (const index of idMissing) rows[index].child_id = "";

// Doublons : 30 lignes recopiées telles quelles (même enfant saisi deux fois).
const duplicated = take(DUPLICATES);
for (const index of duplicated) rows.push({ ...rows[index] });
note("doublons", "Même enfant saisi deux fois (ligne recopiée à l'identique)", duplicated);
key.mesures_arrondies = {
  description: `L'enquêteur ${ROUNDING_ENUMERATOR} arrondit tous ses PB à 0 ou 5 mm`,
  lignes: rows.filter((row) => row.enqueteur === ROUNDING_ENUMERATOR).map((row) => row.child_id),
};

// Ordre de saisie : mélange léger par date (comme un export Kobo).
const order = new Map(rows.map((row) => [row, random()]));
rows.sort((a, b) => a.date_enquete.localeCompare(b.date_enquete) || order.get(a)! - order.get(b)!);

// --- Écriture -----------------------------------------------------------------
const csv = (table: Array<Array<string | number>>) =>
  `﻿${table.map((line) => line.map((cell) => (/[",\n]/.test(String(cell)) ? `"${String(cell).replace(/"/g, '""')}"` : String(cell))).join(",")).join("\n")}\n`;
const columns = Object.keys(rows[0]) as Array<keyof Row>;
mkdirSync(OUT, { recursive: true });
writeFileSync(path.join(OUT, "depistage_2000_brut.csv"), csv([columns, ...rows.map((row) => columns.map((column) => row[column]))]));
writeFileSync(
  path.join(OUT, "zones_sante.csv"),
  csv([
    ["village", "aire_sante", "zone_sante", "population_6_59_mois"],
    // 400 à 1299, en évitant 999 (qui ressemble à un code de non-réponse).
    ...VILLAGES.map((site) => [site.village, site.aire, site.zone, ((n) => (n === 999 ? 998 : n))(400 + Math.round(random() * 900))]),
  ]),
);
writeFileSync(path.join(OUT, "corrections.csv"), csv(corrections));
writeFileSync(
  path.join(OUT, "cle_des_erreurs.json"),
  `${JSON.stringify(
    {
      avertissement: "Données synthétiques générées par scripts/generate-cas-test-2000.ts : aucun enfant réel.",
      lignes: rows.length,
      enfants_differents: CHILDREN,
      erreurs: Object.fromEntries(Object.entries(key).map(([name, value]) => [name, { ...value, nombre: value.lignes.length }])),
    },
    null,
    2,
  )}\n`,
);
console.log(`${rows.length} lignes → ${OUT}`);
for (const [name, value] of Object.entries(key)) console.log(`  ${name}: ${value.lignes.length}`);
