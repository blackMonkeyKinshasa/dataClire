/**
 * Fichiers joints en mode cloud (ADR 0034), contre un Supabase local : photo prise hors
 * ligne et fichier PDF, envoyés après la fiche dans l'espace privé « survey-media » ;
 * le chercheur voit la vignette (adresse signée) et ouvre la photo ; un fichier que la
 * fiche ne désigne pas est refusé par la base.
 *
 * Ignoré par défaut. Lancer avec l'application configurée sur le Supabase local :
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/survey-media-local-stack.spec.ts --trace off
 */
import { execFileSync } from "node:child_process";
import { devices, expect, test } from "@playwright/test";

const DB = process.env.E2E_DB_URL ?? "postgresql://postgres@127.0.0.1:54322/postgres";
const SUPABASE = process.env.E2E_SUPABASE_URL ?? "http://127.0.0.1:54321";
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

test("photo hors ligne et PDF joints, envoyés après la fiche, vus par le chercheur", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const run = Date.now();
  const email = `medias.${run}@example.org`;
  const title = `Ménages ${run.toString(36)}`;
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Nom complet").fill("Chercheuse Médias");
  await page.getByLabel("Institution / laboratoire").fill(`Labo ${run}`);
  await page.getByLabel("Pays").selectOption("CD");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app$/);

  await page.goto("/app/collect");
  await page.getByLabel("Nom du projet").fill(`Médias ${run}`);
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await page.getByLabel("Nouvelle enquête").fill(title);
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await page.waitForURL(/\/app\/collect\/[0-9a-f-]{36}$/);
  await page.locator("#add-question-type").selectOption("photo");
  await page.getByRole("button", { name: "Ajouter une question" }).click();
  await page.getByTestId("question-row").nth(0).getByLabel("Texte de la question").fill("Photo du ménage");
  await page.locator("#add-question-type").selectOption("file");
  await page.getByRole("button", { name: "Ajouter une question" }).click();
  await page.getByTestId("question-row").nth(1).getByLabel("Texte de la question").fill("Pièce justificative");
  await expect(page.getByText("Brouillon enregistré")).toBeVisible();
  await page.getByRole("button", { name: "Publier la version 1" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publier", exact: true }).click();
  await expect(page.getByText("Le questionnaire publié est à jour.")).toBeVisible();
  await page.getByRole("link", { name: "Toutes les enquêtes" }).click();
  await page.getByLabel("Nom de l'enquêteur").fill("Awa");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  const code = (await page.getByTestId("enumerator-code-value").innerText()).trim();

  const phoneContext = await browser.newContext({ ...devices["Pixel 7"], baseURL, locale: "fr-FR" });
  const phone = await phoneContext.newPage();
  await phone.goto(`/collect#code=${encodeURIComponent(code)}`);
  await expect(phone.getByText(title)).toBeVisible();

  // Hors réseau : la photo et le fichier restent sur le téléphone avec la fiche.
  await phoneContext.setOffline(true);
  await phone.getByRole("button", { name: `Nouvelle fiche : ${title}` }).click();
  const jpeg = await phone.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 900;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fef3c7";
    context.fillRect(0, 0, 1200, 900);
    context.fillStyle = "#92400e";
    context.fillRect(300, 300, 600, 300);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!), "image/jpeg", 0.8));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await phone.getByLabel("Prendre une photo").setInputFiles({ name: "IMG_0001.jpg", mimeType: "image/jpeg", buffer: Buffer.from(jpeg) });
  await expect(phone.getByTestId("media-preview")).toContainText("Fichier joint");
  await phone.getByRole("button", { name: "Suivante" }).click();
  // Un fichier exécutable déguisé est refusé sur le téléphone.
  await phone.getByLabel("Joindre un fichier").setInputFiles({ name: "facture.html", mimeType: "text/html", buffer: Buffer.from("<script>alert(1)</script>") });
  await expect(phone.getByText("Format de fichier non accepté pour cette question.")).toBeVisible();
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
  await phone.getByLabel("Joindre un fichier").setInputFiles({ name: "attestation.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(phone.getByTestId("media-preview")).toContainText("Fichier joint");
  await phone.getByRole("button", { name: "Suivante" }).click();
  await phone.getByRole("button", { name: "Terminer la fiche" }).click();
  await expect(phone.getByText("1 fiche(s) en attente d'envoi")).toBeVisible();

  await phoneContext.setOffline(false);
  await expect(phone.getByText("En ligne")).toBeVisible();
  await phone.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(phone.getByText(/2 fichier\(s\) joint\(s\) envoyé\(s\)/)).toBeVisible();
  const stored = () =>
    sql(`select count(*) from storage.objects o join public.surveys s on s.id::text = split_part(o.name, '/', 1)
         where o.bucket_id = 'survey-media' and s.title = '${title}'`);
  expect(stored()).toBe("2");
  expect(sql(`select string_agg(metadata ->> 'mimetype', ',' order by metadata ->> 'mimetype') from storage.objects o
              join public.surveys s on s.id::text = split_part(o.name, '/', 1) where o.bucket_id = 'survey-media' and s.title = '${title}'`)).toBe(
    "application/pdf,image/jpeg",
  );

  // Dépôt détourné depuis le téléphone (fichier que la fiche ne désigne pas) : refusé.
  const survey = sql(`select id from public.surveys where title = '${title}'`);
  const submission = sql(`select id from public.submissions where survey_id = '${survey}'`);
  const status = await phone.evaluate(
    async ({ path, base }) => {
      // Jeton de la session anonyme du téléphone (stockage du client terrain).
      const token = (JSON.parse(localStorage.getItem("dataclira-field-auth") ?? "{}") as { access_token?: string }).access_token ?? "";
      const response = await fetch(`${base}/storage/v1/object/survey-media/${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/jpeg" },
        body: new Blob([new Uint8Array([255, 216, 255, 217])], { type: "image/jpeg" }),
      });
      return response.status;
    },
    { path: `${survey}/${submission}/00000000-0000-4000-8000-000000000000.jpg`, base: SUPABASE },
  );
  expect(status).toBeGreaterThanOrEqual(400);
  expect(stored()).toBe("2");

  // Le chercheur : vignettes signées, visionneuse, téléchargement.
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await page.getByRole("tab", { name: /Données reçues/ }).click();
  const cells = page.getByTestId("media-cell");
  await expect(cells).toHaveCount(2);
  await expect.poll(() => cells.first().locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await cells.first().click();
  const viewer = page.getByRole("dialog", { name: "Photo du ménage" });
  await expect.poll(() => viewer.getByRole("img", { name: "Photo du ménage" }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1200);
  expect(await viewer.getByRole("img", { name: "Photo du ménage" }).getAttribute("src")).toContain("/storage/v1/object/sign/survey-media/");
  await page.screenshot({ path: "test-results/medias-cloud-chercheur.png" });
  await page.keyboard.press("Escape");
  await cells.nth(1).click();
  const fileViewer = page.getByRole("dialog", { name: "Pièce justificative" });
  await expect(fileViewer.getByText("Aperçu indisponible pour ce type de fichier")).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), fileViewer.getByRole("button", { name: "Télécharger" }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  await phoneContext.close();
});
