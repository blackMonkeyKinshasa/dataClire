/**
 * Parcours complet dans le navigateur : import d'un CSV → règles → export du tableau nettoyé.
 *
 * Jeu : `public/samples/kobo_wave1.csv` (6 lignes) avec des anomalies connues :
 * âge -99 (code manquant), âge 142 (hors plage), consentement refusé, doublon PART-1005.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import Papa from "papaparse";

const SAMPLE = path.join(__dirname, "..", "public", "samples", "kobo_wave1.csv");

async function readDownload(page: Page, trigger: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), trigger()]);
  const file = await download.path();
  const text = (await readFile(file, "utf8")).replace(/^﻿/, "");
  return { name: download.suggestedFilename(), text };
}

function parseCsv(text: string) {
  return Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true }).data;
}

/** Onglet du workbench (nom exact : chaque onglet a aussi un bouton « Aide onglet … »). */
function tab(page: Page, label: string) {
  return page.getByRole("button", { name: label, exact: true });
}

async function createRule(
  page: Page,
  rule: { name: string; target: string; kind: string; action: string; fields: Record<string, string> },
) {
  await page.getByRole("button", { name: "Créer une règle" }).click();
  await page.locator("#rule-name").fill(rule.name);
  await page.locator("#target").selectOption(rule.target);
  await page.locator("#kind").selectOption(rule.kind);
  await page.locator("#action").selectOption(rule.action);
  for (const [id, value] of Object.entries(rule.fields)) await page.locator(`#${id}`).fill(value);
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#rule-name")).toHaveCount(0);
  await expect(page.getByText(rule.name).first()).toBeVisible();
}

test("import CSV → règles → export du tableau nettoyé", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  // 1. Import
  await page.goto("/app/onboarding");
  await page.locator("#name").fill("E2E — vague 1");
  await page.locator("#file").setInputFiles(SAMPLE);
  await expect(page.getByText("kobo_wave1.csv")).toBeVisible();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/);
  await expect(tab(page, "Matrice (6)")).toBeVisible();

  // 2. Règles : -99 → manquant, âge hors 0–120 → ligne exclue
  await tab(page, "Moteur de règles").click();
  await createRule(page, {
    name: "E2E sentinelle âge",
    target: "age",
    kind: "sentinel",
    action: "recode_missing",
    fields: { values: "-99" },
  });
  await createRule(page, {
    name: "E2E plage âge",
    target: "age",
    kind: "range",
    action: "drop",
    fields: { min: "0", max: "120" },
  });
  // Le recalcul (Web Worker) retire la ligne PART-1003 (âge 142).
  await expect(tab(page, "Matrice (5)")).toBeVisible();

  // 3. Export
  await tab(page, "Export").click();
  const treatedButton = page.getByRole("button", { name: /CSV traité \(5 lignes\)/ });
  await expect(treatedButton).toBeEnabled();
  const treated = await readDownload(page, () => treatedButton.click());
  expect(treated.name).toMatch(/_traite\.csv$/);
  const treatedRows = parseCsv(treated.text);
  expect(treatedRows.map((row) => row.subject_id)).toEqual([
    "PART-1001",
    "PART-1002",
    "PART-1004",
    "PART-1005",
    "PART-1005",
  ]);
  expect(treatedRows.find((row) => row.subject_id === "PART-1002")?.age).toBe("");
  expect(treated.text).not.toContain("142");

  // Conforme : sans le refus de consentement (signalé par défaut).
  const compliantButton = page.getByRole("button", { name: /CSV conforme \(\d+ lignes\)/ });
  const compliant = await readDownload(page, () => compliantButton.click());
  const compliantIds = parseCsv(compliant.text).map((row) => row.subject_id);
  expect(compliantIds).not.toContain("PART-1004");
  expect(compliantIds).not.toContain("PART-1003");
  expect(compliantIds).toContain("PART-1001");

  // 4. Scripts : data_raw.csv = données importées, et le script R reprend les règles.
  await tab(page, "Traducteur code").click();
  const rawData = await readDownload(page, () =>
    page.getByRole("button", { name: "Télécharger data_raw.csv" }).click(),
  );
  expect(rawData.name).toBe("data_raw.csv");
  const original = parseCsv(await readFile(SAMPLE, "utf8"));
  expect(parseCsv(rawData.text).map((row) => row.age)).toEqual(original.map((row) => row.age));
  const script = page.locator("pre").first();
  await expect(script).toContainText("mutate(age = ifelse(age %in% c(-99), NA, age))");
  await expect(script).toContainText("filter(is.na(age) | (age >= 0 & age <= 120))");

  // 5. Persistance : après rechargement, le projet et ses règles sont restaurés.
  await page.reload();
  await expect(tab(page, "Matrice (5)")).toBeVisible();

  expect(errors).toEqual([]);
});
