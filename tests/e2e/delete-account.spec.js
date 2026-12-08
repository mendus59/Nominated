import { test, expect, open, openFilm, signUp, uniqueEmail, uidFor, listDocs, getDocExists } from "./fixtures.js";

test("deleting an account removes the account and its data", async ({ page }) => {
  const email = uniqueEmail("delete");
  await open(page);
  await signUp(page, { name: "Doomed", email, password: "password123" });
  await openFilm(page, "Oppenheimer");
  await page.locator("#modal").getByRole("radio", { name: "3 stars" }).click();
  await expect(page.locator("#modal").getByRole("button", { name: "✓ I've seen this" })).toBeVisible();
  await page.locator("#modal").getByRole("button", { name: "Close" }).click();

  const uid = await uidFor(email);
  expect(uid).toBeTruthy();
  await expect.poll(() => listDocs(`users/${uid}/movies`)).toHaveLength(1);
  expect(await getDocExists(`profiles/${uid}`)).toBe(true);

  await open(page, "#/settings");
  await page.getByRole("button", { name: "Delete my account…" }).click();
  await page.getByLabel("Your password").fill("wrong-password");
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await page.getByRole("button", { name: "Permanently delete my account" }).click();
  await expect(page.locator("#delete-error")).toContainText("don't match");
  expect(await uidFor(email)).toBe(uid);

  await page.getByLabel("Your password").fill("password123");
  await page.getByRole("button", { name: "Permanently delete my account" }).click();
  await expect(page.locator(".toast")).toContainText("Your account has been deleted");
  await expect(page.getByRole("button", { name: "Sign in" }).first()).toBeVisible();

  expect(await uidFor(email)).toBeNull();
  expect(await listDocs(`users/${uid}/movies`)).toEqual([]);
  expect(await getDocExists(`profiles/${uid}`)).toBe(false);
});
