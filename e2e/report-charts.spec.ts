/**
 * Rapport : menu « Graphiques » repliable, choix des variables de chaque graphique,
 * garde-fous visibles, mode d'emploi, et export (aperçu) des nouveaux graphiques.
 */
import { expect, test, type Page } from "@playwright/test";

/** 240 fiches : dates, villages, sexe, âge, poids, GPS, suivi et événement, z-score. */
function studyCsv() {
  const villages = ["Kimpese", "Mbanza", "Luozi"];
  const lines = ["id,date_visite,village,sexe,age_mois,poids_kg,latitude,longitude,suivi_jours,deces,whz"];
  for (let i = 0; i < 240; i += 1) {
    const day = String(1 + (i % 28)).padStart(2, "0");
    const month = String(1 + Math.floor(i / 80)).padStart(2, "0");
    const age = 6 + ((i * 7) % 54);
    const weight = (6 + age * 0.12 + ((i * 13) % 10) / 10).toFixed(1);
    const lat = (-5.1 + ((i * 37) % 100) / 400).toFixed(5);
    const lon = (14.2 + ((i * 53) % 100) / 300).toFixed(5);
    const follow = 5 + ((i * 11) % 90);
    const death = i % 7 === 0 ? 1 : 0;
    const whz = (((i * 29) % 61) / 15 - 2.2).toFixed(2);
    lines.push(`E${i + 1},2026-${month}-${day},${villages[i % 3]},${i % 2 ? "M" : "F"},${age},${weight},${lat},${lon},${follow},${death},${whz}`);
  }
  return lines.join("\n");
}

async function openWriter(page: Page, csv?: string) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto("/app/onboarding");
  if (csv) {
    await page.locator("#name").fill("Étude graphiques");
    await page.locator("#file").setInputFiles({ name: "etude.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  } else {
    await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
  }
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\//, { timeout: 60_000 });
  await page.getByRole("button", { name: "Rédacteur", exact: true }).click();
  await expect(page.getByTestId("report-charts-menu")).toBeVisible();
}

const lastBlock = (page: Page) => page.locator("#report-preview article").last();

test("menu Graphiques : repliable, mode d'emploi, variables au choix et garde-fous", async ({ page }) => {
  await openWriter(page);
  const menu = page.getByTestId("report-charts-menu");
  await expect(menu.getByRole("button", { name: /^Ajouter / })).toHaveCount(14);
  // Repliable, et le choix est gardé.
  await menu.getByRole("button", { name: /Replier/ }).click();
  await expect(menu.getByRole("button", { name: /^Ajouter / })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Rédacteur", exact: true }).click();
  await expect(page.getByTestId("report-charts-menu")).toBeVisible();
  await expect(page.getByTestId("report-charts-menu").getByRole("button", { name: /^Ajouter / })).toHaveCount(0);
  await page.getByTestId("report-charts-menu").getByRole("button", { name: /Afficher/ }).click();

  // Boîte à moustaches : on choisit la mesure et les groupes ; identifiants jamais proposés.
  await page.getByRole("button", { name: "Ajouter Boîte à moustaches" }).click();
  const box = lastBlock(page);
  const measure = box.getByLabel("Mesure");
  await expect(measure.locator("option", { hasText: "child_id" })).toHaveCount(0);
  await expect(measure.locator("option", { hasText: "village" })).toHaveCount(0);
  await measure.selectOption("whz");
  await box.getByLabel(/Groupes/).selectOption("sexe");
  await expect(box.locator("svg[data-report-chart]")).toBeVisible();
  await expect(box.getByTestId("chart-summary")).toContainText("médiane");
  // Mode d'emploi : utilisation et limites.
  await box.getByText("Utilisation et limites").click();
  await expect(box.getByTestId("chart-guide")).toContainText("Limites");

  // Nuage de points : la même variable deux fois est refusée, clairement.
  await page.getByRole("button", { name: "Ajouter Nuage de points" }).click();
  const scatter = lastBlock(page);
  await scatter.getByLabel("Axe horizontal (X)").selectOption("poids_kg");
  await scatter.getByLabel("Axe vertical (Y)").selectOption("poids_kg");
  await expect(scatter.getByTestId("chart-issues").locator('[data-level="error"]')).toContainText("même variable");
  await expect(scatter.locator(".recharts-surface")).toHaveCount(0);
  await scatter.getByLabel("Axe vertical (Y)").selectOption("taille_cm");
  await expect(scatter.getByTestId("chart-issues").locator('[data-level="error"]')).toHaveCount(0);
  await expect(scatter.getByTestId("chart-summary")).toContainText("Pearson");

  // Pyramide : le statut nutritionnel (3 modalités) est refusé à la place du sexe.
  await page.getByRole("button", { name: "Ajouter Pyramide des âges" }).click();
  const pyramid = lastBlock(page);
  await pyramid.getByLabel(/Sexe/).selectOption("statut_nutri");
  await expect(pyramid.getByTestId("chart-issues")).toContainText("exactement 2");

  // Les graphiques existants aussi : complétude sur les variables choisies.
  await page.getByRole("button", { name: "Ajouter Complétude" }).click();
  const completeness = lastBlock(page);
  await completeness.getByText("Variables du graphique").click();
  await completeness.getByRole("checkbox", { name: "whz" }).check();
  await completeness.getByRole("checkbox", { name: "pb_mm" }).check();
  await expect(completeness.getByText("2 variable(s) cochée(s)")).toBeVisible();
  await expect(completeness.locator(".rounded-full.bg-muted")).toHaveCount(2);
});

test("les dix nouveaux graphiques se dessinent et partent dans l'aperçu", async ({ page }) => {
  test.setTimeout(120_000);
  await openWriter(page, studyCsv());
  const kinds: Array<[string, Record<string, string>]> = [
    ["Barres empilées à 100 %", { "Une barre par": "village", "Parts de": "sexe" }],
    ["Boîte à moustaches", { Mesure: "poids_kg", Groupes: "village" }],
    ["Moyennes et IC à 95 %", { Mesure: "poids_kg", Groupes: "village" }],
    ["Nuage de points", { "Axe horizontal (X)": "age_mois", "Axe vertical (Y)": "poids_kg", Couleur: "village" }],
    ["Courbe dans le temps", { Date: "date_visite", "Moyenne de": "poids_kg" }],
    ["Pyramide des âges", { Âge: "age_mois", "Sexe (2 modalités)": "sexe" }],
    ["Carte des fiches", { Latitude: "latitude", Longitude: "longitude", Couleur: "village" }],
    ["Z-scores vs référence OMS", { "Z-score": "whz" }],
    ["Courbe de survie (Kaplan-Meier)", { "Durée de suivi": "suivi_jours", "Événement (1 = survenu, 0 = censuré)": "deces", Groupes: "sexe" }],
  ];
  for (const [label, slots] of kinds) {
    await page.getByRole("button", { name: `Ajouter ${label}` }).click();
    const block = lastBlock(page);
    for (const [slot, value] of Object.entries(slots)) {
      await block.getByLabel(new RegExp(`^${slot.replace(/[()]/g, "\\$&")}`)).selectOption(value);
    }
    await expect(block.getByTestId("chart-issues").locator('[data-level="error"]'), label).toHaveCount(0);
    await expect(block.locator("svg[data-report-chart], .recharts-surface").first(), label).toBeVisible();
  }
  await page.getByRole("button", { name: "Ajouter Matrice de corrélations" }).click();
  const matrix = lastBlock(page);
  await expect(matrix.locator("svg[data-report-chart]")).toBeVisible();
  await expect(matrix.getByTestId("chart-issues").locator('[data-level="error"]')).toHaveCount(0);

  // Carte : précision protectrice par défaut, alerte si on l'augmente.
  const map = page.locator('[data-kind="map"]');
  await expect(map).toContainText("arrondies à 2 décimale(s)");
  await page.locator("#report-preview article").filter({ has: map }).getByLabel("Précision des points").selectOption("4");
  await expect(map.getByTestId("chart-issues")).toContainText("ménage");
  await page.screenshot({ path: "test-results/rapport-graphiques.png", fullPage: true });

  // Aperçu (comme Word / PDF) : images des graphiques et leurs tableaux.
  await page.getByRole("button", { name: "Aperçu", exact: true }).click();
  const frame = page.frameLocator('iframe[title="Aperçu du rapport"]');
  await expect(frame.locator("h1")).toBeVisible({ timeout: 30_000 });
  expect(await frame.locator("img").count()).toBeGreaterThanOrEqual(10);
  await expect(frame.getByText("Kaplan-Meier").first()).toBeVisible();
  await expect(frame.getByText(/IC 95 %/).first()).toBeVisible();
});
