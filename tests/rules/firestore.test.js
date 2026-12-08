// Tests for firestore.rules on the Firestore emulator.
// Run with: npm run test:rules   (needs Java; downloads the emulator on first run)
import { after, before, beforeEach, describe, test } from "node:test";
import { readFileSync } from "node:fs";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  setLogLevel,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  FieldPath,
} from "firebase/firestore";

// Denied writes are expected here; keep the SDK from logging each one.
setLogLevel("silent");

let env;
const ALICE = { uid: "alice", email: "alice@example.com" };
const BOB = { uid: "bob", email: "bob@example.com" };
const MALLORY = { uid: "mallory", email: "mallory@example.com" };

// A signed-in user's Firestore. Verified unless { verified: false }.
const as = (u, { verified = true } = {}) =>
  env.authenticatedContext(u.uid, { email: u.email, email_verified: verified }).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const seed = (fn) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()));

const movie = (extra = {}) => ({ seen: true, rating: 4, review: "Great", updatedAt: serverTimestamp(), ...extra });
const request = (from, to, extra = {}) => ({ from: from.uid, fromEmail: from.email, toEmail: to.email, createdAt: serverTimestamp(), ...extra });
const requestId = (from, to) => `${from.uid}_${to.email}`;

async function makeFriends(a, b) {
  await seed(async (db) => {
    await setDoc(doc(db, "users", a.uid, "friends", b.uid), { since: Timestamp.now() });
    await setDoc(doc(db, "users", b.uid, "friends", a.uid), { since: Timestamp.now() });
  });
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-nominated",
    firestore: { rules: readFileSync("firestore.rules", "utf8") },
  });
});
after(() => env?.cleanup());
beforeEach(() => env.clearFirestore());

describe("profiles", () => {
  const profile = (extra = {}) => ({ displayName: "Alice", nameLower: "alice", photoURL: "", updatedAt: serverTimestamp(), ...extra });

  test("owner can write a valid profile", async () => {
    await assertSucceeds(setDoc(doc(as(ALICE), "profiles/alice"), profile()));
    await assertSucceeds(setDoc(doc(as(ALICE), "profiles/alice"), profile({ photoURL: "https://lh3.googleusercontent.com/a/x" })));
  });
  test("nobody else can write it", () => assertFails(setDoc(doc(as(MALLORY), "profiles/alice"), profile())));
  test("rejects bad fields", async () => {
    const db = as(ALICE);
    await assertFails(setDoc(doc(db, "profiles/alice"), profile({ photoURL: "https://tracker.example.com/p.png" })));
    await assertFails(setDoc(doc(db, "profiles/alice"), profile({ displayName: "", nameLower: "" })));
    await assertFails(setDoc(doc(db, "profiles/alice"), profile({ displayName: "x".repeat(41), nameLower: "x".repeat(41) })));
    await assertFails(setDoc(doc(db, "profiles/alice"), profile({ nameLower: "someone else" })));
    await assertFails(setDoc(doc(db, "profiles/alice"), profile({ admin: true })));
    await assertFails(setDoc(doc(db, "profiles/alice"), profile({ updatedAt: Timestamp.fromMillis(0) })));
  });
  test("signed-in users can get one by id, but not list", async () => {
    await seed((db) => setDoc(doc(db, "profiles/alice"), { displayName: "Alice", nameLower: "alice", photoURL: "" }));
    await assertSucceeds(getDoc(doc(as(BOB), "profiles/alice")));
    await assertFails(getDoc(doc(anon(), "profiles/alice")));
    await assertFails(getDocs(collection(as(BOB), "profiles")));
  });
  test("only the owner can delete it", async () => {
    await seed((db) => setDoc(doc(db, "profiles/alice"), { displayName: "Alice", nameLower: "alice", photoURL: "" }));
    await assertFails(deleteDoc(doc(as(MALLORY), "profiles/alice")));
    await assertSucceeds(deleteDoc(doc(as(ALICE), "profiles/alice")));
  });
});

describe("seen lists", () => {
  test("owner can write valid entries and delete them", async () => {
    const db = as(ALICE);
    await assertSucceeds(setDoc(doc(db, "users/alice/movies/tt0111161"), movie()));
    await assertSucceeds(setDoc(doc(db, "users/alice/movies/tt0111161"), movie({ rating: 0, review: "" })));
    await assertSucceeds(deleteDoc(doc(db, "users/alice/movies/tt0111161")));
  });
  test("rejects invalid entries", async () => {
    const db = as(ALICE);
    await assertFails(setDoc(doc(db, "users/alice/movies/not-an-id"), movie()));
    await assertFails(setDoc(doc(db, "users/alice/movies/tt1"), movie({ rating: 6 })));
    await assertFails(setDoc(doc(db, "users/alice/movies/tt1"), movie({ rating: 2.5 })));
    await assertFails(setDoc(doc(db, "users/alice/movies/tt1"), movie({ seen: "yes" })));
    await assertFails(setDoc(doc(db, "users/alice/movies/tt1"), movie({ review: "x".repeat(501) })));
    await assertFails(setDoc(doc(db, "users/alice/movies/tt1"), movie({ extra: 1 })));
    await assertFails(setDoc(doc(db, "users/alice/movies/tt1"), movie({ updatedAt: Timestamp.fromMillis(0) })));
    await assertFails(setDoc(doc(db, "users/alice/movies/tt1"), movie({ want: "yes" })));
  });
  test("want-to-see is an optional boolean", async () => {
    const db = as(ALICE);
    await assertSucceeds(setDoc(doc(db, "users/alice/movies/tt2"), movie({ seen: false, rating: 0, review: "", want: true })));
    await assertSucceeds(setDoc(doc(db, "users/alice/movies/tt2"), movie()));
  });
  test("others can't write or delete", async () => {
    await seed((db) => setDoc(doc(db, "users/alice/movies/tt1"), { seen: true, rating: 1, review: "" }));
    await assertFails(setDoc(doc(as(MALLORY), "users/alice/movies/tt1"), movie()));
    await assertFails(deleteDoc(doc(as(MALLORY), "users/alice/movies/tt1")));
  });
  test("friends can read, strangers can't", async () => {
    await seed((db) => setDoc(doc(db, "users/alice/movies/tt1"), { seen: true, rating: 1, review: "" }));
    await makeFriends(ALICE, BOB);
    await assertSucceeds(getDocs(collection(as(BOB), "users/alice/movies")));
    await assertSucceeds(getDoc(doc(as(BOB), "users/alice/movies/tt1")));
    await assertFails(getDocs(collection(as(MALLORY), "users/alice/movies")));
    await assertFails(getDoc(doc(anon(), "users/alice/movies/tt1")));
  });
});

describe("settings", () => {
  const prefs = (extra = {}) => ({ filters: { category: ["cat:BEST PICTURE"], sort: "year-asc" }, layout: "compact", updatedAt: serverTimestamp(), ...extra });

  test("owner only", async () => {
    await assertSucceeds(setDoc(doc(as(ALICE), "users/alice/settings/prefs"), prefs()));
    await assertSucceeds(getDoc(doc(as(ALICE), "users/alice/settings/prefs")));
    await makeFriends(ALICE, BOB);
    await assertFails(getDoc(doc(as(BOB), "users/alice/settings/prefs")));
    await assertFails(setDoc(doc(as(BOB), "users/alice/settings/prefs"), prefs()));
  });
  test("rejects invalid settings", async () => {
    const db = as(ALICE);
    await assertFails(setDoc(doc(db, "users/alice/settings/other"), prefs()));
    await assertFails(setDoc(doc(db, "users/alice/settings/prefs"), prefs({ layout: "grid" })));
    await assertFails(setDoc(doc(db, "users/alice/settings/prefs"), prefs({ filters: { q: "secret" } })));
  });
});

describe("friend requests", () => {
  test("a verified user can send one; it hides whether the email has an account", async () => {
    await assertSucceeds(setDoc(doc(as(ALICE), "friendRequests", requestId(ALICE, BOB)), request(ALICE, BOB)));
    await assertSucceeds(setDoc(doc(as(ALICE), "friendRequests", "alice_nobody@example.com"), request(ALICE, { email: "nobody@example.com" })));
  });
  test("rejects unverified senders, spoofing and bad ids", async () => {
    await assertFails(setDoc(doc(as(ALICE, { verified: false }), "friendRequests", requestId(ALICE, BOB)), request(ALICE, BOB)));
    await assertFails(setDoc(doc(as(MALLORY), "friendRequests", requestId(ALICE, BOB)), request(ALICE, BOB)));
    await assertFails(setDoc(doc(as(MALLORY), "friendRequests", requestId(MALLORY, BOB)), request(MALLORY, BOB, { fromEmail: "alice@example.com" })));
    await assertFails(setDoc(doc(as(ALICE), "friendRequests", "alice_other@example.com"), request(ALICE, BOB)));
    await assertFails(setDoc(doc(as(ALICE), "friendRequests", requestId(ALICE, ALICE)), request(ALICE, ALICE)));
    await assertFails(setDoc(doc(as(ALICE), "friendRequests", "alice_Bob@Example.com"), request(ALICE, { email: "Bob@Example.com" })));
    await assertFails(setDoc(doc(as(ALICE), "friendRequests", requestId(ALICE, BOB)), request(ALICE, BOB, { createdAt: Timestamp.fromMillis(0) })));
  });
  test("visible to the sender and the verified recipient only", async () => {
    await seed((db) => setDoc(doc(db, "friendRequests", requestId(ALICE, BOB)), request(ALICE, BOB, { createdAt: Timestamp.now() })));
    await assertSucceeds(getDocs(query(collection(as(ALICE), "friendRequests"), where("from", "==", "alice"))));
    await assertSucceeds(getDocs(query(collection(as(BOB), "friendRequests"), where("toEmail", "==", BOB.email))));
    await assertFails(getDocs(query(collection(as(BOB, { verified: false }), "friendRequests"), where("toEmail", "==", BOB.email))));
    await assertFails(getDocs(query(collection(as(MALLORY), "friendRequests"), where("toEmail", "==", BOB.email))));
    await assertFails(getDocs(collection(as(MALLORY), "friendRequests")));
    await assertFails(deleteDoc(doc(as(MALLORY), "friendRequests", requestId(ALICE, BOB))));
  });
  test("sender or recipient can cancel", async () => {
    const id = requestId(ALICE, BOB);
    await seed((db) => setDoc(doc(db, "friendRequests", id), request(ALICE, BOB, { createdAt: Timestamp.now() })));
    await assertSucceeds(deleteDoc(doc(as(BOB), "friendRequests", id)));
    await seed((db) => setDoc(doc(db, "friendRequests", id), request(ALICE, BOB, { createdAt: Timestamp.now() })));
    await assertSucceeds(deleteDoc(doc(as(ALICE), "friendRequests", id)));
  });
});

describe("friendships", () => {
  const accept = (db, from, me) => {
    const batch = writeBatch(db);
    const since = serverTimestamp();
    batch.set(doc(db, "users", me.uid, "friends", from.uid), { since });
    batch.set(doc(db, "users", from.uid, "friends", me.uid), { since });
    batch.delete(doc(db, "friendRequests", requestId(from, me)));
    return batch.commit();
  };

  test("the recipient can accept a pending request (as the app does)", async () => {
    await seed((db) => setDoc(doc(db, "friendRequests", requestId(ALICE, BOB)), request(ALICE, BOB, { createdAt: Timestamp.now() })));
    await assertSucceeds(accept(as(BOB), ALICE, BOB));
    await assertSucceeds(getDocs(collection(as(BOB), "users/alice/movies")));
  });
  test("nobody can befriend without a request, and the sender can't accept their own", async () => {
    await assertFails(accept(as(MALLORY), ALICE, MALLORY));
    await seed((db) => setDoc(doc(db, "friendRequests", requestId(ALICE, BOB)), request(ALICE, BOB, { createdAt: Timestamp.now() })));
    await assertFails(setDoc(doc(as(ALICE), "users/bob/friends/alice"), { since: serverTimestamp() }));
    await assertFails(setDoc(doc(as(ALICE), "users/alice/friends/bob"), { since: serverTimestamp() }));
    await assertFails(accept(as(BOB, { verified: false }), ALICE, BOB));
  });
  test("either friend can remove the friendship; others can't", async () => {
    await makeFriends(ALICE, BOB);
    await assertFails(deleteDoc(doc(as(MALLORY), "users/alice/friends/bob")));
    await assertSucceeds(deleteDoc(doc(as(BOB), "users/alice/friends/bob")));
    await assertSucceeds(deleteDoc(doc(as(BOB), "users/bob/friends/alice")));
    await assertFails(getDocs(collection(as(BOB), "users/alice/movies")));
  });
});

describe("watch party pools", () => {
  const CODE = "invite-code-0123456789abcdef";
  const future = () => Timestamp.fromMillis(Date.now() + 86_400_000);
  const past = () => Timestamp.fromMillis(Date.now() - 60_000);
  const pool = (extra = {}) => ({
    owner: "alice", name: "Oscar party", edition: 99, points: { "BEST PICTURE": 10 }, mode: "live",
    locksAt: future(), closed: {}, invite: CODE, createdAt: serverTimestamp(), ...extra,
  });
  const member = (name, extra = {}) => ({ displayName: name, code: CODE, picked: 0, joinedAt: serverTimestamp(), ...extra });

  // Creates the pool the way the app does: pool, invite, owner's membership and link in one batch.
  const create = (db, extra = {}, inviteExtra = {}) => {
    const batch = writeBatch(db);
    batch.set(doc(db, "pools/p1"), pool(extra));
    batch.set(doc(db, "poolInvites", CODE), { pool: "p1", name: "Oscar party", ownerName: "Alice", edition: 99, ...inviteExtra });
    batch.set(doc(db, "pools/p1/members/alice"), member("Alice"));
    batch.set(doc(db, "users/alice/pools/p1"), { name: "Oscar party", edition: 99, joinedAt: serverTimestamp() });
    return batch.commit();
  };
  const join = (db, who, code = CODE) => {
    const batch = writeBatch(db);
    batch.set(doc(db, `pools/p1/members/${who.uid}`), member(who.uid, { code }));
    batch.set(doc(db, `users/${who.uid}/pools/p1`), { name: "Oscar party", edition: 99, joinedAt: serverTimestamp() });
    return batch.commit();
  };
  // A pool seeded directly, with Alice and Bob as members.
  const seedPool = (extra = {}) =>
    seed(async (db) => {
      await setDoc(doc(db, "pools/p1"), pool({ createdAt: Timestamp.now(), ...extra }));
      await setDoc(doc(db, "poolInvites", CODE), { pool: "p1", name: "Oscar party", ownerName: "Alice", edition: 99 });
      await setDoc(doc(db, "pools/p1/members/alice"), member("Alice", { joinedAt: Timestamp.now() }));
      await setDoc(doc(db, "pools/p1/members/bob"), member("Bob", { joinedAt: Timestamp.now() }));
    });
  const vote = (picks) => ({ picks, updatedAt: serverTimestamp() });

  test("anyone signed in can create a pool for themselves", async () => {
    await assertSucceeds(create(as(ALICE)));
    await assertSucceeds(getDoc(doc(as(ALICE), "pools/p1")));
  });
  test("a pool must be valid and owned by its creator", async () => {
    await assertFails(create(as(MALLORY)));
    await assertFails(create(as(ALICE), { mode: "anything" }));
    await assertFails(create(as(ALICE), { closed: { "BEST PICTURE": true } }));
    await assertFails(create(as(ALICE), { invite: "short" }));
    await assertFails(create(as(ALICE), { admin: true }));
    await assertFails(create(as(ALICE), {}, { pool: "other" }));
    await assertFails(create(anon()));
  });
  test("joining needs the current invite code; then the pool is readable", async () => {
    await seedPool();
    await assertFails(getDoc(doc(as(MALLORY), "pools/p1")));
    await assertSucceeds(getDoc(doc(as(MALLORY), "poolInvites", CODE)));
    await assertFails(getDocs(collection(as(MALLORY), "poolInvites")));
    await assertFails(join(as(MALLORY), MALLORY, "guessed-code-0123456789abc"));
    await assertSucceeds(join(as(MALLORY), MALLORY));
    await assertSucceeds(getDoc(doc(as(MALLORY), "pools/p1")));
    await assertSucceeds(getDocs(collection(as(MALLORY), "pools/p1/members")));
  });
  test("nobody can add someone else, or join with a head start", async () => {
    await seedPool();
    await assertFails(setDoc(doc(as(BOB), "pools/p1/members/mallory"), member("Mallory")));
    await assertFails(setDoc(doc(as(MALLORY), "pools/p1/members/mallory"), member("Mallory", { picked: 5 })));
    await assertFails(setDoc(doc(as(MALLORY), "users/mallory/pools/p1"), { name: "x", edition: 99, joinedAt: serverTimestamp() }));
  });
  test("friends-only pools take the organizer's friends only", async () => {
    await assertSucceeds(create(as(ALICE), { friendsOnly: true }, { friendsOnly: true }));
    await assertFails(join(as(MALLORY), MALLORY));
    await makeFriends(ALICE, BOB);
    await assertSucceeds(join(as(BOB), BOB));
    await assertFails(create(as(ALICE), { friendsOnly: "yes" }));
  });
  test("past pools: picks stay open until the organizer reveals the results", async () => {
    const later = Timestamp.fromDate(new Date("2100-01-01T00:00:00Z"));
    await assertFails(create(as(ALICE), { past: true, showWinners: false, mode: "live", locksAt: later }));
    await assertSucceeds(create(as(ALICE), { past: true, showWinners: false, mode: "start", locksAt: later }, { past: true }));
    await assertSucceeds(join(as(BOB), BOB));
    await assertSucceeds(setDoc(doc(as(BOB), "pools/p1/votes/bob"), vote({ "BEST PICTURE": "tt1" })));
    await assertFails(getDoc(doc(as(ALICE), "pools/p1/votes/bob")));
    await assertFails(updateDoc(doc(as(ALICE), "pools/p1"), { past: false }));
    await assertFails(updateDoc(doc(as(BOB), "pools/p1"), { locksAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as(ALICE), "pools/p1"), { locksAt: serverTimestamp() }));
    await assertSucceeds(getDoc(doc(as(ALICE), "pools/p1/votes/bob")));
    await assertFails(setDoc(doc(as(BOB), "pools/p1/votes/bob"), vote({ "BEST PICTURE": "tt2" })));
    await assertFails(updateDoc(doc(as(ALICE), "pools/p1"), { locksAt: later }));
  });
  test("a replaced invite stops working", async () => {
    await seedPool({ invite: "a-brand-new-invite-code-xyz" });
    await assertFails(join(as(MALLORY), MALLORY));
  });
  test("the organizer can replace the invite link; members can't", async () => {
    await seedPool();
    const replace = (db) => {
      const batch = writeBatch(db);
      batch.delete(doc(db, "poolInvites", CODE));
      batch.set(doc(db, "poolInvites/new-invite-code-0123456789"), { pool: "p1", name: "Oscar party", ownerName: "Alice", edition: 99 });
      batch.update(doc(db, "pools/p1"), { invite: "new-invite-code-0123456789" });
      return batch.commit();
    };
    await assertFails(replace(as(BOB)));
    await assertSucceeds(replace(as(ALICE)));
  });
  test("picks are private until the show starts", async () => {
    await seedPool();
    await assertSucceeds(setDoc(doc(as(BOB), "pools/p1/votes/bob"), vote({ "BEST PICTURE": "tt1" })));
    await assertSucceeds(getDoc(doc(as(BOB), "pools/p1/votes/bob")));
    await assertFails(getDoc(doc(as(ALICE), "pools/p1/votes/bob")));
    await assertFails(getDocs(collection(as(ALICE), "pools/p1/votes")));
    await assertFails(getDoc(doc(as(MALLORY), "pools/p1/votes/bob")));
  });
  test("after the show starts, members see everyone's picks", async () => {
    await seedPool({ locksAt: past() });
    await seed((db) => setDoc(doc(db, "pools/p1/votes/bob"), { picks: { "BEST PICTURE": "tt1" }, updatedAt: Timestamp.now() }));
    await assertSucceeds(getDocs(collection(as(ALICE), "pools/p1/votes")));
    await assertFails(getDocs(collection(as(MALLORY), "pools/p1/votes")));
  });
  test("members vote only for themselves, and non-members not at all", async () => {
    await seedPool();
    await assertFails(setDoc(doc(as(ALICE), "pools/p1/votes/bob"), vote({ "BEST PICTURE": "tt1" })));
    await assertFails(setDoc(doc(as(MALLORY), "pools/p1/votes/mallory"), vote({ "BEST PICTURE": "tt1" })));
    await assertFails(setDoc(doc(as(BOB), "pools/p1/votes/bob"), { picks: {}, updatedAt: Timestamp.fromMillis(0) }));
  });
  test("live mode: a closed category can't change, others can", async () => {
    await seedPool({ locksAt: past(), closed: { "BEST PICTURE": true } });
    await seed((db) => setDoc(doc(db, "pools/p1/votes/bob"), { picks: { "BEST PICTURE": "tt1", DIRECTING: "tt2" }, updatedAt: Timestamp.now() }));
    const db = as(BOB);
    await assertFails(setDoc(doc(db, "pools/p1/votes/bob"), vote({ "BEST PICTURE": "tt9", DIRECTING: "tt2" })));
    await assertFails(setDoc(doc(db, "pools/p1/votes/bob"), vote({ DIRECTING: "tt2" })));
    await assertSucceeds(setDoc(doc(db, "pools/p1/votes/bob"), vote({ "BEST PICTURE": "tt1", DIRECTING: "tt3" })));
  });
  test("start mode: every pick locks when the show starts", async () => {
    await seedPool({ mode: "start", locksAt: past() });
    await assertFails(setDoc(doc(as(BOB), "pools/p1/votes/bob"), vote({ DIRECTING: "tt3" })));
  });
  test("members can close categories once the show starts, but never reopen them", async () => {
    await seedPool();
    await assertFails(updateDoc(doc(as(BOB), "pools/p1"), new FieldPath("closed", "BEST PICTURE"), true));
    await seedPool({ locksAt: past(), closed: { DIRECTING: true } });
    await assertSucceeds(updateDoc(doc(as(BOB), "pools/p1"), new FieldPath("closed", "BEST PICTURE"), true));
    await assertFails(updateDoc(doc(as(BOB), "pools/p1"), { closed: {} }));
    await assertFails(updateDoc(doc(as(ALICE), "pools/p1"), { closed: {} }));
    await assertFails(updateDoc(doc(as(BOB), "pools/p1"), { name: "Mine now" }));
    await assertFails(updateDoc(doc(as(MALLORY), "pools/p1"), new FieldPath("closed", "SOUND"), true));
  });
  test("the organizer sets points before the show, not after", async () => {
    await seedPool();
    await assertSucceeds(updateDoc(doc(as(ALICE), "pools/p1"), { points: { "BEST PICTURE": 20 }, mode: "start", name: "Renamed" }));
    await assertFails(updateDoc(doc(as(ALICE), "pools/p1"), { owner: "bob" }));
    await seedPool({ locksAt: past() });
    await assertFails(updateDoc(doc(as(ALICE), "pools/p1"), { points: { "BEST PICTURE": 99 } }));
    await assertFails(updateDoc(doc(as(ALICE), "pools/p1"), { locksAt: future() }));
    await assertSucceeds(updateDoc(doc(as(ALICE), "pools/p1"), { name: "After party" }));
  });
  test("the organizer can remove members and delete the pool; members can only leave", async () => {
    await seedPool();
    await assertFails(deleteDoc(doc(as(BOB), "pools/p1/members/alice")));
    await assertFails(deleteDoc(doc(as(BOB), "pools/p1")));
    await assertSucceeds(deleteDoc(doc(as(ALICE), "pools/p1/votes/bob")));
    await assertSucceeds(deleteDoc(doc(as(ALICE), "pools/p1/members/bob")));
    await assertFails(getDoc(doc(as(BOB), "pools/p1")));
    await assertFails(deleteDoc(doc(as(BOB), "poolInvites", CODE)));
    await assertSucceeds(deleteDoc(doc(as(ALICE), "poolInvites", CODE)));
    await assertSucceeds(deleteDoc(doc(as(ALICE), "pools/p1")));
  });
});
