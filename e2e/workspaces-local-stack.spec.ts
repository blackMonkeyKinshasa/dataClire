/**
 * Projets par compte et reprise sur un autre ordinateur (ADR 0028), contre un Supabase
 * local (scripts/supabase-native/start.sh) :
 *   - deux comptes sur le même navigateur ne voient pas les projets l'un de l'autre ;
 *   - un projet cloud enregistre tout son travail (pas seulement le RAW) et l'indique ;
 *   - un second appareil (autre contexte de navigateur) retrouve le projet modifié.
 *
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/workspaces-local-stack.spec.ts --trace off
 */
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

const DB = process.env.E2E_DB_URL ?? "postgresql://postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

test.skip(!process.env.E2E_SUPABASE_LOCAL, "Supabase local requis (E2E_SUPABASE_LOCAL=1)");
test.describe.configure({ mode: "serial" });

function sql(query: string) {
  return execFileSync("psql", [DB, "-Atc", query], { encoding: "utf8" }).trim();
}

async function messageCount(to: string): Promise<number> {
  const list = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`).then((r) => r.json());
  return list.messages_count ?? 0;
}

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

async function signIn(page: Page, email: string, name: string) {
  const before = await messageCount(email);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await expect.poll(() => messageCount(email)).toBeGreaterThan(before);
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/(app|bienvenue)/);
  if (page.url().includes("/bienvenue")) {
    await page.getByLabel("Nom complet").fill(name);
    await page.getByLabel("Institution / laboratoire").fill("INRB");
    await page.getByLabel("Pays").selectOption("CD");
    await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  }
  await page.waitForURL(/\/app$/);
}

async function signOut(page: Page) {
  await page.goto("/app");
  await page.getByRole("button", { name: "Quitter la session locale" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/app"));
}

const run = Date.now();
const alice = `alice.${run}@example.org`;
const bruno = `bruno.${run}@example.org`;
const PROJECT = `Suivi nutritionnel ${run}`;
const RENAMED = `Suivi nutritionnel révisé ${run}`;
let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
});
test.afterAll(async () => {
  await page.close();
});

test("projet cloud : tout le travail est enregistré, et l'état est affiché", async () => {
  await signIn(page, alice, "Alice Mbuyi");
  await page.goto("/app/onboarding");
  await page
    .getByRole("group", { name: "Où garder ce projet ?" })
    .getByRole("radio", { name: /Dans le cloud/ })
    .check();
  await page.getByRole("textbox", { name: "Nom du projet" }).fill(PROJECT);
  await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\//, { timeout: 30_000 });
  await expect(page.getByRole("status").filter({ hasText: /Enregistré dans le cloud/ })).toBeVisible({ timeout: 20_000 });
  const projectId = sql(`select id from public.research_projects where name = '${PROJECT}'`);
  expect(sql(`select revision >= 1 and raw_sha256 is not null and row_count > 0 from public.project_workspaces where project_id = '${projectId}'`)).toBe("t");

  // Une modification part toute seule quelques secondes plus tard.
  await page.getByRole("button", { name: /^Modifier le projet / }).click();
  const dialog = page.getByRole("dialog", { name: "Modifier le projet" });
  await dialog.getByRole("textbox", { name: "Nom du projet" }).fill(RENAMED);
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Modifications en attente|Envoi en cours|Enregistré dans le cloud/ })).toBeVisible();
  await expect.poll(() => sql(`select state ->> 'name' from public.project_workspaces where project_id = '${projectId}'`), { timeout: 20_000 }).toBe(RENAMED);
  await expect(page.getByRole("status").filter({ hasText: /Enregistré dans le cloud/ })).toBeVisible();

  // Liste : l'état de chaque projet, local ou cloud.
  await page.goto("/app");
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: RENAMED })
      .getByText(/Enregistré dans le cloud/),
  ).toBeVisible();
});

test("autre compte sur le même navigateur : aucun projet d'Alice", async () => {
  await signOut(page);
  await signIn(page, bruno, "Bruno Kasa");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText(RENAMED)).toHaveCount(0);
  await expect(page.getByText(PROJECT)).toHaveCount(0);
});

test("retour d'Alice : ses projets sont toujours là", async () => {
  await signOut(page);
  await signIn(page, alice, "Alice Mbuyi");
  await expect(page.getByRole("listitem").filter({ hasText: RENAMED })).toBeVisible();
});

test("autre ordinateur : le projet revient avec son travail (nom, journal)", async ({ browser }) => {
  // Autre appareil : même session (cookies), mais aucune donnée locale (IndexedDB vide).
  const device = await browser.newContext({ viewport: { width: 1280, height: 900 }, storageState: await page.context().storageState() });
  const other = await device.newPage();
  await other.goto("/app");
  const section = other.getByRole("region", { name: "Dans le cloud, pas encore sur cet appareil" });
  // La liste du cloud garde le nom de création ; le travail enregistré apporte le nouveau.
  await section.getByRole("listitem").filter({ hasText: PROJECT }).getByRole("button", { name: "Ouvrir sur cet appareil" }).click();
  await other.waitForURL(/\/app\/projects\//, { timeout: 30_000 });
  await expect(other.getByRole("heading", { level: 1, name: RENAMED })).toBeVisible();
  await expect(other.getByRole("status").filter({ hasText: /Enregistré dans le cloud/ })).toBeVisible({ timeout: 20_000 });
  await other.getByRole("navigation", { name: "Étapes du projet" }).getByRole("button", { name: "Audit trail", exact: true }).click();
  await expect(other.getByText("Projet renommé").first()).toBeVisible();

  // Modifié ici : le premier appareil voit qu'une version plus récente existe.
  const revision = Number(
    sql(`select revision from public.project_workspaces w join public.research_projects p on p.id = w.project_id where p.name = '${PROJECT}'`),
  );
  await other.getByRole("button", { name: /^Modifier le projet / }).click();
  const dialog = other.getByRole("dialog", { name: "Modifier le projet" });
  await dialog.getByRole("textbox", { name: "Nom du projet" }).fill(`${RENAMED} bis`);
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect
    .poll(
      () => Number(sql(`select revision from public.project_workspaces w join public.research_projects p on p.id = w.project_id where p.name = '${PROJECT}'`)),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(revision);
  await device.close();

  await page.getByRole("listitem").filter({ hasText: RENAMED }).getByRole("link", { name: "Ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\//);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText("Version plus récente dans le cloud")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Récupérer la version du cloud" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `${RENAMED} bis` })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /Enregistré dans le cloud/ })).toBeVisible();
});
