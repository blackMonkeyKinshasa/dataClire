/**
 * Collecte terrain en mode cloud, contre un Supabase local (scripts/supabase-native/start.sh) :
 * le chercheur connecté crée un projet de collecte (dans l'organisation saisie à l'inscription), le questionnaire et un enquêteur
 * (sans serveur local ni mot de passe superviseur) ; le téléphone se connecte avec le
 * code (session anonyme), saisit hors ligne, envoie à Supabase ; le chercheur reçoit la
 * fiche sans recharger la page (l'enquêteur envoie lui-même), retire l'accès, et réimporte la sauvegarde du téléphone sans doublon.
 *
 * Ignoré par défaut. Lancer avec l'application configurée sur le Supabase local :
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/collect-local-stack.spec.ts --trace off
 */
import { execFileSync } from "node:child_process";
import { devices, expect, test } from "@playwright/test";
import { accessLink } from "../lib/collect/access-link";
import { fakeCameraShowing } from "./fake-camera";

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

test("chercheur cloud → enquêteur (code) → fiche hors ligne → reçue dans Supabase", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const run = Date.now();
  const email = `collecte.${run}@example.org`;
  const projectName = `Collecte ${run}`;
  const title = `Dépistage ${run.toString(36)}`;
  const institution = `Labo Kinshasa ${run}`;
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. Compte chercheur (code e-mail + fiche de bienvenue).
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Nom complet").fill("Chercheuse Collecte");
  await page.getByLabel("Institution / laboratoire").fill(institution);
  await page.getByLabel("Pays").selectOption("CD");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app$/);

  // 2. Collecte : pas de mot de passe superviseur, on crée le projet de collecte.
  await page.goto("/app/collect");
  await expect(page.getByLabel("Mot de passe superviseur", { exact: true })).toHaveCount(0);
  // Aucune organisation imposée (ADR 0020) : l'espace personnel est proposé ; créer
  // l'organisation saisie à l'inscription reste un choix, fait ici pour travailler en groupe.
  await expect(page.getByLabel("Espace").locator("option:checked")).toHaveText("Espace personnel (vous seul)");
  await page.getByLabel("Espace").selectOption("__institution__");
  await expect(page.getByLabel("Espace").locator("option:checked")).toHaveText(`Créer l'organisation « ${institution} » (travail en groupe)`);
  await page.getByLabel("Nom du projet").fill(projectName);
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await expect(page.getByTestId("current-project")).toHaveText(`${projectName} · ${institution}`);
  expect(sql(`select o.kind || '|' || m.role from public.research_projects p join public.organizations o on o.id = p.org_id
              join public.organization_members m on m.org_id = o.id where p.name = '${projectName}'`)).toBe("team|owner");

  // 3. Enquête et questionnaire, publiés dans Supabase.
  await page.getByLabel("Nouvelle enquête").fill(title);
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await page.waitForURL(/\/app\/collect\/[0-9a-f-]{36}$/);
  await page.locator("#add-question-type").selectOption("text");
  await page.getByRole("button", { name: "Ajouter une question" }).click();
  await page.getByTestId("question-row").nth(0).getByLabel("Texte de la question").fill("Identifiant de l'enfant");
  await page.locator("#add-question-type").selectOption("integer");
  await page.getByRole("button", { name: "Ajouter une question" }).click();
  const age = page.getByTestId("question-row").nth(1);
  await age.getByLabel("Texte de la question").fill("Âge en mois");
  await age.getByLabel("Minimum").fill("6");
  await age.getByLabel("Maximum").fill("59");
  await expect(page.getByText("Brouillon enregistré")).toBeVisible();
  await page.getByRole("button", { name: "Publier la version 1" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publier", exact: true }).click();
  await expect(page.getByText("Le questionnaire publié est à jour.")).toBeVisible();
  expect(sql(`select s.status || '|' || count(v.*) from public.surveys s join public.survey_versions v on v.survey_id = s.id
              where s.title = '${title}' group by s.status`)).toBe("open|1");

  // 4. Enquêteur : code montré une fois, enquête attribuée d'office.
  await page.getByRole("link", { name: "Toutes les enquêtes" }).click();
  await page.getByLabel("Nom de l'enquêteur").fill("Awa");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  const code = (await page.getByTestId("enumerator-code-value").innerText()).trim();
  expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  expect(sql(`select count(*) from public.survey_assignments a join public.surveys s on s.id = a.survey_id where s.title = '${title}'`)).toBe("1");
  // Deuxième enquêtrice, qui reprendra une correction si Awa est indisponible.
  await page.getByLabel("Nom de l'enquêteur").fill("Bintou");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(page.getByTestId("enumerator-code")).toContainText("Accès de Bintou");
  await expect(page.getByRole("img", { name: "QR code d'accès de Bintou" })).toBeVisible();
  const codeBintou = (await page.getByTestId("enumerator-code-value").innerText()).trim();

  // 5. Téléphone : connexion par code (session anonyme), saisie hors ligne, envoi.
  const phoneContext = await browser.newContext({ ...devices["Pixel 7"], baseURL, locale: "fr-FR" });
  const phone = await phoneContext.newPage();
  await phone.goto("/collect");
  await phone.getByLabel("Votre code d'accès").fill("AAAA-BBBB-CCCC");
  await phone.getByRole("button", { name: "Se connecter" }).click();
  await expect(phone.getByText("Code d'accès incorrect ou désactivé.")).toBeVisible();
  await phone.getByLabel("Votre code d'accès").fill(code.toLowerCase());
  await phone.getByRole("button", { name: "Se connecter" }).click();
  await expect(phone.getByText(title)).toBeVisible();
  // Le téléphone affiche l'organisation (ADR 0020 : les enquêteurs lui appartiennent).
  await expect(phone.getByText(institution).first()).toBeVisible();

  await phoneContext.setOffline(true);
  await expect(phone.getByText("Hors ligne")).toBeVisible();
  await phone.getByRole("button", { name: `Nouvelle fiche : ${title}` }).click();
  await phone.getByLabel("Identifiant de l'enfant").fill("ENF-001");
  await phone.getByRole("button", { name: "Suivante" }).click();
  await phone.getByLabel("Âge en mois").fill("24");
  await phone.getByRole("button", { name: "Suivante" }).click();
  await phone.getByRole("button", { name: "Terminer la fiche" }).click();
  await expect(phone.getByText("1 fiche(s) en attente d'envoi")).toBeVisible();

  // Retour du réseau : rien ne part tout seul, l'enquêteur peut encore relire et corriger.
  await phoneContext.setOffline(false);
  await expect(phone.getByText("En ligne")).toBeVisible();
  await phone.waitForTimeout(3_000);
  await expect(phone.getByText("1 fiche(s) en attente d'envoi")).toBeVisible();
  const received = () => sql(`select count(*) from public.submissions sub join public.surveys s on s.id = sub.survey_id where s.title = '${title}'`);
  expect(received()).toBe("0");
  // Prêtes à envoyer : une ligne par questionnaire (nombre de fiches), ses fiches au toucher.
  const readyGroup = phone.getByRole("button", { name: `${title} 1 fiche(s)` });
  await expect(readyGroup).toHaveAttribute("aria-expanded", "false");
  await expect(phone.getByRole("button", { name: /ENF-001/ })).toBeHidden();
  await readyGroup.click();
  await phone.getByRole("button", { name: /ENF-001/ }).click();
  await phone.getByRole("button", { name: "Questions" }).click();
  await phone.getByRole("button", { name: /Âge en mois/ }).click();
  await phone.getByLabel("Âge en mois").fill("25");
  await phone.getByRole("button", { name: "Suivante" }).click();
  await phone.getByRole("button", { name: "Terminer la fiche" }).click();
  await expect(phone.getByText("1 fiche(s) en attente d'envoi")).toBeVisible();
  expect(received()).toBe("0");

  // 6. Le chercheur a la page des fiches ouverte : la fiche y arrive sans recharger.
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await page.getByRole("tab", { name: /Données reçues/ }).click();
  await expect(page.getByTestId("submission-count")).toHaveText("0");

  await phone.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(phone.getByText("Envoyées et confirmées (1)")).toBeVisible();
  // La correction faite avant l'envoi est celle reçue (24 → 25).
  expect(sql(`select sub.status || '|' || sub.source || '|' || (select string_agg(value, ',' order by key) from jsonb_each_text(sub.answers))
              from public.submissions sub join public.surveys s on s.id = sub.survey_id where s.title = '${title}'`)).toBe("received|agent|25,ENF-001");

  await expect(page.getByTestId("submission-count")).toHaveText("1", { timeout: 20_000 });
  await expect(page.getByText("1 nouvelle(s) fiche(s) reçue(s).")).toBeVisible();

  // 6b. Valeur douteuse : le chercheur la signale, Awa la corrige sur son téléphone, il valide.
  const flagDialog = page.getByRole("dialog");
  await page.getByRole("button", { name: /^Signaler la fiche du/ }).click();
  await flagDialog.getByRole("checkbox", { name: /Âge en mois/ }).check();
  await flagDialog.getByLabel("Message pour l'enquêteur").fill("25 mois ? Vérifier avec le carnet.");
  await flagDialog.getByRole("button", { name: "Envoyer la demande" }).click();
  const queryItem = page.getByTestId("query-item");
  await expect(queryItem).toContainText("Correction demandée");
  await expect(queryItem).toContainText("Chez Awa");

  await phone.reload();
  await expect(phone.getByRole("button", { name: "Corrections demandées (1)" })).toBeVisible();
  await phone.getByTestId("query-list").getByRole("button").first().click();
  await expect(phone.getByTestId("query-message")).toHaveText("25 mois ? Vérifier avec le carnet.");
  await expect(phone.getByText("Valeur enregistrée : 25")).toBeVisible();
  await phone.getByLabel("Âge en mois").fill("26");
  await phone.getByRole("button", { name: "Enregistrer la correction" }).click();
  await expect(phone.getByText("1 correction(s) à envoyer")).toBeVisible();
  expect(sql(`select q.status from public.submission_queries q join public.surveys s on s.id = q.survey_id where s.title = '${title}'`)).toBe("open");
  await phone.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(phone.getByText("1 correction(s) envoyée(s).")).toBeVisible();
  await expect(phone.getByRole("button", { name: /Corrections demandées/ })).toHaveCount(0);

  // La réponse arrive chez le chercheur sans recharger ; il valide.
  await expect(queryItem).toContainText("Corrigée, à valider", { timeout: 20_000 });
  await expect(queryItem).toContainText("25 → 26");
  await page.getByRole("button", { name: "Valider la correction" }).click();
  await expect(page.getByTestId("queries-card")).toContainText("0 en cours · 1 validée(s)");
  await expect(page.getByRole("cell", { name: "26", exact: true })).toBeVisible();
  // La fiche reçue ne change jamais : la correction validée s'applique par-dessus.
  expect(sql(`select sub.status || '|' || sub.source || '|' || (select string_agg(value, ',' order by key) from jsonb_each_text(sub.answers))
              from public.submissions sub join public.surveys s on s.id = sub.survey_id where s.title = '${title}'`)).toBe("received|agent|25,ENF-001");
  expect(sql(`select q.status || '|' || (select string_agg(value, ',') from jsonb_each_text(q.corrections))
              from public.submission_queries q join public.surveys s on s.id = q.survey_id where s.title = '${title}'`)).toBe("accepted|26");

  // 6c. Nouvelle demande, puis confiée à Bintou (Awa indisponible) : c'est elle qui corrige.
  await page.getByRole("button", { name: /^Signaler la fiche du/ }).click();
  await flagDialog.getByRole("checkbox", { name: /Identifiant de l'enfant/ }).check();
  await flagDialog.getByLabel("Message pour l'enquêteur").fill("Identifiant illisible sur le carnet.");
  await flagDialog.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(queryItem).toContainText("Chez Awa");
  await page.getByRole("button", { name: "Confier à un autre enquêteur" }).click();
  await expect(page.getByLabel("Confier à")).toHaveValue(/.+/);
  await page.getByRole("button", { name: "Confier", exact: true }).click();
  await expect(queryItem).toContainText("Chez Bintou");

  // Bintou se connecte en scannant son QR code depuis l'application (appareil photo simulé).
  const bintouContext = await browser.newContext({ ...devices["Pixel 7"], baseURL, locale: "fr-FR" });
  await fakeCameraShowing(bintouContext, accessLink(baseURL!, codeBintou));
  const bintou = await bintouContext.newPage();
  await bintou.goto("/collect");
  await bintou.getByRole("button", { name: "Scanner un QR code" }).click();
  await expect(bintou.getByRole("dialog", { name: "Scanner le QR code d'accès" })).toBeVisible();
  await expect(bintou.getByTestId("query-list")).toContainText("saisie par Awa");
  await bintou.getByTestId("query-list").getByRole("button").first().click();
  await bintou.getByLabel("Identifiant de l'enfant").fill("ENF-002");
  await bintou.getByLabel("Note pour le superviseur").fill("Vérifié avec la mère.");
  await bintou.getByRole("button", { name: "Enregistrer la correction" }).click();
  await bintou.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(bintou.getByText("1 correction(s) envoyée(s).")).toBeVisible();
  await expect(queryItem).toContainText("Corrigée, à valider", { timeout: 20_000 });
  await expect(queryItem).toContainText("Vérifié avec la mère.");
  expect(sql(`select a.display_name from public.submission_queries q join public.field_agents a on a.id = q.answered_by
              join public.surveys s on s.id = q.survey_id where s.title = '${title}' and q.status = 'answered'`)).toBe("Bintou");
  await bintouContext.close();
  // Awa ne voit plus la demande confiée à Bintou.
  await phone.reload();
  await expect(phone.getByText("Aucune fiche en attente")).toBeVisible();
  await expect(phone.getByRole("button", { name: /Corrections demandées/ })).toHaveCount(0);

  // 7. Sauvegarde du téléphone réimportée : reconnue, aucun doublon.
  const [download] = await Promise.all([phone.waitForEvent("download"), phone.getByRole("button", { name: "Sauvegarder", exact: true }).click()]);
  const backupPath = await download.path();
  await page.goto("/app/collect");
  await expect(page.getByTestId("current-project")).toContainText(projectName);
  await page.getByLabel("Fichier de sauvegarde").setInputFiles(backupPath);
  await expect(page.getByTestId("backup-result")).toContainText("0 nouvelle(s) fiche(s) · 1 déjà reçue(s)");

  // 8. Accès retiré : le téléphone est déconnecté à la synchronisation suivante, la fiche reste.
  const awa = page.getByRole("listitem").filter({ hasText: "Awa" });
  await awa.getByRole("button", { name: "Retirer l'accès" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Retirer l'accès" }).click();
  await expect(awa.getByText("Accès retiré")).toBeVisible();
  await phone.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(phone.getByLabel("Votre code d'accès")).toBeVisible();

  await phoneContext.close();
});
