import * as fb from "./firebase.js";
import { state } from "./state.js";
import { $, avatar, esc, friendName, plural, stars, toast, view } from "./util.js";
import { currentRoute, refresh } from "./router.js";
import { ensureFriendData } from "./browse.js";

// ---------- My movies & friend profiles ----------

// Why account features are off: Firebase not configured, or its SDK was blocked from loading.
export function accountsOffMessage() {
  return fb.unavailable
    ? "Accounts couldn't load. A browser extension or network filter may be blocking Firebase. You can still browse every film."
    : "Accounts aren't enabled yet. Connect Firebase (see README) to use this page.";
}

export function signedOutPage(title, message) {
  if (!fb.isConfigured) {
    return `<div class="page-head"><h1>${esc(title)}</h1></div>
      <p class="empty">${esc(accountsOffMessage())}</p>`;
  }
  return `<div class="page-head"><h1>${esc(title)}</h1></div>
    <div class="empty"><p>${esc(message)}</p><button class="btn primary" data-action="sign-in">Sign in</button></div>`;
}

function statsHtml(map) {
  const seen = [...map].filter(([, e]) => e.seen).map(([id]) => state.byId.get(id)).filter(Boolean);
  const isBP = (n) => n.c === "BEST PICTURE";
  const bpWinners = state.movies.filter((m) => m.n.some((n) => isBP(n) && n.w));
  const bpSeen = seen.filter((m) => m.n.some((n) => isBP(n) && n.w)).length;
  const winners = state.movies.filter((m) => m.wins).length;
  const winnersSeen = seen.filter((m) => m.wins).length;
  const ratings = [...map.values()].filter((e) => e.seen && e.rating).map((e) => e.rating);
  const avg = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : "–";
  const pct = (a, b) => `${Math.round((a / b) * 100)}%`;
  const stat = (value, label, a, b) => `
    <div class="stat"><div class="value">${value}</div><div class="label">${label}</div>
      ${b ? `<div class="progress"><span style="width:${pct(a, b)}"></span></div>` : ""}</div>`;
  return `<div class="stat-grid">
    ${stat(seen.length.toLocaleString(), `of ${state.movies.length.toLocaleString()} nominated films seen`, seen.length, state.movies.length)}
    ${stat(winnersSeen.toLocaleString(), `of ${winners.toLocaleString()} award-winning films`, winnersSeen, winners)}
    ${stat(bpSeen, `of ${bpWinners.length} Best Picture winners`, bpSeen, bpWinners.length)}
    ${stat(avg, `average rating (${plural(ratings.length, "rating")})`)}
  </div>`;
}

function reviewListHtml(map, emptyText) {
  const items = [...map]
    .filter(([id, e]) => e.seen && state.byId.has(id))
    .sort((a, b) => (b[1].updatedAt?.toMillis?.() || 0) - (a[1].updatedAt?.toMillis?.() || 0));
  if (!items.length) return `<p class="muted">${emptyText}</p>`;
  return items
    .map(([id, e]) => {
      const m = state.byId.get(id);
      return `<div class="review-item" data-movie="${esc(id)}">
        <div><strong>${esc(m.t)}</strong> <span class="muted">(${m.y})</span>
          ${m.wins ? `<span class="win-badge">🏆 ${m.wins === 1 ? "Winner" : `${m.wins} wins`}</span>` : ""} ${stars(e.rating)}</div>
        ${e.review ? `<p>${esc(e.review)}</p>` : ""}
      </div>`;
    })
    .join("");
}

export function renderMe() {
  if (!state.user) {
    view.innerHTML = signedOutPage("My Movies", "Sign in to see your stats, ratings and reviews.");
    return;
  }
  const name = state.profile?.displayName || state.user.displayName || "Me";
  view.innerHTML = `
    <div class="profile-head">
      ${avatar({ displayName: name, photoURL: state.profile?.photoURL }, "lg")}
      <div class="grow"><h1 style="margin:0">${esc(name)}</h1><div class="muted">${esc(state.user.email || "")}</div></div>
      <button class="btn" id="edit-name">Change display name</button>
    </div>
    ${statsHtml(state.mine)}
    <section class="panel">
      <h2>Films I've seen</h2>
      ${reviewListHtml(state.mine, `You haven't marked any films yet. <a href="#/browse">Start browsing</a> and tap 👁 on films you've seen.`)}
    </section>`;

  $("#edit-name").onclick = async () => {
    const next = prompt("Display name (friends will see this):", name)?.trim();
    if (!next || next === name) return;
    try {
      await fb.saveProfile(state.user.uid, { displayName: next, photoURL: state.profile?.photoURL });
      state.profile = { ...state.profile, displayName: next.slice(0, 40) };
      toast("Display name updated");
      refresh();
    } catch (err) {
      console.error(err);
      toast("Couldn't update your name");
    }
  };
}

export function renderUser(uid) {
  if (!state.user) {
    view.innerHTML = signedOutPage("Friend", "Sign in to see your friends' films.");
    return;
  }
  if (uid === state.user.uid) {
    location.hash = "#/me";
    return;
  }
  if (!state.friends.includes(uid)) {
    view.innerHTML = `<div class="page-head"><h1>Not friends yet</h1></div>
      <p class="empty">You can only see a person's films once you're friends. <a href="#/friends">Go to Friends</a></p>`;
    return;
  }
  const profile = state.friendProfiles.get(uid);
  const theirs = state.friendMovies.get(uid);
  if (!theirs) {
    view.innerHTML = `<p class="loading">Loading ${esc(friendName(uid))}'s films…</p>`;
    ensureFriendData([uid]).then(() => {
      const r = currentRoute();
      if (r.name === "user" && r.arg === uid) renderUser(uid);
    });
    return;
  }
  view.innerHTML = `
    <div class="profile-head">
      ${avatar(profile, "lg")}
      <div class="grow"><h1 style="margin:0">${esc(friendName(uid))}</h1><div class="muted">Your friend</div></div>
      <button class="btn primary" data-friend-action="pick" data-uid="${esc(uid)}">🍿 Pick a film to watch together</button>
    </div>
    ${statsHtml(theirs)}
    <section class="panel">
      <h2>Films ${esc(friendName(uid))} has seen</h2>
      ${reviewListHtml(theirs, "They haven't marked any films yet.")}
    </section>`;
}

