import { test, expect, open, openFilm, signUp, uniqueEmail } from "./fixtures.js";

test("want-to-see list: add, filter, and clear by watching", async ({ page }) => {
  await open(page);
  await signUp(page, { email: uniqueEmail("want") });
  await openFilm(page, "Casablanca");
  const dialog = page.locator("#modal");
  await dialog.getByRole("button", { name: "🔖 Want to see" }).click();
  await expect(page.locator(".toast")).toContainText("Added to your want-to-see list");
  await expect(dialog.getByRole("button", { name: "🔖 On my want-to-see list" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();

  await open(page, "#/me");
  await expect(page.locator(".want-list")).toContainText("Casablanca");

  await open(page, "#/browse");
  await page.getByLabel("Search").fill("");
  await page.locator('#filters select[name="status"]').selectOption("want");
  await expect(page.locator("#summary")).toContainText("1 film");
  await expect(page.locator("#movie-list")).toContainText("Casablanca");
  await expect(page.locator("#movie-list")).toContainText("🔖 Want to see");

  // Seeing it takes it off the list.
  await page.locator("#movie-list .movie-card").first().click();
  await dialog.getByRole("button", { name: "👁 Mark as seen" }).click();
  await expect(dialog.getByRole("button", { name: /Want to see|want-to-see/ })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  await open(page, "#/me");
  await expect(page.locator(".want-list")).toHaveCount(0);
});
