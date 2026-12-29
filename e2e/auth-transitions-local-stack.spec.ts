/**
 * Connexion et déconnexion sans tressaillement (Supabase local) : la page de départ reste
 * affichée jusqu'à la page d'arrivée, sans écran « Chargement de vos projets… » entre les
 * deux ni retour d'un formulaire vide.
 *
 * Ignoré par défaut. Lancer avec l'application configurée sur le Supabase local :
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/auth-transitions-local-stack.spec.ts --trace off
 */
import { expect, test, type Page } from "@playwright/test";

const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

test.skip(!process.env.E2E_SUPABASE_LOCAL, "Supabase local requis (E2E_SUPABASE_LOCAL=1)");

async function emailCode(to: string, not?: string) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const list = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`).then((r) => r.json());
    const id = list.messages?.[0]?.ID;
    if (id) {
      const message = await fetch(`${MAILPIT}/api/v1/message/${id}`).then((r) => r.json());
      const code = /\b(\d{6})\b/.exec(`${message.Text} ${message.HTML}`)?.[1];
      if (code && code !== not) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Aucun code reçu pour ${to}`);
}

/** Note, à chaque image affichée, l'écran visible ; ne garde que les changements. */
async function recordScreens(page: Page) {
  await page.evaluate(() => {
    const screens: string[] = [];
    const jumps: number[] = [];
    Object.assign(window, { screens, jumps });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) jumps.push((entry as PerformanceEntry & { value: number }).value);
    }).observe({ type: "layout-shift" });
    const look = () => {
      const text = document.body.innerText;
      const screen = /Chargement de vos projets|Loading your projects/.test(text)
        ? "chargement"
        : document.querySelector("#otp")
          ? "code"
          : document.querySelector("#email")
            ? "email vide"
            : /Projets de recherche/.test(text)
              ? document.querySelector('[aria-label="Quitter la session locale"]')
                ? "studio"
                : "studio sans compte"
              : document.querySelector("#modules")
                ? document.querySelector('header a[href="/login"]')
                  ? "accueil"
                  : "accueil connecté"
                : "autre";
      if (screens.at(-1) !== screen) screens.push(screen);
      requestAnimationFrame(look);
    };
    look();
  });
}
/** Sauts de mise en page cumulés (0 : rien n'a bougé). */
const jump = (page: Page) => page.evaluate(() => (window as unknown as { jumps: number[] }).jumps.reduce((sum, value) => sum + value, 0));
const screens = (page: Page) => page.evaluate(() => (window as unknown as { screens: string[] }).screens);

test("connexion puis déconnexion : une seule transition à chaque fois", async ({ page }) => {
  const email = `transition.${Date.now()}@example.org`;
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  const first = await emailCode(email);
  await page.getByLabel("Code à 6 chiffres").fill(first);
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Nom complet").fill("Transition Kalala");
  await page.getByLabel("Pays").selectOption("CD");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app$/);
  await expect(page.getByRole("heading", { name: "Projets de recherche" })).toBeVisible();

  await recordScreens(page);
  await page.getByRole("button", { name: "Quitter la session locale" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.waitForTimeout(2_000);
  expect(await screens(page)).toEqual(["studio", "accueil"]);
  expect(await jump(page)).toBeLessThan(0.002);
  // La session est bien fermée, pas seulement masquée.
  expect((await page.context().cookies()).filter((cookie) => /auth-token/.test(cookie.name) && cookie.value)).toEqual([]);

  await page.locator('header a[href="/login"]:visible').first().click();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email, first));
  await recordScreens(page);
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/app$/);
  await page.waitForTimeout(2_000);
  expect(await screens(page)).toEqual(["code", "studio"]);
  expect(await jump(page)).toBeLessThan(0.002);
});
