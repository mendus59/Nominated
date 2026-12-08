import { test, expect, open, openFilm, preparePage, signUp, uniqueEmail, verifyEmail } from "./fixtures.js";

test("send, accept and compare with a friend", async ({ browser }) => {
  const alice = { name: "Alice", email: uniqueEmail("alice") };
  const bob = { name: "Bob", email: uniqueEmail("bob") };
  const a = await browser.newPage();
  const b = await browser.newPage();
  const errors = [...(await preparePage(a)), ...(await preparePage(b))];

  // Bob signs up, verifies, and marks a film as seen.
  await open(b);
  await signUp(b, bob);
  await openFilm(b, "Oppenheimer");
  await b.locator("#modal").getByRole("radio", { name: "5 stars" }).click();
  await expect(b.locator("#modal").getByRole("button", { name: "✓ I've seen this" })).toBeVisible();
  await b.locator("#modal").getByRole("button", { name: "Close" }).click();
  await open(b, "#/friends");
  await verifyEmail(b, bob.email);

  // Alice signs up, verifies and sends Bob a request.
  await open(a);
  await signUp(a, alice);
  await open(a, "#/friends");
  await verifyEmail(a, alice.email);
  await a.getByLabel("Friend's email").fill(bob.email);
  await a.getByRole("button", { name: "Send request" }).click();
  await expect(a.locator("#view")).toContainText("Pending");

  // Bob accepts.
  await expect(b.getByRole("button", { name: "Accept" })).toBeVisible({ timeout: 15_000 });
  await b.getByRole("button", { name: "Accept" }).click();
  await expect(b.locator("#view")).toContainText("Alice");

  // Alice sees Bob and his film on his profile.
  await expect(a.locator("#view")).toContainText("Bob", { timeout: 15_000 });
  await a.locator("#friend-list").getByRole("link", { name: "View" }).click();
  await expect(a.locator("#view")).toContainText("Oppenheimer", { timeout: 15_000 });

  expect(errors, "uncaught errors in the page").toEqual([]);
});
