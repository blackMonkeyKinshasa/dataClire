/**
 * Recensement (ADR 0032), contre un Supabase local : découpage importé d'un CSV, zone
 * confiée à un enquêteur, choix de la zone sur le téléphone, couverture niveau par niveau,
 * ménages en double, export CSV et Parquet d'une zone.
 *
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/census-local-stack.spec.ts --trace off
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { devices, expect, test, type Page } from "@playwright/test";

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
  return (await page.getByTestId("enumerator-code-value").innerText()).trim();
}

const ZONES = `province_code;province;commune_code;commune;zd_code;zd;menages;lat;lng
KN;Kinshasa;LIM;Limete;01;ZD 01;120;-4.35;15.34
KN;Kinshasa;LIM;Limete;02;ZD 02;80;-4.36;15.35
KN;Kinshasa;GOM;Gombe;01;ZD 01;50;-4.30;15.30
HK;Haut-Katanga;LSH;Lubumbashi;01;ZD 01;200;-11.66;27.48
`;

test("recensement : zones, affectation, saisie par zone, couverture, doublons, export", async ({ page, browser, baseURL }) => {
  test.setTimeout(300_000);
  const run = Date.now();
  const email = `census.${run}@example.org`;
  const title = `Recensement ménages ${run.toString(36)}`;
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Nom complet").fill("Chercheuse Recensement");
  await page.getByLabel("Institution / laboratoire").fill(`INS ${run}`);
  await page.getByLabel("Pays").selectOption("CD");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app$/);
  await page.goto("/app/collect");
  await page.getByLabel("Nom du projet").fill(`Recensement ${run}`);
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await page.getByLabel("Nouvelle enquête").fill(title);
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await page.waitForURL(/\/app\/collect\/[0-9a-f-]{36}$/);
  const surveyUrl = page.url();
  await page.locator("#add-question-type").selectOption("text");
  await page.getByRole("button", { name: "Ajouter une question" }).click();
  await page.getByTestId("question-row").nth(0).getByLabel("Texte de la question").fill("Chef de ménage");
  await expect(page.getByText("Brouillon enregistré")).toBeVisible();
  await page.getByRole("button", { name: "Publier la version 1" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publier", exact: true }).click();
  await expect(page.getByText("Le questionnaire publié est à jour.")).toBeVisible();
  await page.getByRole("link", { name: "Toutes les enquêtes" }).click();
  const aliCode = await addEnumerator(page, "Ali");
  await addEnumerator(page, "Bea");

  // 1. Découpage importé d'un CSV : aperçu, puis import.
  await page.goto(surveyUrl);
  await page.getByRole("tab", { name: "Zones" }).click();
  await expect(page.getByText("Aucune zone pour l'instant")).toBeVisible();
  await page.getByLabel("Choisir le fichier").setInputFiles({ name: "zones.csv", mimeType: "text/csv", buffer: Buffer.from(ZONES) });
  await expect(page.getByTestId("zones-preview")).toContainText("4 ligne(s)");
  await expect(page.getByTestId("zones-preview")).toContainText("Province › Commune › Zd");
  await page.getByRole("button", { name: "Importer 4 ligne(s)" }).click();
  await expect(page.getByText(/9 zones \(dont 9 nouvelles\)/)).toBeVisible();
  const table = page.getByTestId("zones-table");
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await expect(table.locator("tbody tr").filter({ hasText: "Kinshasa" })).toContainText("250");

  // 2. Limete confiée à Ali (Kinshasa › Limete).
  await page.getByRole("button", { name: "Détail de Kinshasa" }).click();
  await expect(page.getByText("Kinshasa", { exact: true })).toBeVisible();
  await page.getByLabel("Confier Limete à").selectOption({ label: "Ali" });
  await expect(table.locator("tbody tr").filter({ hasText: "Limete" })).toContainText("Ali");

  // 3. Téléphone d'Ali : il choisit sa zone de dénombrement avant chaque fiche.
  const aliContext = await browser.newContext({ ...devices["Pixel 7"], baseURL, locale: "fr-FR" });
  const phone = await aliContext.newPage();
  await phone.goto("/collect");
  await phone.getByLabel("Votre code d'accès").fill(aliCode);
  await phone.getByRole("button", { name: "Se connecter" }).click();
  await expect(phone.getByText(title)).toBeVisible();
  for (const chef of ["Mbala Jean", "mbala jean "]) {
    await phone.getByRole("button", { name: `Nouvelle fiche : ${title}` }).click();
    await expect(phone.getByRole("heading", { name: "Où êtes-vous ?" })).toBeVisible();
    await expect(phone.getByTestId("zone-list").getByRole("button")).toHaveCount(2);
    await phone.getByRole("button", { name: /ZD 01 Kinshasa › Limete › ZD 01/ }).click();
    await phone.getByLabel("Chef de ménage").fill(chef);
    await phone.getByRole("button", { name: "Suivante" }).click();
    await phone.getByRole("button", { name: "Terminer la fiche" }).click();
  }
  await phone.screenshot({ path: "test-results/census-phone.png" });
  await phone.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(phone.getByText("Envoyées et confirmées (2)")).toBeVisible();
  expect(sql(`select string_agg(sub.zone_path || ':' || sub.status, ',') from public.submissions sub join public.surveys s on s.id = sub.survey_id where s.title = '${title}'`)).toBe(
    "KN/LIM/01:received,KN/LIM/01:received",
  );
  await aliContext.close();

  // 4. Couverture : Kinshasa › Limete, 2 ménages sur 200.
  await page.reload();
  await page.getByRole("tab", { name: "Zones" }).click();
  await expect(table.locator("tbody tr").filter({ hasText: "Kinshasa" })).toContainText("2");
  await page.getByRole("button", { name: "Détail de Kinshasa" }).click();
  const limete = table.locator("tbody tr").filter({ hasText: "Limete" });
  await expect(limete).toContainText("200");
  await expect(limete).toContainText("Faible · 1 %");
  await page.getByRole("button", { name: "Détail de Limete" }).click();
  await expect(page.getByTestId("zones-coverage").getByText("Kinshasa › Limete", { exact: true })).toBeVisible();
  await expect(table.locator("tbody tr").first()).toContainText("2");

  // 5. Doublons : même chef de ménage dans la même zone.
  const duplicates = page.getByTestId("duplicates-card");
  await duplicates.getByLabel("Chef de ménage").check();
  await duplicates.getByRole("button", { name: "Chercher les doublons" }).click();
  await expect(duplicates.getByTestId("duplicates-table").locator("tbody tr")).toHaveCount(1);
  await expect(duplicates).toContainText("Mêmes réponses clés");
  await page.screenshot({ path: "test-results/census-zones.png", fullPage: true });

  // 6. Export de Limete : CSV avec une colonne par niveau, puis Parquet.
  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exporter en CSV" }).click()]);
  const text = readFileSync(await csv.path(), "utf8");
  expect(text.split("\r\n")[0]).toMatch(/^\uFEFFprovince;commune;zd;zone;fiche;enqueteur;recue_le;etat;[a-z_0-9]+$/);
  expect(text).toContain("KN;LIM;01;KN/LIM/01;");
  expect(text.trim().split("\r\n")).toHaveLength(3);
  const [parquet] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exporter en Parquet" }).click()]);
  expect(parquet.suggestedFilename()).toBe("recensement-KN-LIM.parquet");
  const bytes = readFileSync(await parquet.path());
  expect(bytes.subarray(0, 4).toString()).toBe("PAR1");
  expect(bytes.subarray(-4).toString()).toBe("PAR1");
});
