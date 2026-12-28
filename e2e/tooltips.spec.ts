/**
 * Bulles d'information : survoler un bouton d'action explique ce qu'il fait.
 */
import { expect, test } from "@playwright/test";

test("les boutons d'action affichent une bulle explicative au survol", async ({ page }) => {
  await page.goto("/app/onboarding");
  await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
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

  // WCAG 1.4.13 : la souris peut se poser sur la bulle pour la lire ; Échap la ferme.
  const box = await tooltip.boundingBox();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2, { steps: 4 });
  await expect(tooltip).toHaveText(/document Word/);
  await page.keyboard.press("Escape");
  await expect(tooltip).toHaveCount(0);
  await word.hover();
  await expect(tooltip).toHaveText(/document Word/);

  // La bulle disparaît quand la souris s'éloigne.
  await page.mouse.move(2, 2);
  await expect(tooltip).toHaveCount(0);

  // Au clavier aussi.
  await word.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(tooltip).toHaveText(/document Word/);
});

test("aides (?) : chiffres clés, moteurs, règles et méthode zscore06", async ({ page }) => {
  await page.goto("/app/onboarding");
  await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await expect(page).toHaveURL(/\/app\/projects\//, { timeout: 30_000 });
  const tooltip = page.getByRole("tooltip");

  await page.getByRole("button", { name: "Aide : Complétude moyenne" }).hover();
  await expect(tooltip).toContainText("la part des cases remplies");

  await page.getByRole("button", { name: "Moteur de règles", exact: true }).click();
  await page.getByRole("button", { name: "Aide : moteur Rations ATPE / RUTF" }).click();
  await expect(tooltip).toContainText("sachets consommés jamais supérieurs");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /^Aide : action de Flag OMS WHZ/ }).hover();
  await expect(tooltip).toContainText("Signaler seulement");
  await page.mouse.move(2, 2);

  // Les z-scores du projet démo passent en méthode zscore06 depuis la liste.
  const method = page.getByLabel("Méthode de calcul de who_zscore");
  await expect(method).toHaveValue("who");
  await method.selectOption("zscore06");
  await expect(page.getByText("Z-scores recalculés comme zscore06 (Stata).")).toBeVisible();
  await page.getByRole("button", { name: "Traducteur code", exact: true }).click();
  await page.getByRole("button", { name: "stata", exact: true }).click();
  await expect(page.locator("pre").first()).toContainText("zscore06, a(age_mois) s(sexe)");
});
