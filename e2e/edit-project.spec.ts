/** Modifier le nom et le type de recherche d'un projet existant. */
import { expect, test } from "@playwright/test";

test("renommer un projet et changer son type de recherche", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/app/onboarding");
  await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\//, { timeout: 30_000 });

  await expect(page.getByText("Malnutrition infantile (6–59 mois)").first()).toBeVisible();
  await page.getByRole("button", { name: /^Modifier le projet / }).click();
  const dialog = page.getByRole("dialog", { name: "Modifier le projet" });
  await dialog.getByRole("textbox", { name: "Nom du projet" }).fill("Enquête ménages 2026");
  await dialog.getByRole("combobox", { name: "Type de recherche" }).selectOption("enquete");
  await expect(dialog.getByText(/Vos données, votre dictionnaire et les règles déjà en place ne changent pas/)).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Discipline" })).toHaveValue("Enquête de terrain");
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(dialog).toHaveCount(0);

  await expect(page.getByRole("heading", { level: 1, name: "Enquête ménages 2026" })).toBeVisible();
  await expect(page.getByText("Enquête ou questionnaire").first()).toBeVisible();

  // Le changement est tracé dans l'audit, et la liste des projets suit.
  await page.getByRole("navigation", { name: "Étapes du projet" }).getByRole("button", { name: "Audit trail", exact: true }).click();
  await expect(page.getByText("Projet renommé").first()).toBeVisible();
  await page.getByRole("link", { name: "Projets", exact: true }).click();
  await expect(page.getByText("Enquête ménages 2026").first()).toBeVisible();
});

test("menu latéral : chaque groupe d'étapes se replie et garde l'étape en cours", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/app/onboarding");
  await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\//, { timeout: 30_000 });
  const steps = page.getByRole("navigation", { name: "Étapes du projet" });

  // « Nettoyer » replié : ses étapes disparaissent.
  const clean = steps.getByRole("button", { name: "Nettoyer" });
  await expect(clean).toHaveAttribute("aria-expanded", "true");
  await clean.click();
  await expect(clean).toHaveAttribute("aria-expanded", "false");
  await expect(steps.getByRole("button", { name: "Moteur de règles", exact: true })).toHaveCount(0);

  // « Comprendre » replié : l'étape en cours (Exploration) reste visible.
  await steps.getByRole("button", { name: "Comprendre" }).click();
  await expect(steps.getByRole("button", { name: "Exploration (EDA)", exact: true })).toBeVisible();
  await expect(steps.getByRole("button", { name: "Dictionnaire", exact: true })).toHaveCount(0);

  // L'état est retenu après rechargement.
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Étapes du projet" }).getByRole("button", { name: "Nettoyer" })).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("navigation", { name: "Étapes du projet" }).getByRole("button", { name: "Nettoyer" }).click();
  await expect(page.getByRole("navigation", { name: "Étapes du projet" }).getByRole("button", { name: "Moteur de règles", exact: true })).toBeVisible();
});
