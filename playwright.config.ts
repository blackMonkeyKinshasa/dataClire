import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);

/**
 * Tests de bout en bout dans un vrai navigateur (Web Workers, IndexedDB, téléchargements).
 * `npm run test:e2e` construit l'application puis la sert en production sur le port 3100.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    acceptDownloads: true,
    trace: "off",
    locale: "fr-FR",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    // Le test du connecteur Kobo utilise un faux serveur sur localhost (http).
    env: { DATACLIRA_CONNECTOR_ALLOW_PRIVATE: "1" },
    timeout: 300_000,
  },
});
