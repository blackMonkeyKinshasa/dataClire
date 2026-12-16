/**
 * Publications (ADR 0013) contre un Supabase local (scripts/supabase-native/start.sh) :
 * publication interne en lecture seule, règle des 90 % pour le grand public,
 * publication publique avec téléchargement, visibilité sans compte, retrait.
 *
 * Ignoré par défaut. Lancer avec l'application configurée sur le Supabase local :
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/publications-local-stack.spec.ts --trace off
 */
import { execFileSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";

const DB = process.env.E2E_DB_URL ?? "postgresql://postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const SECRET = process.env.SUPABASE_SECRET_KEY ?? "";

test.skip(!process.env.E2E_SUPABASE_LOCAL, "Supabase local requis (E2E_SUPABASE_LOCAL=1)");
test.describe.configure({ mode: "serial" });

function sql(query: string) {
  return execFileSync("psql", [DB, "-Atc", query], { encoding: "utf8" }).trim();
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

const run = Date.now();
const email = `publiant.${run}@example.org`;
// 100 % rempli.
const FULL = ["id,poids,taille", ...Array.from({ length: 12 }, (_, i) => `P${i + 1},${10 + i}.5,${80 + i}`)].join("\n");
// 8 cellules vides sur 18 : 55,55 %.
const GAPPY = ["id,poids,taille", "G1,10,", "G2,,", "G3,12,", "G4,,81", "G5,,", "G6,13,"].join("\n");
const INTERNAL = `Enquête interne ${run}`;
const PUBLIC = `Données ouvertes ${run}`;
let page: Page;
let internalId = "";
let publicId = "";

async function newProject(name: string, csv: string) {
  await page.goto("/app/onboarding");
  await page.locator("#name").fill(name);
  await page.locator("#file").setInputFiles({ name: "donnees.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/, { timeout: 60_000 });
}

async function anonymousPage(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  return context.newPage();
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  if (process.env.E2E_DEBUG) {
    page.on("console", (m) => console.log("console:", m.text()));
    page.on("response", (r) => { if (r.status() >= 400) console.log("http", r.status(), r.url()); });
  }
});
test.afterAll(async () => {
  await page.close();
});

test("inscription, localisation proposée d'après l'IP (en-têtes de l'hébergeur)", async () => {
  // En production, Vercel ajoute ces en-têtes ; ici, on les simule.
  await page.setExtraHTTPHeaders({ "x-vercel-ip-country": "CD", "x-vercel-ip-city": "Kinshasa" });
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await expect(page.getByRole("note")).toContainText("Kinshasa");
  await expect(page.getByLabel("Pays")).toHaveValue("CD");
  await expect(page.getByLabel("Ville")).toHaveValue("Kinshasa");
  await page.getByLabel("Nom complet").fill("Nadia Lukusa");
  await page.getByLabel("Institution / laboratoire").fill("UNIKIN");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app$/);
  await page.setExtraHTTPHeaders({});
});

test("sous 90 % : grand public indisponible, publication interne en lecture seule", async () => {
  await newProject(INTERNAL, GAPPY);
  await page.getByRole("button", { name: "Publier", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Publier ce travail" });
  await expect(dialog).toContainText("55,55 %");
  await expect(dialog.getByRole("radio", { name: /Grand public/ })).toBeDisabled();
  await expect(dialog).toContainText("il faut au moins 90 %");
  await expect(dialog.getByRole("radio", { name: /Interne/ })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: /Lecture seule/ })).toBeChecked();
  await dialog.getByLabel("Auteurs").fill("N. Lukusa");
  await dialog.getByRole("button", { name: "Publier", exact: true }).click();
  await page.waitForURL(/\/publications\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  internalId = page.url().split("/").pop()!;

  await expect(page.getByRole("heading", { name: INTERNAL })).toBeVisible();
  await expect(page.getByText(/Lecture seule : l'auteur n'a pas autorisé le téléchargement/)).toBeVisible();
  await expect(page.getByRole("link", { name: /Télécharger/ })).toHaveCount(0);
  const table = page.getByRole("region", { name: "Tableau des données" });
  await expect(table.getByRole("row")).toHaveCount(7);
  await expect(table).toContainText("G4");

  // Calcul refait par le serveur, sur le fichier déposé.
  expect(sql(`select status || '|' || visibility || '|' || access || '|' || completeness || '|' || row_count
              from public.publications where id = '${internalId}'`)).toBe("published|internal|read|55.55|6");
  expect(sql(`select count(*) from public.audit_logs where entity_id = '${internalId}' and action = 'publication.published'`)).toBe("1");

  // Lignes jamais mises en cache ; pas de téléchargement.
  const rows = await page.request.get(`/api/publications/${internalId}/rows?offset=0&limit=2`);
  expect(rows.status()).toBe(200);
  expect(rows.headers()["cache-control"]).toContain("no-store");
  expect((await rows.json()).rows).toHaveLength(2);
  expect((await page.request.get(`/api/publications/${internalId}/download`)).status()).toBe(403);
});

test("le serveur refuse le grand public sous 90 %, même en contournant l'écran", async () => {
  const owner = sql(`select id from public.profiles where email = '${email}'`);
  const org = sql(`select org_id from public.organization_members where user_id = '${owner}' limit 1`);
  const draft = sql(`insert into public.publications (org_id, title, visibility, access, created_by)
                     values ('${org}', 'Contournement ${run}', 'public', 'read', '${owner}') returning id`).split("\n")[0];
  const path = `org/${org}/publications/${draft}/data.csv`;
  // Dépôt direct du fichier (clé de service du Supabase local), comme le ferait un client modifié.
  const upload = await fetch(`${SUPABASE_URL}/storage/v1/object/publications/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${SECRET}`, apikey: SECRET, "Content-Type": "text/csv" },
    body: GAPPY,
  });
  expect(upload.ok).toBe(true);
  const response = await page.request.post(`/api/publications/${draft}/publish`, { headers: { Origin: new URL(page.url()).origin } });
  expect(response.status()).toBe(422);
  expect(await response.json()).toMatchObject({ error: "completeness_too_low", details: { completeness: 55.55, required: 90 } });
  // Refus : ni brouillon ni fichier laissés derrière.
  expect(sql(`select count(*) from public.publications where id = '${draft}'`)).toBe("0");
  expect(sql(`select count(*) from storage.objects where name = '${path}'`)).toBe("0");
  // Sans en-tête Origin de l'application : refusé.
  expect((await page.request.post(`/api/publications/${internalId}/publish`)).status()).toBe(403);
});

test("au-dessus de 90 % : publication publique avec téléchargement", async () => {
  await newProject(PUBLIC, FULL);
  await page.getByRole("button", { name: "Publier", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Publier ce travail" });
  await expect(dialog).toContainText("100 %");
  await dialog.getByRole("radio", { name: /Grand public/ }).check();
  await dialog.getByRole("radio", { name: /Lecture et téléchargement/ }).check();
  await dialog.getByLabel("Résumé").fill("Mesures anthropométriques de 12 participants.");
  await dialog.getByRole("button", { name: "Publier", exact: true }).click();
  await page.waitForURL(/\/publications\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  publicId = page.url().split("/").pop()!;

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: /Télécharger/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.csv$/);
  expect(sql(`select completeness || '|' || row_count || '|' || column_count from public.publications where id = '${publicId}'`)).toBe("100.00|12|3");
});

test("sans compte : seulement le grand public, lecture sans rien garder", async ({ browser }) => {
  const anon = await anonymousPage(browser);
  await anon.goto("/publications");
  await expect(anon.getByRole("link", { name: PUBLIC })).toBeVisible();
  await expect(anon.getByText(INTERNAL)).toHaveCount(0);
  await expect(anon.getByRole("button", { name: "Mes équipes" })).toHaveCount(0);

  await anon.getByRole("link", { name: PUBLIC }).click();
  await expect(anon.getByRole("region", { name: "Tableau des données" }).getByRole("row")).toHaveCount(13);
  const stored = await anon.evaluate(async () => ({
    local: Object.keys(localStorage).filter((key) => /publication/i.test(key)),
    session: sessionStorage.length,
    databases: (await indexedDB.databases()).map((db) => db.name),
  }));
  expect(stored.local).toEqual([]);
  expect(stored.databases.join(",")).not.toMatch(/publication/i);

  // Interne : introuvable pour un visiteur, et ses lignes aussi.
  await anon.goto(`/publications/${internalId}`);
  await expect(anon.getByText(/Publication introuvable/)).toBeVisible();
  expect((await anon.request.get(`/api/publications/${internalId}/rows`)).status()).toBe(404);
  expect((await anon.request.get(`/api/publications/${internalId}/download`)).status()).toBe(404);
  await anon.context().close();
});

test("l'auteur voit ses publications et retire la publique", async ({ browser }) => {
  await page.goto("/publications");
  await page.getByRole("button", { name: /Mes équipes/ }).click();
  await expect(page.getByRole("link", { name: INTERNAL })).toBeVisible();
  await page.getByRole("button", { name: /Mes publications/ }).click();
  const card = page.getByRole("listitem").filter({ hasText: PUBLIC });
  await card.getByRole("button", { name: "Retirer" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Retirer" }).click();
  await expect(card.getByText("Retirée")).toBeVisible();

  const anon = await anonymousPage(browser);
  await anon.goto("/publications");
  await expect(anon.getByText(PUBLIC)).toHaveCount(0);
  expect((await anon.request.get(`/api/publications/${publicId}/rows`)).status()).toBe(404);
  await anon.context().close();
});
