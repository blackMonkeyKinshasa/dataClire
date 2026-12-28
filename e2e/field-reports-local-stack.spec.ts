/**
 * Signalements de terrain (ADR 0022), contre un Supabase local : l'enquêteur signale un
 * refus depuis son téléphone ; son superviseur le voit avec la demande de correction faite
 * sur une fiche de son équipe, le règle avec une note ; l'enquêteur voit la suite ; le
 * chercheur est notifié et retrouve le signalement dans l'enquête.
 *
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/field-reports-local-stack.spec.ts --trace off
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
  const value = await select
    .locator("option")
    .filter({ hasText: new RegExp(`^${text}`) })
    .first()
    .getAttribute("value");
  await select.selectOption(value ?? "");
}

/** Texte complet de l'option qui commence par `text` (les options portent aussi le pseudonyme). */
async function optionLabel(page: Page, label: string, text: string) {
  return (
    await page
      .getByLabel(label)
      .locator("option")
      .filter({ hasText: new RegExp(`^${text}`) })
      .first()
      .innerText()
  ).trim();
}

async function addAgent(page: Page, kind: "enumerators" | "supervisors", name: string) {
  const label = kind === "supervisors" ? "Nom du superviseur" : "Nom de l'enquêteur";
  await page.getByLabel(label).fill(name);
  await page.getByRole("button", { name: kind === "supervisors" ? "Ajouter le superviseur" : "Ajouter", exact: true }).click();
  const box = page.getByTestId(kind === "supervisors" ? "supervisor-code" : "enumerator-code");
  await expect(box).toContainText(`Accès de ${name}`);
  return (await page.getByTestId(kind === "supervisors" ? "supervisor-code-value" : "enumerator-code-value").innerText()).trim();
}

test("signalement de l'enquêteur, vu et réglé par son superviseur, suivi par le chercheur", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const run = Date.now();
  const email = `signalements.${run}@example.org`;
  const projectName = `Signalements ${run}`;
  const title = `Ménages ${run.toString(36)}`;
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Nom complet").fill("Chercheuse Signalements");
  await page.getByLabel("Institution / laboratoire").fill(`Labo Kikwit ${run}`);
  await page.getByLabel("Pays").selectOption("CD");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app$/);
  await page.goto("/app/collect");
  await page.getByLabel("Nom du projet").fill(projectName);
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await expect(page.getByText(`Projet : ${projectName}`, { exact: false })).toBeVisible();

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

  await page.getByRole("link", { name: "Toutes les enquêtes" }).click();
  const aliCode = await addAgent(page, "enumerators", "Ali");
  const samCode = await addAgent(page, "supervisors", "Sam");
  await page.reload();
  await page.getByLabel("Superviseur de Ali").selectOption({ label: await optionLabel(page, "Superviseur de Ali", "Sam") });
  await expect(page.getByText("Ali rejoint l'équipe de Sam")).toBeVisible();
  await page.goto(surveyUrl);
  await page.getByRole("tab", { name: "Équipes" }).click();
  await pick(page.getByTestId("teams-panel").getByLabel("Ajouter un superviseur à l'enquête"), "Sam");
  await expect(page.getByTestId("teams-panel").getByRole("region", { name: "Équipe de Sam" }).getByTestId("team-member")).toContainText("Ali");

  // Téléphone d'Ali : signaler un refus.
  const aliContext = await browser.newContext({ ...devices["Pixel 7"], baseURL, locale: "fr-FR" });
  const ali = await aliContext.newPage();
  await ali.goto("/collect");
  await ali.getByLabel("Votre code d'accès").fill(aliCode);
  await ali.getByRole("button", { name: "Se connecter" }).click();
  const reports = ali.getByTestId("field-reports");
  await reports.getByRole("button", { name: "Faire un signalement" }).click();
  await reports.getByLabel("Situation").selectOption({ label: "Refus de participer" });
  await reports.getByLabel("Ce qui se passe").fill("Ménage 12 : le chef de ménage refuse l'entretien");
  await reports.getByRole("button", { name: "Envoyer le signalement" }).click();
  await expect(ali.getByText("Signalement envoyé au superviseur.")).toBeVisible();
  await expect(reports.getByRole("list", { name: "Mes signalements" })).toContainText("Nouveau");

  // Une fiche d'Ali et une demande de correction du chercheur sur cette fiche.
  sql(`insert into public.submissions (id, org_id, project_id, survey_id, version, agent_id, source, answers, payload, checksum, status)
       select gen_random_uuid(), su.org_id, su.project_id, su.id, 1, a.id, 'agent', '{"taille_du_menage": 31}', '{}', md5(random()::text) || md5(random()::text), 'received'
       from public.surveys su join public.field_agents a on a.org_id = su.org_id and a.display_name = 'Ali'
       where su.title = '${title}'`);
  sql(`insert into public.submission_queries (org_id, project_id, survey_id, submission_id, fields, message, agent_id, created_by)
       select s.org_id, s.project_id, s.survey_id, s.id, array['taille_du_menage'], 'Taille du ménage improbable : recompter', s.agent_id, p.id
       from public.submissions s join public.surveys su on su.id = s.survey_id cross join public.profiles p
       join auth.users u on u.id = p.id where su.title = '${title}' and u.email = '${email}'`);

  // Téléphone de Sam : le signalement et la demande de correction, sans la valeur.
  const samContext = await browser.newContext({ ...devices["Pixel 7"], baseURL, locale: "fr-FR" });
  const sam = await samContext.newPage();
  await sam.goto("/collect");
  await sam.getByLabel("Votre code d'accès").fill(samCode);
  await sam.getByRole("button", { name: "Se connecter" }).click();
  const activity = sam.getByTestId("team-activity");
  await expect(activity).toContainText("2 à suivre");
  await expect(activity.getByTestId("team-report")).toContainText("Ménage 12 : le chef de ménage refuse l'entretien");
  await expect(activity.getByTestId("team-report")).toContainText("Ali");
  await expect(activity.getByTestId("team-query")).toContainText("Taille du ménage improbable : recompter");
  await expect(activity.getByTestId("team-query")).toContainText("Questions : Taille du ménage");
  await expect(activity.getByTestId("team-query")).toContainText("À corriger");
  await expect(activity).not.toContainText("31");
  await sam.screenshot({ path: "test-results/field-reports-supervisor.png", fullPage: true });
  await activity.getByLabel("Réponse à l'enquêteur (facultatif)").fill("Passe au ménage 13, je préviens le chef de quartier");
  await activity.getByRole("button", { name: "Réglé" }).click();
  await expect(sam.getByText("Signalement réglé.")).toBeVisible();
  await expect(activity.getByTestId("team-report")).toContainText("Réglé");

  // Ali voit la réponse.
  await ali.reload();
  const mine = ali.getByTestId("field-reports").getByRole("list", { name: "Mes signalements" });
  await expect(mine).toContainText("Réglé");
  await expect(mine).toContainText("Passe au ménage 13");
  await ali.screenshot({ path: "test-results/field-reports-enumerator.png", fullPage: true });

  // Chercheur : notifié, et le signalement dans l'onglet de l'enquête.
  expect(
    sql(`select count(*) from public.notifications n join auth.users u on u.id = n.user_id
              where u.email = '${email}' and n.kind = 'collect.field_report'`),
  ).toBe("1");
  await page.goto(surveyUrl);
  await page.getByRole("tab", { name: "Signalements" }).click();
  const panel = page.getByTestId("reports-panel");
  await expect(panel.getByText("Aucun signalement à suivre")).toBeVisible();
  await panel.getByRole("radio", { name: /Tous/ }).click();
  await expect(panel.getByTestId("survey-report")).toContainText("Refus de participer");
  await expect(panel.getByTestId("survey-report")).toContainText("équipe de Sam");
  await expect(panel.getByTestId("survey-report")).toContainText("(superviseur Sam)");
  await panel.getByRole("button", { name: "Rouvrir" }).click();
  await expect(page.getByText("Signalement rouvert.")).toBeVisible();
  await panel.getByRole("radio", { name: /À suivre/ }).click();
  await expect(panel.getByTestId("survey-report")).toHaveCount(1);
  await page.screenshot({ path: "test-results/field-reports-researcher.png", fullPage: true });

  await aliContext.close();
  await samContext.close();
});
