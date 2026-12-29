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

for (const path of ["/login", "/collect", "/admin"]) {
  test(`${path} : bouton Retour`, async ({ page }) => {
    await page.goto("/");
    await page.goto(path, { referer: new URL("/", page.url()).href });
    await page.getByRole("button", { name: "Retour" }).click();
    await page.waitForURL((url) => url.pathname === "/" || url.pathname === "/app");
  });
}

/**
 * Connexion Google (mode fenêtre) : la fenêtre accounts.google.com renvoie le jeton à la page
 * qui l'a ouverte. `Cross-Origin-Opener-Policy` est celle du premier document chargé, pas de
 * /login, quand on y arrive par un lien interne : la règle doit donc valoir partout.
 */
for (const start of ["/", "/login"]) {
  test(`connexion Google : la fenêtre garde le lien avec la page (entrée par ${start})`, async ({ page, context }) => {
    await context.route("https://accounts.google.com/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<script>window.opener?.postMessage("jeton", "*")</script>`,
      }),
    );
    await page.goto(start);
    if (start !== "/login") {
      await page.evaluate(() => Object.assign(window, { sameDocument: true }));
      await page.locator('a[href="/login"]:visible').first().click();
      await page.waitForURL(/\/login$/);
      // Navigation interne : le document d'origine, et donc son en-tête, est conservé.
      expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);
    }
    const received = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          window.addEventListener("message", (event) => {
            if (event.origin === "https://accounts.google.com") resolve(String(event.data));
          });
          window.open("https://accounts.google.com/gsi/transform", "_blank", "width=500,height=600");
          setTimeout(() => resolve("aucun message"), 5_000);
        }),
    );
    expect(received).toBe("jeton");
  });
}
