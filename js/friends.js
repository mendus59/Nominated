import * as fb from "./firebase.js";
import { pageSize, state } from "./state.js";
import { $, avatar, esc, friendName, hasSeen, plural, toast, view } from "./util.js";
import { baseFilters } from "./filters.js";
import { currentRoute } from "./router.js";
import { ensureFriendData, renderList } from "./browse.js";
import { signedOutPage } from "./profiles.js";
import { onUser } from "./session.js";

// ---------- Friends ----------

export function renderFriends() {
  if (!state.user) {
    view.innerHTML = signedOutPage("Friends", "Sign in to add friends, see what they've watched, and find a film to watch together.");
    return;
  }
  const verified = canUseRequests();
  view.innerHTML = `
    <div class="page-head"><div><h1>Friends</h1>
      <p class="muted">Friends can see which films you've seen, plus your ratings and reviews.</p></div></div>
    ${verified ? "" : `
    <section class="panel verify-panel">
      <h2>Verify your email</h2>
      <p>Friend requests are sent by email, so please confirm yours first. We sent a link to
        <strong>${esc(state.user.email || "your email")}</strong>.</p>
      <div class="row">
        <button class="btn primary" data-friend-action="check-verify">I've verified my email</button>
        <button class="btn" data-friend-action="resend-verify">Resend the link</button>
      </div>
    </section>`}
    <div class="grid-2">
      <section class="panel">
        <h2>Add a friend</h2>
        <p class="muted">Enter your friend's email address. If they have an account, they'll see your request.</p>
        <form class="search-row" id="friend-add" novalidate>
          <input type="email" name="email" placeholder="friend@example.com" autocomplete="off" aria-label="Friend's email" ${verified ? "" : "disabled"}>
          <button class="btn primary" ${verified ? "" : "disabled"}>Send request</button>
        </form>
        <p class="form-status" id="add-status" role="status"></p>
      </section>
      <section class="panel" id="requests"></section>
    </div>
    <section class="panel" id="friend-list"></section>`;

  $("#friend-add").onsubmit = async (e) => {
    e.preventDefault();
    const input = e.target.elements.email;
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    try {
      const message = await addFriendByEmail(input.value);
      if (message.ok) input.value = "";
      setAddStatus(message.text, message.ok);
    } catch (err) {
      console.error(err);
      setAddStatus("That didn't work. Please try again.", false);
    } finally {
      btn.disabled = false;
    }
  };
  renderFriendSections();
}

// Email/password accounts must verify their address before using friend requests.
const canUseRequests = () => Boolean(state.user?.email && state.user.emailVerified);
const EMAIL_RE = /^[^@\s/]+@[^@\s/]+\.[^@\s/]+$/;

function setAddStatus(text, ok) {
  const el = $("#add-status");
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("error", !ok);
}

// The reply never says whether the email belongs to an account.
async function addFriendByEmail(raw) {
  const email = fb.normalizeEmail(raw);
  if (!EMAIL_RE.test(email)) return { ok: false, text: "Enter a valid email address." };
  if (email === fb.normalizeEmail(state.user.email)) return { ok: false, text: "That's your own email address." };
  if (state.outgoing.some((r) => r.toEmail === email)) {
    return { ok: false, text: `You already have a pending request to ${email}.` };
  }
  // They already invited us: accept instead of sending a second request.
  const theirs = state.incoming.find((r) => r.fromEmail === email);
  if (theirs) {
    await acceptRequest(theirs);
    return { ok: true, text: `${email} had already sent you a request, so you're now friends!` };
  }
  await fb.sendFriendRequest(state.user, email);
  return { ok: true, text: `Request sent to ${email}. If they have an account, they'll see it in their friend requests.` };
}

async function acceptRequest(req) {
  if (state.friends.includes(req.from)) await fb.deleteFriendRequest(req.id);
  else await fb.acceptFriendRequest(req, state.user.uid);
}

const profileCache = new Map();
export async function profileFor(uid) {
  if (state.friendProfiles.has(uid)) return state.friendProfiles.get(uid);
  if (!profileCache.has(uid)) profileCache.set(uid, fb.getProfile(uid).catch(() => ({ id: uid, displayName: "Unknown user" })));
  return profileCache.get(uid);
}

let friendRenderId = 0;
export async function renderFriendSections() {
  if (!$("#requests")) return;

  // Snapshots for friends and requests often arrive together; drop a render that was
  // overtaken while waiting for profiles, so stale requests don't reappear.
  const renderId = ++friendRenderId;
  const incoming = await Promise.all(state.incoming.map(async (req) => ({ req, profile: await profileFor(req.from) })));
  const reqEl = $("#requests");
  if (!reqEl || renderId !== friendRenderId) return;
  const none = !incoming.length && !state.outgoing.length;
  reqEl.innerHTML = `
    <h2>Friend requests</h2>
    ${none ? `<p class="muted">No pending requests.</p>` : ""}
    ${incoming.map(({ req, profile }) => `
      <div class="person request">${avatar(profile)}
        <div class="info">
          <span class="request-tag">Pending Request</span>
          <div class="name">${esc(profile.displayName)}</div>
          <div class="muted">${esc(req.fromEmail || "")} wants to be friends</div>
        </div>
        <div class="actions">
          <button class="btn small primary" data-friend-action="accept" data-id="${esc(req.id)}">Accept</button>
          <button class="btn small" data-friend-action="decline" data-id="${esc(req.id)}">Cancel</button>
        </div>
      </div>`).join("")}
    ${state.outgoing.map((req) => `
      <div class="person request">
        <span class="avatar" aria-hidden="true">✉</span>
        <div class="info">
          <span class="request-tag">Pending Request</span>
          <div class="name">${esc(req.toEmail || "Unknown email")}</div>
          <div class="muted">Sent by you</div>
        </div>
        <div class="actions"><button class="btn small" data-friend-action="cancel" data-id="${esc(req.id)}">Cancel</button></div>
      </div>`).join("")}`;

  const listEl = $("#friend-list");
  listEl.innerHTML = `
    <h2>Your friends (${state.friends.length})</h2>
    ${state.friends.length ? "" : `<p class="muted">No friends yet. Add someone by email above.</p>`}
    ${state.friends.map((uid) => {
      const theirs = state.friendMovies.get(uid); // only loaded once compared or viewed
      const seenCount = theirs ? [...theirs.values()].filter((e) => e.seen).length : 0;
      const both = theirs ? [...theirs].filter(([id, e]) => e.seen && hasSeen(state.mine, id)).length : 0;
      const stats = theirs ? `${plural(seenCount, "film")} seen · ${both.toLocaleString()} in common with you` : "View or compare to see their films";
      return `
      <div class="person">${avatar(state.friendProfiles.get(uid))}
        <div class="info">
          <div class="name">${esc(friendName(uid))}</div>
          <div class="muted">${stats}</div>
        </div>
        <div class="actions">
          <a class="btn small" href="#/user/${esc(uid)}">View</a>
          <button class="btn small primary" data-friend-action="pick" data-uid="${esc(uid)}">Pick a film together</button>
          <button class="btn small danger" data-friend-action="remove" data-uid="${esc(uid)}">Remove</button>
        </div>
      </div>`;
    }).join("")}`;
}

view.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-friend-action]");
  if (!btn || !state.user) return;
  const { uid, id } = btn.dataset;
  btn.disabled = true;
  try {
    switch (btn.dataset.friendAction) {
      case "accept": {
        const req = state.incoming.find((r) => r.id === id);
        if (req) {
          await acceptRequest(req);
          toast("You're now friends!");
        }
        break;
      }
      case "decline":
        await fb.deleteFriendRequest(id);
        toast("Request removed");
        break;
      case "cancel":
        await fb.deleteFriendRequest(id);
        toast("Request cancelled");
        break;
      case "remove":
        if (!confirm(`Remove ${friendName(uid)} from your friends?`)) break;
        await fb.removeFriend(state.user.uid, uid);
        toast("Friend removed");
        break;
      case "pick":
        pickTogether(uid);
        return;
      case "resend-verify":
        await fb.resendVerification();
        toast(`Verification link sent to ${state.user.email}`);
        break;
      case "check-verify": {
        const user = await fb.refreshUser();
        if (user.emailVerified) {
          toast("Email verified. You can now send and receive friend requests.");
          onUser(user); // resubscribe with the verified account
        } else {
          toast("Not verified yet. Click the link in the email, then try again.");
        }
        break;
      }
    }
  } catch (err) {
    console.error(err);
    toast(err.code === "auth/too-many-requests" ? "Please wait a minute before trying again" : "That didn't work. Please try again");
  } finally {
    btn.disabled = false;
  }
});

function pickTogether(uid) {
  // Start from the user's defaults (e.g. Best Picture only), minus a seen/unseen filter.
  state.filters = { ...baseFilters(), status: "all", friends: [uid], overlap: "neither" };
  ensureFriendData([uid]).then(() => currentRoute().name === "browse" && renderList());
  state.shown = pageSize();
  location.hash = "#/browse";
}

