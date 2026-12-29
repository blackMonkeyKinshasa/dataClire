/** Téléphone (390 px) : aucune page ni étape ne doit déborder en largeur. */
import { expect, test, type Page } from "@playwright/test";

async function pageWidth(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth);
}

test("téléphone : aucune page ni étape du projet ne déborde", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const url of ["/", "/collect", "/app/collect", "/app", "/app/faq", "/app/onboarding"]) {
    await page.goto(url);
    await page.waitForTimeout(300);
    expect(await pageWidth(page), url).toBeLessThanOrEqual(390);
  }
  await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\//, { timeout: 30_000 });
  for (const step of ["eda", "codebook", "rules", "data", "report", "export", "script", "audit", "import"]) {
    await page.selectOption("#workbench-step", step);
    await page.waitForTimeout(400);
    expect(await pageWidth(page), step).toBeLessThanOrEqual(390);
  }
});
