/** Projet créé sans fichier : vraiment vide, puis données importées depuis le projet. */
import { expect, test } from "@playwright/test";

const CSV = ["id,poids", "A1,10", "A2,11", "A3,12"].join("\n");

test("sans fichier : aucun jeu d'exemple, import plus tard dans le même projet", async ({ page }) => {
  await page.goto("/app/onboarding");
  await page.getByRole("textbox", { name: "Nom du projet" }).fill("Étude vide");
  await page.getByRole("button", { name: "Créer un projet vide" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/);
  const url = page.url();
  await expect(page.getByRole("heading", { name: "Étude vide" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ce projet n'a pas encore de données" })).toBeVisible();
  await expect(page.getByText("depistage_nutrition.csv")).toHaveCount(0);

  // Toujours vide après rechargement, et signalé comme tel dans la liste.
  await page.waitForTimeout(1_000);
  await page.goto("/app");
  const card = page.getByRole("listitem").filter({ hasText: "Étude vide" });
  await expect(card.getByText("Aucune donnée importée")).toBeVisible();
  await card.getByRole("link", { name: "Importer des données" }).click();
  await page.waitForURL(url);

  const importButton = page.getByRole("button", { name: "Importer les données" });
  await expect(importButton).toBeDisabled();
  await page.locator("#file").setInputFiles({ name: "mesures.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await importButton.click();
  await expect(page.getByText("mesures.csv").first()).toBeVisible();
  await expect(page.getByText("3 lignes brutes").first()).toBeVisible();
  expect(page.url()).toBe(url);

  await page.waitForTimeout(1_000);
  await page.reload();
  await expect(page.getByText("3 lignes brutes").first()).toBeVisible();
});
