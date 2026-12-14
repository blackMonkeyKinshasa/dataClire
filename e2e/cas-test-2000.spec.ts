/**
 * Cas d'exemple « 2000 enfants » (docs/GUIDE_CAS_TEST_2000.md) : le parcours du guide,
 * étape par étape, avec les chiffres que le guide annonce. Si ce test échoue, le guide
 * n'est plus exact : mettre les deux à jour ensemble.
 * Données synthétiques : public/samples/cas-test-2000 (scripts/generate-cas-test-2000.ts).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import Papa from "papaparse";

const DIR = path.join(process.cwd(), "public", "samples", "cas-test-2000");
const FORMULA_ARRONDI =
  'if(missing(pb_mm), NA, if(pb_mm - floor(pb_mm / 10) * 10 == 0 or pb_mm - floor(pb_mm / 10) * 10 == 5, "0 ou 5", "autre chiffre"))';

const tab = (page: Page, label: string) => page.getByRole("button", { name: label, exact: true });
const kpis = (page: Page) => page.getByRole("region", { name: "Indicateurs de qualité du jeu de données" });

async function download(page: Page, name: RegExp) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name }).click()]);
  const text = (await readFile((await file.path())!, "utf8")).replace(/^﻿/, "");
  return { name: file.suggestedFilename(), text, rows: Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true }).data };
}

test("cas d'exemple 2000 enfants : du fichier brut au rapport et à la base propre", async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  // Étape 1 — Importer le fichier brut.
  await page.goto("/app/onboarding");
  await page.locator("#name").fill("Cas test 2000");
  await page.locator("#research-type").selectOption("nutrition");
  await page.locator("#file").setInputFiles(path.join(DIR, "depistage_2000_brut.csv"));
  await expect(page.getByText("depistage_2000_brut.csv")).toBeVisible();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/, { timeout: 60_000 });
  await expect(tab(page, "Matrice (2000)")).toBeVisible({ timeout: 60_000 });
  await expect(kpis(page)).toContainText("1 933 / 2 000");
  await expect(kpis(page)).toContainText("126");

  // Étape 2 — Dictionnaire : codes 99 (âge) et 999 (PB) reconnus tout seuls.
  await tab(page, "Dictionnaire").click();
  const codebook = page.locator("table").first();
  await expect(codebook.locator("tr", { hasText: "age_mois" }).locator("input").last()).toHaveValue("99");
  await expect(codebook.locator("tr", { hasText: "pb_mm" }).locator("input").last()).toHaveValue("999");

  // Étape 3 — Fusionner zones_sante.csv par village.
  const card = page.getByTestId("merge-card");
  await card.getByLabel("Choisir la base à fusionner (CSV ou Excel)").setInputFiles(path.join(DIR, "zones_sante.csv"));
  await expect(card.locator("#merge-left-key")).toHaveValue("village");
  await expect(card.getByTestId("merge-preview")).toContainText("2 000 ligne(s) sur 2 000 retrouvée(s)");
  await card.getByRole("button", { name: "Fusionner", exact: true }).click();
  await expect(card.getByText("+4 colonne(s)")).toBeVisible();

  // Étape 4 — Importer corrections.csv (identifiants, poids en grammes, codes du sexe).
  await tab(page, "Moteur de règles").click();
  await page.getByLabel("Importer un CSV de corrections").setInputFiles(path.join(DIR, "corrections.csv"));
  await expect(page.getByText("21 correction(s) importée(s).")).toBeVisible();
  await expect(kpis(page)).toContainText("1 945 / 2 000");
  await expect(kpis(page)).toContainText("78");

  // Étape 5 — Refus de consentement : exclure la ligne.
  await page.getByLabel("Action de Conformité du consentement éclairé", { exact: true }).selectOption("drop");
  await expect(kpis(page)).toContainText("14 exclue(s) par les règles");

  // Étape 6 — Doublons sur child_id : garder une seule ligne.
  await page.getByRole("button", { name: "Créer une règle", exact: true }).click();
  await page.locator("#rule-name").fill("Doublon : même enfant saisi deux fois");
  await page.locator("#target").selectOption("child_id");
  await page.locator("#kind").selectOption("duplicate");
  await page.locator("#action").selectOption("dedupe");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(tab(page, "Matrice (1956)")).toBeVisible();
  await expect(kpis(page)).toContainText("44 exclue(s) par les règles");
  await expect(kpis(page)).toContainText("1 915 / 1 956");

  // Étape 7 — Formule : PB arrondi à 0 ou 5 ?
  await page.locator("#drv-name").fill("pb_arrondi");
  await page.locator("#drv-kind").selectOption("formula");
  await page.locator("#drv-formula").fill(FORMULA_ARRONDI);
  await expect(page.locator("#drv-formula-status")).toContainText("texte");
  await page.getByRole("button", { name: "Ajouter la variable" }).click();

  // Étape 8 — Exploration : l'enquêteur E07 arrondit tous ses PB.
  await tab(page, "Exploration (EDA)").click();
  await page.getByLabel("Variable en lignes").selectOption("enqueteur");
  await page.getByLabel("Variable en colonnes").selectOption("pb_arrondi");
  const e07 = page.locator("tr", { has: page.locator("td, th", { hasText: /^E07$/ }) });
  await expect(e07).toContainText("256");
  const e01 = page.locator("tr", { has: page.locator("td, th", { hasText: /^E01$/ }) });
  for (const value of ["44", "203", "8"]) await expect(e01).toContainText(value);

  // Étape 9 — Matrice : 41 lignes restent à vérifier.
  await page.getByRole("button", { name: "Matrice (1956)", exact: true }).click();
  await expect(page.getByText("41 ligne(s) à traiter sur 1 956.")).toBeVisible();

  // Étape 10 — Rapport : statut par zone de santé, export Word.
  await tab(page, "Rédacteur").click();
  await page.getByRole("button", { name: "Ajouter Tableau croisé" }).click();
  const rowSelects = page.getByLabel("Variable en ligne", { exact: true });
  const colSelects = page.getByLabel("Variable en colonne", { exact: true });
  await rowSelects.last().selectOption("statut_nutri");
  await colSelects.last().selectOption("zone_sante");
  const word = await download(page, /^Word$/);
  expect(word.name).toMatch(/\.docx$/);

  // Étape 11 — Base propre.
  await tab(page, "Export").click();
  const treated = await download(page, /CSV traité \(1956 lignes\)/);
  const compliant = await download(page, /CSV conforme \(1915 lignes\)/);
  const count = (rows: Array<Record<string, string>>, value: string) => rows.filter((row) => row.statut_nutri === value).length;
  expect([count(treated.rows, "MAS"), count(treated.rows, "MAM"), count(treated.rows, "Normal")]).toEqual([62, 232, 1662]);
  expect([count(compliant.rows, "MAS"), count(compliant.rows, "MAM"), count(compliant.rows, "Normal")]).toEqual([61, 226, 1628]);
  const byZone = (zone: string) =>
    ["MAS", "MAM", "Normal"].map((status) => treated.rows.filter((row) => row.zone_sante === zone && row.statut_nutri === status).length);
  expect(byZone("Kimpese")).toEqual([19, 73, 527]);
  expect(byZone("Luozi")).toEqual([16, 80, 575]);
  expect(byZone("Mbanza-Ngungu")).toEqual([27, 79, 560]);
  const share = (name: string, cut: number) => {
    const values = treated.rows.map((row) => row[name]).filter((value) => value !== "").map(Number);
    return Math.round((1000 * values.filter((value) => value < cut).length) / values.length) / 10;
  };
  expect([share("whz", -2), share("whz", -3), share("haz", -2), share("waz", -2)]).toEqual([7.4, 0.6, 23.8, 15.9]);
  const oedema = treated.rows.filter((row) => row.oedemes === "true");
  expect(oedema.length).toBe(22);
  expect(oedema.every((row) => row.statut_nutri === "MAS")).toBe(true);
  expect(treated.rows.filter((row) => row.age_mois === "").length).toBe(24);
  expect(treated.rows.some((row) => /^ENF-\d*O/.test(row.child_id))).toBe(false);
  expect(new Set(treated.rows.map((row) => row.sexe))).toEqual(new Set(["M", "F"]));
  expect(treated.rows.filter((row) => row.child_id === "").length).toBe(6);
  expect(compliant.rows.filter((row) => row.child_id === "").length).toBe(0);

  // Étape 12 — Script Stata : les doublons sans identifiant vide.
  await tab(page, "Traducteur code").click();
  await page.getByRole("button", { name: "stata", exact: true }).click();
  await expect(page.locator("pre").first()).toContainText("_n > 1 & !");

  expect(errors).toEqual([]);
});
