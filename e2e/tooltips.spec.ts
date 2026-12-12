/**
 * Bulles d'information : survoler un bouton d'action explique ce qu'il fait.
 */
import { expect, test } from "@playwright/test";

test("les boutons d'action affichent une bulle explicative au survol", async ({ page }) => {
  await page.goto("/app/onboarding");
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await expect(page).toHaveURL(/\/app\/projects\//, { timeout: 30_000 });

  const tooltip = page.getByRole("tooltip");

  // Onglet de l'atelier.
  await page.getByRole("button", { name: "Rédacteur", exact: true }).hover();
  await expect(tooltip).toHaveText(/Composer le rapport final/);
  await page.getByRole("button", { name: "Rédacteur", exact: true }).click();
  await expect(tooltip).toHaveCount(0);

  // Bouton d'export du rapport.
  const word = page.getByRole("button", { name: "Word", exact: true });
  await expect(word).toBeEnabled({ timeout: 30_000 });
  await word.hover();
  await expect(tooltip).toHaveText(/document Word \(\.docx\)/);
  await expect(tooltip).toBeInViewport();

  // La bulle disparaît quand la souris s'éloigne.
  await page.mouse.move(2, 2);
  await expect(tooltip).toHaveCount(0);

  // Au clavier aussi.
  await word.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(tooltip).toHaveText(/document Word/);
});
