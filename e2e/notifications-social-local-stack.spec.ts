/**
 * Notifications centrales, j'aime, enregistrements et partage (ADR 0018) contre un Supabase local.
 *
 * Ignoré par défaut. Lancer avec l'application configurée sur le Supabase local :
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/notifications-social-local-stack.spec.ts --trace off
 */
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

const DB = process.env.E2E_DB_URL ?? "postgresql://postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

test.skip(!process.env.E2E_SUPABASE_LOCAL, "Supabase local requis (E2E_SUPABASE_LOCAL=1)");
test.describe.configure({ mode: "serial" });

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

const run = Date.now();
const email = `autrice.${run}@example.org`;
const TITLE = `Eau potable à Mbandaka ${run}`;
let page: Page;
let pubId = "";

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
});
test.afterAll(async () => {
  await page.close();
});

test("notifications : cloche, centre, filtres, ouverture et réglages", async () => {
  await signIn(page, email, "Grâce Mbuyi");
  const owner = sql(`select id from public.profiles where email = '${email}'`);
  const org = sql(`insert into public.organizations (kind, name, slug, plan) values ('team', 'Labo Équateur ${run}', 'equateur-${run}', 'team') returning id`).split("\n")[0];
  sql(`
    insert into public.organization_members (org_id, user_id, role) values ('${org}', '${owner}', 'owner');
    insert into auth.users (id, email, last_sign_in_at) values (gen_random_uuid(), 'lea.${run}@example.org', now());
    update public.profiles set full_name = 'Léa Bokungu' where email = 'lea.${run}@example.org';
  `);
  const lea = sql(`select id from public.profiles where email = 'lea.${run}@example.org'`);
  sql(`insert into public.organization_members (org_id, user_id, role, invited_by) values ('${org}', '${lea}', 'viewer', '${owner}')`);
  pubId = sql(`insert into public.publications (org_id, title, summary, visibility, access, created_by)
               values ('${org}', '${TITLE}', 'Qualité de l''eau dans 120 ménages.', 'public', 'read_download', '${owner}') returning id`).split("\n")[0];
  sql(`update public.publications set status = 'published', published_at = now(), completeness = 96, row_count = 120, column_count = 14,
         storage_path = 'org/${org}/publications/${pubId}/report.pdf' where id = '${pubId}'`);
  // Léa (lectrice) aime et commente : l'autrice est prévenue.
  sql(`insert into public.publication_likes (publication_id, user_id) values ('${pubId}', '${lea}');
       insert into public.publication_comments (publication_id, author_id, body) values ('${pubId}', '${lea}', 'Les cartes sont très claires.');`);

  await page.goto("/app");
  const bell = page.getByTestId("notification-bell").first();
  await expect(bell).toHaveAccessibleName("Notifications : 3 non lue(s)");
  await bell.click();
  // Panneau déplié à côté du menu : titre, « Réglages », puis la liste.
  const panel = page.getByRole("dialog", { name: "Notifications" });
  await expect(panel).toBeVisible();
  await expect(bell).toHaveAttribute("aria-expanded", "true");
  await expect(panel.getByText("3 non lue(s) sur 3", { exact: true })).toBeVisible();
  const rows = panel.getByTestId("notification");
  await expect(rows.filter({ hasText: `Léa Bokungu aime « ${TITLE} »` })).toHaveCount(1);
  await expect(rows.filter({ hasText: `Léa Bokungu a commenté « ${TITLE} »` })).toContainText("Les cartes sont très claires.");
  await expect(rows.filter({ hasText: `Léa Bokungu a rejoint Labo Équateur ${run}` })).toContainText("Rôle : Lecteur");
  await expect(panel).toHaveCSS("opacity", "1"); // fin de l'animation d'entrée avant de mesurer
  const box = await panel.boundingBox();
  expect(box?.x).toBeGreaterThanOrEqual(240); // juste à droite du menu fixe (248 px)
  await expect(panel).toHaveCSS("opacity", "1"); // fin de l'animation d'entrée
  await page.screenshot({ path: "test-results/notifications-panel.png" });

  await panel.getByRole("button", { name: "Organisation", exact: true }).click();
  await expect(rows).toHaveCount(1);
  await panel.getByRole("button", { name: "Tout", exact: true }).click();

  // Réglages : même panneau, la liste laisse place aux cases ; retour à la liste.
  await panel.getByRole("button", { name: "Réglages" }).click();
  const settings = page.getByRole("dialog", { name: "Réglages des notifications" });
  await settings.getByLabel("quelqu'un aime une de mes publications").uncheck();
  await expect(page.getByText("Réglage enregistré.")).toBeVisible();
  expect(sql(`select muted::text from public.notification_preferences where user_id = '${owner}'`)).toBe("{publication.like}");
  await page.screenshot({ path: "test-results/notifications-settings.png" });
  await settings.getByRole("button", { name: "Retour aux notifications" }).click();
  await expect(panel.getByTestId("notification")).toHaveCount(3);

  // Ouvrir une notification : elle devient lue, le panneau se ferme et mène à la publication.
  await rows.filter({ hasText: "aime" }).getByRole("button", { name: /^Non lue : .* aime/ }).click();
  await page.waitForURL(new RegExp(`/publications/${pubId}$`));
  await expect(page.getByRole("dialog", { name: "Notifications" })).toHaveCount(0);
  await expect(page.getByTestId("notification-bell").first()).toHaveAccessibleName("Notifications : 2 non lue(s)");

  // Échap ferme le panneau ; la page complète reste accessible par lien direct.
  await page.getByTestId("notification-bell").first().click();
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);

  // Téléphone : la cloche de la barre du haut ouvre le même panneau, depuis le bord gauche.
  await page.setViewportSize({ width: 390, height: 844 });
  // Clavier : un toast encore affiché en haut à droite peut recouvrir la cloche.
  await page.getByTestId("notification-bell").filter({ visible: true }).press("Enter");
  await expect(panel).toHaveCSS("opacity", "1");
  expect((await panel.boundingBox())?.x).toBe(0);
  await page.screenshot({ path: "test-results/notifications-panel-mobile.png" });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/app/notifications");
  await page.getByRole("button", { name: "Tout marquer comme lu" }).click();
  await expect(page.getByText("Vous êtes à jour.", { exact: true })).toBeVisible();
  await expect(page.getByTestId("notification-bell").first()).toHaveAccessibleName("Notifications : rien de nouveau");
  await page.screenshot({ path: "test-results/notifications.png", fullPage: true });
});

test("publication : j'aime, enregistrer, partager avec lien", async () => {
  await page.goto(`/publications/${pubId}`);
  const actions = page.getByTestId("publication-actions");
  const like = actions.getByRole("button", { name: /^J'aime/ });
  await expect(like).toHaveAccessibleName("J'aime (1)");
  await expect(like).toHaveAttribute("aria-pressed", "false");
  await like.click();
  await expect(like).toHaveAccessibleName("J'aime (2)");
  await expect(like).toHaveAttribute("aria-pressed", "true");
  await expect(actions.getByRole("link", { name: "Commentaires (1)" })).toBeVisible();

  await actions.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Enregistrée : retrouvez-la dans « Enregistrées ».")).toBeVisible();
  await expect(actions.getByRole("button", { name: "Enregistrée" })).toHaveAttribute("aria-pressed", "true");

  await actions.getByRole("button", { name: "Partager" }).click();
  const dialog = page.getByRole("dialog", { name: "Partager la publication" });
  await expect(dialog.getByText("toute personne qui a le lien peut lire le rapport", { exact: false })).toBeVisible();
  const url = new URL(`/publications/${pubId}`, page.url()).toString();
  await expect(dialog.getByLabel("Lien de la publication")).toHaveValue(url);
  await expect(dialog.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", `https://wa.me/?text=${encodeURIComponent(`${TITLE} — ${url}`)}`);
  await expect(dialog.getByRole("link", { name: "LinkedIn" })).toHaveAttribute("href", new RegExp(encodeURIComponent(url).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  await dialog.getByRole("button", { name: "Copier" }).click();
  await expect(page.getByText("Lien copié.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
  await page.screenshot({ path: "test-results/share.png" });
  await dialog.getByRole("button", { name: "Fermer" }).click();
  await expect(dialog).toHaveCount(0);

  // Type coupé : pas de notification pour son propre j'aime ni pour les autres.
  expect(sql(`select count(*) from public.notifications n join public.profiles p on p.id = n.user_id
              where p.email = '${email}' and n.kind = 'publication.like' and n.read_at is null`)).toBe("0");

  // Liste : onglet « Enregistrées », retrait depuis la carte.
  await page.goto("/publications");
  await page.getByRole("button", { name: /^Enregistrées/ }).click();
  const card = page.getByRole("listitem").filter({ hasText: TITLE });
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: "J'aime (2)" })).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: "test-results/saved.png" });
  await card.getByRole("button", { name: "Enregistrée" }).click();
  await expect(page.getByText("Aucune publication enregistrée")).toBeVisible();
});

test("visiteur : compteurs visibles, action réservée, aperçu du lien partagé", async ({ browser, request }) => {
  const visitor = await browser.newPage();
  await visitor.goto(`/publications/${pubId}`);
  const like = visitor.getByTestId("publication-actions").getByRole("button", { name: /^J'aime/ });
  await expect(like).toHaveAccessibleName("J'aime (2)");
  await like.click();
  await expect(visitor.getByText("Connectez-vous pour aimer ou enregistrer une publication.")).toBeVisible();
  await expect(like).toHaveAccessibleName("J'aime (2)");
  await visitor.close();

  // Robot d'aperçu (WhatsApp, LinkedIn…) : titre et résumé dans l'en-tête.
  const html = await (await request.get(`/publications/${pubId}`, { headers: { "User-Agent": "facebookexternalhit/1.1" } })).text();
  expect(html).toContain(`<meta property="og:title" content="${TITLE}"/>`);
  expect(html).toContain(`<meta property="og:description" content="Qualité de l&#x27;eau dans 120 ménages."/>`);
});
