import * as fb from "./firebase.js";
import { state, subs } from "./state.js";
import { applyDefaults, sanitizeFilters } from "./filters.js";
import { currentRoute, refresh, route } from "./router.js";
import { renderAccount } from "./header.js";
import { renderBrowse } from "./browse.js";
import { modal } from "./details.js";
import { profileFor } from "./friends.js";
import { renderSettings } from "./settings.js";

// ---------- Auth state & live data ----------

export function stopUserSubs() {
  subs.user.forEach((unsub) => unsub());
  subs.user = [];
}

// Friends' profiles (names, photos) load right away; their film lists only when needed.
function syncFriends(uids) {
  for (const uid of [...state.friendProfiles.keys(), ...state.friendMovies.keys()]) {
    if (!uids.includes(uid)) {
      state.friendProfiles.delete(uid);
      state.friendMovies.delete(uid);
      state.friendLoadedAt.delete(uid);
    }
  }
  for (const uid of uids) {
    if (state.friendProfiles.has(uid)) continue;
    profileFor(uid).then((p) => {
      if (!state.friends.includes(uid)) return;
      state.friendProfiles.set(uid, p);
      refresh();
    });
  }
}

export function onUser(user) {
  stopUserSubs();
  state.user = user;
  state.mine = new Map();
  state.friends = [];
  state.friendMovies.clear();
  state.friendLoadedAt.clear();
  state.friendEntries.clear();
  state.friendProfiles.clear();
  state.incoming = [];
  state.outgoing = [];
  state.profile = null;
  state.settings = null;
  applyDefaults();

  if (user) {
    fb.getSettings(user.uid)
      .then((saved) => {
        if (!saved || state.user?.uid !== user.uid) return;
        state.settings = {
          filters: sanitizeFilters(saved.filters),
          layout: saved.layout === "compact" ? "compact" : "cards",
        };
        applyDefaults();
        if (currentRoute().name === "browse") renderBrowse();
        else if (currentRoute().name === "settings") renderSettings();
      })
      .catch((err) => console.error("Couldn't load settings", err));
    fb.getProfile(user.uid).then((p) => {
      state.profile = p;
      refresh();
    });
    subs.user.push(
      fb.watchUserMovies(user.uid, (map) => {
        state.mine = map;
        refresh();
      }, (err) => console.error(err)),
      fb.watchFriends(user.uid, (uids) => {
        state.friends = uids;
        syncFriends(uids);
        refresh();
      }),
      fb.watchOutgoingRequests(user.uid, (list) => {
        state.outgoing = list;
        refresh();
      }),
    );
    // Requests addressed to my email; only visible once the email is verified.
    if (user.email && user.emailVerified) {
      subs.user.push(
        fb.watchIncomingRequests(user.email, (list) => {
          state.incoming = list;
          refresh();
        }, (err) => console.warn("Friend requests unavailable", err.code)),
      );
    }
  }
  if (modal.open) modal.close();
  route();
  renderAccount();
}

