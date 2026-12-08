import { test as base, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const EMULATOR = "http://127.0.0.1:9099/emulator/v1/projects/demo-nominated";

// Routes every test page needs. Returns the list that collects uncaught page errors.
export async function preparePage(page) {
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
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  // Anything the Content-Security-Policy blocks (other than the requests aborted above).
  page.on("console", (msg) => {
    if (msg.type() === "error" && /Content Security Policy/i.test(msg.text())) errors.push(msg.text());
  });
  return errors;
}

export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = await preparePage(page);
    await use(page);
    // Any uncaught error in the page fails the test.
    expect(errors, "uncaught errors in the page").toEqual([]);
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

// Clicks the email-verification link the Auth emulator "sent" to this address, then tells
// the app (Friends page → "I've verified my email").
export async function verifyEmail(page, email) {
  const res = await fetch(`${EMULATOR}/oobCodes`);
  const { oobCodes } = await res.json();
  const code = oobCodes.reverse().find((c) => c.email === email && c.requestType === "VERIFY_EMAIL");
  if (!code) throw new Error(`No verification email for ${email}`);
  await fetch(code.oobLink);
  await page.getByRole("button", { name: "I've verified my email" }).click();
  await expect(page.locator(".toast")).toContainText("Email verified");
}

const ADMIN = { Authorization: "Bearer owner", "Content-Type": "application/json" };

// The emulator's uid for an email address (null if there's no such account).
export async function uidFor(email) {
  const res = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-nominated/accounts:query", {
    method: "POST",
    headers: ADMIN,
    body: JSON.stringify({ returnUserInfo: true }),
  });
  const { userInfo = [] } = await res.json();
  return userInfo.find((u) => u.email === email)?.localId ?? null;
}

// Document ids at a Firestore path, read with admin rights (bypassing the rules).
export async function listDocs(path) {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/demo-nominated/databases/(default)/documents/${path}`, { headers: ADMIN });
  const { documents = [] } = await res.json();
  return documents.map((d) => d.name.split("/").pop());
}

export async function getDocExists(path) {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/demo-nominated/databases/(default)/documents/${path}`, { headers: ADMIN });
  return res.ok;
}
