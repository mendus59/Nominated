import { test, expect } from "./fixtures.js";

test("works offline after the first visit, and is installable", async ({ page, context }) => {
  await page.goto("/?sw#/browse");
  await expect(page.locator("#summary")).toContainText("5,264 films");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Go offline straight after the first visit, so everything must come from the precache.
  const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel="manifest"]').href)).json());
  expect(manifest.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));

  await context.setOffline(true);
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await expect(page.locator("#summary")).toContainText("5,264 films");
  await page.getByLabel("Search").fill("Casablanca");
  await expect(page.locator("#movie-list")).toContainText("Casablanca");
  await context.setOffline(false);
});
