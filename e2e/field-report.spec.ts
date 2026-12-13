/**
 * Rapport terrain : les données aberrantes de l'exemple 2000 lignes, par identifiant
 * et par enquêteur, en Excel (une feuille par enquêteur) et en CSV.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import * as XLSX from "xlsx";

const FILE = path.join(process.cwd(), "public/samples/cas-test-2000/depistage_2000_brut.csv");

test("rapport des données à vérifier sur le terrain, par enquêteur", async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/app/onboarding");
  await page.locator("#name").fill("Terrain");
  await page.locator("#file").setInputFiles(FILE);
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/, { timeout: 60_000 });

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const card = page.getByTestId("field-report");
  await card.getByRole("button", { name: "Afficher" }).click();
  await expect(card.locator("#field-agent")).toHaveValue("enqueteur");
  await expect(card.locator("#field-id")).toHaveValue("child_id");
  await expect(card.locator("#field-date")).toHaveValue("date_enquete");
  const summary = card.getByTestId("field-report-summary");
  await expect(summary).toContainText("E0");
  const total = Number((await summary.locator("tfoot td").last().innerText()).replace(/\D/g, ""));
  expect(total).toBeGreaterThan(10);

  const [download] = await Promise.all([page.waitForEvent("download"), card.getByRole("button", { name: "Excel par enquêteur" }).click()]);
  expect(download.suggestedFilename()).toMatch(/_a_verifier_terrain\.xlsx$/);
  const book = XLSX.read(await readFile((await download.path())!));
  expect(book.SheetNames[0]).toBe("Synthèse");
  expect(book.SheetNames.slice(1).every((name) => /^E\d+$/.test(name))).toBe(true);
  const first = XLSX.utils.sheet_to_json<Record<string, string>>(book.Sheets[book.SheetNames[1]]);
  expect(first[0]).toHaveProperty("Identifiant");
  expect(first[0]).toHaveProperty("À vérifier");
  expect(first.every((row) => row["Enquêteur"] === book.SheetNames[1])).toBe(true);
  const sheetsTotal = book.SheetNames.slice(1).reduce((sum, name) => sum + XLSX.utils.sheet_to_json(book.Sheets[name]).length, 0);
  expect(sheetsTotal).toBe(total);

  // Retirer un type de problème réduit le rapport.
  await card.locator("fieldset input[type=checkbox]").first().uncheck();
  await expect(summary.locator("tfoot td").last()).not.toHaveText(String(total));

  const [csv] = await Promise.all([page.waitForEvent("download"), card.getByRole("button", { name: "CSV", exact: true }).click()]);
  const text = await readFile((await csv.path())!, "utf8");
  expect(text.replace(/^﻿/, "").split(/\r?\n/)[0]).toContain("Identifiant,Enquêteur,Date,Variable");
  expect(errors).toEqual([]);
});
