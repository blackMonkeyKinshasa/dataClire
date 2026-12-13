/**
 * Rédacteur : la barre d'onglets et les blocs restent visibles en bas d'un long
 * rapport, on ajoute un bloc sans remonter, et l'aperçu montre le rapport exporté.
 */
import { expect, test } from "@playwright/test";

test("rapport : onglets et blocs fixes, ajout depuis le bas, aperçu", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/app/onboarding");
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\//, { timeout: 30_000 });
  await page.getByRole("button", { name: "Rédacteur", exact: true }).click();

  // Le bloc « Rédacteur de rapport » est replié par défaut en une ligne : Aperçu + exports.
  const writer = page.getByTestId("report-writer-card");
  await expect(page.locator("#rep-title")).toHaveCount(0);
  expect((await writer.boundingBox())!.height).toBeLessThan(140);
  // Déplié pour régler le titre, puis replié : le choix est gardé.
  await writer.getByRole("button", { name: "Afficher", exact: true }).click();
  await expect(page.locator("#rep-title")).toBeVisible();
  await writer.getByRole("button", { name: "Replier", exact: true }).click();
  await expect(page.locator("#rep-title")).toHaveCount(0);

  // Bas de la page.
  const bottomAdd = page.locator("#report-preview").getByRole("button", { name: "Paragraphe" });
  await bottomAdd.scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 20000);
  await page.waitForTimeout(300);

  const tabs = page.getByRole("navigation", { name: "Onglets du projet" });
  await expect(tabs).toBeInViewport();
  const nav = (await tabs.boundingBox())!;
  expect(nav.y).toBeGreaterThanOrEqual(64);
  expect(nav.y).toBeLessThan(90);

  const palette = page.getByRole("heading", { name: "Blocs à glisser" });
  await expect(palette).toBeInViewport();
  // La palette passe sous la barre d'onglets, sans la chevaucher.
  expect((await palette.boundingBox())!.y).toBeGreaterThan(nav.y + nav.height);
  // Rédacteur fixé sous les onglets : Aperçu et exports sans remonter.
  await expect(writer.getByRole("button", { name: "Aperçu", exact: true })).toBeInViewport();
  await expect(writer.getByRole("button", { name: "Word", exact: true })).toBeInViewport();
  expect((await writer.boundingBox())!.y).toBeGreaterThan(nav.y + nav.height - 1);
  await page.screenshot({ path: "test-results/rapport-bas.png" });

  // Ajout depuis le bas : le bloc arrive à la fin, sans remonter.
  const before = await page.locator("#report-preview article").count();
  await bottomAdd.click();
  await expect(page.locator("#report-preview article")).toHaveCount(before + 1);

  // Aperçu : le rapport tel qu'il sera exporté.
  await page.getByRole("button", { name: "Aperçu", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Aperçu du rapport" });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  const frame = page.frameLocator('iframe[title="Aperçu du rapport"]');
  await expect(frame.locator("h1")).toBeVisible();
  await expect(frame.locator("table").first()).toBeVisible();
  // Graphiques dessinés (vectoriels) et aucune icône d'interface capturée en image.
  expect(await frame.locator('svg[role="img"]').count()).toBeGreaterThan(0);
  await expect(frame.locator("img")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Fermer" })).toBeInViewport();
  await page.screenshot({ path: "test-results/rapport-apercu.png" });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
