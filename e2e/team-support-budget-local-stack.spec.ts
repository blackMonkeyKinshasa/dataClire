/**
 * Équipe, assistance, budget et pseudonymes (ADR 0017) contre un Supabase local :
 * droits de chaque membre et changement de rôle en lot, budget d'un projet (prévision,
 * salaire d'un enquêteur sous pseudonyme, export), ticket d'assistance traité dans /admin.
 *
 * Ignoré par défaut. Lancer avec l'application configurée sur le Supabase local :
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/team-support-budget-local-stack.spec.ts --trace off
 */
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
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

function totp(secret: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const start = hmac[hmac.length - 1] & 0xf;
  return String((hmac.readUInt32BE(start) & 0x7fffffff) % 1_000_000).padStart(6, "0");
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
const email = `directrice.${run}@example.org`;
const ORG = `Projet Tshopo ${run}`;
const TICKET = `Pyramide des âges par sexe ${run}`;
let page: Page;
let orgId = "";
let projectId = "";

function seed(owner: string) {
  orgId = sql(`insert into public.organizations (kind, name, slug, plan) values ('team', '${ORG}', 'tshopo-${run}', 'team') returning id`).split("\n")[0];
  sql(`
    insert into public.organization_members (org_id, user_id, role) values ('${orgId}', '${owner}', 'owner');
    insert into auth.users (id, email, last_sign_in_at)
      select gen_random_uuid(), x.email, now() from (values ('jules.${run}@example.org'), ('lea.${run}@example.org'), ('marc.${run}@example.org')) x(email);
    insert into public.organization_members (org_id, user_id, role)
      select '${orgId}', p.id, case when p.email like 'jules.%' then 'admin' when p.email like 'lea.%' then 'analyst' else 'viewer' end::public.org_role
      from public.profiles p where p.email in ('jules.${run}@example.org', 'lea.${run}@example.org', 'marc.${run}@example.org');
    update public.profiles set full_name = initcap(split_part(email, '.', 1)) where email like '%.${run}@example.org' and email <> '${email}';
  `);
  projectId = sql(`insert into public.research_projects (org_id, name) values ('${orgId}', 'Nutrition Tshopo') returning id`).split("\n")[0];
  sql(`
    insert into public.surveys (org_id, project_id, title, status) values ('${orgId}', '${projectId}', 'Ménages de Kisangani', 'open');
    insert into public.field_agents (org_id, project_id, display_name, role) values
      ('${orgId}', '${projectId}', 'Patrick Lokwa', 'enumerator'), ('${orgId}', '${projectId}', 'Sarah Amisi', 'supervisor');
  `);
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
});
test.afterAll(async () => {
  await page.close();
});

test("équipe : droits de chaque membre et changement de rôle en lot", async () => {
  await signIn(page, email, "Bénédicte Mwamba");
  seed(sql(`select id from public.profiles where email = '${email}'`));

  await page.goto("/app/organisation");
  await page.getByLabel("Espace", { exact: true }).selectOption({ label: `${ORG} · Propriétaire` });
  const tabs = page.getByRole("tablist", { name: "Sections du tableau de bord" });
  await tabs.getByRole("tab", { name: /^Équipe/ }).click();

  // Droits d'une analyste : dépliés depuis sa ligne.
  const lea = page.getByRole("row").filter({ hasText: `lea.${run}` });
  await lea.getByText(/^Droits : \d+ sur \d+$/).click();
  await expect(lea.getByRole("list", { name: "Peut" }).getByText("Voir les enquêteurs sous pseudonyme")).toBeVisible();
  await expect(lea.getByRole("list", { name: "Ne peut pas" }).getByText("Tenir le budget du projet (prévisions, dépenses, salaires)")).toBeVisible();

  // Propriétaire : tout le monde est modifiable, administrateur compris.
  await expect(page.getByText("Propriétaire : vous pouvez changer le rôle de tout le monde, sauf le vôtre.")).toBeVisible();
  await page.getByLabel(`Sélectionner Lea`).check();
  await page.getByLabel(`Sélectionner Marc`).check();
  await expect(page.getByText("2 membre(s) sélectionné(s)")).toBeVisible();
  await page.getByLabel("Nouveau rôle").selectOption({ label: "Chercheur" });
  await page.getByRole("button", { name: "Appliquer à la sélection" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Changer les rôles" }).click();
  await expect(page.getByText("Rôle « Chercheur » appliqué.")).toBeVisible();
  expect(
    sql(`select string_agg(m.role::text, ',' order by p.email) from public.organization_members m join public.profiles p on p.id = m.user_id
         where m.org_id = '${orgId}' and p.email in ('lea.${run}@example.org', 'marc.${run}@example.org')`),
  ).toBe("researcher,researcher");
  expect(sql(`select count(*) from public.audit_logs where org_id = '${orgId}' and action = 'member.role_changed'`)).toBe("2");

  // Tout sélectionner, puis tout décocher.
  await page.getByLabel("Sélectionner tous les membres modifiables").check();
  await expect(page.getByText("3 membre(s) sélectionné(s)")).toBeVisible();
  await page.getByRole("button", { name: "Tout décocher" }).click();
  await page.screenshot({ path: "test-results/team-bulk-roles.png", fullPage: true });

  await tabs.getByRole("tab", { name: /^Rôles et droits/ }).click();
  const matrix = page.getByRole("region", { name: "Tableau des droits par rôle" });
  await expect(matrix).toBeVisible();
  await expect(matrix.getByRole("row", { name: /Tenir le budget du projet/ })).toBeVisible();
});

test("budget : prévision, salaire d'un enquêteur sous pseudonyme, dépassement, export", async () => {
  const pseudonym = sql(`select pseudonym from public.field_agents where project_id = '${projectId}' and display_name = 'Patrick Lokwa'`);
  expect(pseudonym).toMatch(/^ENQ-[2-9A-HJ-NP-Z]{4}$/);

  const tabs = page.getByRole("tablist", { name: "Sections du tableau de bord" });
  await tabs.getByRole("tab", { name: /^Budget/ }).click();
  await page.getByLabel("Devise du projet").selectOption("CDF");
  // Enquête choisie une seule fois : la seule du projet est déjà proposée.
  await expect(page.getByLabel("Enquête", { exact: true }).locator("option:checked")).toHaveText("Ménages de Kisangani");
  await page.getByRole("button", { name: "Ouvrir le budget" }).click();
  await expect(page.getByText("Budget ouvert.")).toBeVisible();
  // Gestion financière (ADR 0021) : prévisions et dépenses sont sous « Budget et dépenses ».
  await page.getByRole("tablist", { name: "Gestion financière du projet" }).getByRole("tab", { name: "Budget et dépenses" }).click();

  const line = page.getByRole("form", { name: "Ajouter une prévision" });
  await line.getByLabel("Poste").fill("Enquêteurs : 2 × 10 jours");
  await line.getByLabel("Unité 1").selectOption({ label: "Salaires" });
  await expect(line.getByLabel("Enquête")).toHaveCount(0);
  await line.getByLabel("Fréquence 1").fill("20");
  await line.getByLabel("Coût unitaire").fill("25 000");
  await expect(line.getByText(/Coût total : 500\s000/)).toBeVisible();
  await line.getByRole("button", { name: "Ajouter la prévision" }).click();
  await expect(page.getByText("Prévision ajoutée.")).toBeVisible();

  const expense = page.getByRole("form", { name: "Enregistrer une dépense" });
  await expense.getByLabel("Libellé").fill("Salaire semaine 1");
  await expense.getByLabel("Montant (CDF)").fill("300000");
  await expect(expense.getByLabel("Enquête")).toHaveCount(0);
  await expense.getByLabel("Agent de terrain (facultatif)").selectOption({ label: `${pseudonym} · Patrick Lokwa` });
  await expense.getByRole("button", { name: "Enregistrer la dépense" }).click();
  await expect(page.getByText("Dépense enregistrée.")).toBeVisible();

  await expect(expense.getByLabel("Libellé")).toHaveValue("");
  await expect(page.getByRole("row").filter({ hasText: "Salaire semaine 1" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Enquêteurs : 2 × 10 jours.*Ménages de Kisangani/ })).toBeVisible();
  await expect(page.getByLabel("Enquête du budget").locator("option:checked")).toHaveText("Ménages de Kisangani");
  await expense.getByLabel("Libellé").fill("Carburant moto");
  await expense.getByLabel("Montant (CDF)").fill("80 000");
  await expense.getByLabel("Catégorie").selectOption({ label: "Transport et carburant" });
  // Justificatif joint dès l'enregistrement de la dépense.
  await expense.getByLabel("Pièces justificatives (facultatif)").setInputFiles({
    name: "facture-station.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"),
  });
  await expect(expense.getByText("1 fichier(s) : facture-station.pdf")).toBeVisible();
  await expense.getByRole("button", { name: "Enregistrer la dépense" }).click();
  await expect(page.getByText("Dépense enregistrée avec 1 justificatif(s).")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Carburant moto" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Justificatifs de Carburant moto : 1" })).toBeVisible();
  await expect(page.getByTestId("missing-receipts")).toContainText("1 dépense(s)");

  // Pièce ajoutée après coup, ouverte (adresse signée), puis retirée.
  await page.getByRole("button", { name: "Justificatifs de Salaire semaine 1 : 0" }).click();
  const panel = page.getByTestId("receipts-panel");
  await panel.getByLabel("Ajouter une pièce").setInputFiles({ name: "recu-salaire.png", mimeType: "image/png", buffer: Buffer.from("89504e470d0a1a0a", "hex") });
  await expect(page.getByText("1 pièce(s) jointe(s).")).toBeVisible();
  await expect(panel.getByRole("list", { name: "Pièces jointes" }).getByText("recu-salaire.png")).toBeVisible();
  await expect(page.getByTestId("missing-receipts")).toHaveCount(0);
  const [tab] = await Promise.all([page.waitForEvent("popup"), panel.getByRole("button", { name: "Ouvrir recu-salaire.png" }).click()]);
  await tab.waitForURL(/\/storage\/v1\/object\/sign\/budget-receipts\//);
  await tab.close();
  await page.screenshot({ path: "test-results/budget-receipts.png", fullPage: true });
  await panel.getByRole("button", { name: "Retirer recu-salaire.png" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Retirer" }).click();
  await expect(page.getByText("Pièce retirée.")).toBeVisible();
  await expect(panel.getByText("Aucune pièce", { exact: false })).toBeVisible();
  await panel.getByRole("button", { name: "Fermer les justificatifs" }).click();
  expect(sql(`select count(*) from public.expense_receipts where project_id = '${projectId}'`)).toBe("1");
  expect(sql(`select count(*) from storage.objects where bucket_id = 'budget-receipts' and name like '${orgId}/${projectId}/%'`)).toBe("1");

  const kpis = page.getByRole("region", { name: "Chiffres clés du budget" });
  await expect(kpis.getByText(/76 % du prévu/)).toBeVisible();
  await expect(page.getByText("Dépenses sans prévision :")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Salaires par agent (pseudonyme)" })).toBeVisible();
  await expect(page.getByText(pseudonym, { exact: true }).first()).toBeVisible();
  // Les récapitulatifs désignent l'agent par son pseudonyme, pas par son nom.
  await expect(page.getByRole("row").filter({ hasText: "Salaire semaine 1" }).getByText(pseudonym)).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Salaire semaine 1" }).getByText("Patrick Lokwa")).toHaveCount(0);
  await page.screenshot({ path: "test-results/budget.png", fullPage: true });

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exporter les dépenses (CSV)" }).click()]);
  const csv = readFileSync((await download.path())!, "utf8");
  expect(csv).toContain(pseudonym);
  expect(csv).not.toContain("Patrick");
  expect(csv).toContain("Montant (CDF)");
  expect(csv).toContain("Justificatifs joints");

  expect(sql(`select count(*) from public.project_expenses where project_id = '${projectId}'`)).toBe("2");
  expect(sql(`select count(*) from public.audit_logs where org_id = '${orgId}' and action like 'budget.%'`)).toBe("6");
  expect(sql(`select count(*) from public.audit_logs where org_id = '${orgId}' and action like 'budget.receipt_%'`)).toBe("3");
  // Le budget est à part des enquêtes : aucune fiche, aucune colonne d'enquête touchée.
  expect(sql(`select count(*) from public.submissions where project_id = '${projectId}'`)).toBe("0");
});

test("assistance : demande de graphique, traitée par l'équipe Moko", async ({ browser }) => {
  await page.goto("/app/assistance?type=chart&from=/app");
  await expect(page.getByRole("heading", { name: "Assistance", level: 1 })).toBeVisible();
  const form = page.getByRole("form", { name: "Nouvelle demande" });
  await expect(form.getByLabel("Demander un graphique")).toBeChecked();
  await form.getByLabel("Titre").fill(TICKET);
  await form.getByLabel("Description").fill("Pour comparer la population enquêtée à celle du recensement.");
  await form.getByLabel("Organisation concernée (facultatif)").selectOption({ label: ORG });
  await form.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(page.getByText("Demande envoyée à l'équipe Moko.")).toBeVisible();
  const mine = page.getByTestId("my-ticket").filter({ hasText: TICKET });
  await expect(mine.getByText("Ouvert", { exact: true })).toBeVisible();
  expect(sql(`select kind || '|' || coalesce(page, '') from public.support_tickets where title = '${TICKET}'`)).toBe("chart|/app");

  // Équipe Moko : un autre compte (support), double authentification, onglet Assistance.
  const staff = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const staffEmail = `support.${run}@example.org`;
  await signIn(staff, staffEmail, "Yannick Support");
  sql(`insert into public.platform_admins (user_id, role) select id, 'support' from public.profiles where email = '${staffEmail}'`);
  await staff.goto("/admin");
  await staff.getByRole("button", { name: "Commencer" }).click();
  const secret = (await staff.getByTestId("totp-secret").textContent())!.trim();
  await staff.getByLabel("Code à 6 chiffres").fill(totp(secret));
  await staff.getByRole("button", { name: "Valider" }).click();
  const tabs = staff.getByRole("tablist", { name: "Sections de la console" });
  await tabs.getByRole("tab", { name: /^Assistance/ }).click();
  await expect(staff.getByRole("region", { name: "Chiffres de l'assistance" }).getByText("En attente de l'équipe")).toBeVisible();
  const ticket = staff.getByTestId("staff-ticket").filter({ hasText: TICKET });
  await expect(ticket.getByText("À répondre")).toBeVisible();
  await expect(ticket.getByText(ORG)).toBeVisible();
  await ticket.getByRole("button", { name: new RegExp(TICKET) }).click();
  await expect(ticket.getByText("Envoyé depuis /app")).toBeVisible();
  await ticket.getByLabel("Votre réponse").fill("Bonne idée : elle arrive dans le menu Graphiques.");
  await ticket.getByRole("button", { name: "Répondre", exact: true }).click();
  await expect(staff.getByText("Réponse envoyée.")).toBeVisible();
  await ticket.getByLabel("Note interne (invisible pour l'auteur)").check();
  await ticket.getByLabel("Note interne", { exact: true }).fill("À ajouter au lot graphiques de janvier.");
  await ticket.getByRole("button", { name: "Ajouter la note" }).click();
  await expect(staff.getByText("Note interne ajoutée.")).toBeVisible();
  await ticket.getByLabel("État").selectOption({ label: "Résolu" });
  await expect(staff.getByText("État mis à jour.")).toBeVisible();
  await ticket.getByRole("button", { name: "Je m'en occupe" }).click();
  await expect(ticket.getByText("suivi par Yannick Support")).toBeVisible();
  await staff.screenshot({ path: "test-results/admin-support.png", fullPage: true });
  await staff.close();
  expect(sql(`select count(*) from public.platform_audit_logs where action = 'support.ticket_updated' and payload ->> 'ticket' = (select number::text from public.support_tickets where title = '${TICKET}')`)).toBe("2");

  await page.goto("/app/assistance");
  const back = page.getByTestId("my-ticket").filter({ hasText: TICKET });
  await expect(back.getByText("Résolu", { exact: true })).toBeVisible();
  await back.getByText(TICKET).click();
  await expect(back.getByText("Bonne idée : elle arrive dans le menu Graphiques.")).toBeVisible();
  await expect(back.getByText("Équipe Moko", { exact: false }).first()).toBeVisible();
  await expect(back.getByText("Yannick")).toHaveCount(0);
  await expect(back.getByText("À ajouter au lot graphiques de janvier.")).toHaveCount(0);
  await back.getByLabel("Votre réponse").fill("Merci !");
  await back.getByRole("button", { name: "Répondre", exact: true }).click();
  await expect(back.getByText("Ouvert", { exact: true })).toBeVisible();
  await back.getByRole("button", { name: "Fermer la demande (c'est réglé)" }).click();
  await expect(back.getByText("Fermé", { exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/assistance.png", fullPage: true });
});
