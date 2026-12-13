import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";

/**
 * Connecteur KoboToolbox de bout en bout : navigateur → relais DataClira → faux
 * serveur Kobo (API v2) sur localhost. Le serveur de test autorise les adresses
 * locales (DATACLIRA_CONNECTOR_ALLOW_PRIVATE=1, voir playwright.config.ts).
 */
const TOKEN = "jeton-de-test";

const SUBMISSIONS = [
  { _id: 1, _uuid: "u1", "enfant/child_id": "K-001", "enfant/sexe": "F", "enfant/age_mois": "18", "mesures/pb_mm": "108", "mesures/oedemes": "non", _attachments: [] },
  { _id: 2, _uuid: "u2", "enfant/child_id": "K-002", "enfant/sexe": "M", "enfant/age_mois": "30", "mesures/pb_mm": "119", "mesures/oedemes": "non", _attachments: [] },
  { _id: 3, _uuid: "u3", "enfant/child_id": "K-003", "enfant/sexe": "F", "enfant/age_mois": "42", "mesures/pb_mm": "140", "mesures/oedemes": "non", _attachments: [] },
];

/** Réponses arrivées après la création du projet (test de synchronisation). */
const extra: Array<Record<string, unknown>> = [];

let server: Server;
let origin = "";
const seenTokens: string[] = [];

test.beforeAll(async () => {
  server = createServer((request, response) => {
    seenTokens.push(String(request.headers.authorization ?? ""));
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (request.headers.authorization !== `Token ${TOKEN}`) return send(401, { detail: "Invalid token." });
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname === "/api/v2/assets/") {
      return send(200, {
        next: null,
        results: [{ uid: "aDepistage1", name: "Dépistage PB Kasongo", asset_type: "survey", has_deployment: true, deployment__submission_count: 3 }],
      });
    }
    if (url.pathname === "/api/v2/assets/aDepistage1/data/") {
      const results = [...SUBMISSIONS, ...extra];
      return send(200, { count: results.length, next: null, results });
    }
    return send(404, {});
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test("import KoboToolbox : connexion, choix du formulaire, projet créé", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/app/onboarding");
  await page.locator("#name").fill("E2E — Kobo");
  await page.getByRole("radio", { name: "KoboToolbox" }).check();
  await expect(page.getByText("Nettoyage local.")).toBeVisible();
  await page.locator("#remote-server").selectOption("__other__");
  await page.locator("#remote-url").fill(origin);

  // Mauvais jeton : message clair, pas de formulaire.
  await page.locator("#remote-token").fill("mauvais");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByText("Identifiants refusés.")).toBeVisible();

  await page.locator("#remote-token").fill(TOKEN);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByText("Connecté · 1 formulaire(s)")).toBeVisible();
  await expect(page.locator("#remote-form")).toContainText("Dépistage PB Kasongo — 3 soumission(s)");

  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/);
  await expect(page.getByRole("button", { name: "Matrice (3)", exact: true })).toBeVisible();

  // Colonnes mises à plat (groupes retirés), dictionnaire inféré.
  await page.getByRole("button", { name: "Dictionnaire", exact: true }).click();
  await expect(page.getByText("pb_mm").first()).toBeVisible();
  await expect(page.getByText("child_id").first()).toBeVisible();

  // Le jeton n'est jamais mémorisé dans le navigateur.
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(stored).not.toContain(TOKEN);
  expect(seenTokens).toContain(`Token ${TOKEN}`);
  expect(errors).toEqual([]);
});

test("synchronisation : nouvelles réponses, jeton chiffré puis oublié", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  extra.length = 0;

  await page.goto("/app/onboarding");
  await page.locator("#name").fill("E2E — Kobo sync");
  await page.getByRole("radio", { name: "KoboToolbox" }).check();
  await page.locator("#remote-server").selectOption("__other__");
  await page.locator("#remote-url").fill(origin);
  await page.locator("#remote-token").fill(TOKEN);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.locator("#remote-form")).toContainText("Dépistage PB Kasongo");
  await expect(page.getByLabel(/Garder l'accès sur cet ordinateur/)).toBeChecked();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/);
  await expect(page.getByRole("button", { name: "Matrice (3)", exact: true })).toBeVisible();

  // Chiffré : rien de lisible dans le stockage local.
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(stored).toContain("dataclira:cred:");
  expect(stored).not.toContain(TOKEN);

  // Deux réponses arrivent sur le serveur, l'une avec une nouvelle question.
  extra.push(
    { _id: 4, _uuid: "u4", "enfant/child_id": "K-004", "enfant/sexe": "M", "enfant/age_mois": "12", "mesures/pb_mm": "112", "mesures/oedemes": "non" },
    { _id: 5, _uuid: "u5", "enfant/child_id": "K-005", "enfant/sexe": "F", "enfant/age_mois": "50", "mesures/pb_mm": "131", "mesures/oedemes": "non", "mesures/poids_kg": "14.2" },
  );
  await page.getByRole("button", { name: "Sources", exact: true }).click();
  const card = page.getByTestId("remote-sync");
  await expect(card.getByTestId("sync-stored")).toBeVisible();
  await card.getByRole("button", { name: "Synchroniser maintenant" }).click();
  await expect(page.getByText(/Synchronisé · \+2 nouvelle\(s\) réponse\(s\)/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Matrice (5)", exact: true })).toBeVisible();
  await expect(card.getByTestId("sync-status")).toContainText("+2 réponse(s)");

  // Automatique : activé et mémorisé.
  await card.getByLabel("Synchroniser automatiquement toutes les").check();
  await card.getByLabel("Intervalle de synchronisation").selectOption("5");

  // Oublier le jeton : la saisie revient, l'automatique se coupe.
  await card.getByRole("button", { name: "Oublier le jeton" }).click();
  await expect(card.locator("#sync-token")).toBeVisible();
  await expect(card.getByLabel("Synchroniser automatiquement toutes les")).not.toBeChecked();
  const after = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("dataclira:cred:")));
  expect(after).toEqual([]);
  expect(errors).toEqual([]);
});
