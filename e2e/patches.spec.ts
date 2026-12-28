/**
 * Corrections importées en CSV : deuxième clé (match_var2) et duplication (expand de Stata).
 */
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const PATCHES_CSV = [
  "match_var,match_value,match_var2,match_value2,set_var,set_value,expand,note",
  "child_id,ENF-003,,,copie,,2,visite saisie deux fois dans un seul formulaire",
  "child_id,ENF-003,copie,1,village,Luozi,,copie corrigée",
].join("\n");

test("corrections CSV : dupliquer une ligne puis corriger la copie par deux clés", async ({ page }) => {
  await page.goto("/app/onboarding");
  await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await expect(page).toHaveURL(/\/app\/projects\//, { timeout: 30_000 });

  await page.getByRole("button", { name: "Moteur de règles", exact: true }).click();
  await page.getByLabel("Importer un CSV de corrections").setInputFiles({
    name: "patches.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(PATCHES_CSV),
  });
  await expect(page.getByText("dupliquer ×2 (copie n° dans copie)")).toBeVisible();
  await expect(page.getByText("child_id=ENF-003 & copie=1")).toBeVisible();

  await page.getByRole("button", { name: "Traducteur code", exact: true }).click();
  await expect(page.locator("pre").first()).toContainText("Expand ×2 child_id=ENF-003");

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const button = page.getByRole("button", { name: /CSV traité \(\d+ lignes\)/ });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  const text = await readFile((await download.path())!, "utf8");
  const [header, ...lines] = text.replace(/^﻿/, "").trim().split(/\r?\n/);
  const names = header.split(",");
  const at = (line: string, name: string) => line.split(",")[names.indexOf(name)];
  const copies = lines.filter((line) => at(line, "child_id") === "ENF-003");
  expect(copies.map((line) => at(line, "village")).sort()).toEqual(["Kimpese", "Luozi"]);
});
