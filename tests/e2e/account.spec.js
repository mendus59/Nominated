import { test, expect, open, openFilm, signUp, uniqueEmail } from "./fixtures.js";

test("sign up, track a film, and see it on My Movies", async ({ page }) => {
  await open(page);
  await signUp(page, { name: "Reviewer", email: uniqueEmail("track") });

  await openFilm(page, "Oppenheimer");
  const dialog = page.locator("#modal");
  await dialog.getByRole("radio", { name: "4 stars" }).click();
  await expect(dialog.getByRole("button", { name: "✓ I've seen this" })).toBeVisible();
  await dialog.getByPlaceholder(/Write a short review/).fill("Loud and long, in a good way.");
  await dialog.getByRole("button", { name: "Save review" }).click();
  await expect(page.locator(".toast")).toContainText("Review saved");
  await dialog.getByRole("button", { name: "Close" }).click();

  await open(page, "#/me");
  await expect(page.locator("#view")).toContainText("Loud and long, in a good way.");

  // Survives a reload (stored in Firestore, not just in memory).
  await page.reload();
  await expect(page.locator("#view")).toContainText("Loud and long, in a good way.");
});

test("saved default layout applies on the next visit", async ({ page }) => {
  await open(page);
  await signUp(page, { email: uniqueEmail("settings") });
  await open(page, "#/settings");
  await page.locator('[name="layout"][value="compact"]').check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.locator("#settings-status")).toContainText("Saved");

  await page.evaluate(() => localStorage.clear());
  await open(page, "#/browse");
  await page.reload();
  await expect(page.getByRole("button", { name: /Compact/ })).toHaveAttribute("aria-pressed", "true");
});
