/**
 * Missions de terrain (ADR 0023), contre un Supabase local : le chercheur confie une
 * mission et une enveloppe à un superviseur et lui remet une avance ; le superviseur
 * déclare ses dépenses sur son téléphone ; le chercheur en accepte une (elle devient une
 * dépense payée du projet) et en refuse une avec un motif ; le superviseur voit le motif ;
 * la mission est soldée avec le reliquat rendu.
 *
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/field-missions-local-stack.spec.ts --trace off
 */
import { execFileSync } from "node:child_process";
import { crc32, deflateSync } from "node:zlib";
import { devices, expect, test, type Page } from "@playwright/test";

const DB = process.env.E2E_DB_URL ?? "postgresql://postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

test.skip(!process.env.E2E_SUPABASE_LOCAL, "Supabase local requis (E2E_SUPABASE_LOCAL=1)");

function sql(query: string) {
  return execFileSync("psql", [DB, "-v", "ON_ERROR_STOP=1", "-Atq"], { input: query, encoding: "utf8" }).trim();
}

/** Petite image PNG (reçu factice) : un dégradé, assez pour que le téléphone la décode et la réduise. */
function receiptPng(width = 64, height = 48) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) rows.set([x * 4, y * 5, 200], y * (width * 3 + 1) + 1 + x * 3);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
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

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test("mission confiée, avance, dépenses déclarées sur le téléphone, examen et solde", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const run = Date.now();
  const email = `missions.${run}@example.org`;
  const ORG = `Labo Missions ${run}`;
  await page.setViewportSize({ width: 1440, height: 1000 });

  await signIn(page, email, "Nadia Kalala");
  const ownerId = sql(`select id from public.profiles where email = '${email}'`);
  const orgId = sql(`insert into public.organizations (kind, name, slug, plan) values ('team', '${ORG}', 'missions-${run}', 'team') returning id`);
  sql(`insert into public.organization_members (org_id, user_id, role) values ('${orgId}', '${ownerId}', 'owner')`);
  const projectId = sql(`insert into public.research_projects (org_id, name) values ('${orgId}', 'Nutrition Équateur') returning id`);
  // Superviseur créé comme le ferait le chercheur (le code n'est rendu qu'une fois).
  const samCode = sql(`
    begin;
    set local role authenticated;
    set local request.jwt.claims to '{"sub": "${ownerId}", "role": "authenticated"}';
    select access_code from public.create_field_agent('${projectId}', 'Sam Bokele', 'supervisor');
    commit;
  `);
  expect(samCode).toMatch(/\w{4,}/);

  // Budget du projet, puis l'onglet des missions.
  await page.goto("/app/organisation");
  await page.getByLabel("Espace", { exact: true }).selectOption({ label: `${ORG} · Propriétaire` });
  await page
    .getByRole("tablist", { name: "Sections du tableau de bord" })
    .getByRole("tab", { name: /^Budget/ })
    .click();
  await page.getByLabel("Devise du projet").selectOption("USD");
  await page.getByRole("button", { name: "Ouvrir le budget" }).click();
  await expect(page.getByText("Budget ouvert.")).toBeVisible();
  const tabs = page.getByRole("tablist", { name: "Gestion financière du projet" });
  await tabs.getByRole("tab", { name: "Missions terrain" }).click();

  const form = page.getByRole("form", { name: "Confier une mission à un superviseur" });
  const sup = form.getByLabel("Superviseur");
  await sup.selectOption(
    (await sup
      .locator("option")
      .filter({ hasText: /^Sam Bokele/ })
      .getAttribute("value")) ?? "",
  );
  await form.getByLabel("Intitulé de la mission (affectation)").fill("Supervision Mbandaka, vague 1");
  await form.getByLabel("Lieu (facultatif)").fill("Mbandaka");
  await form.getByLabel("Début", { exact: true }).fill(day(-3));
  await form.getByLabel("Fin", { exact: true }).fill(day(10));
  await form.getByLabel("Enveloppe de la mission").fill("500");
  await form.getByRole("button", { name: "Créer la mission" }).click();
  await expect(page.getByText("Mission créée : le superviseur la voit sur son téléphone.")).toBeVisible();

  const mission = page.getByTestId("mission");
  await mission.getByLabel("Montant de l'avance").fill("300");
  await mission.getByLabel("Moyen").selectOption({ label: "Mobile money" });
  await mission.getByLabel("Référence (facultatif)").fill("MP-4471");
  await mission.getByRole("button", { name: "Remettre une avance" }).click();
  await expect(page.getByText("Avance enregistrée.")).toBeVisible();
  await expect(mission).toContainText("MP-4471");

  // Téléphone de Sam : sa mission, deux dépenses.
  const samContext = await browser.newContext({ ...devices["Pixel 7"], baseURL, locale: "fr-FR" });
  const sam = await samContext.newPage();
  await sam.goto("/collect");
  await sam.getByLabel("Votre code d'accès").fill(samCode);
  await sam.getByRole("button", { name: "Se connecter" }).click();
  const phone = sam.getByTestId("field-mission");
  await expect(phone).toContainText("Supervision Mbandaka, vague 1");
  await expect(phone).toContainText("300");

  async function declare(label: string, amount: string, category: string, photo = false) {
    await phone.getByRole("button", { name: "Déclarer une dépense" }).click();
    await phone.getByLabel("Catégorie").selectOption({ label: category });
    await phone.getByLabel("Objet de la dépense").fill(label);
    await phone.getByLabel(/^Montant/).fill(amount);
    if (photo) {
      await phone.getByLabel("Photographier le reçu").setInputFiles({ name: "recu.png", mimeType: "image/png", buffer: receiptPng() });
      await expect(phone.getByRole("img", { name: "Aperçu du reçu" })).toBeVisible();
    }
    await phone.getByRole("button", { name: "Envoyer la dépense" }).click();
    await expect(sam.getByText("Dépense envoyée : le chercheur va l'examiner.").last()).toBeVisible();
    await expect(phone.getByTestId("field-mission-expense").filter({ hasText: label })).toContainText("À valider");
  }
  await declare("Moto-taxi vers Bikoro", "120", "Transport et carburant", true);
  await expect(phone.getByTestId("field-mission-expense").filter({ hasText: "Moto-taxi vers Bikoro" })).toContainText("Photo du reçu jointe");
  await declare("Repas équipe", "45", "Per diem");
  // Photo ajoutée après coup, hors réseau : elle attend, puis part au retour du réseau.
  const meal = phone.getByTestId("field-mission-expense").filter({ hasText: "Repas équipe" });
  await samContext.setOffline(true);
  await meal.getByLabel("Ajouter la photo du reçu").setInputFiles({ name: "repas.png", mimeType: "image/png", buffer: receiptPng(40, 40) });
  await expect(meal).toContainText("Photo du reçu en attente de réseau");
  await samContext.setOffline(false);
  await sam.reload();
  await expect(phone.getByTestId("field-mission-expense").filter({ hasText: "Repas équipe" })).toContainText("Photo du reçu jointe");
  expect(sql(`select count(*) || ' ' || bool_and(receipt_size > 0) from public.mission_expenses where receipt_path is not null`)).toBe("2 true");
  await sam.screenshot({ path: "test-results/field-missions-phone.png", fullPage: true });

  // Sam rédige un rapport intermédiaire ; le brouillon survit à un rechargement.
  await phone.getByRole("button", { name: "Rédiger un rapport de mission" }).click();
  const reportForm = phone.getByRole("form", { name: "Nouveau rapport de mission" });
  await expect(reportForm.getByLabel("Type de rapport")).toHaveValue("interim");
  await reportForm.getByLabel("Activités réalisées").fill("Suivi de 3 équipes à Bikoro\nContrôle de 12 fiches");
  await sam.reload();
  await phone.getByRole("button", { name: "Reprendre le brouillon de rapport" }).click();
  await expect(reportForm.getByLabel("Activités réalisées")).toHaveValue("Suivi de 3 équipes à Bikoro\nContrôle de 12 fiches");
  await reportForm.getByLabel(/^Difficultés rencontrées/).fill("Pluies : la route de Bikoro est coupée deux jours");
  await reportForm.getByLabel(/^Recommandations/).fill("Prévoir une pirogue pour la vague 2");
  await sam.screenshot({ path: "test-results/field-missions-report-phone.png", fullPage: true });
  await reportForm.getByRole("button", { name: "Envoyer le rapport" }).click();
  await expect(sam.getByText("Rapport envoyé à votre supérieur.")).toBeVisible();
  await expect(phone.getByTestId("field-mission-report")).toContainText("À examiner");

  // Chercheur : notifié ; accepte la première, refuse la seconde avec un motif.
  expect(sql(`select count(*) from public.notifications n where n.user_id = '${ownerId}' and n.kind = 'budget.mission_expense'`)).not.toBe("0");
  await page.reload();
  await page.getByLabel("Espace", { exact: true }).selectOption({ label: `${ORG} · Propriétaire` });
  await page
    .getByRole("tablist", { name: "Sections du tableau de bord" })
    .getByRole("tab", { name: /^Budget/ })
    .click();
  await tabs.getByRole("tab", { name: "Missions terrain" }).click();
  const moto = mission.getByTestId("mission-expense").filter({ hasText: "Moto-taxi vers Bikoro" });
  await expect(moto.getByRole("img", { name: "Reçu : Moto-taxi vers Bikoro" })).toBeVisible();
  expect(await moto.getByRole("img", { name: "Reçu : Moto-taxi vers Bikoro" }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(64);
  await page.screenshot({ path: "test-results/field-missions-receipt.png", fullPage: true });
  await mission.getByRole("button", { name: "Accepter : Moto-taxi vers Bikoro" }).click();
  await expect(page.getByText("Dépense acceptée : ajoutée aux dépenses du projet, avec la photo du reçu.")).toBeVisible();
  expect(
    sql(`select r.mime_type || ' ' || (r.file_name like 'recu-MIS-%') from public.expense_receipts r
         join public.project_expenses e on e.id = r.expense_id where e.project_id = '${projectId}'`),
  ).toBe("image/jpeg true");
  const mealRow = mission.getByTestId("mission-expense").filter({ hasText: "Repas équipe" });
  await mealRow.getByLabel("Motif (obligatoire pour refuser)").fill("Repas déjà couverts par le per diem");
  await mission.getByRole("button", { name: "Refuser : Repas équipe" }).click();
  await expect(page.getByText("Dépense refusée.")).toBeVisible();
  expect(
    sql(`select status || ' ' || amount::int || ' ' || (label like 'Mission Supervision Mbandaka%')
         from public.project_expenses where project_id = '${projectId}'`),
  ).toBe("paid 120 true");

  // Rapport : compléments demandés, Sam complète et renvoie, puis approbation et export Word.
  expect(sql(`select count(*) from public.notifications n where n.user_id = '${ownerId}' and n.kind = 'budget.mission_report'`)).toBe("1");
  const report = mission.getByTestId("mission-report");
  await expect(report).toContainText("Pluies : la route de Bikoro est coupée deux jours");
  await report.getByLabel("Avis ou compléments demandés").fill("Ajoutez le nombre de ménages enquêtés");
  await report.getByRole("button", { name: "Demander des compléments" }).click();
  await expect(page.getByText("Compléments demandés au superviseur.")).toBeVisible();
  await sam.reload();
  const sent = phone.getByTestId("field-mission-report");
  await expect(sent).toContainText("À compléter : Ajoutez le nombre de ménages enquêtés");
  await sent.getByRole("button", { name: "Compléter et renvoyer" }).click();
  const fix = phone.getByRole("form", { name: "Compléter le rapport" });
  await fix.getByLabel(/^Résultats et avancement/).fill("48 ménages enquêtés sur 60");
  await fix.getByRole("button", { name: "Envoyer le rapport" }).click();
  await expect(sam.getByText("Rapport envoyé à votre supérieur.")).toBeVisible();
  await expect(sent).toContainText("version 2");
  await page.reload();
  await page.getByLabel("Espace", { exact: true }).selectOption({ label: `${ORG} · Propriétaire` });
  await page
    .getByRole("tablist", { name: "Sections du tableau de bord" })
    .getByRole("tab", { name: /^Budget/ })
    .click();
  await tabs.getByRole("tab", { name: "Missions terrain" }).click();
  await expect(report).toContainText("48 ménages enquêtés sur 60");
  await expect(report).toContainText("version 2");
  await report.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/field-missions-report-researcher.png" });
  const download = page.waitForEvent("download");
  await report.getByRole("button", { name: "Word" }).click();
  expect((await download).suggestedFilename()).toMatch(/^rapport-mission-interim-.*\.docx$/);
  await report.getByLabel("Avis ou compléments demandés").fill("Merci, bon rapport");
  await report.getByRole("button", { name: "Approuver" }).click();
  await expect(page.getByText("Rapport approuvé.")).toBeVisible();
  await expect(report).toContainText("Approuvé");

  // Solde : 300 avancés − 120 acceptés = 180 à rendre.
  await expect(mission).toContainText("Le superviseur doit rendre");
  await expect(mission.getByLabel("Reliquat rendu")).toHaveValue("180");
  await page.screenshot({ path: "test-results/field-missions-researcher.png", fullPage: true });
  await mission.getByLabel("Note de clôture (facultatif)").fill("Reliquat remis en espèces");
  await mission.getByRole("button", { name: "Clôturer la mission" }).click();
  await expect(page.getByText("Mission clôturée.")).toBeVisible();
  await expect(mission).toContainText("Équilibrée");

  // Le superviseur voit le motif du refus et la mission soldée.
  await sam.reload();
  await expect(phone).toContainText("Motif du refus : Repas déjà couverts par le per diem");
  await expect(phone).toContainText("Clôturée");
  await expect(phone.getByTestId("field-mission-report")).toContainText("Approuvé");
  await expect(phone.getByTestId("field-mission-report")).toContainText("Avis : Merci, bon rapport");
  await expect(phone.getByRole("button", { name: "Déclarer une dépense" })).toHaveCount(0);

  await samContext.close();
});
