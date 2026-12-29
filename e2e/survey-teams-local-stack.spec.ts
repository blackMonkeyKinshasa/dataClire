/**
 * Équipes de terrain par enquête (ADR 0019), contre un Supabase local : deux superviseurs
 * sur la même enquête, chacun avec ses enquêteurs ; un enquêteur change d'équipe ; le
 * téléphone de chaque superviseur ne montre que son équipe.
 *
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/survey-teams-local-stack.spec.ts --trace off
 */
import { execFileSync } from "node:child_process";
import { devices, expect, test, type Locator, type Page } from "@playwright/test";

const DB = process.env.E2E_DB_URL ?? "postgresql://postgres@127.0.0.1:54322/postgres";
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

/** Choisit l'option dont le texte commence par `text` (les options portent un pseudonyme ou une précision). */
async function pick(select: Locator, text: string) {
  const value = await select.locator("option").filter({ hasText: new RegExp(`^${text}`) }).first().getAttribute("value");
  await select.selectOption(value ?? "");
}

/** Texte complet de l'option qui commence par `text` (les options portent aussi le pseudonyme). */
async function optionLabel(page: Page, label: string, text: string) {
  return (await page.getByLabel(label).locator("option").filter({ hasText: new RegExp(`^${text}`) }).first().innerText()).trim();
}

async function addAgent(page: Page, kind: "enumerators" | "supervisors", name: string) {
  const label = kind === "supervisors" ? "Nom du superviseur" : "Nom de l'enquêteur";
  await page.getByLabel(label).fill(name);
  await page.getByRole("button", { name: kind === "supervisors" ? "Ajouter le superviseur" : "Ajouter", exact: true }).click();
  const box = page.getByTestId(kind === "supervisors" ? "supervisor-code" : "enumerator-code");
  await expect(box).toContainText(`Accès de ${name}`);
  return (await page.getByTestId(kind === "supervisors" ? "supervisor-code-value" : "enumerator-code-value").innerText()).trim();
}

test("deux superviseurs sur une enquête, chacun avec son équipe, suivie sur son téléphone", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const run = Date.now();
  const email = `equipes.${run}@example.org`;
  const projectName = `Équipes ${run}`;
  const title = `Ménages ${run.toString(36)}`;
  await page.setViewportSize({ width: 1280, height: 900 });

  // Compte chercheur et projet de collecte.
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Nom complet").fill("Chercheuse Équipes");
  await page.getByLabel("Institution / laboratoire").fill(`Labo Mbandaka ${run}`);
  await page.getByLabel("Pays").selectOption("CD");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app$/);
  await page.goto("/app/collect");
  await page.getByLabel("Nom du projet").fill(projectName);
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await expect(page.getByText(`Projet : ${projectName}`, { exact: false })).toBeVisible();

  // Enquête publiée.
  await page.getByLabel("Nouvelle enquête").fill(title);
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await page.waitForURL(/\/app\/collect\/[0-9a-f-]{36}$/);
  const surveyUrl = page.url();
  await page.locator("#add-question-type").selectOption("integer");
  await page.getByRole("button", { name: "Ajouter une question" }).click();
  await page.getByTestId("question-row").nth(0).getByLabel("Texte de la question").fill("Taille du ménage");
  await expect(page.getByText("Brouillon enregistré")).toBeVisible();
  await page.getByRole("button", { name: "Publier la version 1" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publier", exact: true }).click();
  await expect(page.getByText("Le questionnaire publié est à jour.")).toBeVisible();

  // Personnes de terrain : trois enquêteurs, deux superviseurs.
  await page.getByRole("link", { name: "Toutes les enquêtes" }).click();
  for (const name of ["Ali", "Ben", "Cléo"]) await addAgent(page, "enumerators", name);
  const samCode = await addAgent(page, "supervisors", "Sam");
  const tiaCode = await addAgent(page, "supervisors", "Tia");
  expect(sql(`select string_agg(role::text || ':' || left(pseudonym, 4), ',' order by display_name) from public.field_agents a
              join public.research_projects p on p.id = a.project_id where p.name = '${projectName}'`)).toBe(
    "enumerator:ENQ-,enumerator:ENQ-,enumerator:ENQ-,supervisor:SUP-,supervisor:SUP-",
  );

  // L'organisation choisit le superviseur de chaque enquêteur (ADR 0020) : Ali avec Sam, Cléo avec Tia.
  await page.reload();
  await page.getByLabel("Superviseur de Ali").selectOption({ label: await optionLabel(page, "Superviseur de Ali", "Sam") });
  await expect(page.getByText("Ali rejoint l'équipe de Sam")).toBeVisible();
  await page.getByLabel("Superviseur de Cléo").selectOption({ label: await optionLabel(page, "Superviseur de Cléo", "Tia") });
  await expect(page.getByLabel("Superviseur de Cléo").locator("option:checked")).toHaveText(/^Tia/);
  await page.screenshot({ path: "test-results/survey-teams-org.png", fullPage: true });

  // Onglet « Équipes » : Sam et Tia sur la même enquête.
  await page.goto(surveyUrl);
  await page.getByRole("tab", { name: "Équipes" }).click();
  const panel = page.getByTestId("teams-panel");
  await expect(panel.getByText("Aucun superviseur sur cette enquête")).toBeVisible();
  // Les trois enquêteurs ont l'enquête d'office : tous « sans superviseur ».
  await expect(page.getByTestId("no-team")).toContainText("Sans superviseur : 3 enquêteur(s)");
  await pick(panel.getByLabel("Ajouter un superviseur à l'enquête"), "Sam");
  await expect(page.getByText("Sam encadre maintenant cette enquête.")).toBeVisible();
  await pick(panel.getByLabel("Ajouter un superviseur à l'enquête"), "Tia");
  const sam = panel.getByRole("region", { name: "Équipe de Sam" });
  const tia = panel.getByRole("region", { name: "Équipe de Tia" });
  await expect(tia).toBeVisible();

  // Sam et Tia amènent leur équipe d'organisation ; Ben est ajouté à la main chez Sam, puis passe chez Tia.
  await expect(sam.getByTestId("team-member")).toHaveCount(1);
  await expect(sam.getByTestId("team-member")).toContainText("Ali");
  await expect(tia.getByTestId("team-member")).toContainText("Cléo");
  await pick(sam.getByLabel("Ajouter un enquêteur à l'équipe de Sam"), "Ben");
  await expect(sam.getByTestId("team-member")).toHaveCount(2);
  await expect(page.getByTestId("no-team")).toHaveCount(0);
  await pick(sam.getByLabel("Équipe de Ben"), "Équipe de Tia");
  await expect(page.getByText("Ben rejoint l'équipe de Tia.")).toBeVisible();
  await expect(sam.getByTestId("team-member")).toHaveCount(1);
  await expect(tia.getByTestId("team-member")).toHaveCount(2);
  expect(sql(`select string_agg(e.display_name || '>' || s.display_name, ',' order by e.display_name) from public.survey_assignments sa
              join public.surveys su on su.id = sa.survey_id join public.field_agents e on e.id = sa.agent_id
              join public.field_agents s on s.id = sa.supervisor_id where su.title = '${title}'`)).toBe("Ali>Sam,Ben>Tia,Cléo>Tia");

  // Fiches reçues (envoyées par les téléphones des enquêteurs) : comptées par équipe.
  sql(`insert into public.submissions (id, org_id, project_id, survey_id, version, agent_id, source, answers, payload, checksum, status)
       select gen_random_uuid(), su.org_id, su.project_id, su.id, 1, a.id, 'agent', '{"q":3}', '{}', md5(random()::text) || md5(random()::text), 'received'
       from public.surveys su join public.field_agents a on a.project_id = su.project_id
       cross join generate_series(1, case a.display_name when 'Ali' then 3 when 'Cléo' then 2 else 0 end)
       where su.title = '${title}' and a.role = 'enumerator'`);
  await page.reload();
  await page.getByRole("tab", { name: "Équipes" }).click();
  await expect(sam).toContainText("1 enquêteur(s) · 3 fiche(s)");
  await expect(tia).toContainText("2 enquêteur(s) · 2 fiche(s)");
  await page.screenshot({ path: "test-results/survey-teams.png", fullPage: true });

  // Téléphone de Sam : son équipe seulement.
  const phoneContext = await browser.newContext({ ...devices["Pixel 7"], baseURL, locale: "fr-FR" });
  const phone = await phoneContext.newPage();
  await phone.goto("/collect");
  await phone.getByLabel("Votre code d'accès").fill(samCode);
  await phone.getByRole("button", { name: "Se connecter" }).click();
  const home = phone.getByTestId("supervisor-home");
  await expect(home.getByRole("heading", { name: "Mes équipes" })).toBeVisible();
  const survey = home.getByRole("region", { name: title });
  await expect(survey).toContainText("1 enquêteur(s) · 3 fiche(s)");
  await expect(survey.getByTestId("supervised-member")).toHaveCount(1);
  await expect(survey.getByTestId("supervised-member")).toContainText("Ali");
  await expect(home).not.toContainText("Cléo");
  await phone.screenshot({ path: "test-results/survey-teams-phone.png", fullPage: true });

  // Téléphone de Tia (autre appareil) : Ben et Cléo.
  const tiaContext = await browser.newContext({ ...devices["Pixel 7"], baseURL, locale: "fr-FR" });
  const tiaPhone = await tiaContext.newPage();
  await tiaPhone.goto("/collect");
  await tiaPhone.getByLabel("Votre code d'accès").fill(tiaCode);
  await tiaPhone.getByRole("button", { name: "Se connecter" }).click();
  const tiaSurvey = tiaPhone.getByTestId("supervisor-home").getByRole("region", { name: title });
  await expect(tiaSurvey.getByTestId("supervised-member")).toHaveCount(2);
  await expect(tiaSurvey).toContainText("2 enquêteur(s) · 2 fiche(s)");

  // Retirer Sam de l'enquête : Ali reste sur l'enquête, sans superviseur.
  await sam.getByRole("button", { name: "Retirer Sam de l'enquête" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Retirer de l'enquête" }).click();
  await expect(page.getByTestId("no-team")).toContainText("Sans superviseur : 1 enquêteur(s)");
  await phone.getByRole("button", { name: "Actualiser" }).click();
  await expect(phone.getByText("Aucune équipe pour l'instant")).toBeVisible();

  await phoneContext.close();
  await tiaContext.close();
});
