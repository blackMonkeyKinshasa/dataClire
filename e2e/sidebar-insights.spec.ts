/**
 * Menu latéral (étapes du projet en section déroulante, langue et thème en bas)
 * et lecture automatique des graphiques du rapport.
 */
import { expect, test } from "@playwright/test";

test("menu latéral : étapes déroulantes, langue et thème ; lecture des graphiques", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/app/onboarding");
  await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\//, { timeout: 30_000 });

  const steps = page.getByRole("navigation", { name: "Étapes du projet" });
  await expect(steps.getByRole("button", { name: "Exploration (EDA)", exact: true })).toHaveAttribute("aria-current", "page");
  await steps.getByRole("button", { name: "Rédacteur", exact: true }).click();
  await expect(page.getByTestId("report-writer-card")).toBeVisible();

  // Lecture des données sous les graphiques, adaptée à la malnutrition infantile.
  const insights = page.getByTestId("report-insights");
  await expect(insights.first()).toBeVisible();
  await expect(page.getByText(/% sont de sexe féminin|malnutrition aiguë sévère|des enfants/).first()).toBeVisible();

  // « Modifier le texte » : paragraphe modifiable, la lecture auto du bloc s'éteint.
  const before = await insights.count();
  const firstText = (await insights.first().locator("li").first().innerText()).trim();
  await insights.first().getByRole("button", { name: "Modifier le texte" }).click();
  await expect(insights).toHaveCount(before - 1);
  await expect(page.getByRole("textbox", { name: "Corps du paragraphe" }).filter({ hasText: firstText.slice(0, 20) })).toHaveCount(1);

  // Section déroulante : repliée puis rouverte.
  const projectToggle = page.locator("[aria-controls=sidebar-project-steps]");
  await projectToggle.click();
  await expect(steps).toHaveCount(0);
  await projectToggle.click();
  await expect(page.getByRole("navigation", { name: "Étapes du projet" })).toBeVisible();

  // Menu principal replié en une rangée d'icônes : plus de place pour les étapes, liens toujours là.
  const mainToggle = page.locator("[aria-controls=sidebar-main-menu]");
  const mainMenu = page.getByRole("navigation", { name: "Menu principal" });
  const heightOpen = (await mainMenu.boundingBox())!.height;
  await mainToggle.click();
  await expect(mainToggle).toHaveAttribute("aria-expanded", "false");
  expect((await mainMenu.boundingBox())!.height).toBeLessThan(heightOpen / 2);
  await expect(mainMenu.getByRole("link", { name: "Collecte terrain" })).toBeVisible();
  // Retenu au rechargement.
  await page.reload();
  await expect(page.locator("[aria-controls=sidebar-main-menu]")).toHaveAttribute("aria-expanded", "false");
  await page.locator("[aria-controls=sidebar-main-menu]").click();
  await expect(mainMenu.getByText("Collecte terrain")).toBeVisible();

  // Langue et thème dans le menu.
  const aside = page.locator("aside");
  await aside.getByRole("group", { name: "Langue" }).getByRole("button", { name: "en", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Project steps" }).getByRole("button", { name: "Report writer", exact: true })).toBeVisible();
  await aside.getByRole("group", { name: "Language" }).getByRole("button", { name: "fr", exact: true }).click();
  await expect(aside.getByRole("button", { name: /Activer le mode (sombre|clair)/ })).toBeVisible();
});

test("téléphone : menu en tiroir et étapes en liste déroulante", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/onboarding");
  await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\//, { timeout: 30_000 });
  await page.getByLabel("Étape du projet").selectOption("export");
  await expect(page.getByText("Données à vérifier sur le terrain")).toBeVisible();
  await page.getByRole("button", { name: "Ouvrir le menu" }).click();
  const drawer = page.getByRole("dialog", { name: "Menu" });
  await drawer.getByRole("button", { name: "Sources", exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Sources du projet" })).toBeVisible();
});
