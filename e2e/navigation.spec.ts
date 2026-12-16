/**
 * Navigation partout : menu du site sur téléphone, bouton « Retour » sur les pages
 * isolées (connexion, inscription, collecte des enquêteurs, console).
 */
import { expect, test } from "@playwright/test";

test("téléphone : le menu du site s'ouvre, mène à la page et se referme", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto("/confidentialite");
  const menuButton = page.getByRole("button", { name: "Menu" });
  await menuButton.click();
  const nav = page.getByRole("navigation", { name: "Navigation principale" });
  await expect(nav.getByRole("link", { name: "Confidentialité" })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");
  await expect(nav.getByRole("link", { name: "Conditions" })).toBeHidden();

  await menuButton.click();
  await nav.getByRole("link", { name: "Publications" }).click();
  await page.waitForURL(/\/publications$/);
  await expect(nav.getByRole("link", { name: "Conditions" })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("ordinateur : liens du site dans l'en-tête, pas de bouton Menu", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Navigation principale" });
  for (const name of ["Publications", "Confidentialité", "Conditions"]) await expect(nav.getByRole("link", { name })).toBeVisible();
  await expect(page.getByRole("button", { name: "Menu" })).toBeHidden();
});

for (const path of ["/login", "/signup", "/collect", "/admin"]) {
  test(`${path} : bouton Retour`, async ({ page }) => {
    await page.goto("/");
    await page.goto(path, { referer: new URL("/", page.url()).href });
    await page.getByRole("button", { name: "Retour" }).click();
    await page.waitForURL((url) => url.pathname === "/" || url.pathname === "/app");
  });
}
