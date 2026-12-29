/**
 * Moko installable comme une application : manifeste servi et lié depuis l'espace de
 * travail, icônes présentes, et application terrain avec son propre manifeste.
 */
import { expect, test } from "@playwright/test";

test("manifeste de l'application : lié, valide, icônes servies", async ({ page, request }) => {
  await page.goto("/app");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).toBe("/manifest.webmanifest");
  const response = await request.get(href!);
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest).toMatchObject({ name: "Moko", start_url: "/app", scope: "/", display: "standalone" });
  for (const icon of manifest.icons as Array<{ src: string; sizes: string }>) {
    const image = await request.get(icon.src);
    expect(image.ok(), icon.src).toBe(true);
    expect(image.headers()["content-type"]).toContain("image/png");
  }
  expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));

  // Chromium : le manifeste est accepté (aucune erreur d'installabilité liée au manifeste).
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  expect(installabilityErrors.map((error) => error.errorId).filter((id) => /manifest|icon|start-url|display/.test(id))).toEqual([]);

  // L'application terrain garde son propre manifeste.
  await page.goto("/collect");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/collect.webmanifest");
});
