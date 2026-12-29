/**
 * Vérification des organisations (ADR 0014) contre un Supabase local :
 * demande par le propriétaire, examen dans la console /admin (TOTP), badge sur
 * l'organisation et mention sur ses publications (visible sans compte, filtre).
 *
 * Ignoré par défaut. Lancer avec l'application configurée sur le Supabase local :
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/org-verification-local-stack.spec.ts --trace off
 */
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

/** Logo 96 × 96 px (PNG). */
const LOGO_PNG = "iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAIAAABt+uBvAAAA9UlEQVR4nO3bsQ3CAAwAQYJShOFYJbuEUWA4WiZAX2CJFHcDWNbLrZfteF747vrvBc5OoCBQECgIFAQKAgWBgkBBoCBQECgIFAQKAgWBgkBBoCBQECgIFAQKAoV1atB7v0+NmnJ7vH4f4oKCQEGgIFAQKAgUBAoCBYGCQEGgIFAQKAgUBAoCBYGCQEGgIFAQKAgUBAoCBYGCQEGgIFAQKAgUBAoCBYGCQEGgIFAQKAgUBAoCBYGCQEGgIFAQKAgUBAoChbGHupHvtRNyQUGgIFAQKAgUBAoCBYGCQEGgIFAQKAgUBAoCBYGCQEGgIFAQKAgUBAof18cGXS9HphoAAAAASUVORK5CYII=";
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
function totp(secret: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const start = hmac[hmac.length - 1] & 0xf;
  return String((hmac.readUInt32BE(start) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const run = Date.now();
const email = `directrice.${run}@example.org`;
const ORG = `Institut Santé ${run}`;
const TITLE = `Rapport vérifié ${run}`;
const OTHER = `Rapport non vérifié ${run}`;
let page: Page;
let orgId = "";

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
});
test.afterAll(async () => {
  await page.close();
});

test("le propriétaire d'une équipe demande la vérification", async () => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Nom complet").fill("Grace Ilunga");
  await page.getByLabel("Pays").selectOption("CD");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app$/);

  // Organisation d'équipe et deux publications déjà en ligne (l'une d'une autre équipe).
  const user = sql(`select id from public.profiles where email = '${email}'`);
  orgId = sql(`insert into public.organizations (kind, name, slug) values ('team', '${ORG}', 'institut-${run}') returning id`).split("\n")[0];
  sql(`insert into public.organization_members (org_id, user_id, role) values ('${orgId}', '${user}', 'owner')`);
  const otherOrg = sql(`insert into public.organizations (kind, name, slug) values ('team', 'Autre équipe ${run}', 'autre-${run}') returning id`).split("\n")[0];
  for (const [org, title] of [
    [orgId, TITLE],
    [otherOrg, OTHER],
  ]) {
    sql(`insert into public.publications (org_id, title, visibility, access, status, completeness, row_count, column_count, storage_path, published_at, created_by)
         values ('${org}', '${title}', 'public', 'read', 'published', 97, 120, 8, 'org/${org}/publications/x/report.pdf', now(), '${user}')`);
  }

  await page.goto("/app/organisation");
  await page.getByRole("tab", { name: "Réglages" }).click();
  const card = page.getByTestId("org-verification");
  await expect(card.getByText("Mention spéciale sur toutes vos publications, même déjà en ligne")).toBeVisible();
  // Sans logo, pas de demande possible (exigé par la base aussi).
  await expect(card.getByText(/Ajoutez d'abord le logo de l'organisation/)).toBeVisible();
  await expect(card.getByRole("button", { name: "Demander la vérification" })).toHaveCount(0);
  await card.getByLabel("Logo de l'organisation").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from(LOGO_PNG, "base64") });
  await expect(page.getByText("Logo enregistré.")).toBeVisible();
  await expect(card.getByRole("img", { name: `Logo de ${ORG}` })).toBeVisible();
  await card.getByRole("button", { name: "Demander la vérification" }).click();
  await card.getByLabel("Nom légal complet").fill(`${ORG} ASBL`);
  await card.getByLabel("Type de structure").selectOption("research_institute");
  await card.getByLabel("Pays d'enregistrement").selectOption("CD");
  await card.getByLabel(/N° d'enregistrement/).fill("RCCM-KIN-2026-001");
  await card.getByLabel("Site web officiel").fill("https://institut.example.org");
  await card.getByLabel(/E-mail de contact/).fill("direction@institut.example.org");
  await card.getByLabel("Votre fonction dans la structure").fill("Directrice");
  await card.getByLabel(/Lien vers une preuve/).fill("https://registre.example.org/institut");
  await card.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(card.getByText(/Demande en cours d'examen/)).toBeVisible();
  expect(sql(`select status from public.organization_verifications where org_id = '${orgId}'`)).toBe("pending");
});

test("l'équipe Moko examine et vérifie dans /admin", async () => {
  sql(`insert into public.platform_admins (user_id, role) select id, 'support' from public.profiles where email = '${email}'`);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Commencer" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await page.getByLabel("Code à 6 chiffres").fill(totp(secret));
  await page.getByRole("button", { name: "Valider" }).click();

  await page.getByRole("tab", { name: /Vérifications/ }).click();
  const review = page.getByTestId("verification-review");
  const request = review.getByRole("listitem").filter({ hasText: `${ORG} ASBL` });
  await expect(request).toBeVisible();
  await expect(request.getByRole("img", { name: `Logo de ${ORG}` })).toBeVisible();
  await expect(request.getByText("Institut de recherche")).toBeVisible();
  await expect(request.getByRole("link", { name: "https://registre.example.org/institut" })).toHaveAttribute("rel", /noopener/);
  // Refus sans motif : impossible.
  await request.getByRole("button", { name: "Refuser" }).click();
  await expect(page.getByText(/Écrivez le motif/)).toBeVisible();
  await request.getByRole("button", { name: "Vérifier l'organisation" }).click();
  await expect(page.getByText(`« ${ORG} » est vérifiée.`)).toBeVisible();
  expect(sql(`select verified_at is not null from public.organizations where id = '${orgId}'`)).toBe("t");
});

test("badge sur l'organisation, mention et filtre dans les publications", async ({ browser }) => {
  await page.goto("/app/organisation");
  await expect(page.getByRole("heading", { level: 1 }).getByText("Organisation vérifiée")).toBeVisible();
  await page.getByRole("tab", { name: "Réglages" }).click();
  await expect(page.getByTestId("org-verification").getByText(/est vérifiée depuis le/)).toBeVisible();

  // Visiteur sans compte.
  const visitor = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await visitor.goto("/publications");
  const verifiedCard = visitor.getByRole("listitem").filter({ hasText: TITLE });
  await expect(verifiedCard.getByText("Organisation vérifiée")).toBeVisible();
  await expect(visitor.getByRole("listitem").filter({ hasText: OTHER }).getByText("Organisation vérifiée")).toHaveCount(0);
  // Recherche : sans accents ni casse, tous les mots, dans le titre comme dans l'organisation.
  const search = visitor.getByRole("searchbox", { name: "Rechercher une publication" });
  await search.fill(`NON VERIFIE ${run}`);
  await expect(visitor.getByRole("listitem").filter({ hasText: OTHER })).toBeVisible();
  await expect(verifiedCard).toHaveCount(0);
  await expect(visitor.getByTestId("publication-search-count")).toContainText("1 résultat(s)");
  await search.fill(`institut sante ${run}`);
  await expect(verifiedCard).toBeVisible();
  await search.fill("zzqx-introuvable");
  await expect(visitor.getByText("Aucune publication ne correspond à « zzqx-introuvable »")).toBeVisible();
  await search.fill("");
  await visitor.getByLabel("Seulement les organisations vérifiées").check();
  await expect(visitor.getByRole("listitem").filter({ hasText: OTHER })).toHaveCount(0);
  await expect(verifiedCard).toBeVisible();
  await verifiedCard.getByRole("link", { name: TITLE }).click();
  await expect(visitor.getByTestId("verified-publisher")).toContainText(`l'équipe Moko a contrôlé l'identité de « ${ORG} »`);

  // Accueil : logo de l'organisation vérifiée et dernières publications, inscription en avant.
  await visitor.goto("/");
  await expect(visitor.getByRole("link", { name: "Créer un compte gratuit" })).toHaveAttribute("href", "/login");
  await expect(visitor.getByRole("main").getByRole("link", { name: "Se connecter" })).toHaveAttribute("href", "/login");
  const partners = visitor.getByRole("region", { name: "Ils travaillent avec Moko" });
  const logo = partners.getByRole("img", { name: `Logo de ${ORG}` });
  await expect(logo).toBeVisible();
  // Image réellement chargée (politique de sécurité du contenu comprise).
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(visitor.getByRole("region", { name: "Dernières publications" }).getByRole("link", { name: TITLE })).toBeVisible();
  await visitor.close();
});

test("console : le pied de page public se règle dans « Site public »", async ({ browser }) => {
  sql(`update public.platform_admins set role = 'superadmin' where user_id = (select id from public.profiles where email = '${email}')`);
  await page.goto("/admin");
  await page.getByRole("tab", { name: "Site public" }).click();
  await page.getByLabel("E-mail de contact").fill(`contact.${run}@example.org`);
  await page.getByLabel("Téléphone").fill("+243 81 000 0000");
  await page.getByRole("textbox", { name: "LinkedIn" }).fill("https://www.linkedin.com/company/dataclira");
  await page.getByRole("button", { name: "Ajouter un lien" }).click();
  await page.getByLabel("Libellé 1").fill("Blog");
  await page.getByLabel("Adresse 1").fill("https://blog.example.org");
  await page.getByRole("button", { name: "Enregistrer et publier" }).click();
  await expect(page.getByText("Pied de page enregistré : il est en ligne.")).toBeVisible();
  expect(sql(`select contact_email from public.site_settings`)).toBe(`contact.${run}@example.org`);

  const visitor = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await visitor.goto("/");
  const footer = visitor.getByRole("contentinfo");
  await expect(footer.getByRole("link", { name: `contact.${run}@example.org` })).toHaveAttribute("href", `mailto:contact.${run}@example.org`);
  await expect(footer.getByRole("link", { name: "+243 81 000 0000" })).toHaveAttribute("href", "tel:+243810000000");
  await expect(footer.getByRole("link", { name: "LinkedIn (nouvel onglet)" })).toHaveAttribute("href", "https://www.linkedin.com/company/dataclira");
  await expect(footer.getByRole("link", { name: "Blog" })).toHaveAttribute("rel", /noopener/);
  await expect(footer.getByRole("link", { name: "Conditions d'utilisation" })).toBeVisible();
  await visitor.close();
});
