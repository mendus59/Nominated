import * as fb from "./firebase.js";
import { state } from "./state.js";
import { $, avatar, catLabel, entryOf, esc, friendName, ordinal, plural, posterHtml, stars, toast } from "./util.js";
import { fetchJson } from "./data.js";
import { relevantNoms } from "./filters.js";
import { saveEntry } from "./browse.js";

// ---------- Movie details modal ----------

export const modal = $("#modal");
export const modalBody = $("#modal-body");

export function showModal(html) {
  modalBody.innerHTML = html;
  if (!modal.open) modal.showModal();
}

modal.addEventListener("click", (e) => {
  if (e.target === modal || e.target.closest("[data-close]")) modal.close();
});

export function openMovie(id) {
  const m = state.byId.get(id);
  if (!m) return;

  // With a category filter, gold rows are only wins in the selected categories.
  const filteringCat = state.filters.category.length > 0;
  const matched = new Set(relevantNoms(m));

  // Group nominations by ceremony.
  let rows = "";
  let lastCer = null;
  for (const n of m.n) {
    if (n.cer !== lastCer) {
      rows += `<tr class="ceremony-row"><td colspan="3">${ordinal(n.cer)} Academy Awards · ${esc(n.ay)} films · held ${1928 + n.cer}</td></tr>`;
      lastCer = n.cer;
    }
    const people = [n.who, n.d ? (n.c.startsWith("MUSIC") ? `“${n.d}”` : `as ${n.d}`) : ""].filter(Boolean);
    rows += `
      <tr class="${n.w ? (matched.has(n) ? "win" : "win-other") : ""} ${filteringCat && matched.has(n) ? "match" : ""}">
        <td class="cat">${esc(catLabel(n.as || n.c))}</td>
        <td>${people.map(esc).join("<br>")}</td>
        <td class="result">${
          !n.w
            ? `<span class="result-nom">Nominated</span>`
            : matched.has(n)
              ? `<span class="result-won">🏆 WON</span>`
              : `<span class="result-won-other">Won</span>`
        }</td>
      </tr>`;
  }

  const meta = [m.y, m.g.join(", "), m.rt ? `${m.rt} min` : ""].filter(Boolean).join(" · ");

  showModal(`
    <div class="modal-inner">
      <div class="modal-head">
        ${posterHtml(m, "w342", "modal-poster")}
        <div class="modal-title">
          <h2>${esc(m.t)}</h2>
          <div class="muted">${esc(meta)}</div>
          <div style="margin-top:8px">
            ${m.wins ? `<span class="win-badge" style="margin-left:0">🏆 ${m.wins === 1 ? "1 win" : `${m.wins} wins`}</span>` : ""}
            <span class="nom-badge" ${m.wins ? "" : 'style="margin-left:0"'}>${plural(m.n.length, "nomination")}</span>
            <a href="https://www.imdb.com/title/${m.id}/" target="_blank" rel="noopener" style="margin-left:8px;font-size:.85rem">IMDb ↗</a>
          </div>
        </div>
        <button class="close-btn" data-close aria-label="Close">✕</button>
      </div>

      <section class="synopsis-box">
        <p class="synopsis muted" id="synopsis">Loading synopsis…</p>
        <p class="synopsis-credit">Synopsis: TMDB</p>
      </section>

      <section id="my-entry"></section>

      ${state.user && state.friends.length ? `<section id="friend-takes">${friendTakesHtml(m)}</section>` : ""}

      <section>
        <h3 class="section-title">Academy Award nominations</h3>
        <table class="nom-table"><tbody>${rows}</tbody></table>
      </section>
    </div>`);

  renderMyEntry(m);
  showSynopsis(m.id);
}

// Synopses live in data/synopses/NN.json (by the IMDb id's last two digits, ~14 KB each),
// fetched only when a film is opened and kept for the rest of the visit.
const synopsisFiles = new Map();
function loadSynopsis(id) {
  const key = id.slice(-2);
  if (!synopsisFiles.has(key)) {
    synopsisFiles.set(key, fetchJson(`data/synopses/${key}.json`).catch((err) => {
      synopsisFiles.delete(key); // allow a retry next time
      throw err;
    }));
  }
  return synopsisFiles.get(key).then((file) => file[id] || null);
}

function showSynopsis(id) {
  const box = $("#synopsis", modalBody);
  const done = (text, found) => {
    if (!box.isConnected) return; // another film was opened meanwhile
    box.textContent = text;
    box.classList.toggle("muted", !found);
    box.nextElementSibling.hidden = !found;
  };
  loadSynopsis(id)
    .then((text) => done(text || "No synopsis available for this film.", Boolean(text)))
    .catch(() => done("The synopsis couldn't be loaded right now.", false));
}

// Friends' takes on one film. Uses lists already loaded (compared friends, profiles
// visited); the rest are looked up only when asked, one read per friend.
function friendTake(uid, movieId) {
  if (state.friendMovies.has(uid)) return { known: true, entry: entryOf(state.friendMovies.get(uid), movieId) };
  const key = `${uid}/${movieId}`;
  return state.friendEntries.has(key) ? { known: true, entry: state.friendEntries.get(key) } : { known: false };
}

function friendTakesHtml(m) {
  const takes = state.friends.map((uid) => ({ uid, ...friendTake(uid, m.id) }));
  const seen = takes.filter((t) => t.known && t.entry?.seen);
  const unknown = takes.filter((t) => !t.known);
  const empty = unknown.length ? "None of the friends checked so far have marked this one." : "None of your friends have marked this one yet.";
  return `
    <h3 class="section-title">Friends who've seen it</h3>
    ${seen.length ? seen.map(({ uid, entry }) => `
      <div class="friend-review">
        ${avatar(state.friendProfiles.get(uid))}
        <div>
          <strong>${esc(friendName(uid))}</strong> ${stars(entry.rating)}
          ${entry.review ? `<p>${esc(entry.review)}</p>` : ""}
        </div>
      </div>`).join("") : `<p class="muted" style="margin:0">${empty}</p>`}
    ${unknown.length ? `<button class="btn small" data-check-friends="${m.id}" style="margin-top:8px">Check ${plural(unknown.length, "other friend")}</button>` : ""}`;
}

modalBody.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-check-friends]");
  if (!btn) return;
  const m = state.byId.get(btn.dataset.checkFriends);
  btn.disabled = true;
  btn.textContent = "Checking…";
  const unknown = state.friends.filter((uid) => !friendTake(uid, m.id).known);
  await Promise.allSettled(unknown.map(async (uid) => {
    state.friendEntries.set(`${uid}/${m.id}`, await fb.getMovieEntry(uid, m.id));
  }));
  const section = $("#friend-takes", modalBody);
  if (section) section.innerHTML = friendTakesHtml(m);
});

function renderMyEntry(m) {
  const box = $("#my-entry", modalBody);
  if (!box) return;
  if (!state.user) {
    box.innerHTML = fb.isConfigured
      ? `<div class="my-entry"><div class="row between"><span>Sign in to mark this film as seen, rate it and write a review.</span>
          <button class="btn primary" data-action="sign-in">Sign in</button></div></div>`
      : "";
    return;
  }
  const entry = { seen: false, rating: 0, review: "", ...entryOf(state.mine, m.id) };

  box.innerHTML = `
    <div class="my-entry">
      <div class="row between">
        <div class="row">
          <button class="btn ${entry.seen ? "primary" : ""}" data-entry="seen">${entry.seen ? "✓ I've seen this" : "👁 Mark as seen"}</button>
          ${entry.seen ? "" : `<button class="btn ${entry.want ? "primary" : ""}" data-entry="want" aria-pressed="${Boolean(entry.want)}">${entry.want ? "🔖 On my want-to-see list" : "🔖 Want to see"}</button>`}
        </div>
        <div class="star-input" role="radiogroup" aria-label="Your rating">
          ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-entry="rate" data-value="${n}" class="${n <= entry.rating ? "on" : ""}"
              role="radio" aria-checked="${n === entry.rating}" aria-label="${n} star${n > 1 ? "s" : ""}">★</button>`).join("")}
        </div>
      </div>
      <div>
        <textarea id="review-text" maxlength="500" placeholder="Write a short review (optional)…">${esc(entry.review)}</textarea>
        <div class="row between">
          <span class="char-count" id="char-count">${entry.review.length}/500</span>
          <button class="btn small primary" data-entry="save-review">Save review</button>
        </div>
      </div>
    </div>`;

  const textarea = $("#review-text", box);
  textarea.addEventListener("input", () => ($("#char-count", box).textContent = `${textarea.value.length}/500`));

  box.onclick = async (e) => {
    const btn = e.target.closest("[data-entry]");
    if (!btn) return;
    const latest = { seen: false, rating: 0, review: "", ...entryOf(state.mine, m.id) };
    let next;
    if (btn.dataset.entry === "seen") {
      if (latest.seen && (latest.rating || latest.review)) {
        if (!confirm("Unmark this film as seen? Your rating and review will be removed.")) return;
        next = { seen: false, rating: 0, review: "" };
      } else {
        next = { ...latest, seen: !latest.seen };
      }
    } else if (btn.dataset.entry === "want") {
      next = { ...latest, want: !latest.want };
    } else if (btn.dataset.entry === "rate") {
      const value = Number(btn.dataset.value);
      next = { ...latest, seen: true, rating: latest.rating === value ? 0 : value };
    } else {
      next = { ...latest, seen: true, review: textarea.value };
    }
    if (await saveEntry(m.id, next)) {
      if (btn.dataset.entry === "save-review") toast(next.review.trim() ? "Review saved" : "Review removed");
      if (btn.dataset.entry === "want") toast(next.want ? "Added to your want-to-see list" : "Removed from your want-to-see list");
      const draft = textarea.value;
      renderMyEntry(m);
      if (btn.dataset.entry !== "save-review") {
        const t = $("#review-text", box);
        t.value = draft;
        $("#char-count", box).textContent = `${draft.length}/500`;
      }
    }
  };
}

