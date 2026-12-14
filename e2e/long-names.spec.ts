/**
 * Noms de variables trop longs (exports Kobo) : coupés par « … », nom complet au survol,
 * posé par-dessus comme pour un nom de fichier sous Windows. Libellés sans « GéNéRales ».
 */
import { expect, test } from "@playwright/test";

const LONG = "informations_générales_mode_et_catégorie_d_amission_référé_par_une_formation_sanitaire";

test("noms longs : « … » puis nom complet au survol, majuscules correctes", async ({ page }) => {
  const MOTIF = "quel_est_le_motif_de_la_visite_d_aujourd_hui_selon_la_mere_ou_la_gardienne_de_l_enfant";
  const REPAS = "nombre_de_repas_pris_par_l_enfant_hier_selon_la_mere_ou_la_gardienne_de_l_enfant";
  const csv = `${LONG},état_général_de_l_enfant,age,${MOTIF},${REPAS}\n1,0,12,Admission,2\n0,1,30,Suivi,3\n2,1,40,Suivi,4\n`;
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

  // Survol : le nom complet apparaît par-dessus, au même endroit
  // (nom centré à l'écran : au bord, la bulle est décalée pour rester visible).
  await name.evaluate((node) => node.scrollIntoView({ block: "center" }));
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
  await page.getByLabel("Variable numérique", { exact: true }).selectOption(REPAS);
  const cards = page.getByLabel("Variable numérique", { exact: true }).locator("xpath=ancestor::div[contains(@class,'lg:grid-cols-2')]");
  await cards.screenshot({ path: (process.env.SHOT ?? "test-results/long-names.png").replace(".png", "-select.png") });

  // Un nom court n'a pas de bulle.
  await page.getByText("age (Âge (mois))").hover();
  await page.waitForTimeout(600);
  await expect(tip).toHaveCount(0);
});

test("matrice de complétude : 8 variables au départ, repliable, choix gardé ; logo et icône", async ({ page }) => {
  const head = Array.from({ length: 12 }, (_, i) => `col_${i + 1}`).join(",");
  const csv = `${head}\n${Array.from({ length: 12 }, (_, i) => i).join(",")}\n`;
  await page.goto("/app/onboarding");
  await page.locator("#name").fill("Matrice repliable");
  await page.locator("#file").setInputFiles({ name: "m.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Créer et ouvrir le workbench" }).click();
  await page.waitForURL(/\/app\/projects\/[^/]+$/, { timeout: 60_000 });
  await page.getByRole("button", { name: "Exploration (EDA)", exact: true }).click();

  // Le panneau « Sources d'importation » n'existe plus.
  await expect(page.getByText("Sources d'importation")).toHaveCount(0);

  const list = page.locator("#completeness-list");
  await expect(list.getByText(/% complétude/)).toHaveCount(8);
  await page.getByRole("button", { name: "Afficher les 4 autres variables" }).click();
  await expect(list.getByText(/% complétude/)).toHaveCount(12);
  await page.getByRole("button", { name: "Afficher moins" }).click();
  await expect(list.getByText(/% complétude/)).toHaveCount(8);

  const matrix = page.locator('[data-collapsible="eda-completeness"]');
  const toggle = matrix.getByRole("button", { name: "Replier", exact: true });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(list).toBeHidden();
  await expect(matrix.getByText("12 variables")).toBeVisible();
  // Replié mais gardé dans la page : la recherche du navigateur (Ctrl+F) le trouve
  // et l'ouvre (évènement beforematch, simulé ici), puis on le replie de nouveau.
  const body = page.locator("#collapsible-eda-completeness");
  await expect(body).toHaveAttribute("hidden", "until-found");
  await body.dispatchEvent("beforematch");
  await expect(list).toBeVisible();
  await expect(matrix.getByRole("button", { name: "Replier", exact: true })).toHaveAttribute("aria-expanded", "true");
  await matrix.getByRole("button", { name: "Replier", exact: true }).click();
  await expect(list).toBeHidden();

  // Chiffres clés : repliés sur une seule ligne.
  const kpis = page.getByRole("region", { name: "Indicateurs de qualité du jeu de données" });
  const kpiHeight = (await kpis.boundingBox())!.height;
  await kpis.getByRole("button", { name: "Replier les chiffres clés" }).click();
  await expect(kpis.getByRole("button", { name: "Afficher les chiffres clés" })).toBeVisible();
  expect((await kpis.boundingBox())!.height).toBeLessThan(Math.min(60, kpiHeight / 2));
  await expect(kpis).toContainText("Observations1");
  await page.screenshot({ path: "test-results/matrice-repliee.png" });

  // Les choix sont gardés : toujours replié après rechargement.
  await page.reload();
  await page.getByRole("button", { name: "Exploration (EDA)", exact: true }).click();
  await expect(matrix.getByRole("button", { name: "Afficher", exact: true })).toHaveAttribute("aria-expanded", "false");
  await expect(kpis.getByRole("button", { name: "Afficher les chiffres clés" })).toBeVisible();
  await matrix.getByRole("button", { name: "Afficher", exact: true }).click();
  await expect(list.getByText(/% complétude/)).toHaveCount(8);
  await kpis.getByRole("button", { name: "Afficher les chiffres clés" }).click();
  await expect(kpis).toContainText("Toutes les lignes conservées");

  // Dictionnaire : renommer en lot a ses propres boutons ; la fusion est à côté.
  await page.getByRole("button", { name: "Dictionnaire", exact: true }).click();
  const rename = page.locator('[data-collapsible="codebook-rename"]');
  await expect(rename.getByRole("button", { name: "1. Télécharger le modèle" })).toBeVisible();
  await expect(rename.getByText("2. Importer le fichier rempli")).toBeVisible();
  const [r, m] = [await rename.boundingBox(), await page.getByTestId("merge-card").boundingBox()];
  expect(Math.abs(r!.y - m!.y)).toBeLessThan(4);
  await page.screenshot({ path: "test-results/dictionnaire.png" });

  // Icône d'onglet : le logo D.
  const icon = await page.locator('link[rel="icon"]').first().getAttribute("href");
  expect(icon).toMatch(/icon\.svg/);
  const svg = await (await page.request.get(icon!)).text();
  expect(svg).toContain("M19 15h11a17 17 0 0 1 0 34H19z");
});

test("logo téléchargeable depuis la page Profil", async ({ page }) => {
  await page.goto("/app/account");
  await expect(page.getByRole("heading", { name: "Logo DataClira" })).toBeVisible();
  for (const name of ["Logo PNG (grand)", "Logo PNG (moyen)", "Logo SVG", "Logo + nom (fond clair)", "Logo + nom (fond sombre)"]) {
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name }).click()]);
    expect(file.suggestedFilename()).toMatch(/^dataclira-logo/);
    expect(await file.failure()).toBeNull();
  }
  await page.getByRole("heading", { name: "Logo DataClira" }).locator("..").screenshot({ path: "test-results/logo-profil.png" });
});
