import { readFileSync } from "node:fs";
import { test, expect, open, preparePage, signUp, uniqueEmail } from "./fixtures.js";

// The pool tests replay the 98th Academy Awards: the schedule says its show is still to come,
// and movies.json has its nominees but (until the "show") none of its winners.
const realMovies = JSON.parse(readFileSync("data/movies.json", "utf8"));
const noWinners = structuredClone(realMovies);
for (const m of noWinners.movies) for (const n of m.n) if (n.cer === 98) delete n.w;
noWinners.generated = "2026-01-22T00:00:00+00:00";

const edition = (ceremonyAt) => ({
  timezone: "America/Los_Angeles",
  editions: [{
    edition: 98, nominations: "2026-01-22", ceremony: ceremonyAt.slice(0, 10), nominationsCaptured: "2026-01-22",
    winnersComplete: null, nominationsAt: "2026-01-22T13:30:00Z", ceremonyAt,
  }],
});

// Serves data the test controls; change `world` to move time along.
async function fakeData(page, world) {
  await page.route(/data\/schedule\.json/, (route) => route.fulfill({ json: edition(world.ceremonyAt) }));
  await page.route(/data\/movies\.json/, (route) => route.fulfill({ json: world.winners ? realMovies : noWinners }));
  // Printing opens a dialog; record it instead.
  await page.addInitScript(() => {
    window.print = () => (window.__printed = (window.__printed || 0) + 1);
  });
}

// The pool's lock time as stored on the server (read with admin rights).
async function serverLocksAt(poolId) {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/demo-nominated/databases/(default)/documents/pools/${poolId}`, {
    headers: { Authorization: "Bearer owner" },
  });
  const doc = await res.json();
  const t = doc.fields?.locksAt?.timestampValue;
  return t ? new Date(t).toISOString() : null;
}

const pdfPages = (pdf) => (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
const pick = (page, category, nominee) =>
  page.locator("fieldset.ballot-cat", { has: page.locator("legend", { hasText: category }) }).getByLabel(nominee);

test("create, join, vote, print and score a watch party pool", async ({ browser }) => {
  test.setTimeout(120_000);
  const world = { ceremonyAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), winners: false };
  const a = await browser.newPage();
  const b = await browser.newPage();
  const errors = [...(await preparePage(a)), ...(await preparePage(b))];
  await fakeData(a, world);
  await fakeData(b, world);

  // Alice creates a pool and makes Best Picture worth 15.
  await open(a, "#/pools");
  await signUp(a, { name: "Alice", email: uniqueEmail("alice") });
  await a.getByLabel("Pool name").fill("Alice's Oscar party");
  await a.getByRole("button", { name: "Create pool" }).click();
  await expect(a.getByRole("heading", { name: "Alice's Oscar party" })).toBeVisible();
  await expect(a.locator("#pool-status")).toContainText("Voting is open");
  const bpPoints = a.locator("#pool-settings").getByLabel("Best Picture");
  await expect(bpPoints).toHaveValue("10");
  await bpPoints.fill("15");
  await a.getByRole("button", { name: "Save settings" }).click();
  await expect(a.locator(".toast")).toContainText("Pool settings saved");
  await expect(a.locator("fieldset.ballot-cat").first()).toContainText("15 pts");

  // Her picks save.
  await pick(a, "Best Picture", /One Battle after Another/).check();
  await pick(a, "Best Director", /Paul Thomas Anderson/).check();
  await expect(a.locator("#ballot-save")).toContainText("Saved · 2 of");

  // A one-page printable ballot with her picks marked.
  await a.getByRole("button", { name: "Print my picks" }).click();
  await expect.poll(() => a.evaluate(() => window.__printed)).toBe(1);
  await expect(a.locator("#print-sheet .ps-cat")).toHaveCount(24);
  await expect(a.locator("#print-sheet li.picked")).toHaveCount(2);
  await a.emulateMedia({ media: "print" });
  expect(pdfPages(await a.pdf({ format: "Letter" })), "Letter pages").toBe(1);
  // Printing fires "afterprint", which takes the sheet away again; print once more for A4.
  await a.emulateMedia({ media: "screen" });
  await a.getByRole("button", { name: "Print my picks" }).click();
  await a.emulateMedia({ media: "print" });
  expect(pdfPages(await a.pdf({ format: "A4" })), "A4 pages").toBe(1);
  await a.emulateMedia({ media: "screen" });

  // Bob isn't Alice's friend; he joins with the invite link.
  const link = await a.getByLabel("Invite link").inputValue();
  const code = link.split("#/join/")[1];
  await open(b, `#/join/${code}`);
  await signUp(b, { name: "Bob", email: uniqueEmail("bob") });
  await expect(b.getByRole("heading", { name: /Join “Alice's Oscar party”/ })).toBeVisible();
  await b.getByRole("button", { name: "Join as Bob" }).click();
  await expect(b.getByRole("heading", { name: "Alice's Oscar party" })).toBeVisible();
  await expect(b.locator("#pool-standings")).toContainText("Alice");
  await expect(b.locator("#pool-standings")).toContainText("2/24 picked");
  await expect(b.locator("#pool-manage")).toContainText("Leave pool");
  await expect(b.locator("#pool-settings")).toHaveCount(0);
  await pick(b, "Best Picture", /Sinners/).check();
  await expect(b.locator("#ballot-save")).toContainText("Saved · 1 of");
  // Alice's picks stay hidden before the show.
  await expect(b.locator(".voters")).toHaveCount(0);

  // A bad invite code goes nowhere.
  await open(b, "#/join/not-a-real-invite-code-123");
  await expect(b.getByRole("heading", { name: "Invite not found" })).toBeVisible();

  // The show starts in 25 seconds (the organizer's app moves the lock time to match).
  const showStart = Date.now() + 25_000;
  world.ceremonyAt = new Date(showStart).toISOString();
  await open(a, "#/pools");
  await a.reload(); // (only the hash changed, so load the new schedule)
  await a.getByRole("link", { name: "Open" }).click();
  await expect(a.locator("#pool-status")).toContainText("the show starts");
  const poolId = await a.evaluate(() => location.hash.split("/")[2]);
  await expect.poll(() => serverLocksAt(poolId), { message: "organizer's app moves the lock time" }).toBe(world.ceremonyAt);
  await a.waitForTimeout(Math.max(0, showStart - Date.now()) + 1_000);

  // Winners are in: scores, revealed picks, and closed categories.
  world.winners = true;
  await a.reload();
  await expect(a.locator("#pool-standings")).toContainText("Standings");
  await expect(a.locator("#pool-standings li").first()).toContainText("Alice");
  await expect(a.locator("#pool-standings li").first()).toContainText("22 pts"); // 15 + 7
  await expect(pick(a, "Best Picture", /One Battle after Another/)).toBeDisabled();
  await b.goto(`/?emulators#/pool/${poolId}`);
  await b.reload(); // (an open tab picks up the new schedule and winners on its own within a minute or two)
  await expect(b.locator("fieldset.ballot-cat").first()).toContainText("Picked by");
  await expect(b.locator("fieldset.ballot-cat").first()).toContainText("Alice");
  await expect(b.locator("fieldset.ballot-cat").first()).toContainText("✗ Missed");

  expect(errors, "uncaught errors in the page").toEqual([]);
});

test("replay an earlier year with the winners hidden, then reveal", async ({ page }) => {
  await page.addInitScript(() => {
    window.confirm = () => true;
  });
  await open(page, "#/pools");
  await signUp(page, { name: "Carol", email: uniqueEmail("carol") });
  await page.getByLabel("Ceremony").selectOption("97");
  await expect(page.getByLabel("Pool name")).toHaveValue("Carol's 2024 Oscars replay");
  await page.getByLabel(/Show the actual winners/).uncheck();
  await page.getByRole("button", { name: "Create pool" }).click();
  await expect(page.getByRole("heading", { name: "Carol's 2024 Oscars replay" })).toBeVisible();
  await expect(page.locator("#pool-status")).toContainText("The winners are hidden");
  await expect(page.locator("#pool-ballot .win-badge")).toHaveCount(0);

  await pick(page, "Best Picture", /^Anora/).check();
  await pick(page, "Best Director", /Brady Corbet/).check();
  await expect(page.locator("#ballot-save")).toContainText("Saved · 2 of");

  await page.getByRole("button", { name: "Reveal results and lock picks" }).click();
  await expect(page.locator(".toast")).toContainText("Results revealed");
  await expect(page.locator("#pool-status")).toContainText("Results are in");
  await expect(page.locator("#pool-standings")).toContainText("10 pts"); // Anora won; Corbet didn't
  await expect(pick(page, "Best Picture", /^Anora/)).toBeDisabled();
  await expect(page.locator("fieldset.ballot-cat").first().locator(".win-badge")).toHaveCount(1);
  await expect(page.locator("fieldset.ballot-cat").first()).toContainText("Pool favorite");
});
