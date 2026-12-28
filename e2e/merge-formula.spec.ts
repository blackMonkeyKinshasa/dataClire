/**
 * Fusion d'une autre base (merge m:1) et formule libre, dans le vrai navigateur.
 */
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const ADMISSION_CSV = [
  "child_id,zone_sante,poids_kg",
  ...Array.from({ length: 14 }, (_, index) => `ENF-${String(index + 1).padStart(3, "0")},${index % 2 ? "Kenge" : "Popokabaka"},${(6 + index / 10).toFixed(1)}`),
].join("\n");

test("fusionner une base par clé puis créer une formule libre", async ({ page }) => {
  await page.goto("/app/onboarding");
  await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await expect(page).toHaveURL(/\/app\/projects\//, { timeout: 30_000 });

  // --- Fusion (onglet Dictionnaire)
  await page.getByRole("button", { name: "Dictionnaire", exact: true }).click();
  const card = page.getByTestId("merge-card");
  await card.getByLabel("Choisir la base à fusionner (CSV ou Excel)").setInputFiles({
    name: "admission.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(ADMISSION_CSV),
  });
  await expect(card.getByText("admission.csv")).toBeVisible();
  // Clé devinée : même nom des deux côtés.
  await expect(card.locator("#merge-left-key")).toHaveValue("child_id");
  await expect(card.locator("#merge-right-key")).toHaveValue("child_id");
  const preview = card.getByTestId("merge-preview");
  await expect(preview).toContainText("14 ligne(s) sur 16 retrouvée(s)");
  await expect(preview).toContainText("zone_sante");
  await expect(preview).toContainText("complétées : poids_kg");
  await card.getByRole("button", { name: "Fusionner", exact: true }).click();
  await expect(card.getByText("+2 colonne(s)")).toBeVisible();
  await expect(page.locator("table").getByText("zone_sante", { exact: true })).toBeVisible();

  // --- Formule libre (onglet Moteur de règles)
  await page.getByRole("button", { name: "Moteur de règles", exact: true }).click();
  await page.locator("#drv-name").fill("statut_simple");
  await page.locator("#drv-kind").selectOption("formula");
  const formula = page.locator("#drv-formula");
  await formula.fill("pb_mm * ");
  await expect(page.locator("#drv-formula-status")).toContainText("incomplète");
  await formula.fill('if(pb_mm < 115 or oedemes == "oui", "MAS " + zone_sante, "autre")');
  await expect(page.locator("#drv-formula-status")).toContainText("Aperçu");
  await expect(page.locator("#drv-formula-status")).toContainText("texte");
  await page.getByRole("button", { name: "Ajouter la variable" }).click();
  await expect(page.getByText('= if(pb_mm < 115 or oedemes == "oui", "MAS " + zone_sante, "autre")')).toBeVisible();

  // --- Scripts : la fusion est rappelée, la formule traduite
  await page.getByRole("button", { name: "Traducteur code", exact: true }).click();
  const code = page.locator("pre").first();
  await expect(code).toContainText("contient déjà la fusion avec admission.csv");
  await expect(code).toContainText("statut_simple");
  await expect(code).toContainText("ifelse(");

  // --- Export : les colonnes fusionnées et la formule sont dans le fichier traité
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const button = page.getByRole("button", { name: /CSV traité \(\d+ lignes\)/ });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  const text = await readFile((await download.path())!, "utf8");
  const [header, ...lines] = text.replace(/^\ufeff/, "").trim().split(/\r?\n/);
  const names = header.split(",");
  const at = (line: string, name: string) => line.split(",")[names.indexOf(name)];
  expect(names).toEqual(expect.arrayContaining(["zone_sante", "statut_simple", "_merge"]));
  const statuses = lines.map((line) => at(line, "statut_simple"));
  expect(statuses).toContain("autre");
  expect(statuses.some((value) => /^MAS (Kenge|Popokabaka)$/.test(value))).toBe(true);
  // ENF-015 (2 lignes) n'est pas dans la base d'admission : _merge = 1, zone vide.
  const unmatched = lines.filter((line) => at(line, "child_id") === "ENF-015");
  expect(unmatched.map((line) => at(line, "_merge"))).toEqual(["1", "1"]);
  expect(unmatched.map((line) => at(line, "zone_sante"))).toEqual(["", ""]);
});
