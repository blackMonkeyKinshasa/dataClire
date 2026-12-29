/**
 * Suivi de patients (ADR 0035), contre un Supabase local : patients et visites passées
 * importés d'un fichier, réglages (rythme, variable suivie), retards, évolution de la
 * cohorte, choix du patient et inscription d'un nouveau patient sur le téléphone de
 * l'infirmière, historique du patient.
 *
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3103 npx playwright test e2e/follow-up-local-stack.spec.ts --trace off
 */
import { execFileSync } from "node:child_process";
import { devices, expect, test, type Page } from "@playwright/test";

const DB = process.env.E2E_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

test.skip(!process.env.E2E_SUPABASE_LOCAL, "Supabase local requis (E2E_SUPABASE_LOCAL=1)");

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

async function addEnumerator(page: Page, name: string) {
  await page.getByLabel("Nom de l'enquêteur").fill(name);
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(page.getByTestId("enumerator-code")).toContainText(`Accès de ${name}`);
  return (await page.getByTestId("enumerator-code-value").innerText()).trim();
}

test("suivi de patients : import, retards, évolution, visites sur le téléphone", async ({ page, browser, baseURL }) => {
  test.setTimeout(300_000);
  const run = Date.now();
  const email = `suivi.${run}@example.org`;
  const title = `Suivi diabète ${run.toString(36)}`;
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Nom complet").fill("Docteure Suivi");
  await page.getByLabel("Institution / laboratoire").fill(`Clinique ${run}`);
  await page.getByLabel("Pays").selectOption("CD");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app$/);
  await page.goto("/app/collect");
  await page.getByLabel("Nom du projet").fill(`Diabète ${run}`);
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await page.getByLabel("Nouvelle enquête").fill(title);
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await page.waitForURL(/\/app\/collect\/[0-9a-f-]{36}$/);
  const surveyUrl = page.url();
  const surveyId = surveyUrl.split("/").at(-1)!;
  await page.locator("#add-question-type").selectOption("decimal");
  await page.getByRole("button", { name: "Ajouter une question" }).click();
  await page.getByTestId("question-row").nth(0).getByLabel("Texte de la question").fill("Glycémie");
  await expect(page.getByText("Brouillon enregistré")).toBeVisible();
  await page.getByRole("button", { name: "Publier la version 1" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publier", exact: true }).click();
  await expect(page.getByText("Le questionnaire publié est à jour.")).toBeVisible();
  const question = sql(`select definition -> 'questions' -> 0 ->> 'name' from public.survey_versions where survey_id = '${surveyId}'`);
  await page.getByRole("link", { name: "Toutes les enquêtes" }).click();
  const marieCode = await addEnumerator(page, "Marie");

  // 1. Réglages : suivi activé, une visite tous les 30 jours, glycémie suivie.
  await page.goto(`${surveyUrl}?vue=suivi`);
  await expect(page.getByText("Aucun patient pour l'instant")).toBeVisible();
  const settings = page.getByTestId("follow-up-settings");
  await settings.getByLabel("Suivi de patients activé pour cette enquête").check();
  await settings.getByLabel("Une visite tous les (jours)").fill("30");
  await settings.getByLabel("Glycémie").check();
  await settings.getByRole("button", { name: "Enregistrer les réglages" }).click();
  await expect(page.getByText("Réglages du suivi enregistrés.")).toBeVisible();

  // 2. Import : une ligne par visite, trois patients, six visites passées.
  const file = [
    `code;nom;sexe;infirmiere;date_visite;${question}`,
    "P001;Mbuyi;F;Marie;01/06/2026;2,1",
    "P001;Mbuyi;F;Marie;05/07/2026;1,8",
    "P002;Kalala;M;;01/08/2026;1,9",
    "P002;Kalala;M;;03/09/2026;1,5",
    "P003;Ngalula;F;;01/10/2026;2,4",
    "P003;Ngalula;F;;02/11/2026;2,0",
  ].join("\n");
  await page
    .getByTestId("follow-up-import")
    .getByLabel("Choisir le fichier")
    .setInputFiles({ name: "patients.csv", mimeType: "text/csv", buffer: Buffer.from(file) });
  const preview = page.getByTestId("follow-up-preview");
  await expect(preview).toContainText("3 patient(s), 6 visite(s) passée(s)");
  await expect(preview).toContainText("valeur de visite");
  await page.getByRole("button", { name: "Importer 3 patient(s)" }).click();
  await expect(page.getByText("3 patient(s) ajouté(s), 0 mis à jour, 6 visite(s) passée(s) importée(s).")).toBeVisible();

  // 3. Retards et évolution : les trois patients ont dépassé leurs 30 jours.
  const tiles = page.getByTestId("follow-up-tiles");
  await expect(tiles).toContainText("Patients suivis3");
  await expect(tiles).toContainText("En retard de visite3");
  await expect(page.getByTestId("follow-up-chart")).toBeVisible();
  await expect(page.getByTestId("follow-up-evolution")).toContainText("En baisse");
  const list = page.getByTestId("follow-up-list");
  await expect(list.locator("tbody tr")).toHaveCount(3);
  await expect(list.locator("tbody tr").filter({ hasText: "P001" })).toContainText("Marie");
  await page.screenshot({ path: "test-results/follow-up-researcher.png", fullPage: true });

  // 4. Téléphone de Marie : visite de P001, puis un nouveau patient.
  const context = await browser.newContext({ ...devices["Pixel 7"], baseURL, locale: "fr-FR" });
  const phone = await context.newPage();
  await phone.goto("/collect");
  await phone.getByLabel("Votre code d'accès").fill(marieCode);
  await phone.getByRole("button", { name: "Se connecter" }).click();
  await expect(phone.getByText(title)).toBeVisible();
  await phone.getByRole("button", { name: `Nouvelle fiche : ${title}` }).click();
  await expect(phone.getByRole("heading", { name: "Quel patient ?" })).toBeVisible();
  await expect(phone.getByTestId("case-list").getByRole("button")).toHaveCount(3);
  await expect(phone.getByTestId("case-list")).toContainText("En retard");
  await phone.getByTestId("case-list").getByRole("button", { name: /P001/ }).click();
  await expect(phone.getByTestId("patient-banner")).toContainText("P001 · Mbuyi");
  await expect(phone.getByTestId("patient-banner")).toContainText("Glycémie 1,8");
  await phone.getByLabel("Glycémie").fill("1,4");
  await phone.getByRole("button", { name: "Suivante" }).click();
  await phone.getByRole("button", { name: "Terminer la fiche" }).click();

  await phone.getByRole("button", { name: `Nouvelle fiche : ${title}` }).click();
  await phone.getByRole("button", { name: "Inscrire un nouveau patient" }).click();
  await phone.getByLabel("Code du patient").fill("N-001");
  await phone.getByLabel("Nom (facultatif)").fill("Ilunga");
  await phone.getByRole("button", { name: "Commencer la visite" }).click();
  await expect(phone.getByTestId("patient-banner")).toContainText("N-001 · Ilunga (nouveau)");
  await phone.getByLabel("Glycémie").fill("1,3");
  await phone.getByRole("button", { name: "Suivante" }).click();
  await phone.getByRole("button", { name: "Terminer la fiche" }).click();
  await phone.screenshot({ path: "test-results/follow-up-phone.png" });
  await phone.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(phone.getByText("Envoyées et confirmées (2)")).toBeVisible();
  expect(
    sql(
      `select string_agg(c.code || ':' || sub.status, ',' order by c.code) from public.submissions sub join public.follow_up_cases c on c.id = sub.case_id where sub.survey_id = '${surveyId}'`,
    ),
  ).toBe("N-001:received,P001:received");
  expect(sql(`select label || ':' || (agent_id is not null) from public.follow_up_cases where survey_id = '${surveyId}' and code = 'N-001'`)).toBe(
    "Ilunga:true",
  );

  // Après synchronisation, le nouveau patient est dans la liste du téléphone.
  await phone.getByRole("button", { name: `Nouvelle fiche : ${title}` }).click();
  await expect(phone.getByTestId("case-list").getByRole("button")).toHaveCount(4);
  await context.close();

  // 5. Chercheur : P001 à jour, son historique avec la visite du téléphone.
  await page.reload();
  await expect(tiles).toContainText("Patients suivis4");
  await expect(tiles).toContainText("En retard de visite2");
  await list.getByRole("button", { name: /P001/ }).click();
  const detail = page.getByTestId("follow-up-case");
  await expect(detail).toContainText("À jour");
  await expect(detail.locator("tbody tr")).toHaveCount(3);
  await expect(detail.locator("tbody tr").first()).toContainText("Marie");
  await expect(detail.locator("tbody tr").first()).toContainText("1,4");
  await page.screenshot({ path: "test-results/follow-up-case.png", fullPage: true });

  // 6. Données reçues : la colonne _patient regroupe les visites.
  expect(sql(`select count(*) from public.submissions where survey_id = '${surveyId}' and case_id is null`)).toBe("0");
});
