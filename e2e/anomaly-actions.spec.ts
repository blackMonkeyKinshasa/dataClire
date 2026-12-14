/**
 * Matrice : traiter un type d'anomalie d'un clic — exclure un critère d'exclusion
 * (âge hors 6–59 mois), annuler, mettre une taille implausible en manquant.
 */
import { expect, test } from "@playwright/test";

const CSV = [
  "child_id,age_mois,sexe,poids_kg,taille_cm,pb_mm",
  "E1,24,F,11.2,84,140",
  "E2,4,M,6.1,62,125",
  "E3,70,F,17.5,108,150",
  "E4,30,M,12.4,778,138",
  "E5,36,F,13.1,92,142",
  "E6,18,M,9.8,76,131",
].join("\n");

test("types d'anomalies : exclure, annuler, mettre en manquant", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/app/onboarding");
  await page.locator("#name").fill("Anomalies");
  await page.locator("#research-type").selectOption("nutrition");
  await page.locator("#file").setInputFiles({ name: "anomalies.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/, { timeout: 60_000 });
  await page.getByRole("button", { name: /^Matrice/ }).click();

  const chip = (text: RegExp) => page.getByRole("button", { name: text }).first();
  await chip(/Âge hors population cible.*age_mois=4/).click();
  const bar = page.getByTestId("anomaly-actions");
  await expect(bar).toContainText("Vient de la règle");
  await expect(bar).toContainText("2 signalement(s) au total, sur 2 types");
  // Âge hors cible : critère d'exclusion, pas de « Mettre en manquant »
  await expect(bar.getByRole("button", { name: /^Mettre en manquant/ })).toHaveCount(0);
  await bar.getByRole("button", { name: "Exclure ces lignes (2)" }).click();

  await expect(chip(/age_mois=4/)).toHaveCount(0, { timeout: 30_000 });
  await expect(chip(/age_mois=70/)).toHaveCount(0);
  const kpis = page.getByRole("region", { name: "Indicateurs de qualité du jeu de données" });
  await expect(kpis).toContainText("2 exclue(s) par les règles");

  // Annuler depuis le message de confirmation
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(chip(/age_mois=4/)).toBeVisible({ timeout: 30_000 });

  // Taille implausible : valeur vidée, l'enfant reste
  await chip(/Taille.*taille_cm=778/).click();
  await page.getByTestId("anomaly-actions").getByRole("button", { name: /^Mettre en manquant/ }).click();
  await expect(chip(/taille_cm=778/)).toHaveCount(0, { timeout: 30_000 });
  await expect(kpis).not.toContainText("exclue(s) par les règles");

  // La règle porte la nouvelle action dans le Moteur de règles
  await page.getByRole("button", { name: "Moteur de règles", exact: true }).click();
  const actions = page.getByRole("combobox", { name: /^Action de Taille/ });
  await expect(actions.first()).toHaveValue("recode_missing");
});
