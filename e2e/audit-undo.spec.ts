/** Journal d'audit : cliquer une entrée montre ses modifications et permet de l'annuler. */
import { expect, test } from "@playwright/test";

test("audit : détail d'une entrée et annulation", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/app/onboarding");
  await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\//, { timeout: 30_000 });
  const original = (await page.getByRole("heading", { level: 1 }).innerText()).trim();

  await page.getByRole("button", { name: /^Modifier le projet / }).click();
  const dialog = page.getByRole("dialog", { name: "Modifier le projet" });
  await dialog.getByRole("textbox", { name: "Nom du projet" }).fill("Nom provisoire");
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Nom provisoire" })).toBeVisible();

  await page.getByRole("navigation", { name: "Étapes du projet" }).getByRole("button", { name: "Audit trail", exact: true }).click();
  const entry = page.getByRole("button", { name: /Projet renommé/ });
  await entry.click();
  await expect(entry).toHaveAttribute("aria-expanded", "true");
  const details = page.getByTestId("audit-details");
  await expect(details.getByText(`${original} → Nom provisoire`)).toBeVisible();

  await details.getByRole("button", { name: "Annuler cette modification" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Annuler la modification" }).click();

  await expect(page.getByRole("heading", { level: 1, name: original })).toBeVisible();
  await expect(page.getByRole("button", { name: /Modification annulée/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Projet renommé/ }).getByText("annulée", { exact: true })).toBeVisible();
});
