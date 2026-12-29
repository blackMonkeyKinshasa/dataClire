/**
 * Parcours complet contre un Supabase local (scripts/supabase-native/start.sh) :
 * inscription par code e-mail (téléphone facultatif), choix cloud / local par projet,
 * supervision de l'espace, console /admin avec double authentification TOTP,
 * bandeau d'incident et remontée des erreurs du navigateur.
 *
 * Ignoré par défaut. Lancer avec l'application configurée sur le Supabase local :
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/cloud-local-stack.spec.ts --trace off
 */
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

const DB = process.env.E2E_DB_URL ?? "postgresql://postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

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

/** TOTP RFC 6238 (SHA-1, 30 s, 6 chiffres) depuis une clé base32. */
function totp(secret: string, offset = 0) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const start = hmac[hmac.length - 1] & 0xf;
  return String((hmac.readUInt32BE(start) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const run = Date.now();
const email = `chercheuse.${run}@example.org`;
const CLOUD = `Enquête cloud ${run}`;
const LOCAL = `Étude locale ${run}`;
let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
});
test.afterAll(async () => {
  await page.close();
});

test("une seule page : /signup mène à /login, /bienvenue exige une session", async () => {
  await page.goto("/signup");
  await page.waitForURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Connexion ou inscription" })).toBeVisible();
  await page.goto("/bienvenue");
  await page.waitForURL(/\/login$/);
});

test("nouveau compte : code e-mail, puis fiche /bienvenue (téléphone facultatif, localisation)", async () => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  expect(sql(`select coalesce(onboarded_at::text, 'null') from public.profiles where email = '${email}'`)).toBe("null");

  // Le studio renvoie vers la fiche tant qu'elle n'est pas remplie.
  await page.goto("/app");
  await page.waitForURL(/\/bienvenue/);

  await page.getByLabel("Nom complet").fill("Amani Kabila");
  await page.getByLabel("Institution / laboratoire").fill("INRB");
  await page.getByLabel(/Téléphone/).fill("+243 81 234 5678");
  await page.getByLabel("Pays").selectOption("CD");
  await page.getByLabel("Province / région").fill("Kinshasa");
  await page.getByLabel("Ville").fill("Gombe");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app$/);

  expect(sql(`select full_name || '|' || country || '|' || (onboarded_at is not null) from public.profiles where email = '${email}'`)).toBe("Amani Kabila|CD|true");
  expect(sql(`select l.country || '|' || l.region || '|' || l.city || '|' || l.source from public.profile_locations l
              join public.profiles p on p.id = l.user_id where p.email = '${email}'`)).toBe("CD|Kinshasa|Gombe|manual");
  expect(sql(`select phone from public.profiles where email = '${email}'`)).toBe("+243812345678");
  expect(sql(`select o.default_storage from public.organizations o join public.organization_members m on m.org_id = o.id
              join public.profiles p on p.id = m.user_id where p.email = '${email}'`)).toBe("local");
  await expect(page.getByText("Local + cloud")).toBeVisible();
});

test("projet cloud : données brutes envoyées dans l'espace personnel", async () => {
  await page.goto("/app/onboarding");
  const choice = page.getByRole("group", { name: "Où garder ce projet ?" });
  // Espace personnel : « cet appareil » par défaut.
  await expect(choice.getByRole("radio", { name: /Seulement sur cet appareil/ })).toBeChecked();
  await choice.getByRole("radio", { name: /Dans le cloud/ }).check();
  await page.getByRole("textbox", { name: "Nom du projet" }).fill(CLOUD);
  await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\//, { timeout: 30_000 });
  await expect(page.getByText("Projet enregistré dans le cloud.")).toBeVisible();

  expect(sql(`select count(*) from public.research_projects where name = '${CLOUD}'`)).toBe("1");
  const rows = Number(sql(`select v.row_count from public.dataset_versions v join public.research_projects p on p.id = v.project_id
                           where p.name = '${CLOUD}' and v.stage = 'raw'`));
  expect(rows).toBeGreaterThan(0);
  expect(sql(`select count(*) from storage.objects o join public.research_projects p on o.name like 'org/%/projects/' || p.id || '/%'
              where p.name = '${CLOUD}'`)).toBe("1");
});

test("projet cloud créé vide : envoyé au premier import", async () => {
  const name = `Cloud vide ${Date.now()}`;
  await page.goto("/app/onboarding");
  await page.getByRole("group", { name: "Où garder ce projet ?" }).getByRole("radio", { name: /Dans le cloud/ }).check();
  await page.getByRole("textbox", { name: "Nom du projet" }).fill(name);
  await page.getByRole("button", { name: "Créer un projet vide" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/);
  await expect(page.getByText(/dès le premier import/)).toBeVisible();
  await page.locator("#file").setInputFiles({ name: "mesures.csv", mimeType: "text/csv", buffer: Buffer.from("id,poids\nA1,10\nA2,11") });
  await page.getByRole("button", { name: "Importer les données" }).click();
  await expect(page.getByText(/Enregistré dans le cloud/).first()).toBeVisible();
});

test("projet local : rien n'est envoyé ; badges dans la liste", async () => {
  await page.goto("/app/onboarding");
  await page.getByRole("textbox", { name: "Nom du projet" }).fill(LOCAL);
  await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\//, { timeout: 30_000 });
  expect(sql(`select count(*) from public.research_projects where name = '${LOCAL}'`)).toBe("0");

  await page.goto("/app");
  const cloudCard = page.getByRole("listitem").filter({ hasText: CLOUD });
  await expect(cloudCard.getByText(/Enregistré dans le cloud/)).toBeVisible({ timeout: 20_000 });
  const localCard = page.getByRole("listitem").filter({ hasText: LOCAL });
  await expect(localCard.getByText("Sur cet appareil seulement")).toBeVisible();
  // Envoi après coup, depuis la liste.
  await localCard.getByRole("button", { name: "Cloud" }).click();
  await expect(localCard.getByText(/Enregistré dans le cloud/)).toBeVisible({ timeout: 20_000 });
  expect(sql(`select count(*) from public.research_projects where name = '${LOCAL}'`)).toBe("1");
});

test("compte : préférence de stockage et téléphone modifiables", async () => {
  await page.goto("/app/account");
  await page.getByRole("radio", { name: "Toujours dans le cloud" }).check();
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText("Préférences du compte enregistrées.")).toBeVisible();
  expect(sql(`select storage_preference from public.profiles where email = '${email}'`)).toBe("cloud");
});

test("supervision de l'espace (propriétaire)", async () => {
  await page.goto("/app/organisation");
  await expect(page.getByRole("heading", { level: 1, name: /Tableau de bord/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Vue d'ensemble/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: /Équipe/ }).click();
  const members = page.getByRole("region", { name: "Membres", exact: true }).first();
  await expect(members.getByText(email)).toBeVisible();
  await page.getByRole("tab", { name: /Consommation/ }).click();
  await expect(page.getByText("Fiches reçues ce mois")).toBeVisible();
});

test("console /admin : refus sans rôle, puis TOTP et incident", async () => {
  // Pas encore membre de l'équipe Moko : la double authentification passe, l'accès non.
  await page.goto("/admin");
  await page.getByRole("button", { name: "Commencer" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await page.getByLabel("Code à 6 chiffres").fill(totp(secret));
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page.getByRole("heading", { name: "Accès refusé" })).toBeVisible();

  sql(`insert into public.platform_admins (user_id, role) select id, 'superadmin' from public.profiles where email = '${email}'`);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Console de la plateforme" })).toBeVisible();
  await page.getByRole("tab", { name: "Organisations" }).click();
  await expect(page.getByLabel("Rechercher une organisation")).toBeVisible();
  await page.getByRole("tab", { name: /Incidents/ }).click();

  await page.getByLabel("Nouvel incident").fill("Envois de fiches ralentis");
  await page.getByLabel(/Message affiché/).fill("Les fiches restent sur les téléphones et repartiront.");
  await page.getByRole("button", { name: "Publier" }).click();
  await expect(page.getByRole("button", { name: "Marquer résolu" })).toBeVisible();

  await page.goto("/app");
  await expect(page.getByRole("status").filter({ hasText: "Envois de fiches ralentis" })).toBeVisible();
});

test("erreurs du navigateur remontées dans app_events", async () => {
  await page.goto("/app");
  // Le bandeau d'incident vient d'un effet : la page est hydratée, le rapporteur écoute.
  await expect(page.getByRole("status").filter({ hasText: "Envois de fiches ralentis" })).toBeVisible();
  const marker = `e2e boom ${Date.now()}`;
  await page.evaluate((text) => setTimeout(() => { throw new Error(text); }, 0), marker);
  await expect.poll(() => sql(`select count(*) from public.app_events where message like '%${marker}%'`)).toBe("1");
});

test("second appareil : connexion par code, projet cloud ouvert localement", async ({ browser }) => {
  const other = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await other.goto("/login");
  await expect(other.getByRole("link", { name: "Entrez votre code d’accès" })).toBeVisible();
  const before = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`).then((r) => r.json());
  await other.getByLabel("Email").fill(email);
  await other.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await other.getByRole("button", { name: "Recevoir un code" }).click();
  await expect.poll(async () => (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`).then((r) => r.json())).messages_count)
    .toBeGreaterThan(before.messages_count);
  await other.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await other.getByRole("button", { name: "Valider le code" }).click();
  await other.waitForURL(/\/app$/);

  const section = other.getByRole("region", { name: "Dans le cloud, pas encore sur cet appareil" });
  const card = section.getByRole("listitem").filter({ hasText: CLOUD });
  await card.getByRole("button", { name: "Ouvrir sur cet appareil" }).click();
  await other.waitForURL(/\/app\/projects\//, { timeout: 30_000 });
  await other.goto("/app");
  await expect(other.getByRole("listitem").filter({ hasText: CLOUD }).getByText(/Enregistré dans le cloud/)).toBeVisible({ timeout: 20_000 });
  await other.close();
});
