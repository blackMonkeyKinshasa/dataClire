/**
 * Essai sans compte quand les comptes sont activés (Supabase local) :
 * un seul projet à soi, collecte terrain réservée aux comptes, et le projet de l'essai
 * est conservé après l'inscription.
 *
 * Ignoré par défaut. Lancer avec l'application configurée sur le Supabase local :
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/trial-local-stack.spec.ts --trace off
 */
import { expect, test, type Page } from "@playwright/test";

const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

test.skip(!process.env.E2E_SUPABASE_LOCAL, "Supabase local requis (E2E_SUPABASE_LOCAL=1)");
test.describe.configure({ mode: "serial" });

async function emailCode(to: string) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const list = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`).then((r) => r.json());
    const id = list.messages?.[0]?.ID;
    if (id) {
      const message = await fetch(`${MAILPIT}/api/v1/message/${id}`).then((r) => r.json());
      const code = /\b(\d{6})\b/.exec(`${message.Text} ${message.HTML}`)?.[1];
      if (code) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Aucun code reçu pour ${to}`);
}

const run = Date.now();
const email = `essai.${run}@example.org`;
const TRIAL = `Projet d'essai ${run}`;
const CSV = ["id,poids", "A1,10", "A2,11", "A3,12"].join("\n");
let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
});
test.afterAll(async () => {
  await page.close();
});

test("sans compte : collecte terrain réservée aux comptes", async () => {
  await page.goto("/app");
  const menu = page.getByRole("navigation", { name: "Menu principal" }).first();
  await expect(menu.getByRole("link", { name: "Projets" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Collecte terrain" })).toHaveCount(0);
  await expect(page.getByText("Essai sans compte").first()).toBeVisible();
  // Bouton « Se connecter » du menu, vers la page unique de connexion / inscription.
  await expect(menu.getByRole("link", { name: "Se connecter" }).or(page.getByRole("link", { name: "Se connecter" })).first()).toHaveAttribute("href", "/login");
  await page.goto("/");
  await expect(page.getByRole("banner").getByRole("link", { name: "Se connecter" })).toHaveAttribute("href", "/login");
  await page.goto("/app");
  await page.goto("/app/collect");
  await expect(page.getByRole("heading", { name: "Collecte terrain : compte requis" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Créer un compte gratuit" })).toHaveAttribute("href", "/login");
});

test("sans compte : un seul projet en plus du projet démo", async () => {
  await page.goto("/app/onboarding");
  await page.locator("#name").fill(TRIAL);
  await page.locator("#file").setInputFiles({ name: "essai.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/, { timeout: 60_000 });

  await page.goto("/app/onboarding");
  await expect(page.getByRole("heading", { name: "Essai sans compte : un projet" })).toBeVisible();
  await expect(page.locator("#file")).toHaveCount(0);
});

test("après inscription : le projet d'essai est gardé, plus de limite, collecte ouverte", async () => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Nom complet").fill("Essai Kalala");
  await page.getByLabel("Pays").selectOption("CD");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app$/);

  await expect(page.getByRole("listitem").filter({ hasText: TRIAL })).toBeVisible();
  const menu = page.getByRole("navigation", { name: "Menu principal" }).first();
  await expect(menu.getByRole("link", { name: "Collecte terrain" })).toBeVisible();
  await page.goto("/app/onboarding");
  await expect(page.locator("#file")).toBeVisible();

  // Nom de l'utilisateur → page Compte.
  await page.getByRole("link", { name: /Essai Kalala/ }).first().click();
  await page.waitForURL(/\/app\/account$/);
});
