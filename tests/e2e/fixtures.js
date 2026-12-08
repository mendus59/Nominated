import { test as base, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const EMULATOR = "http://127.0.0.1:9099/emulator/v1/projects/demo-nominated";

export const test = base.extend({
  page: async ({ page }, use) => {
    // Offline runs: serve the Firebase SDK from a local folder instead of gstatic.com.
    // FIREBASE_SDK_DIR must hold firebase-app.js, firebase-auth.js and firebase-firestore.js.
    const dir = process.env.FIREBASE_SDK_DIR;
    if (dir) {
      await page.route(/gstatic\.com\/firebasejs\/[^/]+\/(firebase-\w+\.js)$/, (route, req) =>
        route.fulfill({
          contentType: "text/javascript",
          body: readFileSync(join(dir, req.url().split("/").pop())),
        }),
      );
    }
    // Keep third-party fonts and analytics out of tests.
    await page.route(/fonts\.googleapis\.com|fonts\.gstatic\.com|gc\.zgo\.at|image\.tmdb\.org/, (route) => route.abort());
    await use(page);
  },
});

// Opens the app against the emulators. `path` is a hash route such as "#/me".
export const open = (page, path = "") => page.goto(`/?emulators${path}`);

export async function signUp(page, { name = "Test User", email, password = "password123" }) {
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel(/Display name/).fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}

// Searches for a film on Browse and opens its details dialog.
export async function openFilm(page, title) {
  await page.getByLabel("Search").fill(title);
  await page.locator("#movie-list .movie-card", { has: page.getByRole("heading", { name: new RegExp(`^${title}\\b`) }) }).first().click();
  await expect(page.locator("#modal")).toBeVisible();
}

export const uniqueEmail = (tag) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;

export async function resetEmulators() {
  await fetch(`${EMULATOR}/accounts`, { method: "DELETE" }).catch(() => {});
}

export { expect };
