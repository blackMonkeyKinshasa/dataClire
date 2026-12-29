import { expect, test } from "@playwright/test";

/**
 * Tarifs : retirés du site tant que l'offre SaaS est en pause (NEXT_PUBLIC_SAAS_ENABLED=false,
 * valeur par défaut). Les tests des offres ne tournent que si elle est réactivée.
 */
const saas = process.env.NEXT_PUBLIC_SAAS_ENABLED === "true";

test("tarifs retirés : ni lien, ni section sur l'accueil, /pricing renvoie à l'accueil", async ({ page }) => {
  test.skip(saas, "offre SaaS active");
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Navigation principale" }).getByRole("link", { name: "Tarifs" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Tarifs" })).toHaveCount(0);
  await expect(page.locator("#tarifs")).toHaveCount(0);
  await expect(page.getByTestId("offer-team")).toHaveCount(0);
  await page.goto("/pricing");
  await page.waitForURL((url) => url.pathname === "/");
});

test("tarifs : trois offres, la plus populaire, paiement personnalisé, aucun paiement demandé", async ({ page }) => {
  test.skip(!saas, "offre SaaS en pause");
  await page.goto("/");
  await page.getByRole("navigation", { name: "Navigation principale" }).getByRole("link", { name: "Tarifs" }).click();
  await page.waitForURL("**/pricing");
  await expect(page.getByTestId("pricing-notice")).toContainText("aucun paiement n'est demandé");
  await expect(page.getByRole("article")).toHaveCount(3);
  await expect(page.getByText("Le plus populaire")).toHaveCount(1);
  const pro = page.getByRole("article", { name: "Étude" });
  await expect(pro).toContainText("Le plus populaire");
  await expect(pro).toContainText("390 $/ étude");
  await expect(pro).toContainText("pour 6 mois");
  const custom = page.getByTestId("offer-custom");
  await expect(custom.getByRole("heading", { name: "Paiement personnalisé" })).toBeVisible();
  await expect(custom.getByRole("link", { name: "Demander un devis" })).toHaveAttribute("href", /assistance/);
});

test("tarifs : aussi sur l'accueil, sans débordement sur téléphone", async ({ page }) => {
  test.skip(!saas, "offre SaaS en pause");
  await page.setViewportSize({ width: 375, height: 800 });
  for (const path of ["/", "/pricing"]) {
    await page.goto(path);
    await expect(page.getByTestId("offer-team")).toContainText(/1\s990 \$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
});
