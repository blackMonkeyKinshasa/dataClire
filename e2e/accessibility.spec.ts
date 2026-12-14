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

test("fenêtres : <dialog> natif, focus sur l'action sûre, Échap, focus rendu au bouton", async ({ page }) => {
  await page.goto("/app/onboarding");
  await page.locator("#name").fill("Fenêtres");
  await page.locator("#file").setInputFiles({ name: "fenetres.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/, { timeout: 60_000 });
  await page.goto("/app");

  // Suppression : confirmation dans la fenêtre commune, « Annuler » reçoit le focus.
  const trash = page.getByRole("button", { name: "Supprimer Fenêtres" });
  await trash.click();
  const confirm = page.getByRole("alertdialog", { name: "Supprimer « Fenêtres » ?" });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole("button", { name: "Annuler" })).toBeFocused();
  expect(await confirm.evaluate((node) => node.tagName)).toBe("DIALOG");
  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await expect(trash).toBeFocused();

  // Formulaire : premier champ en focus ; Échap avec une modification demande confirmation.
  const edit = page.getByRole("button", { name: "Modifier le projet Fenêtres" });
  await edit.click();
  const dialog = page.getByRole("dialog", { name: "Modifier le projet" });
  await expect(dialog.getByRole("textbox", { name: "Nom du projet" })).toBeFocused();
  await dialog.getByRole("textbox", { name: "Nom du projet" }).fill("Fenêtres modifié");
  await page.keyboard.press("Escape");
  const discard = page.getByRole("alertdialog", { name: "Abandonner les modifications ?" });
  await expect(discard).toBeVisible();
  await discard.getByRole("button", { name: "Abandonner" }).click();
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();
  await expect(page.getByText("Fenêtres modifié")).toHaveCount(0);
});
