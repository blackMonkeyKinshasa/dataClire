/**
 * Outils du dictionnaire et du rapport, de bout en bout :
 * regrouper des réponses, réunir deux colonnes (avec suppression approuvée),
 * supprimer une variable, décocher une colonne de l'export, choisir les
 * indicateurs du rapport, puis retrouver tout cela dans la FAQ.
 */
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const CSV = [
  "id,sexe,poids_kg,poids_2,taille_cm,note",
  "1,F,7.2,,70,a",
  "2,Feminin,,8.1,72,b",
  "3,femme,9,9.4,75,c",
  "4,M,6.5,6.5,68,d",
  "5,M,8,,71,e",
  "6,F,7,,69,f",
].join("\n");

test("dictionnaire : regrouper, réunir, supprimer, exporter ; indicateurs au choix ; FAQ", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/app/onboarding");
  await page.locator("#name").fill("Outils dictionnaire");
  await page.locator("#file").setInputFiles({ name: "outils.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/, { timeout: 60_000 });
  await page.getByRole("button", { name: "Dictionnaire", exact: true }).click();

  // --- Regrouper « F », « Feminin », « femme » en « Féminin »
  const regroup = page.getByTestId("regroup-card");
  await regroup.locator("#regroup-variable").selectOption("sexe");
  for (const value of ["F", "Feminin", "femme"]) await regroup.locator(`[id="regroup-${value}"]`).check();
  await regroup.locator("#regroup-target").fill("Féminin");
  await regroup.getByRole("button", { name: "Regrouper 3 réponse(s) en « Féminin »" }).click();
  await expect(regroup.getByRole("button", { name: "Annuler le regroupement de « femme »" })).toBeVisible();

  // --- Réunir poids_kg + poids_2 en « poids », puis supprimer les originaux après accord
  const combine = page.getByTestId("combine-card");
  await combine.getByRole("checkbox", { name: "poids_kg" }).check();
  await combine.getByRole("checkbox", { name: "poids_2" }).check();
  await combine.locator("#combine-name").fill("poids");
  await combine.getByRole("checkbox", { name: "Supprimer ensuite les colonnes d'origine" }).check();
  await combine.getByRole("button", { name: "Réunir 2 colonnes en « poids »" }).click();
  const confirmCombine = page.getByRole("alertdialog");
  await expect(confirmCombine).toContainText("poids_kg");
  await confirmCombine.getByRole("button", { name: "Réunir et supprimer 2 colonnes" }).click();
  await expect(page.getByRole("checkbox", { name: "Garder poids dans l'export et le rapport" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Garder poids_kg dans l'export et le rapport" })).toHaveCount(0);

  // --- Supprimer « note » : Annuler ne touche à rien ; Supprimer la retire
  await page.getByRole("button", { name: "Supprimer la variable note" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Annuler" }).click();
  await expect(page.getByRole("checkbox", { name: "Garder note dans l'export et le rapport" })).toBeVisible();
  await page.getByRole("button", { name: "Supprimer la variable note" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Supprimer la variable", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Garder note dans l'export et le rapport" })).toHaveCount(0);

  // --- Décocher taille_cm : absente du CSV et du rapport
  await page.getByRole("checkbox", { name: "Garder taille_cm dans l'export et le rapport" }).uncheck();

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const button = page.getByRole("button", { name: /CSV traité \(\d+ lignes\)/ });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  const text = (await readFile((await download.path())!, "utf8")).replace(/^﻿/, "").trim();
  const [header, ...lines] = text.split(/\r?\n/);
  const names = header.split(",");
  expect(names).toEqual(expect.arrayContaining(["id", "sexe", "poids"]));
  expect(names).not.toContain("note");
  expect(names.some((name) => ["note", "poids_kg", "poids_2", "taille_cm"].includes(name))).toBe(false);
  const at = (line: string, name: string) => line.split(",")[names.indexOf(name)];
  expect(lines.map((line) => at(line, "sexe")).sort()).toEqual(["Féminin", "Féminin", "Féminin", "Féminin", "M", "M"]);
  expect(lines.map((line) => at(line, "poids"))).toEqual(["7.2", "8.1", "9", "6.5", "8", "7"]);

  // --- Rapport : choisir les indicateurs
  await page.getByRole("button", { name: "Rédacteur", exact: true }).click();
  const kpiBlock = page.locator("#report-preview article").filter({ has: page.getByTestId("kpi-grid") }).first();
  await kpiBlock.getByRole("button", { name: "Choisir les indicateurs" }).click();
  const picker = page.getByTestId("kpi-picker");
  await expect(picker.getByRole("option", { name: "taille_cm" })).toHaveCount(0);
  await picker.getByRole("checkbox", { name: "Règles actives" }).uncheck();
  await picker.getByRole("checkbox", { name: "Corrections manuelles" }).check();
  await picker.getByLabel("Variable de l'indicateur").selectOption("sexe");
  await picker.getByLabel("Calcul", { exact: true }).selectOption("share");
  await picker.getByLabel("Réponse comptée").selectOption("Féminin");
  await picker.getByRole("button", { name: "Ajouter l'indicateur" }).click();
  await picker.getByLabel("Libellé de l'indicateur 5").fill("Filles (%)");
  await picker.getByRole("button", { name: "Monter" }).nth(4).click();

  const grid = kpiBlock.getByTestId("kpi-grid");
  await expect(grid).toContainText("Filles (%)");
  await expect(grid).toContainText("66,7 %");
  await expect(grid).toContainText("Corrections manuelles");
  await expect(grid).not.toContainText("Règles actives");
  const order = await grid.locator("p[data-kpi-label]").allTextContents();
  expect(order.indexOf("Filles (%)")).toBe(3);

  await page.getByRole("button", { name: "Aperçu", exact: true }).click();
  const frame = page.frameLocator('iframe[title="Aperçu du rapport"]');
  await expect(frame.locator("body")).toContainText("Filles (%)");
  await expect(frame.locator("body")).toContainText("66,7 %");
  await page.keyboard.press("Escape");

  // --- FAQ : depuis le menu latéral
  await page.getByRole("link", { name: "FAQ · Comment faire", exact: true }).click();
  await page.waitForURL(/\/app\/faq$/);
  const search = page.getByRole("searchbox", { name: "Chercher dans la FAQ" });
  await search.fill("reunir colonnes");
  await expect(page.getByText("Réunir deux colonnes en une (ex. poids et poids_2)")).toBeVisible();
  await expect(page.getByText("Cochez les colonnes dans l'ordre de priorité", { exact: false })).toBeVisible();
  await search.fill("zscore06");
  await expect(page.getByRole("status")).toHaveText("1 réponse(s)");
  await search.fill("");
  await page.getByRole("button", { name: "Rapport", exact: true }).click();
  await expect(page.getByText("Choisir les chiffres du bloc « Indicateurs »")).toBeVisible();
  await expect(page.getByText("Télécharger la base nettoyée (CSV ou Excel)")).toHaveCount(0);
});
