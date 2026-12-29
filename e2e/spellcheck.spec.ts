/** Correcteur orthographique (ADR 0027) : texte rédigé corrigé dans la langue de l'interface, champs techniques laissés tels quels. */
import { expect, test } from "@playwright/test";

test("le correcteur suit la langue de l'interface et épargne les champs techniques", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/app/onboarding");
  await page.getByRole("radio", { name: "Jeu d'exemple" }).check();
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\//, { timeout: 30_000 });
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");

  await page.getByRole("button", { name: /^Modifier le projet / }).click();
  const name = page.getByRole("dialog", { name: "Modifier le projet" }).getByRole("textbox", { name: "Nom du projet" });
  await name.focus();
  await expect(name).toHaveAttribute("spellcheck", "true");
  await expect(name).toHaveAttribute("autocorrect", "on");

  // Champ technique ajouté à la page : ni correcteur ni correction automatique.
  await page.evaluate(() => {
    const email = document.createElement("input");
    email.type = "email";
    email.id = "probe-email";
    const variable = document.createElement("input");
    variable.placeholder = "poids_kg";
    variable.id = "probe-variable";
    document.body.append(email, variable);
  });
  for (const probe of ["#probe-email", "#probe-variable"]) {
    await page.locator(probe).focus();
    await expect(page.locator(probe)).not.toHaveAttribute("spellcheck", /.*/);
    await expect(page.locator(probe)).not.toHaveAttribute("autocorrect", /.*/);
  }

  // Interface en anglais : la page (donc le correcteur) passe en anglais.
  await page.keyboard.press("Escape");
  await page.getByRole("group", { name: "Langue" }).first().getByRole("button", { name: "en", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
