/**
 * Mode grand volume (ADR 0031), contre un Supabase local : 6 000 fiches chargées d'un
 * coup dans la base ; l'écran « Données reçues » passe en synthèse + pages de 50, filtre
 * par enquêteur et par statut côté base, et importe seulement les fiches du filtre.
 *
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/high-volume-local-stack.spec.ts --trace off
 */
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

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

async function addEnumerator(page: Page, name: string) {
  await page.getByLabel("Nom de l'enquêteur").fill(name);
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(page.getByTestId("enumerator-code")).toContainText(`Accès de ${name}`);
}

/** Fiches insérées directement (comme reçues des téléphones), avec empreinte. */
function bulkInsert(title: string, agent: string, count: number, reviewEvery: number) {
  sql(`
    with ctx as (
      select s.id survey, s.org_id org, s.project_id project, a.id agent,
             (select v.definition -> 'questions' -> 0 ->> 'name' from public.survey_versions v where v.survey_id = s.id and v.version = 1) q
      from public.surveys s join public.field_agents a on a.project_id = s.project_id and a.display_name = '${agent}'
      where s.title = '${title}'
    ), rows as (
      select gen_random_uuid() id, g, ctx.* from ctx, generate_series(1, ${count}) g
    ), payloads as (
      select rows.*, jsonb_build_object('id', id, 'surveyId', survey, 'version', 1, 'answers', jsonb_build_object(q, (g % 9) + 1),
                                        'startedAt', '2026-12-21T08:00:00.000Z', 'completedAt', '2026-12-21T08:12:00.000Z')::text p
      from rows
    )
    insert into public.submissions (id, org_id, project_id, survey_id, version, source, agent_id, checksum, payload, answers,
                                    started_at, completed_at, status, server_issues)
    select id, org, project, survey, 1, 'agent', agent, encode(sha256(convert_to(p, 'UTF8')), 'hex'), p, (p::jsonb) -> 'answers',
           '2026-12-21T08:00:00Z', '2026-12-21T08:12:00Z',
           case when g % ${reviewEvery} = 0 then 'review'::public.submission_status else 'received' end,
           case when g % ${reviewEvery} = 0 then '[{"question": "_survey", "issue": "survey_closed"}]'::jsonb else '[]'::jsonb end
    from payloads`);
}

test("grande enquête : synthèse, fiches par pages, filtres par la base, import d'une partie", async ({ page }) => {
  test.setTimeout(300_000);
  const run = Date.now();
  const email = `volume.${run}@example.org`;
  const projectName = `Volume ${run}`;
  const title = `Recensement national ${run.toString(36)}`;
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Nom complet").fill("Chercheuse Volume");
  await page.getByLabel("Institution / laboratoire").fill(`INS ${run}`);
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
  await addEnumerator(page, "Ali");
  await addEnumerator(page, "Bea");

  // 5 990 fiches d'Ali (1 sur 100 à vérifier), 10 de Bea (1 sur 3 à vérifier).
  bulkInsert(title, "Ali", 5990, 100);
  bulkInsert(title, "Bea", 10, 3);
  expect(sql(`select sum(received) || '/' || sum(review) from public.submission_stats st join public.surveys s on s.id = st.survey_id where s.title = '${title}'`)).toBe(
    "6000/62",
  );

  // Liste des enquêtes : le nombre vient de la synthèse.
  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: title }).filter({ hasText: /\d questions?/ })).toContainText(/6\s?000/);

  await page.goto(surveyUrl);
  await page.getByRole("tab", { name: "Données reçues" }).click();
  const large = page.getByTestId("large-submissions");
  await expect(large).toBeVisible();
  await expect(large.getByTestId("submission-count")).toHaveText(/6\s?000/);
  await expect(large).toContainText(/dont 62 à vérifier/);
  const table = large.getByTestId("records-table");
  await expect(table.locator("tbody tr")).toHaveCount(50);
  await large.getByRole("button", { name: "50 fiches de plus" }).click();
  await expect(table.locator("tbody tr")).toHaveCount(100);

  // Filtres appliqués par la base.
  await large.getByLabel("Enquêteur", { exact: true }).selectOption({ label: "Bea (10)" });
  await expect(table.locator("tbody tr")).toHaveCount(10);
  await expect(large.getByRole("button", { name: "50 fiches de plus" })).toHaveCount(0);
  await large.getByLabel("Fiches", { exact: true }).selectOption("review");
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await expect(table).toContainText("à vérifier");
  await page.screenshot({ path: "test-results/high-volume-data.png", fullPage: true });

  // Une fiche de plus arrive : l'écran se met à jour sans recharger la page.
  bulkInsert(title, "Bea", 1, 1);
  await expect(large.getByTestId("submission-count")).toHaveText(/6\s?001/, { timeout: 30_000 });
  await expect(table.locator("tbody tr")).toHaveCount(4);

  // Import des seules fiches du filtre (Bea, à vérifier) dans un nouveau projet.
  await large.getByRole("button", { name: /Importer 4 fiche/ }).click();
  await page.waitForURL(/\/app\/projects\//);
  await expect(page.getByText(/4 fiche\(s\) importées/)).toBeVisible();
});
