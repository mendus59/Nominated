import * as fb from "./firebase.js";
import { state } from "./state.js";
import { $, catLabel, esc, ordinal, plural, toast, view } from "./util.js";
import { signedOutPage } from "./profiles.js";
import { currentRoute } from "./router.js";
import {
  MAX_POINTS,
  NOT_REVEALED,
  ballotFor,
  categoryClosed,
  ceremonyTime,
  filmYear,
  defaultPoints,
  isPast,
  pastEditions,
  pointsFor,
  revealed,
  score,
  scheduleFor,
  templateCategories,
  upcomingEdition,
  visibleBallot,
  votingState,
} from "./ballot.js";
import { printBallot } from "./print-ballot.js";

// ---------- Oscar watch party pools ----------
//
// Routes: #/pools (my pools + create), #/pool/{id}, #/join/{inviteCode}.
// Reads are kept low for the 50k/day free tier: a pool loads once (1 + 2 × members reads) and is
// reused for a minute; nominees, winners and scores come from movies.json, not Firestore.

const POOL_TTL = 60_000;
const cache = new Map(); // poolId -> { data: { pool, members, votes }, at }
let myPools = null; // [{ id, name, edition }] for the signed-in user
let myPoolsUid = null;

const myName = () => (state.profile?.displayName || state.user?.displayName || "Movie fan").slice(0, 40);
const editionName = (edition) => `${ordinal(edition)} Academy Awards`;
const fmtWhen = (date) =>
  date.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
const fmtDay = (date) => date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

async function loadMyPools(force = false) {
  if (!force && myPools && myPoolsUid === state.user.uid) return myPools;
  myPoolsUid = state.user.uid;
  myPools = await fb.getMyPools(state.user.uid);
  return myPools;
}

function forgetCachedPool(id) {
  cache.delete(id);
  myPools = null;
}

// ---------- #/pools ----------

export async function renderPools() {
  if (!state.user) {
    view.innerHTML = signedOutPage("Watch party pools", "Sign in to start an Oscar pool with friends, or to join one from an invite link.");
    return;
  }
  const next = upcomingEdition();
  const past = pastEditions();
  const yearOf = new Map(past.map((p) => [p.edition, p.year]));
  view.innerHTML = `
    <div class="page-head"><div><h1>Watch party pools</h1>
      <p class="muted">Everyone picks who they think will win each category, then scores update live on Oscar night.
        Or replay an earlier year: pick who you think should have won, or guess the winners.</p></div></div>
    <div class="grid-2">
      <section class="panel" id="my-pools"><h2>Your pools</h2><p class="muted">Loading…</p></section>
      <section class="panel">
        <h2>Start a pool</h2>
        <form id="pool-create" class="pool-form">
          <label class="field">Ceremony
            <select name="edition">
              ${next ? `<option value="${next.edition}">${editionName(next.edition)} · ${fmtDay(ceremonyTime(next))} (upcoming)</option>` : ""}
              <optgroup label="Earlier years">
                ${past.map((p) => `<option value="${p.edition}">${editionName(p.edition)} · ${p.year} films</option>`).join("")}
              </optgroup>
            </select>
          </label>
          <p class="muted small" id="create-note"></p>
          <label class="field">Pool name<input name="name" maxlength="60" required value="${esc(`${myName()}'s Oscar party`)}"></label>
          <div id="create-upcoming">${modeChoices("live")}</div>
          <div id="create-past" hidden>${showWinnersChoice(true)}</div>
          ${friendsOnlyChoice(false)}
          <p class="muted small">Points per category start at sensible defaults (Best Picture is worth the most); you can change them after creating the pool.</p>
          <button class="btn primary">Create pool</button>
          <p class="form-status" id="create-status" role="status"></p>
        </form>
      </section>
    </div>`;

  const form = $("#pool-create");
  const chosen = () => Number(form.elements.edition.value);
  const isUpcoming = () => Boolean(next) && chosen() === next.edition;
  const updateForm = () => {
    const upcoming = isUpcoming();
    $("#create-upcoming").hidden = !upcoming;
    $("#create-past").hidden = upcoming;
    $("#create-note").textContent = upcoming
      ? next.nominationsAt && new Date(next.nominationsAt) > new Date()
        ? `Voting opens when nominations are announced on ${fmtDay(new Date(next.nominationsAt))}; you can invite people now.`
        : "Picks lock as the winners are announced on the night."
      : `Replay the ${editionName(chosen())} (${yearOf.get(chosen())} films). Picks stay hidden until you reveal the results.`;
    const nameInput = form.elements.name;
    if (!nameInput.dataset.edited) nameInput.value = upcoming ? `${myName()}'s Oscar party` : `${myName()}'s ${yearOf.get(chosen())} Oscars replay`.slice(0, 60);
  };
  form.elements.name.addEventListener("input", (e) => (e.target.dataset.edited = "1"));
  form.elements.edition.onchange = updateForm;
  updateForm();

  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button");
    const name = form.elements.name.value.trim();
    if (!name) return;
    const edition = chosen();
    const upcoming = isUpcoming();
    btn.disabled = true;
    try {
      const cats = ballotFor(edition).map((c) => c.name);
      const points = Object.fromEntries((cats.length ? cats : templateCategories(edition)).map((c) => [c, defaultPoints(c)]));
      const id = await fb.createPool(state.user, myName(), {
        name: name.slice(0, 60),
        edition,
        points,
        mode: upcoming ? form.elements.mode.value : "start",
        locksAt: upcoming ? ceremonyTime(next) : NOT_REVEALED,
        friendsOnly: form.elements.friendsOnly.checked,
        ...(upcoming ? {} : { past: true, showWinners: form.elements.showWinners.checked }),
      });
      myPools = null;
      toast("Pool created. Share the invite link!");
      location.hash = `#/pool/${id}`;
    } catch (err) {
      console.error(err);
      $("#create-status").textContent = "Couldn't create the pool. Please try again.";
      $("#create-status").classList.add("error");
      btn.disabled = false;
    }
  };

  try {
    const pools = await loadMyPools(true);
    const el = $("#my-pools");
    if (!el) return;
    el.innerHTML = `<h2>Your pools</h2>
      ${pools.length ? "" : `<p class="muted">You're not in any pools yet. Start one, or open an invite link a friend sent you.</p>`}
      ${pools.sort((a, b) => b.edition - a.edition || a.name.localeCompare(b.name)).map((p) => `
        <div class="person">
          <span class="avatar" aria-hidden="true">🏆</span>
          <div class="info"><div class="name">${esc(p.name)}</div><div class="muted">${editionName(p.edition)}${p.past ? " · replay" : ""}</div></div>
          <div class="actions"><a class="btn small primary" href="#/pool/${esc(p.id)}">Open</a></div>
        </div>`).join("")}`;
  } catch (err) {
    console.error(err);
    const el = $("#my-pools");
    if (el) el.innerHTML = `<h2>Your pools</h2><p class="muted">Couldn't load your pools. Please try again.</p>`;
  }
}

function modeChoices(mode, disabled = false) {
  const dis = disabled ? "disabled" : "";
  return `<fieldset class="choice-row" ${dis}>
    <legend class="field">When picks lock</legend>
    <label class="choice"><input type="radio" name="mode" value="live" ${mode === "live" ? "checked" : ""}>
      Each category as its winner is announced <span class="muted">— change picks during the show</span></label>
    <label class="choice"><input type="radio" name="mode" value="start" ${mode === "start" ? "checked" : ""}>
      All categories when the show starts <span class="muted">— classic pool rules</span></label>
  </fieldset>`;
}

function showWinnersChoice(on, disabled = false) {
  return `<label class="choice"><input type="checkbox" name="showWinners" ${on ? "checked" : ""} ${disabled ? "disabled" : ""}>
    Show the actual winners <span class="muted">— vote for who should have won. Untick to guess the winners instead.</span></label>`;
}

function friendsOnlyChoice(on) {
  return `<label class="choice"><input type="checkbox" name="friendsOnly" ${on ? "checked" : ""}>
    Friends only <span class="muted">— only your friends on Nominated can join with the link</span></label>`;
}

// ---------- #/join/{code} ----------

export async function renderJoin(code) {
  if (!state.user) {
    view.innerHTML = signedOutPage("Join a watch party pool", "You've been invited to an Oscar pool. Sign in or create a free account to join and make your picks.");
    return;
  }
  view.innerHTML = `<p class="loading">Opening invite…</p>`;
  let invite = null;
  try {
    invite = code && (await fb.getInvite(code));
  } catch (err) {
    console.error(err);
  }
  if (currentRoute().name !== "join") return;
  if (!invite) {
    view.innerHTML = `<div class="page-head"><h1>Invite not found</h1></div>
      <p class="empty">This invite link isn't valid any more. Ask the organizer for a new one.</p>`;
    return;
  }
  const pools = await loadMyPools().catch(() => []);
  if (pools.some((p) => p.id === invite.pool)) {
    location.replace(`#/pool/${invite.pool}`);
    return;
  }
  view.innerHTML = `
    <div class="page-head"><div><h1>Join “${esc(invite.name)}”</h1>
      <p class="muted">${esc(invite.ownerName)} invited you to their pool for the ${editionName(invite.edition)}.</p></div></div>
    <section class="panel join-panel">
      ${invite.friendsOnly ? `<p><strong>This pool is friends only.</strong> You can join if you and ${esc(invite.ownerName)} are friends on Nominated.</p>` : ""}
      <p>You'll pick who you think will win each category. Others in the pool see your name and,
        once the show starts, your picks. They don't see your email or your film lists.</p>
      <button class="btn primary" id="join-btn">Join as ${esc(myName())}</button>
      <p class="form-status" id="join-status" role="status"></p>
    </section>`;
  $("#join-btn").onclick = async (e) => {
    e.target.disabled = true;
    try {
      await fb.joinPool(state.user, myName(), invite);
      myPools = null;
      toast(`You joined ${invite.name}`);
      location.hash = `#/pool/${invite.pool}`;
    } catch (err) {
      console.error(err);
      $("#join-status").textContent = invite.friendsOnly
        ? `Couldn't join. This pool is friends only: ask ${invite.ownerName} to add you as a friend first (Friends page), then try again.`
        : "Couldn't join. The link may have been replaced; ask the organizer for a new one.";
      $("#join-status").classList.add("error");
      e.target.disabled = false;
    }
  };
}

// ---------- #/pool/{id} ----------

let draft = null; // { poolId, picks } — my picks, including unsaved changes
let saveTimer = null;
const closing = new Set(); // "poolId/category" already sent

async function loadPool(id, force) {
  const hit = cache.get(id);
  if (!force && hit && Date.now() - hit.at < POOL_TTL && !missedReveal(hit)) return hit.data;
  const data = await fb.getPool(id, state.user.uid);
  if (data) cache.set(id, { data, at: Date.now() });
  return data;
}

// Loaded before the show started, so everyone else's picks (visible now) are missing.
// (The schedule counts too: the organizer's app may have moved the start time since.)
function missedReveal(hit) {
  const { pool } = hit.data;
  const times = [pool.locksAt, ceremonyTime(scheduleFor(pool.edition))].filter(Boolean).map((d) => d.getTime());
  return times.some((t) => hit.at < t && Date.now() >= t);
}

export async function renderPool(id, { force = false } = {}) {
  if (!state.user) {
    view.innerHTML = signedOutPage("Watch party pool", "Sign in to see this pool and make your picks.");
    return;
  }
  if (!cache.has(id)) view.innerHTML = `<p class="loading">Loading pool…</p>`;
  let data;
  try {
    data = await loadPool(id, force);
  } catch (err) {
    if (err.code !== "permission-denied") {
      console.error(err);
      view.innerHTML = `<p class="empty">Couldn't load this pool. Please try again.</p>`;
      return;
    }
  }
  if (currentRoute().name !== "pool" || currentRoute().arg !== id) return;
  if (!data || !data.members.some((m) => m.id === state.user.uid)) {
    // Removed, or the pool was deleted: tidy up the link in "Your pools".
    fb.forgetPool(state.user.uid, id).catch(() => {});
    forgetCachedPool(id);
    view.innerHTML = `<div class="page-head"><h1>Pool unavailable</h1></div>
      <p class="empty">This pool was deleted, or you're no longer a member. <a href="#/pools">Back to your pools</a></p>`;
    return;
  }
  if (draft?.poolId !== id) draft = { poolId: id, picks: { ...(data.votes.get(state.user.uid) || {}) } };
  syncPool(data);
  drawPool(data);
}

// Keeps the pool in step with the schedule and the announced winners.
function syncPool({ pool }) {
  const now = new Date();
  const ballot = ballotFor(pool.edition);
  // Show time moved (the yearly automation updates the schedule): the organizer's app follows it.
  const at = ceremonyTime(scheduleFor(pool.edition));
  if (!isPast(pool) && pool.owner === state.user.uid && at && pool.locksAt && at.getTime() !== pool.locksAt.getTime() && now < pool.locksAt && now < at) {
    pool.locksAt = at;
    fb.updatePool(pool.id, { locksAt: at }).catch((err) => console.warn("Couldn't update the show time", err));
  }
  // Lock categories whose winners are in, so nobody can change those picks afterwards.
  if (pool.mode === "live" && pool.locksAt && now >= pool.locksAt) {
    const newly = ballot.filter((c) => c.winners.size && !pool.closed?.[c.name] && !closing.has(`${pool.id}/${c.name}`)).map((c) => c.name);
    if (newly.length) {
      newly.forEach((c) => closing.add(`${pool.id}/${c}`));
      fb.closeCategories(pool.id, newly)
        .then(() => newly.forEach((c) => (pool.closed = { ...pool.closed, [c]: true })))
        .catch((err) => console.warn("Couldn't close categories", err));
    }
  }
}

// Re-draws the standings and ballot after live data changes, keeping the settings form as is.
export function refreshPool() {
  const { arg } = currentRoute();
  const hit = cache.get(arg);
  if (!hit || !$("#pool-ballot")) return;
  if (missedReveal(hit)) {
    renderPool(arg);
    return;
  }
  syncPool(hit.data);
  drawStandings(hit.data);
  drawBallot(hit.data);
}

function drawPool(data) {
  const { pool, members } = data;
  const owner = members.find((m) => m.id === pool.owner);
  const isOwner = pool.owner === state.user.uid;
  const edition = scheduleFor(pool.edition);
  view.innerHTML = `
    <div class="page-head"><div>
      <a href="#/pools" class="more-link back-link">All pools</a>
      <h1>${esc(pool.name)}</h1>
      <p class="muted">${editionName(pool.edition)}${isPast(pool) ? ` · ${filmYear(pool.edition)} films · replay` : edition?.ceremony ? ` · ${fmtDay(ceremonyTime(edition))}` : ""}
        · Organized by ${esc(owner?.displayName || "someone who left")} · ${plural(members.length, "member")}</p>
    </div>
    <button class="btn small" id="pool-refresh">↻ Refresh</button></div>
    <p class="pool-status" id="pool-status"></p>
    <div class="pool-layout">
      <div class="pool-main">
        <section class="panel" id="pool-ballot"></section>
      </div>
      <aside class="pool-side">
        <section class="panel" id="pool-standings"></section>
        <section class="panel" id="pool-invite"></section>
        <section class="panel" id="pool-manage"></section>
      </aside>
    </div>`;
  $("#pool-refresh").onclick = () => renderPool(pool.id, { force: true });
  drawStandings(data);
  drawBallot(data);
  drawInvite(data);
  if (isOwner) drawSettings(data);
  else drawLeave(data);
}

function statusText(pool, ballot) {
  const now = new Date();
  const ed = scheduleFor(pool.edition);
  const vs = votingState(pool, ballot, now);
  if (isPast(pool)) {
    if (!vs.open) return "Results are in and picks are locked. See how everyone did, and the pool's favorite in each category.";
    const who = pool.owner === state.user.uid ? "reveal the results in Organizer settings" : "the organizer reveals the results";
    return pool.showWinners
      ? `The real winners are marked: pick who you think should have won. Picks stay hidden until ${who}.`
      : `The winners are hidden: try to guess them. Picks stay hidden until ${who}.`;
  }
  if (!vs.open && vs.reason === "nominations") {
    const at = ed?.nominationsAt ? new Date(ed.nominationsAt) : null;
    return `Voting opens when nominations are announced${at ? ` on ${fmtWhen(at)}` : ""}. Until then, invite people with the link.`;
  }
  const decided = ballot.filter((c) => c.winners.size).length;
  if (decided === ballot.length) return "All winners are in. Final standings below.";
  if (pool.locksAt && now >= pool.locksAt) {
    return pool.mode === "start"
      ? `The show has started and picks are locked. ${decided} of ${ballot.length} winners announced; everyone's picks are now visible.`
      : `The show is on! Categories close as winners are announced (${decided} of ${ballot.length} so far). Everyone's picks are now visible.`;
  }
  const when = pool.locksAt ? fmtWhen(pool.locksAt) : "the show";
  return pool.mode === "start"
    ? `Voting is open. All picks lock when the show starts, ${when}.`
    : `Voting is open. Each category closes when its winner is announced; the show starts ${when}. Others see your picks once it starts.`;
}

function drawStandings({ pool, members, votes }) {
  const el = $("#pool-standings");
  if (!el) return;
  const ballot = visibleBallot(pool);
  $("#pool-status").textContent = statusText(pool, ballot);
  const isRevealed = revealed(pool);
  const anyDecided = ballot.some((c) => c.winners.size) && (!isPast(pool) || isRevealed);
  const rows = members.map((m) => {
    const picks = m.id === state.user.uid ? draft.picks : votes.get(m.id);
    const s = picks ? score(pool, ballot, picks) : null;
    const picked = m.id === state.user.uid ? Object.keys(draft.picks).length : m.picked || 0;
    return { m, s, picked };
  });
  rows.sort((a, b) => (b.s?.points ?? -1) - (a.s?.points ?? -1) || b.picked - a.picked || a.m.displayName.localeCompare(b.m.displayName));
  const total = ballot.length;
  el.innerHTML = `
    <h2>${anyDecided ? "Standings" : "Members"}</h2>
    <ol class="standings">
      ${rows.map(({ m, s, picked }, i) => `
        <li class="${m.id === state.user.uid ? "me" : ""}">
          ${anyDecided ? `<span class="rank">${i + 1}</span>` : ""}
          <span class="who">${esc(m.displayName)}${m.id === pool.owner ? ` <span class="muted small">organizer</span>` : ""}</span>
          <span class="score">${anyDecided && s
            ? `<strong>${s.points}</strong> pts <span class="muted small">${s.correct}/${s.decided} right</span>`
            : total ? `<span class="muted small">${picked}/${total} picked</span>` : ""}</span>
        </li>`).join("")}
    </ol>
    ${!isRevealed && total ? `<p class="muted small">Picks are hidden until ${isPast(pool) ? "the results are revealed" : "the show starts"}.</p>` : ""}`;
}

function nomineeVoters(cat, nominee, data) {
  const revealed = data.pool.locksAt && new Date() >= data.pool.locksAt;
  if (!revealed) return "";
  const names = data.members
    .filter((m) => m.id !== state.user.uid && data.votes.get(m.id)?.[cat.name] === nominee.key)
    .map((m) => esc(m.displayName));
  return names.length ? `<span class="voters"><span class="muted">Picked by</span> ${names.join(", ")}</span>` : "";
}

// The most-picked nominee(s) in each category, once picks are visible: cat -> Set(keys).
function favoritePicks(data, ballot) {
  const out = new Map();
  const all = data.members.map((m) => (m.id === state.user.uid ? draft.picks : data.votes.get(m.id)) || {});
  for (const cat of ballot) {
    const counts = new Map();
    all.forEach((p) => p[cat.name] && counts.set(p[cat.name], (counts.get(p[cat.name]) || 0) + 1));
    const top = Math.max(0, ...counts.values());
    if (top) out.set(cat.name, new Set([...counts].filter(([, c]) => c === top).map(([k]) => k)));
  }
  return out;
}

function drawBallot(data) {
  const el = $("#pool-ballot");
  if (!el) return;
  const { pool } = data;
  const ballot = visibleBallot(pool);
  const now = new Date();
  const favorites = revealed(pool, now) ? favoritePicks(data, ballot) : new Map();
  if (!ballot.length) {
    el.innerHTML = `<h2>Your ballot</h2>
      <p class="muted">The nominees aren't out yet. Once they're announced, your ballot appears here and you can print a blank one for the party.</p>`;
    return;
  }
  const vs = votingState(pool, ballot, now);
  const picks = draft.picks;
  const made = ballot.filter((c) => picks[c.name]).length;
  el.innerHTML = `
    <div class="ballot-head">
      <h2>Your ballot</h2>
      <span class="muted small" id="ballot-save" role="status">${made} of ${ballot.length} picked</span>
      <div class="ballot-tools">
        <button class="btn small" data-print="mine">Print my picks</button>
        <button class="btn small" data-print="blank">Print blank ballot</button>
      </div>
    </div>
    <div class="ballot">
      ${ballot.map((cat, ci) => {
        const closed = !vs.open || categoryClosed(pool, cat, now);
        const mine = picks[cat.name];
        const scored = cat.winners.size && (!isPast(pool) || revealed(pool, now));
        const result = scored ? (cat.winners.has(mine) ? "right" : mine ? "wrong" : "") : "";
        return `
        <fieldset class="ballot-cat ${closed ? "closed" : ""} ${result}" ${closed ? "disabled" : ""}>
          <legend><span>${esc(cat.label)}</span>
            <span class="pts">${plural(pointsFor(pool, cat.name), "pt")}</span>
            ${result === "right" ? `<span class="tag right">✓ Correct</span>` : result === "wrong" ? `<span class="tag wrong">✗ Missed</span>` : closed && !cat.winners.size ? `<span class="tag">Locked</span>` : ""}
          </legend>
          ${cat.nominees.map((n) => `
            <label class="nominee ${n.won ? "won" : ""}">
              <input type="radio" name="cat-${ci}" value="${esc(n.key)}" data-cat="${esc(cat.name)}" ${mine === n.key ? "checked" : ""}>
              <span class="nom-text"><span class="nom-main">${esc(n.main)}</span>${n.sub ? `<span class="nom-sub">${esc(n.sub)}</span>` : ""}
                ${nomineeVoters(cat, n, data)}</span>
              ${favorites.get(cat.name)?.has(n.key) ? `<span class="fav-badge" title="Most picked in this pool">Pool favorite</span>` : ""}
              ${n.won ? `<span class="win-badge">Winner</span>` : ""}
            </label>`).join("")}
        </fieldset>`;
      }).join("")}
    </div>`;

  el.querySelectorAll("[data-print]").forEach((btn) => {
    const mine = btn.dataset.print === "mine";
    btn.onclick = () => printBallot({ pool, ballot, picks: mine ? draft.picks : null, name: mine ? myName() : "" });
  });
  el.querySelector(".ballot").addEventListener("change", (e) => {
    const input = e.target.closest("input[data-cat]");
    if (!input) return;
    draft.picks = { ...draft.picks, [input.dataset.cat]: input.value };
    queueSave(data);
  });
}

function queueSave(data) {
  const status = $("#ballot-save");
  if (status) status.textContent = "Saving…";
  clearTimeout(saveTimer);
  const { poolId, picks } = draft;
  saveTimer = setTimeout(async () => {
    try {
      await fb.savePicks(poolId, state.user.uid, picks);
      data.votes.set(state.user.uid, picks);
      const me = data.members.find((m) => m.id === state.user.uid);
      if (me) me.picked = Object.keys(picks).length;
      const el = $("#ballot-save");
      if (el) el.textContent = `Saved · ${Object.keys(picks).length} of ${ballotFor(data.pool.edition).length} picked`;
      drawStandings(data);
    } catch (err) {
      console.error(err);
      toast(err.code === "permission-denied" ? "That category has closed. Your pick wasn't saved." : "Couldn't save your picks. Please try again.");
      // Back to what the server has.
      draft.picks = { ...(data.votes.get(state.user.uid) || {}) };
      renderPool(poolId, { force: true });
    }
  }, 500);
}

function inviteUrl(code) {
  return `${location.origin}${location.pathname}#/join/${code}`;
}

function drawInvite({ pool }) {
  const el = $("#pool-invite");
  const isOwner = pool.owner === state.user.uid;
  el.innerHTML = `
    <h2>Invite people</h2>
    <p class="muted small">${pool.friendsOnly
      ? `Friends only: people with this link can join if they're friends with ${pool.owner === state.user.uid ? "you" : "the organizer"} on Nominated.`
      : "Anyone with this link can join. They don't need to be your friends on Nominated, just signed in."}</p>
    <div class="invite-row">
      <input readonly value="${esc(inviteUrl(pool.invite))}" aria-label="Invite link" id="invite-link">
      <button class="btn small primary" id="invite-copy">Copy</button>
    </div>
    ${isOwner ? `<button class="btn link small" id="invite-new">Replace link (the old one stops working)</button>` : ""}`;
  $("#invite-copy").onclick = async () => {
    const input = $("#invite-link");
    try {
      await navigator.clipboard.writeText(input.value);
      toast("Invite link copied");
    } catch {
      input.select();
      toast("Select the link and copy it");
    }
  };
  const replace = $("#invite-new");
  if (replace) {
    replace.onclick = async () => {
      if (!confirm("Make a new invite link? The current link will stop working for anyone who hasn't joined yet.")) return;
      replace.disabled = true;
      try {
        pool.invite = await fb.replaceInvite(pool, myName());
        drawInvite({ pool });
        toast("New invite link ready");
      } catch (err) {
        console.error(err);
        toast("Couldn't replace the link. Please try again.");
        replace.disabled = false;
      }
    };
  }
}

function drawLeave({ pool }) {
  const el = $("#pool-manage");
  el.innerHTML = `<h2>Leave pool</h2>
    <p class="muted small">Your picks are removed from the pool.</p>
    <button class="btn small danger" id="pool-leave">Leave this pool</button>`;
  $("#pool-leave").onclick = async (e) => {
    if (!confirm(`Leave ${pool.name}? Your picks will be deleted.`)) return;
    e.target.disabled = true;
    try {
      await fb.leavePool(pool.id, state.user.uid);
      forgetCachedPool(pool.id);
      toast("You left the pool");
      location.hash = "#/pools";
    } catch (err) {
      console.error(err);
      toast("Couldn't leave the pool. Please try again.");
      e.target.disabled = false;
    }
  };
}

function drawSettings(data) {
  const { pool, members } = data;
  const el = $("#pool-manage");
  const started = pool.locksAt && new Date() >= pool.locksAt;
  const past = isPast(pool);
  const ballot = ballotFor(pool.edition);
  const cats = ballot.length ? ballot.map((c) => c.name) : templateCategories(pool.edition);
  const labels = new Map(ballot.map((c) => [c.name, c.label]));
  const lock = started ? "disabled" : "";
  el.innerHTML = `
    <h2>Organizer settings</h2>
    <form id="pool-settings" class="pool-form">
      <label class="field">Pool name<input name="name" maxlength="60" required value="${esc(pool.name)}"></label>
      ${past ? showWinnersChoice(pool.showWinners, started) : modeChoices(pool.mode, started)}
      ${friendsOnlyChoice(pool.friendsOnly)}
      <fieldset class="points" ${lock}>
        <legend class="field">Points per category</legend>
        ${started ? `<p class="muted small">Points are fixed now that ${past ? "the results are out" : "the show has started"}.</p>` : ""}
        <div class="points-grid">
          ${cats.map((c) => `
            <label><span>${esc(labels.get(c) || catLabel(c))}</span>
              <input type="number" min="0" max="${MAX_POINTS}" step="1" data-points="${esc(c)}" value="${pointsFor(pool, c)}"></label>`).join("")}
        </div>
        <button type="button" class="btn link small" id="points-reset">Reset to defaults</button>
      </fieldset>
      <button class="btn primary">Save settings</button>
      <p class="form-status" id="settings-status" role="status"></p>
    </form>
    ${past && !started ? `
    <h3 class="sub-head">Reveal results</h3>
    <p class="muted small">Locks everyone's picks, shows them to the pool${pool.showWinners ? "" : " along with the real winners"}, and scores the pool.</p>
    <button class="btn small primary" id="pool-reveal">Reveal results and lock picks</button>` : ""}
    ${members.length > 1 ? `
    <h3 class="sub-head">Members</h3>
    ${members.filter((m) => m.id !== pool.owner).map((m) => `
      <div class="member-row"><span>${esc(m.displayName)}</span>
        <button class="btn small danger" data-remove="${esc(m.id)}">Remove</button></div>`).join("")}` : ""}
    <h3 class="sub-head">Delete pool</h3>
    <button class="btn small danger" id="pool-delete">Delete this pool…</button>`;

  $("#points-reset").onclick = () => {
    el.querySelectorAll("[data-points]").forEach((input) => (input.value = defaultPoints(input.dataset.points)));
  };
  $("#pool-settings").onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector("button.primary");
    const status = $("#settings-status");
    const name = form.elements.name.value.trim().slice(0, 60);
    if (!name) return;
    const changes = { name, friendsOnly: form.elements.friendsOnly.checked };
    if (!started) {
      if (past) changes.showWinners = form.elements.showWinners.checked;
      else changes.mode = form.elements.mode.value;
      changes.points = { ...pool.points };
      for (const input of el.querySelectorAll("[data-points]")) {
        const v = Math.round(Number(input.value));
        changes.points[input.dataset.points] = Number.isFinite(v) ? Math.max(0, Math.min(MAX_POINTS, v)) : defaultPoints(input.dataset.points);
      }
    }
    btn.disabled = true;
    try {
      await fb.updatePool(pool.id, changes);
      if (name !== pool.name || changes.friendsOnly !== Boolean(pool.friendsOnly)) {
        await fb.updateInvite(pool.invite, { name, ownerName: myName(), friendsOnly: changes.friendsOnly });
      }
      if (name !== pool.name) {
        await fb.renamePoolLink(state.user.uid, pool.id, name);
        myPools = null;
      }
      Object.assign(pool, changes);
      status.textContent = "Saved.";
      status.classList.remove("error");
      drawPool(data);
      toast("Pool settings saved");
    } catch (err) {
      console.error(err);
      status.textContent = "Couldn't save. Please try again.";
      status.classList.add("error");
      btn.disabled = false;
    }
  };
  el.querySelectorAll("[data-remove]").forEach((btn) => {
    btn.onclick = async () => {
      const m = members.find((x) => x.id === btn.dataset.remove);
      if (!confirm(`Remove ${m?.displayName || "this member"} from the pool? Their picks will be deleted.`)) return;
      btn.disabled = true;
      try {
        await fb.removeMember(pool.id, btn.dataset.remove);
        renderPool(pool.id, { force: true });
        toast("Member removed");
      } catch (err) {
        console.error(err);
        toast("Couldn't remove them. Please try again.");
        btn.disabled = false;
      }
    };
  });
  const reveal = $("#pool-reveal");
  if (reveal) {
    reveal.onclick = async () => {
      if (!confirm("Reveal the results? Everyone's picks will be locked and shown to the pool.")) return;
      reveal.disabled = true;
      try {
        await fb.updatePool(pool.id, { locksAt: "now" });
        await renderPool(pool.id, { force: true });
        toast("Results revealed");
      } catch (err) {
        console.error(err);
        toast("Couldn't reveal the results. Please try again.");
        reveal.disabled = false;
      }
    };
  }
  $("#pool-delete").onclick = async (e) => {
    if (!confirm(`Delete ${pool.name} for everyone? All picks will be lost.`)) return;
    e.target.disabled = true;
    try {
      await fb.deletePool(pool, state.user.uid);
      forgetCachedPool(pool.id);
      toast("Pool deleted");
      location.hash = "#/pools";
    } catch (err) {
      console.error(err);
      toast("Couldn't delete the pool. Please try again.");
      e.target.disabled = false;
    }
  };
}
