import * as fb from "./firebase.js";
import { state } from "./state.js";
import { $, avatar, esc, plural, toast } from "./util.js";
import { openAuth } from "./auth-modal.js";

// ---------- Header / account ----------

export function renderAccount() {
  const el = $("#account");
  const badge = $("#request-badge");
  badge.hidden = !state.incoming.length;
  badge.textContent = state.incoming.length;

  if (!fb.isConfigured) {
    el.innerHTML = "";
    return;
  }
  if (!state.user) {
    el.innerHTML = `<button class="btn primary" data-action="sign-in">Sign in</button>`;
    return;
  }
  const name = state.profile?.displayName || state.user.displayName || "Me";
  const count = state.incoming.length;
  const bell = count
    ? `<a href="#/friends" class="bell" title="${plural(count, "friend request")}" aria-label="${plural(count, "pending friend request")}">
        <span aria-hidden="true">🔔</span><span class="badge">${count}</span></a>`
    : "";
  el.innerHTML = `
    ${bell}
    <a href="#/me" title="${esc(name)}">${avatar({ displayName: name, photoURL: state.profile?.photoURL })}</a>    <button class="btn small" data-action="sign-out">Sign out</button>`;
}

document.addEventListener("click", (e) => {
  const action = e.target.closest("[data-action]")?.dataset.action;
  if (action === "sign-in") openAuth();
  if (action === "sign-out") fb.signOut().then(() => toast("Signed out"));
});

