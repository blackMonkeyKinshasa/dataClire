/**
 * Noms de variables trop longs (exports Kobo) : coupés par « … », nom complet au survol,
 * posé par-dessus comme pour un nom de fichier sous Windows. Libellés sans « GéNéRales ».
 */
import { expect, test } from "@playwright/test";

const LONG = "informations_générales_mode_et_catégorie_d_amission_référé_par_une_formation_sanitaire";

test("noms longs : « … » puis nom complet au survol, majuscules correctes", async ({ page }) => {
  const MOTIF = "quel_est_le_motif_de_la_visite_d_aujourd_hui_selon_la_mere_ou_la_gardienne_de_l_enfant";
  const csv = `${LONG},état_général_de_l_enfant,age,${MOTIF}\n1,0,12,Admission\n0,1,30,Suivi\n`;
  await page.goto("/app/onboarding");
  await page.locator("#name").fill("Noms longs");
  await page.locator("#file").setInputFiles({ name: "kobo.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/, { timeout: 60_000 });

  await page.getByRole("button", { name: "Exploration (EDA)", exact: true }).click();
  const name = page.getByText(`${LONG} (`, { exact: false }).first();
  await expect(name).toBeVisible();

  // Libellé : une majuscule par mot, pas après chaque lettre accentuée.
  await expect(name).toContainText("(Informations Générales Mode Et Catégorie D Amission");
  await expect(page.getByText("(État Général De L Enfant)")).toBeVisible();

  // Coupé sur une ligne, le pourcentage reste entier à droite.
  const box = await name.evaluate((node) => ({
    cut: node.scrollWidth > node.clientWidth,
    lines: Math.round(node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight)),
    ellipsis: getComputedStyle(node).textOverflow,
  }));
  expect(box).toEqual({ cut: true, lines: 1, ellipsis: "ellipsis" });
  const pct = page.getByText("100 % complétude").first();
  expect((await pct.boundingBox())!.height).toBeLessThan(24);

  // Survol : le nom complet apparaît par-dessus, au même endroit.
  await name.hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toHaveText(new RegExp(`^${LONG} \\(Informations Générales`));
  const [a, b] = [await name.boundingBox(), await tip.boundingBox()];
  expect(Math.abs(a!.x - b!.x)).toBeLessThan(10);
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(10);
  await page.screenshot({ path: process.env.SHOT ?? "test-results/long-names.png", clip: { x: a!.x - 20, y: a!.y - 60, width: 900, height: 220 } });
  await page.mouse.move(2, 2);
  await expect(tip).toHaveCount(0);

  // Aucun sélecteur ne déborde de sa carte (le nom choisi est coupé par « … »).
  for (const id of ["Variable numérique", "Variable catégorielle", "Variable en lignes", "Variable en colonnes"]) {
    const select = page.getByLabel(id, { exact: true });
    const inside = await select.evaluate((node) => {
      const card = node.closest(".rounded-2xl")!.getBoundingClientRect();
      const own = node.getBoundingClientRect();
      return own.left >= card.left && own.right <= card.right;
    });
    expect(inside, id).toBe(true);
  }
  await page.getByLabel("Variable catégorielle", { exact: true }).selectOption(MOTIF);
  const cards = page.getByLabel("Variable numérique", { exact: true }).locator("xpath=ancestor::div[contains(@class,'lg:grid-cols-2')]");
  await cards.screenshot({ path: (process.env.SHOT ?? "test-results/long-names.png").replace(".png", "-select.png") });

  // Un nom court n'a pas de bulle.
  await page.getByText("age (Âge (mois))").hover();
  await page.waitForTimeout(600);
  await expect(tip).toHaveCount(0);
});
