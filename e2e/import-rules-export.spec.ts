/**
 * Parcours complet dans le navigateur : import d'un dépistage nutritionnel → règles → export.
 *
 * Jeu : `public/samples/depistage_nutrition.csv` (16 enfants de 6 à 59 mois) : âge codé 99,
 * PB codé 999, poids saisi en grammes, taille aberrante, œdèmes, refus de consentement, doublon.
 * Les moteurs nutrition (z-scores OMS, statut MAS / MAM) doivent s'appliquer tout seuls.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import Papa from "papaparse";

const SAMPLE = path.join(__dirname, "..", "public", "samples", "depistage_nutrition.csv");

async function readDownload(page: Page, trigger: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), trigger()]);
  const file = await download.path();
  const text = (await readFile(file, "utf8")).replace(/^﻿/, "");
  return { name: download.suggestedFilename(), text };
}

function parseCsv(text: string) {
  return Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true }).data;
}

/** Étape du projet dans le menu latéral (nom exact). */
function tab(page: Page, label: string) {
  return page.getByRole("button", { name: label, exact: true });
}

async function createRule(
  page: Page,
  rule: { name: string; target: string; kind: string; action: string; fields: Record<string, string> },
) {
  await page.getByRole("button", { name: "Créer une règle", exact: true }).click();
  await page.locator("#rule-name").fill(rule.name);
  await page.locator("#target").selectOption(rule.target);
  await page.locator("#kind").selectOption(rule.kind);
  await page.locator("#action").selectOption(rule.action);
  for (const [id, value] of Object.entries(rule.fields)) await page.locator(`#${id}`).fill(value);
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#rule-name")).toHaveCount(0);
  await expect(page.getByText(rule.name).first()).toBeVisible();
}

test("import dépistage → moteurs nutrition → règles → export du tableau nettoyé", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  // 1. Import : valeurs par défaut orientées nutrition infantile.
  await page.goto("/app/onboarding");
  // Type neutre par défaut ; ce fichier est un dépistage : on choisit la malnutrition.
  await expect(page.locator("#research-type")).toHaveValue("autre");
  await page.locator("#research-type").selectOption("nutrition");
  await expect(page.locator("#discipline")).toHaveValue("Nutrition infantile");
  await page.locator("#name").fill("E2E — dépistage");
  await page.locator("#file").setInputFiles(SAMPLE);
  await expect(page.getByText("depistage_nutrition.csv")).toBeVisible();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/);
  await expect(tab(page, "Matrice (16)")).toBeVisible();

  // Guide « Par où commencer ? » : les étapes mènent aux bons onglets.
  await expect(page.getByRole("heading", { name: "Par où commencer ?" })).toBeVisible();
  await page.getByRole("button", { name: "Ouvrir le dictionnaire" }).click();
  await expect(page.getByRole("button", { name: "Synchroniser" }).first()).toBeVisible();

  // 2. Règles préparées automatiquement (plages 6–59 mois, PB, z-scores OMS).
  await tab(page, "Moteur de règles").click();
  await expect(page.getByText("Âge hors population cible [6 ; 59] mois (age_mois)").first()).toBeVisible();
  await expect(page.getByText("PB / MUAC implausible [70 ; 230] mm (pb_mm)").first()).toBeVisible();
  await expect(page.getByText(/Flag OMS WHZ/).first()).toBeVisible();

  // Catalogue : moteurs recommandés selon le type de recherche (modifiable ici).
  await expect(page.locator("#research-type")).toHaveValue("nutrition");
  await expect(page.getByText("Recommandés pour : Malnutrition infantile (6–59 mois)", { exact: true })).toBeVisible();
  await page.locator("#research-type").selectOption("enquete");
  await expect(page.getByText("Recommandés pour : Enquête ou questionnaire", { exact: true })).toBeVisible();
  await page.locator("#research-type").selectOption("nutrition");
  await expect(page.getByRole("button", { name: "Créer une règle personnalisée" })).toBeVisible();

  // Règle ajoutée à la main : exclure le poids saisi en grammes (8100).
  await createRule(page, {
    name: "E2E poids aberrant exclu",
    target: "poids_kg",
    kind: "range",
    action: "drop",
    fields: { min: "3", max: "30" },
  });
  await expect(tab(page, "Matrice (15)")).toBeVisible();

  // 3. Export : statut MAS / MAM calculé, codes manquants vidés, ligne exclue absente.
  await tab(page, "Export").click();
  const treatedButton = page.getByRole("button", { name: /CSV traité \(15 lignes\)/ });
  await expect(treatedButton).toBeEnabled();
  const treated = await readDownload(page, () => treatedButton.click());
  expect(treated.name).toMatch(/_traite\.csv$/);
  const rows = parseCsv(treated.text);
  const byId = (id: string) => rows.find((row) => row.child_id === id);
  expect(rows.map((row) => row.child_id)).not.toContain("ENF-009");
  expect(byId("ENF-002")?.statut_nutri).toBe("MAS"); // PB 108 mm
  expect(byId("ENF-004")?.statut_nutri).toBe("MAS"); // œdèmes
  expect(byId("ENF-005")?.statut_nutri).toBe("MAS"); // WHZ < −3
  expect(byId("ENF-011")?.statut_nutri).toBe("MAS"); // PB 88 mm, gardé
  expect(byId("ENF-011")?.pb_mm).toBe("88");
  expect(byId("ENF-003")?.statut_nutri).toBe("MAM");
  expect(byId("ENF-014")?.statut_nutri).toBe("MAM");
  expect(byId("ENF-001")?.statut_nutri).toBe("Normal");
  expect(byId("ENF-010")?.pb_mm).toBe(""); // 999 → manquant
  expect(byId("ENF-007")?.age_mois).toBe(""); // 99 → manquant

  // Conforme : sans refus de consentement ni enfant hors tranche d'âge.
  const compliantButton = page.getByRole("button", { name: /CSV conforme \(\d+ lignes\)/ });
  const compliant = await readDownload(page, () => compliantButton.click());
  const compliantIds = parseCsv(compliant.text).map((row) => row.child_id);
  expect(compliantIds).not.toContain("ENF-012");
  expect(compliantIds).not.toContain("ENF-008");
  expect(compliantIds).toContain("ENF-001");

  // 4. Scripts : tous les langages disponibles (SaaS en pause), statut MAS / MAM traduit.
  await tab(page, "Traducteur code").click();
  const rawData = await readDownload(page, () =>
    page.getByRole("button", { name: "Télécharger data_raw.csv" }).click(),
  );
  expect(rawData.name).toBe("data_raw.csv");
  const original = parseCsv(await readFile(SAMPLE, "utf8"));
  expect(parseCsv(rawData.text).map((row) => row.pb_mm)).toEqual(original.map((row) => row.pb_mm));
  const script = page.locator("pre").first();
  await expect(script).toContainText("statut_nutri = dplyr::case_when(");
  await expect(script).toContainText("pb_mm < 115");
  await expect(page.getByText(/plan Gratuit/)).toHaveCount(0);

  // Rapport HTML / PDF : même contenu que Word (tableaux et graphiques), sur fond blanc.
  await tab(page, "Rédacteur").click();
  const htmlReport = await readDownload(page, () => page.getByRole("button", { name: "HTML", exact: true }).click());
  expect(htmlReport.name).toMatch(/_rapport\.html$/);
  expect(htmlReport.text).toContain("<table>");
  expect(htmlReport.text).toContain("<svg ");
  expect(htmlReport.text).toContain("Fréquences — statut_nutri");
  await page.getByRole("button", { name: "Imprimer / PDF" }).click();
  await expect(page.getByText("Choisissez « Enregistrer en PDF »")).toBeVisible();

  // 5. Persistance : après rechargement, le projet et ses règles sont restaurés.
  await page.reload();
  await expect(tab(page, "Matrice (15)")).toBeVisible();

  expect(errors).toEqual([]);
});

test("offre SaaS en pause : pas d'abonnement ni de paiement (les tarifs, eux, sont publics)", async ({ page }) => {
  // Page 404 de Next (le rendu statique peut répondre 200 : on vérifie le contenu affiché).
  for (const url of ["/app/billing"]) {
    await page.goto(url);
    await expect(page.getByText("This page could not be found.")).toBeVisible();
    await expect(page.getByText(/[€$] \/ mois/)).toHaveCount(0);
  }
  await page.goto("/app");
  await expect(page.getByRole("link", { name: "Abonnement" })).toHaveCount(0);
  await expect(page.getByText("Plan actuel")).toHaveCount(0);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Tarifs" })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Des données de recherche propres, sans écrire de code." })).toBeVisible();
});
