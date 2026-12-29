/**
 * Conditions acceptées avant tout compte, modules de l'accueil (connexion → nouveau projet →
 * projet courant), budget d'un projet sans collecte. Supabase local requis :
 *   E2E_SUPABASE_LOCAL=1 npx playwright test e2e/modules-budget-local-stack.spec.ts --trace off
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
const email = `sans-collecte.${run}@example.org`;
const PROJECT = `Archives ${run}`;
let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
});
test.afterAll(async () => {
  await page.close();
});

const moduleLink = (name: string) => page.locator("#modules").getByRole("link", { name });

test("conditions : aucun compte créé sans la case cochée", async () => {
  await page.goto("/");
  await moduleLink("Rapports & exports").click();
  await page.waitForURL(/\/login\?next=/);
  const terms = page.getByRole("checkbox", { name: /^J.accepte/ });
  await expect(terms).not.toBeChecked();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await expect(terms).toBeFocused();
  await page.getByRole("button", { name: "Continuer avec Google" }).click();
  await expect(page).toHaveURL(/\/login/);
  expect(sql(`select count(*) from auth.users where email = '${email}'`)).toBe("0");
  await page.screenshot({ path: "test-results/terms.png" });
  await terms.check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  expect(sql(`select (raw_user_meta_data ->> 'terms_version') || '|' || (raw_user_meta_data ? 'terms_accepted_at') from auth.users where email = '${email}'`)).toBe("2026-12-15|true");
});

test("module sans projet : nouveau projet ; avec projet : ce module du projet courant", async () => {
  await page.getByLabel("Nom complet").fill("Awa Diallo");
  await page.getByLabel("Pays").selectOption("SN");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app\/onboarding$/);

  await page.getByRole("textbox", { name: "Nom du projet" }).fill(PROJECT);
  await page.locator("#file").setInputFiles({ name: "archives.csv", mimeType: "text/csv", buffer: Buffer.from("id,age\n1,30\n2,41\n3,28\n") });
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/, { timeout: 60_000 });

  const steps = page.getByRole("navigation", { name: "Étapes du projet" });
  for (const [title, step] of [["Rapports & exports", "Rédacteur"], ["Open Science", "Traducteur code"], ["Dictionnaire et contrôles", "Dictionnaire"]]) {
    await page.goto("/");
    await moduleLink(title).click();
    await page.waitForURL(/\/app\/projects\/[^/]+$/);
    await expect(steps.getByRole("button", { name: step, exact: true })).toHaveAttribute("aria-current", "page");
  }
});

test("budget : projet resté sur l'appareil, sans enquête ni données envoyées", async () => {
  await page.getByRole("link", { name: "Budget", exact: true }).click();
  await expect(page.getByText(`« ${PROJECT} » est sur cet appareil.`, { exact: false })).toBeVisible();
  await page.getByLabel("Devise du projet").selectOption("CDF");
  await page.getByRole("button", { name: "Ouvrir le budget" }).click();
  await expect(page.getByText("Budget ouvert.")).toBeVisible();
  await page.getByRole("tab", { name: "Budget et dépenses" }).click();
  await expect(page.getByLabel("Enquête", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel(/Agent de terrain/)).toHaveCount(0);
  const plan = page.getByRole("form", { name: "Ajouter une prévision" });
  await plan.getByLabel("Poste").fill("Numérisation des dossiers");
  await expect(plan.getByLabel("Unité 1").locator("optgroup").first().locator("option")).toHaveText(["Personne", "Forfait", "Litre", "Pièce"]);
  await expect(plan.getByLabel("Coût unitaire")).toBeVisible();
  await plan.getByLabel("Fréquence 1").fill("12");
  await plan.getByLabel("Fréquence 2").fill("20");
  await plan.getByLabel("Unité 2").selectOption({ label: "jours" });
  await plan.getByLabel("Coût unitaire").fill("15");
  await expect(plan.getByText(/12 personnes × 20 jours × 15,00.CDF\. Coût total : 3.600,00.CDF/)).toBeVisible();
  await plan.getByRole("button", { name: "Ajouter la prévision" }).click();
  await expect(page.getByRole("cell", { name: "Numérisation des dossiers", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: /^12 personnes × 20 jours × 15,00/ })).toBeVisible();
  await plan.getByLabel("Poste").fill("Scanner");
  await plan.getByLabel("Unité 1").selectOption("Pièce");
  await plan.getByLabel("Unité 2").selectOption("forfaits");
  await plan.getByLabel("Fréquence 2").fill("2");
  await plan.getByLabel("Coût unitaire").fill("200");
  await plan.getByRole("button", { name: "Ajouter la prévision" }).click();
  await expect(page.getByRole("cell", { name: /^1 pièce × 2 forfaits × 200,00/ })).toBeVisible();
  await page.screenshot({ path: "test-results/budget-no-survey.png", fullPage: true });
  // Une dépense reprend l'unité de sa prévision.
  const expense = page.getByRole("form", { name: "Enregistrer une dépense" });
  await expense.getByLabel("Prévision (facultatif)").selectOption({ label: "Scanner" });
  await expect(expense.getByLabel("Catégorie").locator("option:checked")).toHaveText("Pièce");
  // Export grisé : la bulle s'affiche sur le bouton, pas sur la zone qui l'entoure.
  const exportCsv = page.getByRole("button", { name: "Exporter les dépenses (CSV)" });
  await expect(exportCsv).toBeDisabled();
  await exportCsv.scrollIntoViewIfNeeded();
  const box = (await exportCsv.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole("tooltip")).toContainText("Disponible dès la première dépense enregistrée");
  await page.screenshot({ path: "test-results/budget-export-tip.png" });
  await page.mouse.move(box.x - 400, box.y + box.height / 2);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 800 });
  await plan.screenshot({ path: "test-results/budget-form-phone.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.setViewportSize({ width: 1280, height: 900 });
  expect(sql(`select count(*) || '|' || (select count(*) from public.datasets d join public.research_projects q on q.id = d.project_id where q.name = '${PROJECT}') from public.research_projects where name = '${PROJECT}'`)).toBe("1|0");

  // Envoyé plus tard dans le cloud : les données rejoignent le même projet.
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: /pas encore sur cet appareil/ })).toHaveCount(0);
  await page.getByRole("listitem").filter({ hasText: PROJECT }).getByRole("button", { name: "Cloud", exact: true }).click();
  await expect(page.getByText("est maintenant dans le cloud.", { exact: false })).toBeVisible();
  expect(sql(`select count(*) from public.research_projects where name = '${PROJECT}'`)).toBe("1");
});

test("budget en anglais : libellés, unités et coût total", async () => {
  await page.evaluate(() => localStorage.setItem("dataclira.locale", "en"));
  await page.goto("/app/organisation?tab=budget");
  await page.getByLabel("Project", { exact: true }).selectOption({ label: PROJECT });
  await page.getByRole("tab", { name: "Budget and expenses" }).click();
  const plan = page.getByRole("form", { name: "Add a planned item" });
  const labels = await plan.locator("label").allInnerTexts();
  expect(labels.slice(0, 6)).toEqual(["Item", "Unit 1", "Frequency 1", "Unit 2", "Frequency 2", "Unit cost"]);
  await expect(plan.getByLabel("Unit 1").locator("optgroup").first().locator("option")).toHaveText(["Person", "Lump sum", "Litre", "Piece"]);
  await expect(plan.getByLabel("Unit 2").locator("option")).toHaveText(["days", "weeks", "months", "pieces", "lump sums"]);
  await plan.getByLabel("Frequency 1").fill("12");
  await plan.getByLabel("Frequency 2").fill("20");
  await plan.getByLabel("Unit cost").fill("15");
  await expect(plan.getByText(/12 people × 20 days × .*Total cost: .*3,600/)).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Total cost" })).toBeVisible();
  await page.screenshot({ path: "test-results/budget-english.png", fullPage: true });
  await page.evaluate(() => localStorage.setItem("dataclira.locale", "fr"));
});

test("budget : nouveau projet créé avec un nom seulement", async () => {
  await page.goto("/app/organisation?tab=budget");
  await page.getByRole("button", { name: "Nouveau projet", exact: true }).click();
  await page.getByLabel("Nom du projet").fill(`Revue ${run}`);
  await page.getByRole("button", { name: "Créer et ouvrir le budget" }).click();
  await expect(page.getByRole("tab", { name: "Pilotage" })).toBeVisible();
  await expect(page.getByLabel("Projet", { exact: true }).locator("option:checked")).toHaveText(`Revue ${run}`);
});
