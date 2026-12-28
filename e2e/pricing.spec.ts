import { expect, test } from "@playwright/test";

test("tarifs : trois offres, la plus populaire, mensuel ou annuel, aucun paiement", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Navigation principale" }).getByRole("link", { name: "Tarifs" }).click();
  await page.waitForURL("**/pricing");
  await expect(page.getByTestId("pricing-notice")).toContainText("aucun paiement n'est demandé");
  await expect(page.getByRole("article")).toHaveCount(3);
  await expect(page.getByText("Le plus populaire")).toHaveCount(1);
  const pro = page.getByRole("article", { name: "Chercheur Pro" });
  await expect(pro).toContainText("Le plus populaire");
  await expect(pro).toContainText("29 $");
  await page.getByText("Annuel", { exact: false }).first().click();
  await expect(page.getByRole("radio", { name: /Annuel/ })).toBeChecked();
  await expect(pro).toContainText("24,17 $");
  await expect(pro).toContainText("290 $ payés une fois par an");
});

test("tarifs : aussi sur l'accueil, sans débordement sur téléphone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const path of ["/", "/pricing"]) {
    await page.goto(path);
    await expect(page.getByTestId("offer-team")).toContainText("99 $");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
});
