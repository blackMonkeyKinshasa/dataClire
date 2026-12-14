/**
 * Accessibilité : chaque champ du dictionnaire a un nom (colonne + variable), lu par
 * les lecteurs d'écran et utilisable par la commande vocale.
 */
import { expect, test } from "@playwright/test";

const CSV = ["id,sexe,poids_kg", "1,F,7.2", "2,M,8.1", "3,F,9"].join("\n");

test("dictionnaire : chaque champ est nommé par sa colonne et sa variable", async ({ page }) => {
  await page.goto("/app/onboarding");
  await page.locator("#name").fill("Accessibilité");
  await page.locator("#file").setInputFiles({ name: "acces.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/, { timeout: 60_000 });
  await page.getByRole("button", { name: "Dictionnaire", exact: true }).click();

  const table = page.getByRole("table", { name: "Dictionnaire des variables" });
  await expect(table.getByRole("rowheader", { name: "poids_kg" })).toBeVisible();
  await expect(table.getByRole("textbox", { name: /^Libellé\s+poids_kg$/ })).toBeVisible();
  await expect(table.getByRole("combobox", { name: /^Type\s+poids_kg$/ })).toBeVisible();
  await expect(table.getByRole("combobox", { name: /^Rôle\s+poids_kg$/ })).toBeVisible();
  await expect(table.getByRole("spinbutton", { name: "Minimum de poids_kg" })).toBeVisible();
  await expect(table.getByRole("spinbutton", { name: "Maximum de poids_kg" })).toBeVisible();
  await expect(table.getByRole("textbox", { name: /^Sentinelles\s+sexe$/ })).toBeVisible();

  // Un nom unique par ligne : la commande vocale « Libellé sexe » vise le bon champ.
  await table.getByRole("textbox", { name: /^Libellé\s+sexe$/ }).fill("Sexe de l'enfant");
  await expect(table.getByRole("textbox", { name: /^Libellé\s+sexe$/ })).toHaveValue("Sexe de l'enfant");
});
