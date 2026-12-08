import * as fb from "./firebase.js";
import { FRIEND_DATA_TTL, LAYOUT_KEY, MAX_COMPARE, pageSize, state } from "./state.js";
import { $, catLabel, entryOf, esc, friendName, hasSeen, ordinal, plural, posterHtml, stars, toast, view } from "./util.js";
import { RESULT_OPTIONS, STATUS_OPTIONS, baseFilters, categoryPicker, createPicker, filteredMovies, genrePicker, relevantNoms, sameFilters, sortOptions, yearRange } from "./filters.js";
import { openMovie } from "./details.js";
import { openAuth } from "./auth-modal.js";
import { accountsOffMessage } from "./profiles.js";

// ---------- Browse ----------

export function renderBrowse() {
  const f = state.filters;

  view.innerHTML = `
    <div class="page-head band">
      <div>
        <h1>Every Academy Award nominee</h1>
        <p>${plural(state.movies.length, "film")} from ${state.minYear} to ${state.maxYear}. Winners are marked 🏆.</p>
      </div>
      <button class="btn ghost-light" data-action="random">🎲 Pick a random film</button>
    </div>

    <form class="filters" id="filters">
      <label class="field search">Search
        <input type="search" name="q" placeholder="Film title, actor, director, song…" value="${esc(f.q)}" autocomplete="off">
      </label>
      <div id="pick-category"></div>
      <div id="pick-genre"></div>
      <label class="field">Result<select name="result">${RESULT_OPTIONS}</select></label>
      ${yearRange(f)}
      <label class="field" id="status-field">My status<select name="status">${STATUS_OPTIONS}</select></label>
      <label class="field">Sort by<select name="sort">${sortOptions({ includeFriend: true })}</select></label>
      <div class="compare-box" id="compare-box"></div>
    </form>

    <div class="summary-bar" id="summary"></div>
    <div class="movie-list" id="movie-list"></div>
    <div class="load-more" id="load-more"></div>`;

  const form = $("#filters");
  form.addEventListener("submit", (e) => e.preventDefault());
  for (const name of ["result", "status", "sort"]) form.elements[name].value = f[name];
  const pickerChanged = (name) => (values) => {
    state.filters[name] = values;
    state.shown = pageSize();
    renderList();
  };
  categoryPicker($("#pick-category"), f.category, pickerChanged("category"));
  genrePicker($("#pick-genre"), f.genre, pickerChanged("genre"));
  renderCompareBox();
  renderStatusFilter();

  let debounce;
  form.addEventListener("input", (e) => {
    const { name, value } = e.target;
    if (!(name in state.filters)) return;
    state.filters[name] = value;
    state.shown = pageSize();
    clearTimeout(debounce);
    debounce = setTimeout(renderList, name === "q" ? 150 : 0);
  });

  renderList();
}

export function renderStatusFilter() {
  const field = $("#status-field");
  if (!field) return;
  field.hidden = !state.user;
  const sort = $("#filters").elements.sort;
  sort.querySelector('[data-needs="user"]').hidden = !state.user;
  sort.querySelector('[data-needs="friend"]').hidden = !state.filters.friends.length;
}

function overlapOptions(n) {
  const one = n <= 1;
  return [
    ["any", "Everything"],
    ["neither", one ? "Neither of us has seen (pick one together!)" : "None of us has seen (pick one together!)"],
    ["both", one ? "We've both seen" : "We've all seen"],
    ["friend-only", one ? "They've seen, I haven't" : "At least one of them has seen, I haven't"],
    ["me-only", one ? "I've seen, they haven't" : "I've seen, none of them have"],
  ].map(([v, label]) => `<option value="${v}">${label}</option>`).join("");
}

export function renderCompareBox() {
  const box = $("#compare-box");
  if (!box) return;
  const f = state.filters;
  const valid = f.friends.filter((uid) => state.friends.includes(uid));
  if (valid.length !== f.friends.length) {
    f.friends = valid;
    if (!valid.length) f.overlap = "any";
  }
  if (!state.user || !state.friends.length) {
    box.hidden = true;
    box.dataset.key = "";
    return;
  }
  // Skip re-rendering (which would close an open dropdown) if nothing changed.
  const key = JSON.stringify([state.friends.map(friendName), state.friends, f.friends, f.overlap]);
  if (box.dataset.key === key && !box.hidden) return;
  box.dataset.key = key;
  box.hidden = false;
  box.innerHTML = `
    <div id="pick-friends"></div>
    <label class="field">Show films
      <select name="overlap" ${f.friends.length ? "" : "disabled"}>${overlapOptions(f.friends.length)}</select>
    </label>
    <p class="hint" id="compare-status">Choose up to ${MAX_COMPARE} friends to see their ratings on each film and find something new to watch together.</p>`;
  box.querySelector('[name="overlap"]').value = f.overlap;
  createPicker($("#pick-friends"), {
    label: "Compare with friends",
    allLabel: "No one",
    max: MAX_COMPARE,
    groups: [{ options: state.friends.map((uid) => ({ value: uid, label: friendName(uid) })) }],
    values: f.friends,
    onChange: async (values) => {
      state.filters.friends = values;
      const overlap = box.querySelector('[name="overlap"]');
      overlap.disabled = !values.length;
      overlap.innerHTML = overlapOptions(values.length);
      if (!values.length) state.filters.overlap = "any";
      overlap.value = state.filters.overlap;
      if (!values.length && state.filters.sort === "friend-rating") {
        state.filters.sort = "year-desc";
        $("#filters").elements.sort.value = "year-desc";
      }
      box.dataset.key = JSON.stringify([state.friends.map(friendName), state.friends, state.filters.friends, state.filters.overlap]);
      renderStatusFilter();
      await ensureFriendData(values);
      state.shown = pageSize();
      renderList();
    },
  });
}

// Load (once, then cached for FRIEND_DATA_TTL) the seen lists of the given friends.
const friendLoads = new Map(); // uid -> in-flight promise
export async function ensureFriendData(uids) {
  const stale = uids.filter((uid) => !state.friendMovies.has(uid) || Date.now() - (state.friendLoadedAt.get(uid) || 0) > FRIEND_DATA_TTL);
  if (!stale.length) return;
  const status = $("#compare-status");
  if (status) status.textContent = `Loading ${stale.map(friendName).join(", ")}'s films…`;
  const results = await Promise.allSettled(stale.map((uid) => {
    if (!friendLoads.has(uid)) {
      friendLoads.set(uid, fb.getUserMovies(uid)
        .then((map) => {
          state.friendMovies.set(uid, map);
          state.friendLoadedAt.set(uid, Date.now());
        })
        .finally(() => friendLoads.delete(uid)));
    }
    return friendLoads.get(uid);
  }));
  const failed = stale.filter((_, i) => results[i].status === "rejected");
  if (failed.length) toast(`Couldn't load ${failed.map(friendName).join(", ")}'s films. Try again in a moment.`);
  if (status) status.textContent = `Comparing with ${plural(state.filters.friends.length, "friend")} (up to ${MAX_COMPARE}).`;
}

let currentList = [];
let loadObserver;

export function renderList() {
  const listEl = $("#movie-list");
  if (!listEl) return;
  currentList = filteredMovies();
  const visible = currentList.slice(0, state.shown);
  const winners = currentList.filter((m) => relevantNoms(m).some((n) => n.w)).length;
  const seenHere = state.user ? currentList.filter((m) => hasSeen(state.mine, m.id)).length : 0;
  const filtersActive = !sameFilters(state.filters, baseFilters());
  const resetLabel = state.user && state.settings ? "Reset to my defaults" : "Clear filters";

  $("#summary").innerHTML = `
    <span><strong>${plural(currentList.length, "film")}</strong> · ${winners.toLocaleString()} with a win
      ${state.user ? ` · you've seen <strong>${seenHere.toLocaleString()}</strong>` : ""}</span>
    <span class="row">
      ${filtersActive ? `<button class="btn small" data-action="reset-filters">${resetLabel}</button>` : ""}
      <span class="seg" role="group" aria-label="Layout">
        ${[["cards", "▦ Cards"], ["compact", "☰ Compact"]].map(([value, label]) =>
          `<button type="button" data-action="layout" data-layout="${value}" aria-pressed="${state.layout === value}">${label}</button>`).join("")}
      </span>
    </span>`;

  const compact = state.layout === "compact";
  listEl.classList.toggle("compact", compact);
  if (!visible.length) listEl.innerHTML = `<p class="empty">No films match those filters.</p>`;
  else listEl.innerHTML = compact ? compactList(visible) : cardList(visible);

  const more = $("#load-more");
  const remaining = currentList.length - visible.length;
  more.innerHTML = remaining > 0 ? `<button class="btn" data-action="more">Show more (${remaining.toLocaleString()} left)</button>` : "";
  loadObserver?.disconnect();
  if (remaining > 0 && "IntersectionObserver" in window) {
    loadObserver = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        loadObserver.disconnect();
        state.shown += pageSize();
        renderList();
      }
    }, { rootMargin: "400px" });
    loadObserver.observe(more);
  }
}

function movieCard(m) {
  const noms = relevantNoms(m);
  const wins = noms.filter((n) => n.w).length;
  const mine = entryOf(state.mine, m.id);
  const seen = Boolean(mine?.seen);
  const filteringCat = state.filters.category.length > 0;

  // One chip per category. With a category filter, only wins in the selected
  // categories are highlighted in gold; other wins are shown muted.
  const chipMap = new Map();
  for (const n of m.n) {
    const chip = chipMap.get(n.c) || { cat: n.c, count: 0, won: false, match: false };
    chip.count++;
    chip.won ||= Boolean(n.w);
    chip.match ||= filteringCat && noms.includes(n);
    chipMap.set(n.c, chip);
  }
  const highlighted = (c) => c.won && (!filteringCat || c.match);
  const chipList = [...chipMap.values()].sort(
    (a, b) =>
      b.match - a.match || highlighted(b) - highlighted(a) || b.won - a.won ||
      state.catIndex.get(a.cat) - state.catIndex.get(b.cat),
  );
  const MAX_CHIPS = 5;
  const chips = chipList
    .slice(0, MAX_CHIPS)
    .map((c) => {
      const cls = highlighted(c) ? "win" : c.won ? "won-other" : "";
      const count = c.count > 1 ? ` ×${c.count}` : "";
      const text = highlighted(c) ? `🏆 ${esc(catLabel(c.cat))}${count}` : `${esc(catLabel(c.cat))}${count}${c.won ? " · won" : ""}`;
      return `<span class="chip ${cls} ${c.match ? "match" : ""}">${text}</span>`;
    })
    .join("");
  const extra = chipList.length > MAX_CHIPS ? `<span class="chip more">+${chipList.length - MAX_CHIPS} more</span>` : "";

  const winBadge = winBadgeHtml(m, wins, filteringCat);
  const nomBadge = `<span class="nom-badge">${plural(m.n.length, "nomination")}</span>`;
  const meta = [m.y, m.g.join(", "), m.rt ? `${m.rt} min` : "", `${ordinal(m.cer)} Academy Awards`].filter(Boolean).join(" · ");

  const side = ratingMarks(m, mine) + (state.mine.get(m.id)?.want ? `<span class="want-mark" title="On your want-to-see list">🔖 Want to see</span>` : "");

  return `
    <article class="movie-card ${seen ? "seen" : ""} ${wins ? "has-win" : ""}" data-id="${m.id}" tabindex="0">
      ${posterHtml(m, "w154", "card-poster")}
      <button class="seen-toggle ${seen ? "on" : ""}" data-action="toggle-seen" aria-pressed="${seen}"
        title="${seen ? "Seen — click to unmark" : "Mark as seen"}">${seen ? "✓" : "👁"}</button>
      <div>
        <h3 class="movie-title">${esc(m.t)} ${winBadge}${nomBadge}</h3>
        <div class="movie-meta">${esc(meta)}</div>
        <div class="chips">${chips}${extra}</div>
      </div>
      <div class="card-side">${side}</div>
    </article>`;
}

// My rating, plus each compared friend's seen status and rating. Compact rows show a count.
function ratingMarks(m, mine, compact = false) {
  let html = "";
  if (state.user && mine?.rating) html += `<span>${stars(mine.rating)}</span>`;
  const selected = state.filters.friends;
  if (!selected.length) return html;
  const takes = selected.map((uid) => ({ uid, entry: entryOf(state.friendMovies.get(uid), m.id) }));
  const seen = takes.filter((t) => t.entry?.seen);
  const mark = ({ uid, entry }) =>
    `<span class="friend-mark seen">✓ ${esc(friendName(uid))}${entry.rating ? " " + stars(entry.rating) : ""}</span>`;
  if (selected.length === 1) {
    html += seen.length ? mark(seen[0]) : `<span class="friend-mark">${esc(friendName(selected[0]))} hasn't seen</span>`;
  } else {
    if (!compact) html += seen.map(mark).join("");
    html += `<span class="friend-mark ${compact && seen.length ? "seen" : ""}">${seen.length}/${selected.length} friends seen</span>`;
  }
  return html;
}

const sortedByYear = () => state.filters.sort === "year-desc" || state.filters.sort === "year-asc";

// Groups consecutive films under a header for each award year. The count is for the
// whole filtered list, not just the films loaded so far.
function yearSections(movies, renderItem, sectionClass) {
  const perYear = new Map();
  for (const m of currentList) perYear.set(m.ay, (perYear.get(m.ay) || 0) + 1);

  let html = "";
  let year = null;
  for (const m of movies) {
    if (m.ay !== year) {
      if (year !== null) html += "</div></section>";
      year = m.ay;
      html += `
        <section class="${sectionClass}">
          <h2 class="year-head">${esc(m.n[0].ay)}
            <span class="year-sub">${ordinal(m.cer)} Academy Awards · ${plural(perYear.get(year), "film")}</span>
          </h2>
          <div class="year-items">`;
    }
    html += renderItem(m);
  }
  return html + "</div></section>";
}

// Card layout: year sections when sorted by year, otherwise a plain list.
function cardList(movies) {
  return sortedByYear() ? yearSections(movies, movieCard, "year-section") : movies.map(movieCard).join("");
}

// Compact layout: one line per film, with the same year sections.
function compactList(movies) {
  if (!sortedByYear()) return `<div class="row-group">${movies.map((m) => movieRow(m, true)).join("")}</div>`;
  return yearSections(movies, (m) => movieRow(m, false), "year-group");
}

// Gold badge counting only wins in the selected categories (all wins when unfiltered).
function winBadgeHtml(m, relevantWins, filteringCat) {
  const wins = filteringCat ? relevantWins : m.wins;
  if (!wins) return "";
  const title = filteringCat ? ' title="Wins in the selected categories"' : "";
  return `<span class="win-badge"${title}>🏆 ${wins === 1 ? "Winner" : `${wins} wins`}</span>`;
}

function movieRow(m, showYear) {
  const mine = entryOf(state.mine, m.id);
  const seen = Boolean(mine?.seen);
  const filteringCat = state.filters.category.length > 0;
  const noms = relevantNoms(m);
  const wins = noms.filter((n) => n.w).length;
  // With a category filter, show which of those categories it was up for; otherwise genres.
  const detail = filteringCat
    ? [...new Set(noms.map((n) => `${n.w ? "🏆 " : ""}${catLabel(n.c)}`))].join(", ")
    : m.g.join(", ");
  const winBadge = winBadgeHtml(m, wins, filteringCat);

  return `
    <div class="movie-row ${seen ? "seen" : ""} ${wins ? "has-win" : ""}" data-id="${m.id}" tabindex="0">
      <button class="seen-toggle sm ${seen ? "on" : ""}" data-action="toggle-seen" aria-pressed="${seen}"
        title="${seen ? "Seen — click to unmark" : "Mark as seen"}">${seen ? "✓" : "👁"}</button>
      <span class="row-title">${esc(m.t)}${showYear ? ` <span class="row-year">${m.y}</span>` : ""}</span>
      <span class="row-win">${winBadge}</span>
      <span class="row-noms">${plural(m.n.length, "nom")}</span>
      <span class="row-wins ${m.wins ? "" : "none"}" title="Total wins, all categories">${plural(m.wins, "win")}</span>
      <span class="row-detail">${esc(detail)}</span>
      <span class="row-side">${ratingMarks(m, mine, true)}</span>
    </div>`;
}

const ITEM = ".movie-card, .movie-row";

view.addEventListener("click", (e) => {
  const actionEl = e.target.closest("[data-action]");
  const action = actionEl?.dataset.action;
  const card = e.target.closest(ITEM);

  if (action === "layout") {
    state.layout = actionEl.dataset.layout;
    try {
      localStorage.setItem(LAYOUT_KEY, state.layout);
    } catch {
      // Storage can be unavailable (private mode); the layout just won't persist.
    }
    state.shown = pageSize();
    renderList();
  } else if (action === "toggle-seen" && card) {
    e.stopPropagation();
    toggleSeen(card.dataset.id);
  } else if (action === "more") {
    state.shown += pageSize();
    renderList();
  } else if (action === "reset-filters") {
    state.filters = baseFilters();
    state.shown = pageSize();
    renderBrowse();
  } else if (action === "random") {
    const pool = filteredMovies();
    if (pool.length) openMovie(pool[Math.floor(Math.random() * pool.length)].id);
    else toast("No films match your filters");
  } else if (card) {
    openMovie(card.dataset.id);
  } else if (e.target.closest("[data-movie]")) {
    openMovie(e.target.closest("[data-movie]").dataset.movie);
  }
});

view.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches(ITEM)) openMovie(e.target.dataset.id);
});

function requireUser() {
  if (state.user) return true;
  if (!fb.isConfigured) toast(accountsOffMessage());
  else openAuth("Sign in to track the films you've seen.");
  return false;
}

export async function saveEntry(movieId, entry) {
  try {
    await fb.saveMovieEntry(state.user.uid, movieId, entry);
    return true;
  } catch (err) {
    console.error(err);
    toast("Couldn't save — check your connection and try again");
    return false;
  }
}

async function toggleSeen(movieId) {
  if (!requireUser()) return;
  const current = entryOf(state.mine, movieId) || { seen: false, rating: 0, review: "" };
  if (current.seen && (current.rating || current.review)) {
    if (!confirm("Unmark this film as seen? Your rating and review will be removed.")) return;
    return saveEntry(movieId, { seen: false, rating: 0, review: "" });
  }
  const ok = await saveEntry(movieId, { ...current, seen: !current.seen });
  if (ok && !current.seen) toast(`Marked “${state.byId.get(movieId).t}” as seen`);
}

