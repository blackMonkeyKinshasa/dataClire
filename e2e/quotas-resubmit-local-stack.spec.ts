/**
 * Quotas de fiches et renvoi sans doublon (ADR 0030), contre un Supabase local :
 * le chercheur fixe le quota de l'équipe de Sam et celui d'Ali ; Sam répartit depuis
 * son téléphone ; Ali voit son quota, envoie une fiche, la renvoie telle quelle puis
 * corrigée : une seule fiche côté serveur, l'ancienne version conservée.
 *
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/quotas-resubmit-local-stack.spec.ts --trace off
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

async function pick(select: Locator, text: string) {
  const value = await select.locator("option").filter({ hasText: new RegExp(`^${text}`) }).first().getAttribute("value");
  await select.selectOption(value ?? "");
}

async function addAgent(page: Page, kind: "enumerators" | "supervisors", name: string) {
  const label = kind === "supervisors" ? "Nom du superviseur" : "Nom de l'enquêteur";
  await page.getByLabel(label).fill(name);
  await page.getByRole("button", { name: kind === "supervisors" ? "Ajouter le superviseur" : "Ajouter", exact: true }).click();
  await expect(page.getByTestId(kind === "supervisors" ? "supervisor-code" : "enumerator-code")).toContainText(`Accès de ${name}`);
  return (await page.getByTestId(kind === "supervisors" ? "supervisor-code-value" : "enumerator-code-value").innerText()).trim();
}

/** Ouvre le champ de quota (bouton « Quota : … »), saisit la valeur et enregistre. */
async function setQuota(scope: Locator, who: string, value: string) {
  await scope.getByRole("button", { name: `Quota : ${who}` }).click();
  await scope.getByLabel(`Quota de fiches : ${who}`).fill(value);
  await scope.getByRole("button", { name: "Enregistrer", exact: true }).click();
}

test("quotas d'équipe et d'enquêteur, renvoi d'une fiche telle quelle puis corrigée, sans doublon", async ({ page, browser, baseURL }) => {
  test.setTimeout(300_000);
  const run = Date.now();
  const email = `quotas.${run}@example.org`;
  const projectName = `Quotas ${run}`;
  const title = `Recensement ${run.toString(36)}`;
  await page.setViewportSize({ width: 1280, height: 900 });

  // Compte chercheur, projet, enquête publiée.
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Nom complet").fill("Chercheuse Quotas");
  await page.getByLabel("Institution / laboratoire").fill(`INS Kinshasa ${run}`);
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

  // Ali (enquêteur), Bea (enquêtrice) et Sam (superviseur), sur l'enquête.
  await page.getByRole("link", { name: "Toutes les enquêtes" }).click();
  const aliCode = await addAgent(page, "enumerators", "Ali");
  await addAgent(page, "enumerators", "Bea");
  const samCode = await addAgent(page, "supervisors", "Sam");
  await page.goto(surveyUrl);
  await page.getByRole("tab", { name: "Équipes" }).click();
  const panel = page.getByTestId("teams-panel");
  await pick(panel.getByLabel("Ajouter un superviseur à l'enquête"), "Sam");
  const sam = panel.getByRole("region", { name: "Équipe de Sam" });
  await pick(sam.getByLabel("Ajouter un enquêteur à l'équipe de Sam"), "Ali");
  await expect(sam.getByTestId("team-member")).toHaveCount(1);
  await pick(sam.getByLabel("Ajouter un enquêteur à l'équipe de Sam"), "Bea");
  await expect(sam.getByTestId("team-member")).toHaveCount(2);

  // Quotas du chercheur : 3 fiches pour l'équipe de Sam, 2 pour Ali.
  await setQuota(sam.getByTestId("team-quota"), "équipe de Sam", "3");
  await expect(page.getByText("Quota de Sam : 3 fiche(s).")).toBeVisible();
  await expect(sam.getByTestId("team-quota")).toContainText("0 / 3");
  const ali = sam.getByTestId("team-member").filter({ hasText: "Ali" });
  // Plus que le quota de l'équipe : refusé avant l'envoi, message sur place.
  await setQuota(ali, "Ali", "5");
  await expect(ali.getByRole("alert")).toContainText("Au plus 3");
  await ali.getByLabel("Quota de fiches : Ali").fill("2");
  await ali.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText("Quota de Ali : 2 fiche(s).")).toBeVisible();
  // L'équipe ne peut plus descendre sous ce qui est déjà réparti : la base refuse.
  await setQuota(sam.getByTestId("team-quota"), "équipe de Sam", "1");
  await expect(sam.getByTestId("team-quota").getByRole("alert")).toContainText("Quota du superviseur trop bas");
  await sam.getByTestId("team-quota").getByRole("button", { name: "Annuler" }).click();
  expect(sql(`select string_agg(a.display_name || '=' || coalesce(sa.quota::text, '-'), ',' order by a.display_name) from public.survey_assignments sa
              join public.surveys s on s.id = sa.survey_id join public.field_agents a on a.id = sa.agent_id where s.title = '${title}'`)).toBe("Ali=2,Bea=-");
  await page.screenshot({ path: "test-results/quotas-teams.png", fullPage: true });

  // Téléphone de Sam : il voit le quota de l'équipe et donne 1 fiche à Bea (reste : 1).
  const samContext = await browser.newContext({ ...devices["Pixel 7"], baseURL, locale: "fr-FR" });
  const samPhone = await samContext.newPage();
  await samPhone.goto("/collect");
  await samPhone.getByLabel("Votre code d'accès").fill(samCode);
  await samPhone.getByRole("button", { name: "Se connecter" }).click();
  const supervised = samPhone.getByTestId("supervisor-home").getByRole("region", { name: title });
  await expect(supervised.getByText("Quota de l'équipe")).toBeVisible();
  const bea = supervised.getByTestId("supervised-member").filter({ hasText: "Bea" });
  await setQuota(bea, "Bea", "2");
  await expect(bea.getByRole("alert")).toContainText("Au plus 1");
  await bea.getByLabel("Quota de fiches : Bea").fill("1");
  await bea.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(bea.getByRole("button", { name: "Quota : Bea" })).toContainText("Quota : 1");
  await samPhone.screenshot({ path: "test-results/quotas-supervisor-phone.png", fullPage: true });
  expect(sql(`select sa.quota from public.survey_assignments sa join public.surveys s on s.id = sa.survey_id
              join public.field_agents a on a.id = sa.agent_id where s.title = '${title}' and a.display_name = 'Bea'`)).toBe("1");

  // Téléphone d'Ali : son quota, une fiche envoyée.
  const aliContext = await browser.newContext({ ...devices["Pixel 7"], baseURL, locale: "fr-FR" });
  const phone = await aliContext.newPage();
  await phone.goto("/collect");
  await phone.getByLabel("Votre code d'accès").fill(aliCode);
  await phone.getByRole("button", { name: "Se connecter" }).click();
  await expect(phone.getByText(title)).toBeVisible();
  await expect(phone.getByTestId("quota-progress")).toContainText("0 / 2");
  await phone.getByRole("button", { name: `Nouvelle fiche : ${title}` }).click();
  await phone.getByLabel("Taille du ménage").fill("4");
  await phone.getByRole("button", { name: "Suivante" }).click();
  await phone.getByRole("button", { name: "Terminer la fiche" }).click();
  await phone.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(phone.getByText("Envoyées et confirmées (1)")).toBeVisible();
  const rows = () =>
    sql(`select count(*) || ':' || max(sub.revision) || ':' || max((select value from jsonb_each_text(sub.answers) limit 1)) from public.submissions sub
         join public.surveys s on s.id = sub.survey_id where s.title = '${title}'`);
  const firstChecksum = sql(`select sub.checksum from public.submissions sub join public.surveys s on s.id = sub.survey_id where s.title = '${title}'`);
  await expect(phone.getByTestId("quota-progress")).toContainText("1 / 2");

  async function openSent() {
    const section = phone.getByRole("button", { name: "Envoyées et confirmées (1)" });
    if ((await section.getAttribute("aria-expanded")) === "false") await section.click();
    const group = phone.getByRole("button", { name: `${title} 1 fiche(s)` });
    if ((await group.getAttribute("aria-expanded")) === "false") await group.click();
    await phone.getByRole("button", { name: /^\d/ }).first().click();
  }

  // Renvoi telle quelle : le serveur reconnaît la fiche, rien n'est ajouté.
  await openSent();
  await expect(phone.getByRole("heading", { name: "Fiche envoyée" })).toBeVisible();
  await phone.getByRole("button", { name: "Renvoyer telle quelle" }).click();
  await expect(phone.getByText("1 fiche(s) en attente d'envoi")).toBeVisible();
  await phone.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(phone.getByText("Envoyées et confirmées (1)")).toBeVisible();
  expect(sql(`select count(*) from public.submissions sub join public.surveys s on s.id = sub.survey_id where s.title = '${title}'`)).toBe("1");
  expect(sql(`select sub.checksum || ':' || sub.revision from public.submissions sub join public.surveys s on s.id = sub.survey_id where s.title = '${title}'`)).toBe(
    `${firstChecksum}:1`,
  );

  // Correction : même fiche, révision 2 ; l'ancienne version est gardée.
  await openSent();
  await phone.getByRole("button", { name: "Corriger puis renvoyer" }).click();
  await expect(phone.getByTestId("correction-banner")).toBeVisible();
  await phone.getByLabel("Taille du ménage").fill("7");
  await phone.getByRole("button", { name: "Suivante" }).click();
  await phone.getByRole("button", { name: "Terminer la fiche" }).click();
  await phone.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(phone.getByText("Envoyées et confirmées (1)")).toBeVisible();
  await expect.poll(rows).toBe("1:2:7");
  expect(sql(`select r.revision || ':' || (select value from jsonb_each_text(r.answers) limit 1) from public.submission_revisions r join public.submissions sub on sub.id = r.submission_id
              join public.surveys s on s.id = sub.survey_id where s.title = '${title}'`)).toBe("1:4");
  await phone.screenshot({ path: "test-results/quotas-enumerator-phone.png", fullPage: true });

  // Chercheur : la fiche est marquée « corrigée · v2 » et à vérifier ; le quota d'Ali est à 1 / 2.
  await page.goto(surveyUrl);
  await page.getByRole("tab", { name: "Données reçues" }).click();
  await expect(page.getByText("corrigée · v2")).toBeVisible();
  await page.getByRole("tab", { name: "Équipes" }).click();
  await expect(panel.getByTestId("team-member").filter({ hasText: "Ali" }).getByTestId("quota-progress")).toContainText("1 / 2");
  await page.screenshot({ path: "test-results/quotas-researcher.png", fullPage: true });

  await samContext.close();
  await aliContext.close();
});
