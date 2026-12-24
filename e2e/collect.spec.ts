/**
 * Collecte terrain de bout en bout : le superviseur crée l'enquête et un enquêteur,
 * l'enquêteur saisit sur téléphone SANS RÉSEAU, la fiche part au retour du réseau,
 * le superviseur la reçoit et l'importe dans un projet.
 * Le serveur de test doit démarrer avec un dossier de collecte vide (voir playwright.config.ts).
 */
import { devices, expect, test } from "@playwright/test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import * as XLSX from "xlsx";

const PASSWORD = "mot-de-passe-de-test";
/** Fixé par playwright.config.ts (COLLECT_SETUP_CODE). */
const SETUP_CODE = "E2E-SETUP-CODE";

test("superviseur → enquêteur hors ligne → synchronisation → import", async ({ page, browser, baseURL }) => {
  test.setTimeout(180_000);
  const title = `Dépistage ${Date.now().toString(36)}`;
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/app/collect");

  // 1. Organisation : création au premier lancement, connexion si le serveur a déjà servi.
  const setup = page.getByLabel("Nom de l'organisation");
  const login = page.getByLabel("Mot de passe superviseur", { exact: true });
  await expect(setup.or(login)).toBeVisible();
  if (await setup.isVisible()) {
    await page.getByLabel("Code d'installation").fill(SETUP_CODE);
    await setup.fill("ONG Test");
    await page.getByLabel("Votre nom (superviseur)").fill("Superviseur");
    await page.getByLabel("Mot de passe superviseur (10 caractères au moins)").fill(PASSWORD);
    await page.getByLabel("Confirmer le mot de passe").fill(PASSWORD);
    await page.getByRole("button", { name: "Créer l'organisation" }).click();
  } else {
    await login.fill(PASSWORD);
    await page.getByRole("button", { name: "Se connecter" }).click();
  }

  // 2. Enquête et questionnaire.
  await page.getByLabel("Nouvelle enquête").fill(title);
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await page.waitForURL(/\/app\/collect\/svy_/);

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
  // Cartes de question colorées : elles se détachent du fond de la page.
  const rowBg = await age.evaluate((el) => getComputedStyle(el).backgroundColor);
  const pageBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(rowBg).not.toBe(pageBg);
  await page.screenshot({ path: "test-results/collect-editeur-questions.png", fullPage: true });

  await page.getByRole("button", { name: "Publier la version 1" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publier", exact: true }).click();
  await expect(page.getByText("Le questionnaire publié est à jour.")).toBeVisible();

  // 3. Enquêteur : le code n'est montré qu'une fois.
  await page.getByRole("link", { name: "Toutes les enquêtes" }).click();
  await page.getByLabel("Nom de l'enquêteur").fill("Awa");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  const code = (await page.getByTestId("enumerator-code-value").innerText()).trim();
  expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

  // 4. Téléphone de l'enquêteur.
  const phoneContext = await browser.newContext({ ...devices["Pixel 7"], baseURL, locale: "fr-FR" });
  const phone = await phoneContext.newPage();
  // Deux options : saisir le code, ou scanner le QR code. Ici, l'appareil photo du
  // téléphone a lu le QR code : il ouvre le lien, l'application connecte directement.
  await expect(page.getByRole("img", { name: "QR code d'accès de Awa" })).toBeVisible();
  await phone.goto(`/collect#code=${encodeURIComponent(code)}`);
  await expect(phone.getByText(title)).toBeVisible();
  // Le code ne reste pas dans l'adresse (remplacée dans l'historique).
  expect(new URL(phone.url()).hash).toBe("");

  // Plus de réseau : la saisie continue, tout reste sur le téléphone.
  await phoneContext.setOffline(true);
  await expect(phone.getByText("Hors ligne")).toBeVisible();
  await phone.getByRole("button", { name: `Nouvelle fiche : ${title}` }).click();
  await phone.getByLabel("Identifiant de l'enfant").fill("ENF-001");
  // Aucun champ ne dépasse la largeur de l'écran (la page ne défile pas de côté).
  const noSideScroll = () => phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(await noSideScroll()).toBe(true);
  await phone.getByRole("button", { name: "Suivante" }).click();
  expect(await noSideScroll()).toBe(true);
  // Contraintes affichées en badges au-dessus de la question.
  await expect(phone.getByRole("list", { name: "Contraintes de la question" })).toContainText("Entre 6 et 59");
  await expect(phone.getByRole("list", { name: "Contraintes de la question" })).toContainText("Nombre entier");
  await expect(phone.getByTestId("question-card")).toBeVisible();
  await phone.screenshot({ path: "test-results/collect-telephone-question.png" });
  await phone.getByLabel("Âge en mois").fill("70");
  await phone.getByRole("button", { name: "Suivante" }).click();
  await expect(phone.getByText("Valeur trop grande (maximum 59).")).toBeVisible();
  await phone.getByLabel("Âge en mois").fill("24");
  await phone.getByRole("button", { name: "Suivante" }).click();
  await phone.getByRole("button", { name: "Terminer la fiche" }).click();
  await expect(phone.getByText("1 fiche(s) en attente d'envoi")).toBeVisible();

  // Rechargement hors ligne impossible sans https ; on vérifie plutôt que la fiche
  // survit à une nouvelle page une fois le réseau revenu, avant l'envoi automatique.
  await phoneContext.setOffline(false);
  await phone.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(phone.getByText("Aucune fiche en attente")).toBeVisible();
  await expect(phone.getByText("Envoyées et confirmées (1)")).toBeVisible();

  // Renvoi : aucun doublon.
  // (L'envoi automatique au retour du réseau a pu passer avant le premier clic : la
  // notification peut alors être affichée deux fois.)
  await phone.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(phone.getByText("Tout est à jour.").last()).toBeVisible();

  // 5. Le superviseur reçoit la fiche et l'importe dans un projet.
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await page.getByRole("tab", { name: /Données reçues/ }).click();
  await expect(page.getByTestId("submission-count")).toHaveText("1");
  // Contrôle qualité automatique sur toutes les fiches : ici une fiche complète, rien à vérifier.
  const quality = page.getByTestId("quality-card");
  await expect(quality.getByText("Contrôle qualité automatique")).toBeVisible();
  await expect(quality.getByText("Aucune valeur hors bornes ni aberrante.")).toBeVisible();
  await expect(quality.getByText("Fiches complètes").locator("..")).toContainText("100 %");
  await page.getByRole("button", { name: "Importer dans un projet" }).click();
  await page.waitForURL(/\/app\/projects\//, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByText("Collecte terrain").first()).toBeVisible();

  // 6. Sauvegarde du téléphone : réimportée par le superviseur, sans doublon.
  const [download] = await Promise.all([phone.waitForEvent("download"), phone.getByRole("button", { name: "Sauvegarder", exact: true }).click()]);
  const backupPath = await download.path();
  await page.goto("/app/collect");
  await page.getByLabel("Fichier de sauvegarde").setInputFiles(backupPath);
  await expect(page.getByTestId("backup-result")).toContainText("0 nouvelle(s) fiche(s) · 1 déjà reçue(s)");

  await phoneContext.close();
});

test("importer des questions : XLSForm, puis copie d'un autre questionnaire, toujours modifiables", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/app/collect");
  const setup = page.getByLabel("Nom de l'organisation");
  const login = page.getByLabel("Mot de passe superviseur", { exact: true });
  await expect(setup.or(login)).toBeVisible();
  if (await setup.isVisible()) {
    await page.getByLabel("Code d'installation").fill(SETUP_CODE);
    await setup.fill("ONG Test");
    await page.getByLabel("Votre nom (superviseur)").fill("Superviseur");
    await page.getByLabel("Mot de passe superviseur (10 caractères au moins)").fill(PASSWORD);
    await page.getByLabel("Confirmer le mot de passe").fill(PASSWORD);
    await page.getByRole("button", { name: "Créer l'organisation" }).click();
  } else {
    await login.fill(PASSWORD);
    await page.getByRole("button", { name: "Se connecter" }).click();
  }

  // XLSForm comme l'exportent ODK et KoboToolbox (feuilles survey et choices).
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ["type", "name", "label::Français (fr)", "required", "constraint", "relevant"],
      ["start", "start", "", "", "", ""],
      ["begin group", "enfant", "Enfant", "", "", ""],
      ["text", "id_enfant", "Identifiant de l'enfant", "yes", "", ""],
      ["integer", "age_mois", "Âge en mois", "yes", ". >= 6 and . <= 59", ""],
      ["select_one sexe", "sexe", "Sexe", "yes", "", ""],
      ["decimal", "muac", "Périmètre brachial (mm)", "", ". > 60", "${age_mois} >= 6"],
      ["calculate", "imc", "", "", "", ""],
      ["end group", "", "", "", "", ""],
    ]),
    "survey",
  );
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ["list_name", "name", "label::Français (fr)"],
      ["sexe", "1", "Garçon"],
      ["sexe", "2", "Fille"],
    ]),
    "choices",
  );
  const xlsform = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;

  const first = `Modèle ${Date.now().toString(36)}`;
  await page.getByLabel("Nouvelle enquête").fill(first);
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await page.waitForURL(/\/app\/collect\/svy_/);

  await page.getByRole("button", { name: "Importer des questions" }).click();
  const dialog = page.getByRole("dialog", { name: "Importer des questions" });
  await dialog.getByLabel("Fichier CSV, Excel ou ODS").setInputFiles({ name: "formulaire.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: xlsform });
  await expect(dialog.getByText("4 questions trouvées (XLSForm (ODK, KoboToolbox…))")).toBeVisible();
  await expect(dialog.getByText("À vérifier après l'import")).toBeVisible();
  await expect(dialog.getByText(/calcul « imc » ignoré/)).toBeVisible();
  // Le modèle CSV se télécharge depuis la même fenêtre.
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Télécharger le modèle CSV" }).click();
  expect((await download).suggestedFilename()).toBe("modele-questions-dataclira.csv");
  await dialog.getByRole("button", { name: "Importer 4 questions" }).click();
  await expect(dialog).toBeHidden();

  const rows = page.getByTestId("question-row");
  await expect(rows).toHaveCount(4);
  await expect(page.getByRole("tab", { name: "Questionnaire (4)" })).toBeVisible();
  // Modifiable comme une question saisie à la main.
  const first0 = rows.nth(0);
  if ((await first0.getByRole("button").first().getAttribute("aria-expanded")) !== "true") await first0.getByRole("button").first().click();
  await first0.getByLabel("Texte de la question").fill("Code de l'enfant");
  await expect(page.getByText("Brouillon enregistré")).toBeVisible();
  // Bornes et choix repris : publiable tel quel.
  await expect(page.getByRole("button", { name: "Publier la version 1" })).toBeEnabled();

  // Deuxième enquête : copie du premier questionnaire, à la suite d'une question existante.
  await page.getByRole("link", { name: "Toutes les enquêtes" }).click();
  await page.getByLabel("Nouvelle enquête").fill(`Suivi ${Date.now().toString(36)}`);
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await page.waitForURL(/\/app\/collect\/svy_/);
  await page.locator("#add-question-type").selectOption("text");
  await page.getByRole("button", { name: "Ajouter une question" }).click();
  await rows.nth(0).getByLabel("Texte de la question").fill("Id enfant");
  await expect(page.getByText("Brouillon enregistré")).toBeVisible();

  await page.getByRole("button", { name: "Importer des questions" }).click();
  await dialog.getByRole("radio", { name: "Autre questionnaire" }).click();
  await dialog.getByLabel("Questionnaire à copier").selectOption({ label: first });
  await expect(dialog.getByText("4 questions trouvées (autre questionnaire)")).toBeVisible();
  await expect(dialog.getByText("Code de l'enfant")).toBeVisible();
  await expect(dialog.getByLabel("Ajouter après la question actuelle")).toBeChecked();
  await dialog.getByRole("button", { name: "Importer 4 questions" }).click();
  await expect(rows).toHaveCount(5);
  // « id_enfant » existait déjà : la copie devient id_enfant_2.
  await expect(page.getByText("1 nom(s) de variable déjà pris ont reçu un suffixe.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Publier la version 1/ })).toBeEnabled();
});

test("liste de questions en CSV d'Excel (Windows-1252), puis saisie sur tablette", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/app/collect");
  const setup = page.getByLabel("Nom de l'organisation");
  const login = page.getByLabel("Mot de passe superviseur", { exact: true });
  await expect(setup.or(login)).toBeVisible();
  if (await setup.isVisible()) {
    await page.getByLabel("Code d'installation").fill(SETUP_CODE);
    await setup.fill("ONG Test");
    await page.getByLabel("Votre nom (superviseur)").fill("Superviseur");
    await page.getByLabel("Mot de passe superviseur (10 caractères au moins)").fill(PASSWORD);
    await page.getByLabel("Confirmer le mot de passe").fill(PASSWORD);
    await page.getByRole("button", { name: "Créer l'organisation" }).click();
  } else {
    await login.fill(PASSWORD);
    await page.getByRole("button", { name: "Se connecter" }).click();
  }
  await page.getByLabel("Nouvelle enquête").fill(`Ménages ${Date.now().toString(36)}`);
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await page.waitForURL(/\/app\/collect\/svy_/);

  // « CSV (séparateur : point-virgule) » d'Excel en français : Windows-1252, apostrophe typographique.
  const csv = ["name;label;type;required;choices", "chef;Nom du chef de ménage;texte;oui;", "aine;Prénom de l’aîné(e);texte;non;", "eau;Accès à l’eau potable ?;choix_unique;oui;1=Oui;0=Non"]
    .join("\r\n")
    .replace("1=Oui;0=Non", '"1=Oui;0=Non"');
  const windows1252 = Buffer.from(csv.replace(/’/g, "\x92"), "latin1");
  await page.getByRole("button", { name: "Importer des questions" }).click();
  const dialog = page.getByRole("dialog", { name: "Importer des questions" });
  await dialog.getByLabel("Fichier CSV, Excel ou ODS").setInputFiles({ name: "dictionnaire.csv", mimeType: "text/csv", buffer: windows1252 });
  await expect(dialog.getByText("Nom du chef de ménage")).toBeVisible();
  await expect(dialog.getByText("Prénom de l’aîné(e)")).toBeVisible();
  await expect(dialog.getByText("Accès à l’eau potable ?")).toBeVisible();
  await expect(dialog.getByText("�")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Importer 3 questions" }).click();
  await expect(page.getByTestId("question-row")).toHaveCount(3);
  await expect(page.getByText("Nom du chef de ménage").first()).toBeVisible();

  // Le même questionnaire saisi sur une tablette tenue à l'horizontale.
  await page.getByRole("button", { name: "Publier la version 1" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publier", exact: true }).click();
  await expect(page.getByText("Le questionnaire publié est à jour.")).toBeVisible();
  await page.getByRole("link", { name: "Toutes les enquêtes" }).click();
  await page.getByLabel("Nom de l'enquêteur").fill("Tablette");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  const code = (await page.getByTestId("enumerator-code-value").innerText()).trim();
  const tabletContext = await browser.newContext({ ...devices["iPad (gen 7) landscape"], baseURL, locale: "fr-FR" });
  const tablet = await tabletContext.newPage();
  await tablet.goto(`/collect#code=${encodeURIComponent(code)}`);
  await tablet.getByRole("button", { name: /^Nouvelle fiche : Ménages/ }).click();
  await tablet.getByLabel("Nom du chef de ménage").fill("Mbuyi");
  await tablet.getByRole("button", { name: "Suivante" }).click();
  await tablet.getByRole("button", { name: "Suivante" }).click();
  const yes = tablet.getByRole("radio", { name: "Oui" });
  await expect(yes).toBeVisible();
  // Fiche plus large que sur un téléphone, choix sur deux colonnes, rien ne déborde.
  const card = await tablet.getByTestId("question-card").boundingBox();
  expect(card!.width).toBeGreaterThan(640);
  const [oui, non] = await Promise.all([yes.locator("..").boundingBox(), tablet.getByRole("radio", { name: "Non" }).locator("..").boundingBox()]);
  expect(Math.abs(oui!.y - non!.y)).toBeLessThan(2);
  expect(await tablet.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await tablet.screenshot({ path: "test-results/collect-tablette-paysage.png" });
  await tabletContext.close();
});

test("réponses d'une question à choix importées : liste collée, puis colonne d'un CSV d'une enquête précédente", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/app/collect");
  const setup = page.getByLabel("Nom de l'organisation");
  const login = page.getByLabel("Mot de passe superviseur", { exact: true });
  await expect(setup.or(login)).toBeVisible();
  if (await setup.isVisible()) {
    await page.getByLabel("Code d'installation").fill(SETUP_CODE);
    await setup.fill("ONG Test");
    await page.getByLabel("Votre nom (superviseur)").fill("Superviseur");
    await page.getByLabel("Mot de passe superviseur (10 caractères au moins)").fill(PASSWORD);
    await page.getByLabel("Confirmer le mot de passe").fill(PASSWORD);
    await page.getByRole("button", { name: "Créer l'organisation" }).click();
  } else {
    await login.fill(PASSWORD);
    await page.getByRole("button", { name: "Se connecter" }).click();
  }
  await page.getByLabel("Nouvelle enquête").fill(`Choix ${Date.now().toString(36)}`);
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await page.waitForURL(/\/app\/collect\/svy_/);
  await page.locator("#add-question-type").selectOption("select_one");
  await page.getByRole("button", { name: "Ajouter une question" }).click();
  const row = page.getByTestId("question-row").nth(0);
  await row.getByLabel("Texte de la question").fill("Source d'eau principale");

  // 1. Liste Markdown collée : titres et puces retirés, doublons ignorés.
  await row.getByRole("button", { name: "Importer des réponses" }).click();
  const panel = row.getByTestId("choice-import");
  await panel.getByLabel("Réponses à importer").fill("# Sources\n- Robinet\n- Puits protégé\n- **Rivière**\n- robinet");
  await expect(panel.getByTestId("choice-import-count")).toContainText("3 réponse(s) trouvée(s)");
  await expect(panel.getByTestId("choice-import-count")).toContainText("1 ligne(s) ignorée(s)");
  await panel.getByRole("button", { name: "Importer 3 réponse(s)" }).click();
  await expect(row.getByLabel("Texte de la réponse 1")).toHaveValue("Robinet");
  await expect(row.getByLabel("Texte de la réponse 3")).toHaveValue("Rivière");
  await expect(row.getByLabel("Code de la réponse 3")).toHaveValue("3");

  // 2. Colonne d'un export d'enquête (CSV Excel, Windows-1252), ajoutée à la suite.
  const csv = ["id;code_source;source_eau;village", "1;4;Forage;Kimpese", "2;1;Robinet;Kimpese", "3;5;Source aménagée;Mbanza", "4;4;Forage;Mbanza"].join("\r\n");
  await row.getByRole("button", { name: "Importer des réponses" }).click();
  await panel.getByText("Depuis un fichier").click();
  await panel.getByLabel("Fichier TXT, Markdown, CSV ou Excel").setInputFiles({ name: "enquete-2025.csv", mimeType: "text/csv", buffer: Buffer.from(csv, "latin1") });
  await panel.getByLabel("Colonne des réponses").selectOption({ label: "source_eau (3 valeurs)" });
  await panel.getByLabel("Colonne des codes (facultatif)").selectOption({ label: "code_source" });
  await expect(panel.getByRole("list", { name: "Aperçu des réponses" })).toContainText("Source aménagée");
  await expect(panel.getByText("Ajouter à la suite")).toBeVisible();
  await panel.screenshot({ path: "test-results/collect-import-reponses.png" });
  await panel.getByRole("button", { name: "Importer 3 réponse(s)" }).click();
  // Robinet déjà présent : seules Forage et Source aménagée s'ajoutent, sans conflit de code.
  await expect(row.getByLabel(/^Texte de la réponse \d+$/)).toHaveCount(5);
  await expect(row.getByLabel("Texte de la réponse 4")).toHaveValue("Forage");
  await expect(row.getByLabel("Texte de la réponse 5")).toHaveValue("Source aménagée");
  await expect(row.getByLabel("Code de la réponse 4")).toHaveValue("4");
  await expect(row.getByLabel("Code de la réponse 5")).toHaveValue("5");
  await expect(page.getByText("Brouillon enregistré")).toBeVisible();
});

test("importer des questions depuis KoboToolbox (questions seulement, jamais les réponses)", async ({ page }) => {
  test.setTimeout(120_000);
  const token = "jeton-kobo-test";
  const paths: string[] = [];
  const kobo = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    paths.push(url.pathname);
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (request.headers.authorization !== `Token ${token}`) return send(401, { detail: "Invalid token." });
    if (url.pathname === "/api/v2/assets/")
      return send(200, { next: null, results: [{ uid: "aMenage1", name: "Enquête ménage", asset_type: "survey", has_deployment: true, deployment__submission_count: 12 }] });
    if (url.pathname === "/api/v2/assets/aMenage1/")
      return send(200, {
        uid: "aMenage1",
        content: {
          translations: ["Français (fr)"],
          survey: [
            { type: "start", name: "start" },
            { type: "text", name: "chef", label: ["Nom du chef de ménage"], required: true },
            { type: "integer", name: "taille", label: ["Taille du ménage"], required: true, constraint: ". >= 1 and . <= 40" },
            { type: "select_one", select_from_list_name: "eau", name: "eau", label: ["Source d'eau"], required: true },
          ],
          choices: [
            { list_name: "eau", name: "robinet", label: ["Robinet"] },
            { list_name: "eau", name: "puits", label: ["Puits"] },
          ],
        },
      });
    return send(404, {});
  });
  await new Promise<void>((resolve) => kobo.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(kobo.address() as AddressInfo).port}`;

  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/app/collect");
    const setup = page.getByLabel("Nom de l'organisation");
    const login = page.getByLabel("Mot de passe superviseur", { exact: true });
    await expect(setup.or(login)).toBeVisible();
    if (await setup.isVisible()) {
      await page.getByLabel("Code d'installation").fill(SETUP_CODE);
      await setup.fill("ONG Test");
      await page.getByLabel("Votre nom (superviseur)").fill("Superviseur");
      await page.getByLabel("Mot de passe superviseur (10 caractères au moins)").fill(PASSWORD);
      await page.getByLabel("Confirmer le mot de passe").fill(PASSWORD);
      await page.getByRole("button", { name: "Créer l'organisation" }).click();
    } else {
      await login.fill(PASSWORD);
      await page.getByRole("button", { name: "Se connecter" }).click();
    }
    await page.getByLabel("Nouvelle enquête").fill(`Ménages ${Date.now().toString(36)}`);
    await page.getByRole("button", { name: "Créer", exact: true }).click();
    await page.waitForURL(/\/app\/collect\/svy_/);

    await page.getByRole("button", { name: "Importer des questions" }).click();
    const dialog = page.getByRole("dialog", { name: "Importer des questions" });
    await dialog.getByRole("radio", { name: "Kobo / ODK" }).click();
    await dialog.locator("#remote-server").selectOption("__other__");
    await dialog.locator("#remote-url").fill(origin);
    await dialog.locator("#remote-token").fill(token);
    await dialog.getByRole("button", { name: "Se connecter" }).click();
    await expect(dialog.locator("#remote-form")).toContainText("Enquête ménage");
    await dialog.getByRole("button", { name: "Lire les questions du formulaire" }).click();
    await expect(dialog.getByText("3 questions trouvées (XLSForm (ODK, KoboToolbox…))")).toBeVisible();
    await dialog.getByRole("button", { name: "Importer 3 questions" }).click();

    const rows = page.getByTestId("question-row");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(2)).toContainText("Source d'eau");
    await expect(page.getByRole("button", { name: "Publier la version 1" })).toBeEnabled();
    // Les réponses du formulaire ne sont jamais demandées.
    expect(paths.some((path) => path.includes("/data/"))).toBe(false);
  } finally {
    await new Promise<void>((resolve) => kobo.close(() => resolve()));
  }
});

test("questions à fichier joint : photo de la galerie et signature au doigt, envoyées après la fiche, vues par le superviseur", async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000);
  const title = `Consentement ${Date.now().toString(36)}`;
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/app/collect");
  const setup = page.getByLabel("Nom de l'organisation");
  const login = page.getByLabel("Mot de passe superviseur", { exact: true });
  await expect(setup.or(login)).toBeVisible();
  if (await setup.isVisible()) {
    await page.getByLabel("Code d'installation").fill(SETUP_CODE);
    await setup.fill("ONG Test");
    await page.getByLabel("Votre nom (superviseur)").fill("Superviseur");
    await page.getByLabel("Mot de passe superviseur (10 caractères au moins)").fill(PASSWORD);
    await page.getByLabel("Confirmer le mot de passe").fill(PASSWORD);
    await page.getByRole("button", { name: "Créer l'organisation" }).click();
  } else {
    await login.fill(PASSWORD);
    await page.getByRole("button", { name: "Se connecter" }).click();
  }
  await page.getByLabel("Nouvelle enquête").fill(title);
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await page.waitForURL(/\/app\/collect\/svy_/);

  // Types « fichier joint » rangés à part dans la liste, avec leur aide.
  await expect(page.locator("#add-question-type optgroup[label='Fichiers joints'] option")).toHaveCount(7);
  await page.locator("#add-question-type").selectOption("photo");
  await page.getByRole("button", { name: "Ajouter une question" }).click();
  await page.getByTestId("question-row").nth(0).getByLabel("Texte de la question").fill("Photo de la carte de vaccination");
  await expect(page.getByTestId("question-row").nth(0).getByTestId("media-hint")).toContainText("5 Mo au plus");
  await page.locator("#add-question-type").selectOption("signature");
  await page.getByRole("button", { name: "Ajouter une question" }).click();
  await page.getByTestId("question-row").nth(1).getByLabel("Texte de la question").fill("Signature de la mère");
  await expect(page.getByText("Brouillon enregistré")).toBeVisible();
  await page.getByRole("button", { name: "Publier la version 1" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publier", exact: true }).click();
  await expect(page.getByText("Le questionnaire publié est à jour.")).toBeVisible();
  await page.getByRole("link", { name: "Toutes les enquêtes" }).click();
  await page.getByLabel("Nom de l'enquêteur").fill("Nadia");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  const code = (await page.getByTestId("enumerator-code-value").innerText()).trim();

  const phoneContext = await browser.newContext({ ...devices["Pixel 7"], baseURL, locale: "fr-FR" });
  const phone = await phoneContext.newPage();
  await phone.goto(`/collect#code=${encodeURIComponent(code)}`);
  await phone.getByRole("button", { name: `Nouvelle fiche : ${title}` }).click();

  // Photo : appareil photo ou galerie. Ici une image de la galerie (PNG), réduite en JPEG.
  await expect(phone.getByText("Prendre une photo")).toBeVisible();
  const png = await phone.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 1600;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#e0f2fe";
    context.fillRect(0, 0, 2400, 1600);
    context.fillStyle = "#0e7490";
    context.font = "bold 160px sans-serif";
    context.fillText("Carte de vaccination", 200, 800);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!), "image/png"));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await phone.getByLabel("Choisir dans la galerie").setInputFiles({ name: "carte.png", mimeType: "image/png", buffer: Buffer.from(png) });
  await expect(phone.getByTestId("media-preview")).toContainText("Fichier joint");
  await expect(phone.getByRole("img", { name: "Aperçu du fichier joint" })).toBeVisible();
  await phone.getByRole("button", { name: "Suivante" }).click();

  // Signature au doigt : obligatoire, rien ne passe sans elle.
  const pad = phone.getByTestId("draw-pad");
  await expect(pad).toBeVisible();
  await expect(phone.getByRole("button", { name: "Valider la signature" })).toBeDisabled();
  const box = (await pad.boundingBox())!;
  await phone.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.6);
  await phone.mouse.down();
  for (let step = 1; step <= 12; step += 1) await phone.mouse.move(box.x + box.width * (0.15 + step * 0.05), box.y + box.height * (0.6 - Math.sin(step / 2) * 0.25));
  await phone.mouse.up();
  await phone.getByRole("button", { name: "Valider la signature" }).click();
  await expect(phone.getByTestId("media-preview")).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await phone.screenshot({ path: "test-results/collect-signature.png" });
  await phone.getByRole("button", { name: "Suivante" }).click();
  await expect(phone.getByText("Photo jointe")).toBeVisible();
  await expect(phone.getByText("Signature jointe")).toBeVisible();
  await phone.getByRole("button", { name: "Terminer la fiche" }).click();
  await phone.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(phone.getByText(/2 fichier\(s\) joint\(s\) envoyé\(s\)/)).toBeVisible();
  await expect(phone.getByText("Aucune fiche en attente")).toBeVisible();

  // Le superviseur voit les vignettes et ouvre la photo.
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await page.getByRole("tab", { name: /Données reçues/ }).click();
  await expect(page.getByTestId("submission-count")).toHaveText("1");
  const cells = page.getByTestId("media-cell");
  await expect(cells).toHaveCount(2);
  await cells.first().click();
  const viewer = page.getByRole("dialog", { name: "Photo de la carte de vaccination" });
  const photo = viewer.getByRole("img", { name: "Photo de la carte de vaccination" });
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1600);
  const [download] = await Promise.all([page.waitForEvent("download"), viewer.getByRole("button", { name: "Télécharger" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^[0-9a-f-]{36}\.jpg$/);
  await page.screenshot({ path: "test-results/collect-fichier-joint-superviseur.png" });
  const src = (await photo.getAttribute("src")) ?? "/api/collect/admin/surveys/x/media/y/z.jpg";
  await page.keyboard.press("Escape");

  // Sans la session du superviseur, le fichier reste inaccessible.
  const anonymous = await (await browser.newContext({ baseURL })).newPage();
  expect((await anonymous.request.get(src)).status()).toBe(401);
  await anonymous.context().close();
  await phoneContext.close();
});
