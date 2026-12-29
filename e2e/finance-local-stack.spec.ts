/**
 * Gestion financière (ADR 0021) contre un Supabase local : calendrier et seuil
 * d'approbation, bailleur et échéancier, prévisions financées et étalées, dépense
 * engagée puis payée, approbation par un autre administrateur, alertes, rapports.
 *
 * Ignoré par défaut. Lancer avec l'application configurée sur le Supabase local :
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/finance-local-stack.spec.ts --trace off
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";

const DB = process.env.E2E_DB_URL ?? "postgresql://postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

test.skip(!process.env.E2E_SUPABASE_LOCAL, "Supabase local requis (E2E_SUPABASE_LOCAL=1)");
test.describe.configure({ mode: "serial" });

/** Petit logo PNG (dégradé) pour l'en-tête des rapports. */
function logoPng(width = 120, height = 40) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) rows.set([20, 120 + y * 2, 140 + x], y * (width * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

function sql(query: string) {
  return execFileSync("psql", [DB, "-v", "ON_ERROR_STOP=1", "-Atc", query], { encoding: "utf8" }).trim();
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
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Nom complet").fill(name);
  await page.getByLabel("Pays").selectOption("CD");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app$/);
}

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const run = Date.now();
const email = `daf.${run}@example.org`;
const ORG = `Labo Finances ${run}`;
let page: Page;
let orgId = "";
let projectId = "";
let ownerId = "";

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
});
test.afterAll(async () => {
  await page.close();
});

test("financement, planification, dépenses engagées et approuvées, alertes", async () => {
  await signIn(page, email, "Grâce Mbuyi");
  ownerId = sql(`select id from public.profiles where email = '${email}'`);
  orgId = sql(`insert into public.organizations (kind, name, slug, plan) values ('team', '${ORG}', 'finances-${run}', 'team') returning id`).split("\n")[0];
  sql(`
    insert into public.organization_members (org_id, user_id, role) values ('${orgId}', '${ownerId}', 'owner');
    insert into auth.users (id, email, last_sign_in_at) values (gen_random_uuid(), 'jules.${run}@example.org', now());
    insert into public.organization_members (org_id, user_id, role)
      select '${orgId}', id, 'admin' from public.profiles where email = 'jules.${run}@example.org';
  `);
  projectId = sql(`insert into public.research_projects (org_id, name) values ('${orgId}', 'SMART Kasaï') returning id`).split("\n")[0];

  await page.goto("/app/organisation");
  await page.getByLabel("Espace", { exact: true }).selectOption({ label: `${ORG} · Propriétaire` });
  await page
    .getByRole("tablist", { name: "Sections du tableau de bord" })
    .getByRole("tab", { name: /^Budget/ })
    .click();
  await page.getByLabel("Devise du projet").selectOption("USD");
  await page.getByRole("button", { name: "Ouvrir le budget" }).click();
  await expect(page.getByText("Budget ouvert.")).toBeVisible();
  const tabs = page.getByRole("tablist", { name: "Gestion financière du projet" });

  // Calendrier et seuil d'approbation.
  await tabs.getByRole("tab", { name: "Planification" }).click();
  const rules = page.getByRole("form", { name: "Calendrier et règles du projet" });
  await rules.getByLabel("Début du projet").fill(day(-60));
  await rules.getByLabel("Fin du projet").fill(day(120));
  await rules.getByLabel("Seuil d'approbation (USD)").fill("1000");
  await rules.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Planification enregistrée.")).toBeVisible();

  // Bailleur et échéancier : une tranche reçue, une en retard.
  await tabs.getByRole("tab", { name: /^Financement/ }).click();
  const source = page.getByRole("form", { name: "Ajouter une source de financement" });
  await source.getByLabel("Bailleur ou financeur").fill("Fondation Santé Plus");
  await source.getByLabel("Montant accordé").fill("10 000");
  await source.getByLabel("Frais de gestion autorisés (%)").fill("7");
  await source.getByLabel("N° de convention (facultatif)").fill("CONV-2027-014");
  await source.getByRole("button", { name: "Ajouter la source" }).click();
  await expect(page.getByText("Source de financement ajoutée.")).toBeVisible();
  const tranche = page.getByRole("form", { name: "Ajouter un versement à l'échéancier" });
  await tranche.getByLabel("Libellé").fill("Tranche 1 (60 %)");
  await tranche.getByLabel("Date attendue").fill(day(-55));
  await tranche.getByLabel("Montant").fill("6000");
  await tranche.getByLabel("Déjà reçu à cette date").check();
  await tranche.getByRole("button", { name: "Ajouter le versement" }).click();
  await expect(page.getByText("Versement reçu enregistré.")).toBeVisible();
  await tranche.getByLabel("Libellé").fill("Tranche 2 (40 %)");
  await tranche.getByLabel("Date attendue").fill(day(-5));
  await tranche.getByLabel("Montant").fill("4000");
  await tranche.getByRole("button", { name: "Ajouter le versement" }).click();
  await expect(page.getByText("Versement ajouté à l'échéancier.")).toBeVisible();
  const card = page.getByRole("article", { name: "Fondation Santé Plus" });
  await expect(card.getByText("En retard")).toBeVisible();
  await expect(card.getByText(/frais de gestion ≤ 7 %/)).toBeVisible();

  // Prévisions financées et étalées ; dépense engagée puis payée.
  await tabs.getByRole("tab", { name: "Budget et dépenses" }).click();
  const line = page.getByRole("form", { name: "Ajouter une prévision" });
  await line.getByLabel("Poste").fill("Enquêteurs : 10 × 800");
  await line.getByLabel("Unité 1").selectOption({ label: "Salaires" });
  await line.getByLabel("Fréquence 1").fill("10");
  await line.getByLabel("Coût unitaire").fill("800");
  await line.getByLabel("Financé par").selectOption({ label: "Fondation Santé Plus" });
  await line.getByRole("button", { name: "Ajouter la prévision" }).click();
  await expect(page.getByText("Prévision ajoutée.")).toBeVisible();
  await line.getByLabel("Poste").fill("Carburant");
  await line.getByLabel("Unité 1").selectOption({ label: "Transport et carburant" });
  await line.getByLabel("Fréquence 1").fill("1");
  await line.getByLabel("Coût unitaire").fill("2000");
  await line.getByLabel("Financé par").selectOption({ label: "Fondation Santé Plus" });
  await line.getByLabel("Décaissé à partir du").fill(day(-30));
  await line.getByLabel("Jusqu'au").fill(day(30));
  await line.getByRole("button", { name: "Ajouter la prévision" }).click();
  await expect(page.getByText("Prévision ajoutée.").first()).toBeVisible();

  const expense = page.getByRole("form", { name: "Enregistrer une dépense" });
  await expense.getByLabel("Libellé").fill("Paie mois 1");
  await expense.getByLabel("Montant (USD)").fill("2500");
  await expense.getByLabel("Date").fill(day(-20));
  await expense.getByLabel("Catégorie").selectOption({ label: "Salaires" });
  await expense.getByLabel("Prévision (facultatif)").selectOption({ label: "Enquêteurs : 10 × 800" });
  await expense.getByLabel("Statut").selectOption("committed");
  await expense.getByRole("button", { name: "Enregistrer la dépense" }).click();
  await expect(page.getByText("Dépense enregistrée.")).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "Paie mois 1" });
  await expect(row.getByText("Engagée")).toBeVisible();
  // Source héritée de la prévision.
  expect(
    sql(
      `select f.name from public.project_expenses e join public.funding_sources f on f.id = e.funding_id where e.project_id = '${projectId}' and e.label = 'Paie mois 1'`,
    ),
  ).toBe("Fondation Santé Plus");
  await row.getByRole("button", { name: "Marquer payée : Paie mois 1" }).click();
  await expect(page.getByText("Dépense marquée payée.")).toBeVisible();
  // Au-dessus du seuil, saisie par moi : je ne peux pas l'approuver moi-même.
  await expect(row.getByText("À approuver")).toBeVisible();
  await expect(row.getByRole("button", { name: /^Approuver/ })).toHaveCount(0);

  // Dépense saisie par Jules (administrateur) : je peux l'approuver.
  sql(`insert into public.project_expenses (org_id, project_id, category, label, amount, spent_on, created_by)
       select '${orgId}', '${projectId}', 'transport', 'Location véhicule', 1200, '${day(-10)}', id from public.profiles where email = 'jules.${run}@example.org'`);
  await page.reload();
  await page.getByLabel("Espace", { exact: true }).selectOption({ label: `${ORG} · Propriétaire` });
  await page
    .getByRole("tablist", { name: "Sections du tableau de bord" })
    .getByRole("tab", { name: /^Budget/ })
    .click();
  await expect(tabs.getByRole("tab", { name: /^Pilotage/ })).toHaveAttribute("aria-selected", "true");

  const alerts = page.getByTestId("finance-alerts");
  await expect(alerts.getByText("Versement en retard : Fondation Santé Plus")).toBeVisible();
  await expect(alerts.getByText("Dépenses à approuver")).toBeVisible();
  await expect(alerts.getByText("Dépenses sans justificatif")).toBeVisible();
  await expect(alerts.getByText(/Action : Relancer le bailleur/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Indicateurs de pilotage" }).getByText("Trésorerie")).toBeVisible();
  await page.screenshot({ path: "test-results/finance-pilotage.png", fullPage: true });
  // Message d'explication du budget : refermable, ne revient pas.
  await page.getByTestId("budget-hint").getByRole("button", { name: "J'ai compris" }).click();
  await expect(page.getByTestId("budget-hint")).toHaveCount(0);
  const projectBox = await page.getByLabel("Projet", { exact: true }).boundingBox();
  expect(projectBox!.height).toBe(40);
  expect(projectBox!.width).toBeGreaterThanOrEqual(300);

  await tabs.getByRole("tab", { name: "Budget et dépenses" }).click();
  const jules = page.getByRole("row").filter({ hasText: "Location véhicule" });
  await jules.getByRole("button", { name: "Approuver : Location véhicule" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Approuver" }).click();
  await expect(page.getByText("Dépense approuvée.")).toBeVisible();
  await expect(jules.getByText("Approuvée")).toBeVisible();
  expect(sql(`select approved_by from public.project_expenses where project_id = '${projectId}' and label = 'Location véhicule'`)).toBe(ownerId);
  expect(sql(`select count(*) from public.audit_logs where org_id = '${orgId}' and action = 'budget.expense_approved'`)).toBe("1");

  await tabs.getByRole("tab", { name: "Planification" }).click();
  await expect(page.getByTestId("cashflow-table").getByText("(en cours)")).toBeVisible();
  await page.screenshot({ path: "test-results/finance-planification.png", fullPage: true });
});

test("rapports : bailleur (Word), gestion complète (Excel), portefeuille", async () => {
  const tabs = page.getByRole("tablist", { name: "Gestion financière du projet" });
  await tabs.getByRole("tab", { name: "Rapports" }).click();

  await page.getByLabel(/Rapport financier au bailleur/).check();
  await expect(page.getByLabel("Source de financement", { exact: true })).toHaveValue(/.+/);
  const [word] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Word" }).click()]);
  expect(word.suggestedFilename()).toMatch(/^donor-smart-kasai-\d{4}-\d{2}-\d{2}\.docx$/);
  const docx = readFileSync((await word.path())!);
  expect(docx.subarray(0, 2).toString()).toBe("PK");
  const text = docx.toString("utf8");
  expect(text).toContain("Fondation Santé Plus");
  expect(text).toContain("CONV-2027-014");
  expect(text).toContain("Paie mois 1");
  expect(text).not.toContain("Location véhicule"); // non imputée au bailleur
  expect(text).not.toContain("word/media/logo.png");

  // Logo choisi pour le rapport, puis budget prévisionnel (Word) et apports / utilisations.
  await expect(page.getByText(/Aucun logo d'organisation/)).toBeVisible();
  await page.getByLabel("Choisir un logo").setInputFiles({ name: "logo-labo.png", mimeType: "image/png", buffer: logoPng() });
  await expect(page.getByRole("img", { name: "Logo du rapport" })).toBeVisible();
  await expect(page.getByLabel(/Ajouter ce logo \(logo-labo\.png\)/)).toBeChecked();
  await page.getByLabel(/^Budget prévisionnel/).check();
  await expect(page.getByLabel("Période", { exact: true })).toHaveCount(0);
  const [forecast] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Word" }).first().click()]);
  expect(forecast.suggestedFilename()).toMatch(/^forecast-smart-kasai-/);
  const forecastText = readFileSync((await forecast.path())!).toString("utf8");
  expect(forecastText).toContain("word/media/logo.png");
  expect(forecastText).toContain("Détail des postes");
  expect(forecastText).toContain("Sous-total");
  expect(forecastText).toContain("Plan de financement");

  await page.getByLabel(/^Apports et utilisations des fonds/).check();
  await page.getByLabel("Période", { exact: true }).selectOption("custom");
  await page.getByLabel(/^Au \(date d'arrêté\)/).fill(new Date().toISOString().slice(0, 10));
  await page.getByLabel("Source de financement", { exact: true }).selectOption({ label: "Fondation Santé Plus" });
  const [operations] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Word" }).first().click()]);
  const operationsText = readFileSync((await operations.path())!).toString("utf8");
  expect(operationsText).toContain("Apports et utilisations des fonds — Fondation Santé Plus");
  expect(operationsText).toContain("Solde de clôture");
  expect(operationsText).toContain("Paie mois 1");
  expect(operationsText).not.toContain("Location véhicule");
  await page.screenshot({ path: "test-results/finance-rapports-logo.png", fullPage: true });
  await page.getByLabel(/Ajouter ce logo/).uncheck();

  await page.getByLabel(/Rapport de gestion financière/).check();
  await page.getByLabel("Période", { exact: true }).selectOption("year");
  const [excel] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Excel" }).first().click()]);
  const xlsx = readFileSync((await excel.path())!).toString("utf8");
  expect(xlsx).toContain("Alertes et actions recommandées");
  expect(xlsx).toContain("Plan de trésorerie mensuel");
  await page.screenshot({ path: "test-results/finance-rapports.png", fullPage: true });

  const [portfolio] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("region", { name: "Portefeuille des projets" }).getByRole("button", { name: "Excel" }).click(),
  ]);
  expect(readFileSync((await portfolio.path())!).toString("utf8")).toContain("SMART Kasaï");
  expect(
    sql(
      `select count(*) from public.audit_logs where org_id = '${orgId}' and action like 'budget.funding_%' or (org_id = '${orgId}' and action like 'budget.tranche_%')`,
    ),
  ).toBe("3");
});
