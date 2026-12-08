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
  where,
  writeBatch,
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
