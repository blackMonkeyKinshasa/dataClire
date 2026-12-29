/**
 * Publications (ADR 0013) contre un Supabase local (scripts/supabase-native/start.sh) :
 * seul un rapport PDF est publié (jamais de tableau), règle des 90 % pour le grand
 * public, téléchargement réservé aux comptes, commentaires et droit de réponse de
 * l'auteur, visibilité sans compte, retrait.
 *
 * Ignoré par défaut. Lancer avec l'application configurée sur le Supabase local :
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/publications-local-stack.spec.ts --trace off
 */
import { execFileSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";

const DB = process.env.E2E_DB_URL ?? "postgresql://postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const SECRET = process.env.SUPABASE_SECRET_KEY ?? "";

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
const email = `publiant.${run}@example.org`;
// 100 % rempli.
const FULL = ["id,poids,taille", ...Array.from({ length: 12 }, (_, i) => `P${i + 1},${10 + i}.5,${80 + i}`)].join("\n");
// 8 cellules vides sur 18 : 55,55 %.
const GAPPY = ["id,poids,taille", "G1,10,", "G2,,", "G3,12,", "G4,,81", "G5,,", "G6,13,"].join("\n");
// Rapport PDF minimal (une page blanche).
const PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);
const INTERNAL = `Enquête interne ${run}`;
const PUBLIC = `Données ouvertes ${run}`;
let page: Page;
let internalId = "";
let publicId = "";

async function newProject(name: string, csv: string) {
  await page.goto("/app/onboarding");
  await page.locator("#name").fill(name);
  await page.locator("#file").setInputFiles({ name: "donnees.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/, { timeout: 60_000 });
}

async function anonymousPage(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  return context.newPage();
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  if (process.env.E2E_DEBUG) {
    page.on("console", (m) => console.log("console:", m.text()));
    page.on("response", (r) => { if (r.status() >= 400) console.log("http", r.status(), r.url()); });
  }
});
test.afterAll(async () => {
  await page.close();
});

test("inscription, localisation proposée d'après l'IP (en-têtes de l'hébergeur)", async () => {
  // En production, Vercel ajoute ces en-têtes ; ici, on les simule.
  await page.setExtraHTTPHeaders({ "x-vercel-ip-country": "CD", "x-vercel-ip-city": "Kinshasa" });
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await expect(page.getByRole("note")).toContainText("Kinshasa");
  await expect(page.getByLabel("Pays")).toHaveValue("CD");
  await expect(page.getByLabel("Ville")).toHaveValue("Kinshasa");
  await page.getByLabel("Nom complet").fill("Nadia Lukusa");
  await page.getByLabel("Institution / laboratoire").fill("UNIKIN");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app$/);
  await page.setExtraHTTPHeaders({});
});

async function publish(dialogTitle = "Publier ce travail") {
  const dialog = page.getByRole("dialog", { name: dialogTitle });
  await dialog.getByLabel("Rapport final (PDF)").setInputFiles({ name: "rapport.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(dialog.getByText(/rapport\.pdf ·/)).toBeVisible();
  return dialog;
}

test("seul un PDF est accepté ; sous 90 % : publication interne seulement", async () => {
  await newProject(INTERNAL, GAPPY);
  await page.getByRole("button", { name: "Publier", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Publier ce travail" });
  await expect(dialog).toContainText("55,55 %");
  await expect(dialog.getByRole("radio", { name: /Grand public/ })).toBeDisabled();
  await expect(dialog).toContainText("il faut au moins 90 %");
  await expect(dialog.getByRole("radio", { name: /Interne/ })).toBeChecked();
  // Plus aucun choix d'accès aux données : rien d'autre que le rapport n'est publié.
  await expect(dialog.getByRole("radio", { name: /Lecture seule/ })).toHaveCount(0);

  // Un tableau déguisé en PDF est refusé avant l'envoi.
  await dialog.getByLabel("Rapport final (PDF)").setInputFiles({ name: "donnees.pdf", mimeType: "application/pdf", buffer: Buffer.from(GAPPY) });
  await expect(dialog.getByText(/Ce fichier n'est pas un PDF/)).toBeVisible();
  await dialog.getByRole("button", { name: "Publier", exact: true }).click();
  await expect(dialog.getByText("Choisissez le rapport final au format PDF.")).toBeVisible();

  await publish();
  await dialog.getByLabel("Auteurs").fill("N. Lukusa");
  await dialog.getByRole("button", { name: "Publier", exact: true }).click();
  await page.waitForURL(/\/publications\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  internalId = page.url().split("/").pop()!;

  await expect(page.getByRole("heading", { name: INTERNAL })).toBeVisible();
  await expect(page.getByTestId("publication-report")).toHaveAttribute("src", `/api/publications/${internalId}/report`);
  await expect(page.getByRole("region", { name: "Tableau des données" })).toHaveCount(0);
  expect(sql(`select status || '|' || visibility || '|' || completeness || '|' || row_count || '|' || (storage_path like '%/report.pdf')
              from public.publications where id = '${internalId}'`)).toBe("published|internal|55.55|6|true");
  expect(sql(`select count(*) from public.audit_logs where entity_id = '${internalId}' and action = 'publication.published'`)).toBe("1");

  // Le PDF, jamais mis en cache, affichable dans un cadre de la même origine seulement.
  const report = await page.request.get(`/api/publications/${internalId}/report`);
  expect(report.status()).toBe(200);
  expect(report.headers()["content-type"]).toBe("application/pdf");
  expect(report.headers()["cache-control"]).toContain("no-store");
  expect(report.headers()["content-security-policy"]).toContain("frame-ancestors 'self'");
  expect((await report.body()).subarray(0, 5).toString()).toBe("%PDF-");
  const download = await page.request.get(`/api/publications/${internalId}/report?download=1`);
  expect(download.headers()["content-disposition"]).toMatch(/^attachment; filename=".+\.pdf"$/);
  // Les anciennes routes de données n'existent plus.
  expect((await page.request.get(`/api/publications/${internalId}/rows`)).status()).toBe(404);
});

test("le serveur refuse ce qui n'est pas un PDF et le grand public sous 90 %", async () => {
  const owner = sql(`select id from public.profiles where email = '${email}'`);
  const org = sql(`select org_id from public.organization_members where user_id = '${owner}' limit 1`);
  const origin = { Origin: new URL(page.url()).origin };
  async function draftWith(body: Buffer | string, visibility: string) {
    const draft = sql(`insert into public.publications (org_id, title, visibility, access, created_by)
                       values ('${org}', 'Contournement ${run}', '${visibility}', 'read_download', '${owner}') returning id`).split("\n")[0];
    const path = `org/${org}/publications/${draft}/report.pdf`;
    // Dépôt direct du fichier (clé de service du Supabase local), comme le ferait un client modifié.
    const upload = await fetch(`${SUPABASE_URL}/storage/v1/object/publications/${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${SECRET}`, apikey: SECRET, "Content-Type": "application/pdf" },
      body: typeof body === "string" ? body : new Uint8Array(body),
    });
    expect(upload.ok).toBe(true);
    return { draft, path };
  }

  // Un CSV renommé en PDF.
  const csv = await draftWith(GAPPY, "internal");
  let response = await page.request.post(`/api/publications/${csv.draft}/publish`, {
    headers: origin,
    data: { rows: 6, columns: 3, completeness: 100 },
  });
  expect(response.status()).toBe(422);
  expect(await response.json()).toMatchObject({ error: "not_pdf" });
  // Refus : ni brouillon ni fichier laissés derrière.
  expect(sql(`select count(*) from public.publications where id = '${csv.draft}'`)).toBe("0");
  expect(sql(`select count(*) from storage.objects where name = '${csv.path}'`)).toBe("0");

  const low = await draftWith(PDF, "public");
  response = await page.request.post(`/api/publications/${low.draft}/publish`, {
    headers: origin,
    data: { rows: 6, columns: 3, completeness: 55.55 },
  });
  expect(response.status()).toBe(422);
  expect(await response.json()).toMatchObject({ error: "completeness_too_low", details: { completeness: 55.55, required: 90 } });
  expect(sql(`select count(*) from public.publications where id = '${low.draft}'`)).toBe("0");
  // Sans en-tête Origin de l'application : refusé.
  expect((await page.request.post(`/api/publications/${internalId}/publish`)).status()).toBe(403);
});

test("au-dessus de 90 % : publication publique, rapport téléchargeable", async () => {
  await newProject(PUBLIC, FULL);
  await page.getByRole("button", { name: "Publier", exact: true }).click();
  const dialog = await publish();
  await expect(dialog).toContainText("100 %");
  await dialog.getByRole("radio", { name: /Grand public/ }).check();
  await dialog.getByLabel("Résumé").fill("Mesures anthropométriques de 12 participants.");
  await dialog.getByRole("button", { name: "Publier", exact: true }).click();
  await page.waitForURL(/\/publications\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  publicId = page.url().split("/").pop()!;

  await expect(page.getByRole("link", { name: "Télécharger (PDF)" })).toHaveAttribute("href", `/api/publications/${publicId}/report?download=1`);
  expect(sql(`select completeness || '|' || row_count || '|' || column_count from public.publications where id = '${publicId}'`)).toBe("100.00|12|3");
});

async function signUp(target: Page, address: string, name: string) {
  await target.goto("/login");
  await target.getByLabel("Email").fill(address);
  await target.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await target.getByRole("button", { name: "Recevoir un code" }).click();
  await target.getByLabel("Code à 6 chiffres").fill(await emailCode(address));
  await target.getByRole("button", { name: "Valider le code" }).click();
  await target.waitForURL(/\/bienvenue/);
  await target.getByLabel("Nom complet").fill(name);
  await target.getByLabel("Institution / laboratoire").fill("INRB");
  await target.getByLabel("Pays").selectOption("CD");
  await target.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await target.waitForURL(/\/app$/);
}

test("commentaire d'un lecteur connecté, droit de réponse de l'auteur, conversation compacte", async ({ browser }) => {
  // Un lecteur connecté (autre compte, hors de l'équipe) commente la publication publique.
  const readerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const reader = await readerContext.newPage();
  await signUp(reader, `lecteur.${run}@example.org`, "Jean Mbala");
  await reader.goto(`/publications/${publicId}`);
  const readerComments = reader.getByTestId("publication-comments");
  await expect(readerComments.getByText("Aucun commentaire pour l'instant.")).toBeVisible();
  // Connecté : le téléchargement est permis.
  await expect(reader.getByRole("link", { name: "Télécharger (PDF)" })).toBeVisible();
  expect((await reader.request.get(`/api/publications/${publicId}/report?download=1`)).status()).toBe(200);
  await readerComments.getByLabel("Votre commentaire").fill("Figure 2 : quelle est l'unité du poids ?");
  await readerComments.getByRole("button", { name: "Publier le commentaire" }).click();
  const thread = readerComments.getByTestId("publication-comment");
  await expect(thread).toHaveCount(1);
  await expect(thread).toContainText("Jean Mbala");
  await expect(thread.getByText("Auteur", { exact: true })).toHaveCount(0);

  // L'auteur de la publication répond : badge « Auteur ».
  await page.goto(`/publications/${publicId}`);
  const comments = page.getByTestId("publication-comments");
  const authorThread = comments.getByTestId("publication-comment");
  await expect(authorThread).toContainText("Figure 2 : quelle est l'unité du poids ?");
  await authorThread.getByRole("button", { name: "Répondre à Jean Mbala" }).click();
  await authorThread.getByLabel("Réponse à Jean Mbala").fill("Le kilogramme, précisé dans la légende.");
  await authorThread.getByRole("button", { name: "Envoyer la réponse" }).click();
  const authorReply = authorThread.getByTestId("publication-reply");
  await expect(authorReply).toHaveCount(1);
  await expect(authorReply).toContainText("Nadia Lukusa");
  await expect(authorReply.getByText("Auteur", { exact: true })).toBeVisible();

  // Le lecteur poursuit la conversation dans le même fil.
  await reader.reload();
  await readerComments.getByRole("button", { name: "Répondre à Jean Mbala" }).click();
  await readerComments.getByLabel("Réponse à Jean Mbala").fill("Merci !");
  await readerComments.getByRole("button", { name: "Envoyer la réponse" }).click();
  await expect(readerComments.getByTestId("publication-reply")).toHaveCount(2);
  expect(sql(`select string_agg(author_name || ':' || from_publisher, ',' order by created_at)
              from public.publication_comments where publication_id = '${publicId}' and parent_id is not null`)).toBe(
    "Nadia Lukusa:true,Jean Mbala:false",
  );

  // L'auteur ajoute un troisième message : le fil se replie (« Voir les 3 réponses »).
  await page.reload();
  await expect(authorThread.getByTestId("publication-reply")).toHaveCount(2);
  await authorThread.getByRole("button", { name: "Répondre à Jean Mbala" }).click();
  await authorThread.getByLabel("Réponse à Jean Mbala").fill("Avec plaisir.");
  await authorThread.getByRole("button", { name: "Envoyer la réponse" }).click();
  await expect(authorThread.getByTestId("publication-reply")).toHaveCount(3);
  await reader.reload();
  const summary = readerComments.getByText("Voir les 3 réponses");
  await expect(summary).toBeVisible();
  await expect(readerComments.getByTestId("publication-reply").first()).toBeHidden();
  await summary.click();
  await expect(readerComments.getByTestId("publication-reply")).toHaveCount(3);
  await expect(readerComments.getByTestId("publication-reply").first()).toBeVisible();

  // Un autre lecteur ne peut pas répondre dans ce fil ; il commente à part.
  await page.goto(`/publications/${publicId}`);
  await comments.getByLabel("Votre commentaire").fill("Merci pour vos retours.");
  await comments.getByRole("button", { name: "Publier le commentaire" }).click();
  await expect(comments.getByTestId("publication-comment")).toHaveCount(2);
  await reader.reload();
  await expect(readerComments.getByRole("button", { name: "Répondre à Nadia Lukusa" })).toHaveCount(0);

  // L'auteur de la publication modère : supprimer le commentaire retire ses réponses.
  await comments.getByRole("button", { name: "Supprimer le message de Jean Mbala" }).first().click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Supprimer" }).click();
  await expect(comments.getByTestId("publication-comment")).toHaveCount(1);
  expect(sql(`select count(*) from public.publication_comments where publication_id = '${publicId}'`)).toBe("1");
  await readerContext.close();
});

test("sans compte : seulement le grand public, rapport lisible, commentaires réservés", async ({ browser }) => {
  const anon = await anonymousPage(browser);
  await anon.goto("/publications");
  await expect(anon.getByRole("link", { name: PUBLIC })).toBeVisible();
  await expect(anon.getByText(INTERNAL)).toHaveCount(0);
  await expect(anon.getByRole("button", { name: "Mes équipes" })).toHaveCount(0);

  await anon.getByRole("link", { name: PUBLIC }).click();
  await expect(anon.getByTestId("publication-report")).toBeVisible();
  expect((await anon.request.get(`/api/publications/${publicId}/report`)).status()).toBe(200);
  // Téléchargement réservé aux utilisateurs connectés.
  await expect(anon.getByRole("link", { name: "Télécharger (PDF)" })).toHaveCount(0);
  await expect(anon.getByRole("link", { name: "Se connecter pour télécharger" })).toHaveAttribute("href", "/login");
  const refused = await anon.request.get(`/api/publications/${publicId}/report?download=1`);
  expect(refused.status()).toBe(401);
  expect(await refused.json()).toMatchObject({ error: "sign_in_required" });
  const comments = anon.getByTestId("publication-comments");
  await expect(comments).toContainText("Les commentaires sont réservés aux utilisateurs connectés.");
  await expect(comments.getByRole("link", { name: "Se connecter" })).toBeVisible();
  await expect(comments.getByLabel("Votre commentaire")).toHaveCount(0);
  await expect(comments).not.toContainText("Merci pour vos retours.");

  // Interne : introuvable pour un visiteur, et son rapport aussi.
  await anon.goto(`/publications/${internalId}`);
  await expect(anon.getByText(/Publication introuvable/)).toBeVisible();
  expect((await anon.request.get(`/api/publications/${internalId}/report`)).status()).toBe(404);
  await anon.context().close();
});

test("l'auteur voit ses publications et retire la publique", async ({ browser }) => {
  await page.goto("/publications");
  await page.getByRole("button", { name: /Mes équipes/ }).click();
  await expect(page.getByRole("link", { name: INTERNAL })).toBeVisible();
  await page.getByRole("button", { name: /Mes publications/ }).click();
  const card = page.getByRole("listitem").filter({ hasText: PUBLIC });
  await expect(card.getByText("Rapport PDF")).toBeVisible();
  await card.getByRole("button", { name: "Retirer" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Retirer" }).click();
  await expect(card.getByText("Retirée")).toBeVisible();

  const anon = await anonymousPage(browser);
  await anon.goto("/publications");
  await expect(anon.getByText(PUBLIC)).toHaveCount(0);
  expect((await anon.request.get(`/api/publications/${publicId}/report`)).status()).toBe(404);
  await anon.context().close();
});
