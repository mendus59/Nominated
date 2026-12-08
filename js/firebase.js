// Thin wrapper around Firebase Auth + Firestore.
//
// Firestore layout:
//   profiles/{uid}                    { displayName, nameLower, photoURL, updatedAt }   readable by id (not listable)
//   users/{uid}/movies/{imdbId}       { seen, rating, review, updatedAt }               owner + friends can read
//   users/{uid}/friends/{friendUid}   { since }
//   users/{uid}/settings/prefs        { filters, layout, updatedAt }                     owner only
//   friendRequests/{fromUid}_{toEmail} { from, fromEmail, toEmail, createdAt }          sender + owner of toEmail
//   pools/{poolId} (+ members/{uid}, votes/{uid}), poolInvites/{code}, users/{uid}/pools/{poolId}
//                                      watch party pools; see firestore.rules

import { appCheckSiteKey, firebaseConfig } from "./firebase-config.js";

const SDK = "https://www.gstatic.com/firebasejs/11.0.2";

// True when accounts can be used. Turned off if the config is empty or the SDK fails to load.
export let isConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
// True when a config exists but the SDK couldn't load (e.g. an ad blocker or network filter
// blocks gstatic.com). Browsing still works; only accounts are turned off.
export let unavailable = false;

let auth, db, A, F;
let pendingSignup = null; // lets onAuth wait until a new account's profile is written

if (isConfigured) {
  try {
    const [{ initializeApp }, authMod, fsMod] = await Promise.all([
      import(`${SDK}/firebase-app.js`),
      import(`${SDK}/firebase-auth.js`),
      import(`${SDK}/firebase-firestore.js`),
    ]);
    A = authMod;
    F = fsMod;
    // Local development and tests: add ?emulators to a localhost URL to use the Firebase
    // emulators (`npm run emulators`) instead of the real project.
    const useEmulators =
      ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).has("emulators");
    const app = initializeApp(useEmulators ? { ...firebaseConfig, projectId: "demo-nominated" } : firebaseConfig);
    auth = A.getAuth(app);
    db = F.getFirestore(app);
    if (useEmulators) {
      A.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
      F.connectFirestoreEmulator(db, "127.0.0.1", 8080);
    } else if (appCheckSiteKey) {
      // App Check failing to load must not take accounts down with it.
      try {
        const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await import(`${SDK}/firebase-app-check.js`);
        initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey), isTokenAutoRefreshEnabled: true });
      } catch (err) {
        console.warn("App Check couldn't start", err);
      }
    }
  } catch (err) {
    console.warn("Firebase couldn't load; accounts are turned off", err);
    isConfigured = false;
    unavailable = true;
  }
}

const ref = (...path) => F.doc(db, ...path);
const col = (...path) => F.collection(db, ...path);
const snapList = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

// ---------- Auth ----------

export function onAuth(callback) {
  if (!isConfigured) {
    callback(null);
    return () => {};
  }
  return A.onAuthStateChanged(auth, async (user) => {
    if (user) {
      if (pendingSignup) await pendingSignup.catch(() => {});
      else await ensureProfile(user).catch((err) => console.error("Profile setup failed", err));
    }
    callback(user);
  });
}

export const signInGoogle = () => A.signInWithPopup(auth, new A.GoogleAuthProvider());
export const signInEmail = (email, password) => A.signInWithEmailAndPassword(auth, email, password);
export const resetPassword = (email) => A.sendPasswordResetEmail(auth, email);
export const signOut = () => A.signOut(auth);

export async function signUpEmail(displayName, email, password) {
  pendingSignup = (async () => {
    const cred = await A.createUserWithEmailAndPassword(auth, email, password);
    await A.updateProfile(cred.user, { displayName });
    await ensureProfile(cred.user, true);
    // Friend requests are addressed by email, so the address has to be proven first.
    await A.sendEmailVerification(cred.user).catch((err) => console.warn("Verification email failed", err));
    return cred;
  })();
  try {
    return await pendingSignup;
  } finally {
    pendingSignup = null;
  }
}

export const resendVerification = () => A.sendEmailVerification(auth.currentUser);

// After the user clicks the verification link, reload their account and refresh the ID
// token so Firestore sees email_verified = true. Returns the refreshed user.
export async function refreshUser() {
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
  return auth.currentUser;
}

async function ensureProfile(user, force = false) {
  const profileRef = ref("profiles", user.uid);
  const existing = await F.getDoc(profileRef);
  if (!existing.exists() || force) {
    const displayName = (user.displayName || user.email?.split("@")[0] || "Movie fan").slice(0, 40);
    await saveProfile(user.uid, { displayName, photoURL: safePhoto(user.photoURL) });
  }
}

// Profile photos are limited to Google's image servers (see firestore.rules).
const safePhoto = (url) => (/^https:\/\/[a-z0-9-]+\.googleusercontent\.com\//.test(url || "") ? url : "");

export function saveProfile(uid, { displayName, photoURL }) {
  const name = displayName.trim().slice(0, 40);
  return F.setDoc(
    ref("profiles", uid),
    { displayName: name, nameLower: name.toLowerCase(), photoURL: safePhoto(photoURL), updatedAt: F.serverTimestamp() },
    { merge: true },
  );
}

export async function getProfile(uid) {
  const snap = await F.getDoc(ref("profiles", uid));
  return snap.exists() ? { id: snap.id, ...snap.data() } : { id: uid, displayName: "Unknown user" };
}

// ---------- Movie tracking ----------

export function watchUserMovies(uid, callback, onError) {
  return F.onSnapshot(
    col("users", uid, "movies"),
    (snap) => {
      const map = new Map();
      snap.forEach((d) => map.set(d.id, d.data()));
      callback(map);
    },
    onError,
  );
}

// One-time read of a friend's seen list (one read per film they've marked). Used only for
// friends being compared or whose profile is open; never streamed for every friend.
export async function getUserMovies(uid) {
  const snap = await F.getDocs(col("users", uid, "movies"));
  const map = new Map();
  snap.forEach((d) => map.set(d.id, d.data()));
  return map;
}

// A friend's take on a single film (one read), for the details dialog.
export async function getMovieEntry(uid, movieId) {
  const snap = await F.getDoc(ref("users", uid, "movies", movieId));
  return snap.exists() ? snap.data() : null;
}

// Saves {seen, rating, review, want}; removes the doc when nothing is left to track.
// `want` (on the want-to-see list) is only stored while true, and seeing a film clears it.
export function saveMovieEntry(uid, movieId, entry) {
  const docRef = ref("users", uid, "movies", movieId);
  const clean = {
    seen: Boolean(entry.seen),
    rating: Math.max(0, Math.min(5, Math.round(entry.rating || 0))),
    review: (entry.review || "").trim().slice(0, 500),
  };
  const want = Boolean(entry.want) && !clean.seen;
  if (!clean.seen && !clean.rating && !clean.review && !want) return F.deleteDoc(docRef);
  return F.setDoc(docRef, { ...clean, ...(want ? { want: true } : {}), updatedAt: F.serverTimestamp() });
}

// Writes many entries at once (Letterboxd import), in batches under Firestore's 500 limit.
// changes: [{ id, entry: { seen, rating, review } }]
export async function saveMovieEntries(uid, changes) {
  for (let i = 0; i < changes.length; i += 400) {
    const batch = F.writeBatch(db);
    for (const { id, entry } of changes.slice(i, i + 400)) {
      batch.set(ref("users", uid, "movies", id), {
        seen: Boolean(entry.seen),
        rating: Math.max(0, Math.min(5, Math.round(entry.rating || 0))),
        review: (entry.review || "").trim().slice(0, 500),
        updatedAt: F.serverTimestamp(),
      });
    }
    await batch.commit();
  }
}

// ---------- Settings (private to the user) ----------

export async function getSettings(uid) {
  const snap = await F.getDoc(ref("users", uid, "settings", "prefs"));
  return snap.exists() ? snap.data() : null;
}

export function saveSettings(uid, { filters, layout }) {
  return F.setDoc(ref("users", uid, "settings", "prefs"), { filters, layout, updatedAt: F.serverTimestamp() });
}

// ---------- Friends ----------

export const normalizeEmail = (email) => (email || "").trim().toLowerCase();

// Sends a request to an email address without checking whether anyone uses it, so the
// app never reveals which emails have accounts. Only that email's owner can see it.
export function sendFriendRequest(user, toEmail) {
  const to = normalizeEmail(toEmail);
  return F.setDoc(ref("friendRequests", `${user.uid}_${to}`), {
    from: user.uid,
    fromEmail: normalizeEmail(user.email),
    toEmail: to,
    createdAt: F.serverTimestamp(),
  });
}

// Requests I've sent (from my uid) or received (to my verified email).
export const watchOutgoingRequests = (uid, callback) =>
  F.onSnapshot(F.query(col("friendRequests"), F.where("from", "==", uid)), (snap) => callback(snapList(snap)));
export const watchIncomingRequests = (email, callback, onError) =>
  F.onSnapshot(
    F.query(col("friendRequests"), F.where("toEmail", "==", normalizeEmail(email))),
    (snap) => callback(snapList(snap)),
    onError,
  );

// Accepting creates the friendship on both sides and removes the request in one batch.
export function acceptFriendRequest(request, myUid) {
  const batch = F.writeBatch(db);
  const since = F.serverTimestamp();
  batch.set(ref("users", myUid, "friends", request.from), { since });
  batch.set(ref("users", request.from, "friends", myUid), { since });
  batch.delete(ref("friendRequests", request.id));
  return batch.commit();
}

export const deleteFriendRequest = (requestId) => F.deleteDoc(ref("friendRequests", requestId));

export function removeFriend(myUid, theirUid) {
  const batch = F.writeBatch(db);
  batch.delete(ref("users", myUid, "friends", theirUid));
  batch.delete(ref("users", theirUid, "friends", myUid));
  return batch.commit();
}

// Only reports friendships the server has confirmed, so reading a new friend's
// movies isn't attempted (and denied) before the friendship is committed.
export function watchFriends(uid, callback) {
  return F.onSnapshot(col("users", uid, "friends"), { includeMetadataChanges: true }, (snap) =>
    callback(snap.docs.filter((d) => !d.metadata.hasPendingWrites).map((d) => d.id)),
  );
}

// ---------- Watch party pools ----------

// An unguessable invite code (128 bits, URL-safe), so the link itself is the invitation.
function inviteCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const poolData = (snap) => {
  if (!snap.exists()) return null;
  const d = snap.data();
  return { id: snap.id, ...d, locksAt: d.locksAt?.toDate?.() || null };
};

// Creates a pool with its invite link, and makes the creator its first member.
export async function createPool(user, displayName, { name, edition, points, mode, locksAt, friendsOnly = false, past = false, showWinners = false }) {
  const poolRef = F.doc(col("pools"));
  const invite = inviteCode();
  const batch = F.writeBatch(db);
  batch.set(poolRef, {
    owner: user.uid,
    name,
    edition,
    points,
    mode,
    locksAt: F.Timestamp.fromDate(locksAt),
    closed: {},
    invite,
    friendsOnly,
    ...(past ? { past, showWinners } : {}),
    createdAt: F.serverTimestamp(),
  });
  batch.set(ref("poolInvites", invite), { pool: poolRef.id, name, ownerName: displayName, edition, friendsOnly, ...(past ? { past } : {}) });
  batch.set(ref("pools", poolRef.id, "members", user.uid), { displayName, code: invite, picked: 0, joinedAt: F.serverTimestamp() });
  batch.set(ref("users", user.uid, "pools", poolRef.id), { name, edition, ...(past ? { past } : {}), joinedAt: F.serverTimestamp() });
  await batch.commit();
  return poolRef.id;
}

export async function getInvite(code) {
  const snap = await F.getDoc(ref("poolInvites", code));
  return snap.exists() ? { code, ...snap.data() } : null;
}

export async function joinPool(user, displayName, invite) {
  const batch = F.writeBatch(db);
  batch.set(ref("pools", invite.pool, "members", user.uid), { displayName, code: invite.code, picked: 0, joinedAt: F.serverTimestamp() });
  batch.set(ref("users", user.uid, "pools", invite.pool), {
    name: invite.name,
    edition: invite.edition,
    ...(invite.past ? { past: true } : {}),
    joinedAt: F.serverTimestamp(),
  });
  await batch.commit();
}

// The pools a user is in (one read each).
export async function getMyPools(uid) {
  return snapList(await F.getDocs(col("users", uid, "pools")));
}

export const forgetPool = (uid, poolId) => F.deleteDoc(ref("users", uid, "pools", poolId));
export const renamePoolLink = (uid, poolId, name) => F.updateDoc(ref("users", uid, "pools", poolId), { name });

// Everything a member can see: the pool, its members, their own picks, and everyone's picks
// once the show has started. Reads: 1 + members + (1 or members).
export async function getPool(poolId, uid) {
  const pool = poolData(await F.getDoc(ref("pools", poolId)));
  if (!pool) return null;
  const members = snapList(await F.getDocs(col("pools", poolId, "members")));
  const votes = new Map();
  if (pool.locksAt && Date.now() >= pool.locksAt.getTime()) {
    try {
      snapList(await F.getDocs(col("pools", poolId, "votes"))).forEach((v) => votes.set(v.id, v.picks || {}));
    } catch (err) {
      // The device clock can run a little ahead of the server's; fall back to our own picks.
      if (err.code !== "permission-denied") throw err;
    }
  }
  if (!votes.has(uid)) {
    const mine = await F.getDoc(ref("pools", poolId, "votes", uid));
    if (mine.exists()) votes.set(uid, mine.data().picks || {});
  }
  return { pool, members, votes };
}

// Saves all of a member's picks, and how many they've made (shown to others before the reveal).
export function savePicks(poolId, uid, picks) {
  const batch = F.writeBatch(db);
  batch.set(ref("pools", poolId, "votes", uid), { picks, updatedAt: F.serverTimestamp() });
  batch.update(ref("pools", poolId, "members", uid), { picked: Object.keys(picks).length });
  return batch.commit();
}

// Marks categories whose winners are in as closed, so no more picks can change there.
export function closeCategories(poolId, cats) {
  const pairs = cats.flatMap((c) => [new F.FieldPath("closed", c), true]);
  return F.updateDoc(ref("pools", poolId), ...pairs);
}

// locksAt: a Date, or "now" (the server's time) to reveal a past pool's results.
export function updatePool(poolId, { name, points, mode, locksAt, friendsOnly, showWinners }) {
  const changes = {};
  if (friendsOnly !== undefined) changes.friendsOnly = friendsOnly;
  if (showWinners !== undefined) changes.showWinners = showWinners;
  if (name !== undefined) changes.name = name;
  if (points !== undefined) changes.points = points;
  if (mode !== undefined) changes.mode = mode;
  if (locksAt !== undefined) changes.locksAt = locksAt === "now" ? F.serverTimestamp() : F.Timestamp.fromDate(locksAt);
  return F.updateDoc(ref("pools", poolId), changes);
}

export const updateInvite = (code, { name, ownerName, friendsOnly }) =>
  F.updateDoc(ref("poolInvites", code), { name, ownerName, friendsOnly: Boolean(friendsOnly) });

// A new invite link; the old one stops working.
export async function replaceInvite(pool, ownerName) {
  const invite = inviteCode();
  const batch = F.writeBatch(db);
  batch.delete(ref("poolInvites", pool.invite));
  batch.set(ref("poolInvites", invite), {
    pool: pool.id,
    name: pool.name,
    ownerName,
    edition: pool.edition,
    friendsOnly: Boolean(pool.friendsOnly),
    ...(pool.past ? { past: true } : {}),
  });
  batch.update(ref("pools", pool.id), { invite });
  await batch.commit();
  return invite;
}

export function updateMemberName(poolId, uid, displayName) {
  return F.updateDoc(ref("pools", poolId, "members", uid), { displayName });
}

// The organizer removes someone (their picks go too).
export function removeMember(poolId, uid) {
  const batch = F.writeBatch(db);
  batch.delete(ref("pools", poolId, "votes", uid));
  batch.delete(ref("pools", poolId, "members", uid));
  return batch.commit();
}

export function leavePool(poolId, uid) {
  const batch = F.writeBatch(db);
  batch.delete(ref("pools", poolId, "votes", uid));
  batch.delete(ref("pools", poolId, "members", uid));
  batch.delete(ref("users", uid, "pools", poolId));
  return batch.commit();
}

// The organizer deletes the pool, its members' picks and the invite link.
export async function deletePool(pool, uid) {
  const members = await F.getDocs(col("pools", pool.id, "members"));
  const refs = [
    ...members.docs.flatMap((d) => [ref("pools", pool.id, "votes", d.id), d.ref]),
    ref("poolInvites", pool.invite),
    ref("pools", pool.id),
    ref("users", uid, "pools", pool.id),
  ];
  // The pool itself goes last: the rules check the organizer through it.
  refs.sort((a, b) => rank(a) - rank(b));
  for (let i = 0; i < refs.length; i += 450) {
    const batch = F.writeBatch(db);
    refs.slice(i, i + 450).forEach((r) => batch.delete(r));
    await batch.commit();
  }
}
const rank = (r) => (r.path.includes("/votes/") ? 0 : r.path.includes("/members/") ? 1 : 2);

// Leaves every pool, deleting the ones this user organizes. Used when deleting an account.
async function leaveAllPools(uid) {
  // (Before the pool rules are published, this list can't be read and there's nothing to leave.)
  const links = await getMyPools(uid).catch(() => []);
  for (const link of links) {
    try {
      const pool = poolData(await F.getDoc(ref("pools", link.id)));
      if (pool?.owner === uid) await deletePool(pool, uid);
      else await leavePool(link.id, uid);
    } catch {
      await forgetPool(uid, link.id).catch(() => {});
    }
  }
}

// ---------- Account deletion ----------

// "password" or "google.com": how the signed-in user proves who they are again.
export const signInMethod = () =>
  auth.currentUser?.providerData.some((p) => p.providerId === "password") ? "password" : "google.com";

// Firebase only deletes an account after a recent sign-in, so ask for it up front.
export function reauthenticate(password) {
  const user = auth.currentUser;
  if (signInMethod() === "password") {
    return A.reauthenticateWithCredential(user, A.EmailAuthProvider.credential(user.email, password));
  }
  return A.reauthenticateWithPopup(user, new A.GoogleAuthProvider());
}

// Deletes everything the user stored, then the account itself. Call reauthenticate() first.
// friends: uids; requests: ids of friend requests they sent or received.
export async function deleteAccount(uid, { friends = [], requests = [] } = {}) {
  await leaveAllPools(uid);
  const movies = await F.getDocs(col("users", uid, "movies"));
  const refs = [
    ...movies.docs.map((d) => d.ref),
    ref("users", uid, "settings", "prefs"),
    ...friends.flatMap((f) => [ref("users", uid, "friends", f), ref("users", f, "friends", uid)]),
    ...requests.map((id) => ref("friendRequests", id)),
  ];
  for (let i = 0; i < refs.length; i += 450) {
    const batch = F.writeBatch(db);
    refs.slice(i, i + 450).forEach((r) => batch.delete(r));
    await batch.commit();
  }
  // Older rules (before profile deletes were allowed) still let the owner blank it out.
  await F.deleteDoc(ref("profiles", uid)).catch(() =>
    saveProfile(uid, { displayName: "Deleted user", photoURL: "" }),
  );
  await A.deleteUser(auth.currentUser);
}
