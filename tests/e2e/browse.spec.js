import { test, expect, open, openFilm } from "./fixtures.js";

test.describe("browsing (signed out)", () => {
  test("lists every film and filters by search", async ({ page }) => {
    await open(page);
    await expect(page.locator("#summary")).toContainText("5,264 films");
    await page.getByLabel("Search").fill("Oppenheimer");
    await expect(page.locator("#summary")).not.toContainText("5,264 films");
    await expect(page.locator("#movie-list")).toContainText("Oppenheimer");
  });

  test("switches between cards and compact layout", async ({ page }) => {
    await open(page);
    await expect(page.locator("#summary")).toContainText("films");
    await page.getByRole("button", { name: /Compact/ }).click();
    await expect(page.locator("#movie-list")).toHaveClass(/compact/);
    await expect(page.getByRole("button", { name: /Compact/ })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: /Cards/ }).click();
    await expect(page.locator("#movie-list")).not.toHaveClass(/compact/);
  });

  test("opens a film's details", async ({ page }) => {
    await open(page);
    await openFilm(page, "Oppenheimer");
    const dialog = page.locator("#modal");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Oppenheimer");
    await expect(dialog).toContainText("Sign in to mark this film as seen");
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
  });

  test("random pick opens a film", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: /random film/ }).click();
    await expect(page.locator("#modal")).toBeVisible();
  });

  test("signed-out pages ask to sign in", async ({ page }) => {
    for (const route of ["#/friends", "#/me", "#/settings"]) {
      await open(page, route);
      await expect(page.locator("#view")).toContainText("Sign in");
    }
  });
});
