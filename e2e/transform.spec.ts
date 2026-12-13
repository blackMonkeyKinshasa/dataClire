/**
 * Transformer une colonne depuis l'application : des poids saisis en grammes
 * sont repérés et remis en kg d'un clic, sans CSV de corrections.
 */
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const CSV = ["id,age_mois,sexe,poids_kg,taille_cm", "1,24,F,11900,85", "2,30,M,12.4,90", "3,18,F,9800,78", "4,40,M,14.1,98", "5,12,F,8.2,72"].join("\n");

async function exportedWeights(page: Page) {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const button = page.getByRole("button", { name: /CSV traité \(\d+ lignes\)/ });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  const [header, ...lines] = (await readFile((await download.path())!, "utf8")).replace(/^﻿/, "").trim().split(/\r?\n/);
  const at = header.split(",").indexOf("poids_kg");
  return lines.map((line) => line.split(",")[at]);
}

test("transformer une colonne : grammes → kg d'un clic, scripts et annulation", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/app/onboarding");
  await page.locator("#name").fill("Unités");
  await page.locator("#file").setInputFiles({ name: "unites.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/, { timeout: 60_000 });
  await page.getByRole("button", { name: "Dictionnaire", exact: true }).click();

  const card = page.getByTestId("transform-card");
  await expect(card).toContainText("poids au-dessus de 100");
  // Aperçu du réglage manuel équivalent
  await card.locator("#transform-variable").selectOption("poids_kg");
  await card.getByRole("radio", { name: /Seulement les valeurs au-dessus de/ }).check();
  await card.getByLabel("Seuil").fill("100");
  await expect(card.getByRole("status")).toContainText("2 valeur(s) sur 5 seront changées");
  await expect(card.getByRole("status")).toContainText("11 900 → 11,9");

  await card.getByRole("button", { name: "Corriger (grammes → kg)" }).click();
  await expect(card.getByRole("button", { name: /^Annuler : poids_kg ÷ 1000 si la valeur est > 100/ })).toBeVisible();
  await expect(card).not.toContainText("Unités suspectes détectées");

  expect(await exportedWeights(page)).toEqual(["11.9", "12.4", "9.8", "14.1", "8.2"]);

  await page.getByRole("button", { name: "Traducteur code", exact: true }).click();
  await expect(page.locator("pre").first()).toContainText("poids_kg / 1000");

  // Annuler : les valeurs d'origine reviennent
  await page.getByRole("button", { name: "Dictionnaire", exact: true }).click();
  await card.getByRole("button", { name: /^Annuler : poids_kg ÷ 1000/ }).click();
  expect(await exportedWeights(page)).toEqual(["11900", "12.4", "9800", "14.1", "8.2"]);
});
