/**
 * Organisation facultative et invitations par e-mail (ADR 0020), contre un Supabase local :
 * - l'inscription ne crée aucune organisation (espace personnel seul) ;
 * - la créatrice crée une organisation quand elle veut travailler en groupe ;
 * - une personne qui a déjà un compte reçoit une notification et accepte (elle est alors
 *   dans deux espaces) ;
 * - une personne sans compte reçoit un lien par e-mail, s'inscrit et refuse ; l'autrice
 *   de l'invitation est prévenue ;
 * - un membre peut quitter l'organisation.
 *
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/org-invitations-local-stack.spec.ts --trace off
 */
import { execFileSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";

const DB = process.env.E2E_DB_URL ?? "postgresql://postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

test.skip(!process.env.E2E_SUPABASE_LOCAL, "Supabase local requis (E2E_SUPABASE_LOCAL=1)");
test.describe.configure({ mode: "serial" });

function sql(query: string) {
  return execFileSync("psql", [DB, "-Atc", query], { encoding: "utf8" }).trim();
}

type MailMessage = { ID: string; Subject: string };
async function messages(to: string): Promise<MailMessage[]> {
  const list = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`).then((r) => r.json());
  return list.messages ?? [];
}

async function emailCode(to: string) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    for (const item of await messages(to)) {
      if (!/code/i.test(item.Subject)) continue;
      const message = await fetch(`${MAILPIT}/api/v1/message/${item.ID}`).then((r) => r.json());
      const code = /\b(\d{6})\b/.exec(`${message.Text} ${message.HTML}`)?.[1];
      if (code) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Aucun code reçu pour ${to}`);
}

async function signUp(page: Page, email: string, name: string, institution = "") {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Nom complet").fill(name);
  if (institution) await page.getByLabel("Institution / laboratoire").fill(institution);
  await page.getByLabel("Pays").selectOption("CD");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
}

async function openPage(browser: Browser) {
  return browser.newPage({ viewport: { width: 1280, height: 900 }, locale: "fr-FR" });
}

const run = Date.now();
const owner = `responsable.${run}@example.org`;
const member = `collegue.${run}@example.org`;
const stranger = `nouvelle.${run}@example.org`;
const ORG = `Labo Équateur ${run}`;
let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await openPage(browser);
});

test("inscription : aucune organisation imposée, l'espace personnel suffit", async () => {
  test.setTimeout(120_000);
  await signUp(page, owner, "Responsable Équateur", `Université de Mbandaka ${run}`);
  await page.waitForURL(/\/app$/);
  expect(sql(`select string_agg(o.kind::text, ',') from public.organization_members m join public.organizations o on o.id = m.org_id
              join public.profiles p on p.id = m.user_id where p.email = '${owner}'`)).toBe("personal");

  // La collecte propose l'espace personnel ; créer l'organisation de l'institution est un choix.
  await page.goto("/app/collect");
  await expect(page.getByLabel("Espace")).toHaveValue(/^[0-9a-f-]{36}$/);
  await expect(page.getByLabel("Espace").locator("option:checked")).toHaveText("Espace personnel (vous seul)");
  await expect(page.getByLabel("Espace").locator("option", { hasText: "Créer l'organisation" })).toHaveCount(1);

  await page.goto("/app/organisation");
  await expect(page.getByTestId("solo-hint")).toContainText("Vous travaillez seul");
  await page.screenshot({ path: "test-results/org-solo.png", fullPage: true });
  // Message d'explication : « J'ai compris » le ferme pour de bon ; la FAQ le réaffiche.
  await page.getByTestId("solo-hint").getByRole("button", { name: "J'ai compris" }).click();
  await expect(page.getByTestId("solo-hint")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
  await expect(page.getByTestId("solo-hint")).toHaveCount(0);
  await page.goto("/app/faq");
  await page.getByRole("button", { name: /Réafficher les messages d'aide \(1\)/ }).first().click();
  await page.goto("/app/organisation");
  await expect(page.getByTestId("solo-hint")).toContainText("Vous travaillez seul");
  await page.getByTestId("solo-hint").getByRole("button", { name: "Créer une organisation" }).click();
  const form = page.getByRole("form", { name: "Nouvelle organisation" });
  await form.getByLabel("Nom de l'organisation").fill(ORG);
  await form.getByRole("button", { name: "Créer l'organisation" }).click();
  await expect(page.getByText(`Organisation « ${ORG} » créée.`)).toBeVisible();
  await expect(page.getByTestId("solo-hint")).toHaveCount(0);
});

test("compte existant : notification, acceptée ; il appartient à deux espaces", async ({ browser }) => {
  test.setTimeout(120_000);
  const colleague = await openPage(browser);
  await signUp(colleague, member, "Collègue Mbandaka");
  await colleague.waitForURL(/\/app$/);

  await page.goto("/app/organisation");
  await page.getByRole("tab", { name: /^Équipe/ }).click();
  await page.getByLabel("Adresse e-mail").fill(member);
  await page.getByLabel("Rôle", { exact: true }).selectOption({ label: "Chercheur" });
  await page.getByRole("button", { name: "Inviter" }).click();
  await expect(page.getByText(`${member} a déjà un compte : une notification lui demande d'accepter`)).toBeVisible();
  expect((await messages(member)).filter((item) => /Invitation/.test(item.Subject))).toHaveLength(0);

  await colleague.reload();
  await colleague.getByRole("button", { name: /^Notifications : 1 non lue/ }).filter({ visible: true }).click();
  const panel = colleague.getByRole("dialog", { name: "Notifications" });
  const invitation = panel.getByTestId("notification").filter({ hasText: `${ORG} vous invite à rejoindre l'organisation` });
  await expect(invitation).toContainText("Comme chercheur, de la part de Responsable Équateur.");
  await expect(panel).toHaveCSS("opacity", "1");
  await colleague.screenshot({ path: "test-results/org-invitation-notification.png" });
  await invitation.getByRole("button", { name: "Accepter" }).click();
  await expect(colleague.getByText(`Vous avez rejoint ${ORG}.`)).toBeVisible();
  await expect(panel.getByTestId("notification").filter({ hasText: "vous invite" })).toHaveCount(0);
  expect(sql(`select string_agg(o.kind::text || ':' || m.role, ',' order by o.kind) from public.organization_members m
              join public.organizations o on o.id = m.org_id join public.profiles p on p.id = m.user_id where p.email = '${member}'`)).toBe(
    "personal:owner,team:researcher",
  );

  // Il peut quitter l'organisation.
  await panel.getByRole("button", { name: "Fermer les notifications" }).click();
  await colleague.goto("/app/organisation");
  await colleague.getByRole("combobox").first().selectOption({ label: `${ORG} · Chercheur` });
  await colleague.getByRole("button", { name: "Quitter", exact: true }).click();
  await colleague.getByRole("alertdialog").getByRole("button", { name: "Quitter l'organisation" }).click();
  await expect(colleague.getByText(`Vous avez quitté ${ORG}.`)).toBeVisible();
  expect(sql(`select count(*) from public.organization_members m join public.profiles p on p.id = m.user_id where p.email = '${member}'`)).toBe("1");
  await colleague.close();
});

test("sans compte : lien par e-mail, inscription, refus ; l'autrice est prévenue", async ({ browser }) => {
  test.setTimeout(120_000);
  await page.getByLabel("Adresse e-mail").fill(stranger);
  await page.getByLabel("Rôle", { exact: true }).selectOption({ label: "Analyste" });
  await page.getByRole("button", { name: "Inviter" }).click();
  await expect(page.getByText(`${stranger} n'a pas encore de compte : un lien d'inscription lui est envoyé par e-mail`)).toBeVisible();

  // L'e-mail d'invitation : nom de l'organisation et lien vers la connexion, adresse pré-remplie.
  let link = "";
  for (let attempt = 0; attempt < 30 && !link; attempt += 1) {
    const invite = (await messages(stranger)).find((item) => /Invitation/.test(item.Subject));
    if (invite) {
      const message = await fetch(`${MAILPIT}/api/v1/message/${invite.ID}`).then((r) => r.json());
      expect(message.HTML).toContain(ORG);
      link = /href="([^"]+)"/.exec(message.HTML)?.[1]?.replaceAll("&amp;", "&") ?? "";
    } else await new Promise((resolve) => setTimeout(resolve, 500));
  }
  expect(link).toContain("/login?");
  const newcomer = await openPage(browser);
  await newcomer.goto(link);
  await expect(newcomer.getByLabel("Email")).toHaveValue(stranger);
  await newcomer.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await newcomer.getByRole("button", { name: "Recevoir un code" }).click();
  await newcomer.getByLabel("Code à 6 chiffres").fill(await emailCode(stranger));
  await newcomer.getByRole("button", { name: "Valider le code" }).click();
  await newcomer.waitForURL(/\/bienvenue/);
  await newcomer.getByLabel("Nom complet").fill("Nouvelle Personne");
  await newcomer.getByLabel("Pays").selectOption("CD");
  await newcomer.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await newcomer.waitForURL(/\/app\/organisation/);

  // L'invitation l'attend : sur la page et dans ses notifications.
  await expect(newcomer.getByRole("region", { name: "Invitations reçues" })).toContainText(ORG);
  await newcomer.getByRole("region", { name: "Invitations reçues" }).getByRole("button", { name: "Refuser" }).click();
  await expect(newcomer.getByText(`Invitation de ${ORG} refusée.`)).toBeVisible();
  expect(sql(`select count(*) from public.organization_members m join public.profiles p on p.id = m.user_id where p.email = '${stranger}'`)).toBe("1");
  expect(sql(`select count(*) from public.notifications n join public.profiles p on p.id = n.user_id where p.email = '${stranger}' and n.kind = 'org.invitation'`)).toBe(
    "0",
  );
  await newcomer.close();

  await page.reload();
  await page.getByRole("button", { name: /^Notifications : \d+ non lue/ }).filter({ visible: true }).click();
  await expect(page.getByRole("dialog", { name: "Notifications" }).getByText(`${stranger} a refusé de rejoindre ${ORG}`)).toBeVisible();
});
