/**
 * Bascule FR / EN : le choix est appliqué partout et gardé d'une page à l'autre.
 */
import { expect, test } from "@playwright/test";

test("le site et l'application passent en anglais et y restent", async ({ page }) => {
  await page.goto("/");
  const switcher = page.getByRole("group", { name: "Langue" }).first();
  await expect(switcher).toBeVisible();
  await switcher.getByRole("button", { name: "en", exact: true }).click();

  await expect(page.getByRole("group", { name: "Language" }).first()).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  // Choix mémorisé : l'application s'ouvre directement en anglais.
  await page.goto("/app/onboarding");
  await expect(page.getByRole("heading", { name: "Import a dataset" })).toBeVisible();
  await expect(page.getByText("Type of research", { exact: true })).toBeVisible();
  await page.getByRole("radio", { name: "Sample data" }).check();
  await page.getByRole("button", { name: "Create and open the workbench" }).click();

  await expect(page).toHaveURL(/\/app\/projects\//, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Where to start?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Rules engine", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Rules engine", exact: true }).click();
  await expect(page.getByText("Engine catalogue", { exact: true })).toBeVisible();

  // Retour au français : les mêmes écrans se relisent sans recharger.
  await page.getByRole("group", { name: "Language" }).first().getByRole("button", { name: "fr", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Par où commencer ?" })).toBeVisible();
});
