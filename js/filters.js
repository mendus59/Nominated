import { DEFAULT_FILTERS, SORTS, loadLayout, pageSize, state } from "./state.js";
import { $, catLabel, entryOf, esc, hasSeen, normalize } from "./util.js";

// ---------- Default filters (user settings) ----------

// Drops unknown keys and values that no longer make sense (e.g. a removed category).
export function sanitizeFilters(raw = {}) {
  const clean = {};
  const year = (v) => {
    const n = Number(v);
    return v !== "" && Number.isInteger(n) && n >= state.minYear && n <= state.maxYear ? String(n) : "";
  };
  // Older saved settings stored a single string; accept both.
  const list = (v) => [...new Set(Array.isArray(v) ? v : v ? [v] : [])];
  const validCat = (c) =>
    typeof c === "string" &&
    ((c.startsWith("class:") && state.classes.some((x) => x.id === c.slice(6))) ||
      (c.startsWith("cat:") && state.catIndex.has(c.slice(4))));
  const categories = list(raw.category).filter(validCat);
  if (categories.length) clean.category = categories;
  const genres = list(raw.genre).filter((g) => state.genres.some(([x]) => x === g));
  if (genres.length) clean.genre = genres;
  if (year(raw.from || "")) clean.from = year(raw.from);
  if (year(raw.to || "")) clean.to = year(raw.to);
  if (["won", "lost"].includes(raw.result)) clean.result = raw.result;
  if (["seen", "unseen", "want"].includes(raw.status)) clean.status = raw.status;
  if (SORTS.some(([v]) => v === raw.sort) && raw.sort !== "friend-rating") clean.sort = raw.sort;
  return clean;
}

// What Browse starts with, and what "Reset" returns to.
export const baseFilters = () => structuredClone({ ...DEFAULT_FILTERS, ...(state.user ? state.settings?.filters : null) });
export const sameFilters = (a, b) => Object.keys(DEFAULT_FILTERS).every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));

export function applyDefaults() {
  state.filters = baseFilters();
  state.layout = (state.user && state.settings?.layout) || loadLayout();
  state.shown = pageSize();
}

// ---------- Shared filter controls ----------

// Checkbox dropdown for picking several values.
// groups: [{ id?, label?, options: [{ value, label, count? }] }]. A group with an id gets an
// "All <label>" box; when every option in it is checked the value collapses to groupPrefix + id.
export function createPicker(container, { label, allLabel, groups, groupPrefix = "", searchable = false, max = 0, values = [], onChange }) {
  container.classList.add("field", "picker");
  container.innerHTML = `
    <span>${esc(label)}</span>
    <button type="button" class="picker-btn" aria-haspopup="true" aria-expanded="false">
      <span class="picker-summary"></span><span class="caret" aria-hidden="true">▾</span>
    </button>
    <div class="picker-pop" hidden>
      <div class="picker-tools">
        ${searchable ? `<input type="search" class="picker-search" placeholder="Find…" aria-label="Find ${esc(label)}">` : ""}
        ${max ? `<span class="picker-note">Up to ${max}</span>` : ""}
        <button type="button" class="btn small" data-picker-clear>Clear</button>
      </div>
      <div class="picker-list">
        ${groups.map((g, gi) => `
          <div class="picker-group">
            ${g.id ? `<label class="picker-opt picker-group-head"><input type="checkbox" data-group-toggle="${gi}"> All ${esc(g.label)}</label>` : ""}
            ${g.options.map((o) => `
              <label class="picker-opt"><input type="checkbox" value="${esc(o.value)}" data-in="${gi}">
                <span>${esc(o.label)}</span>${o.count != null ? `<span class="count">${o.count}</span>` : ""}</label>`).join("")}
          </div>`).join("")}
      </div>
    </div>`;

  const btn = $(".picker-btn", container);
  const pop = $(".picker-pop", container);
  const search = $(".picker-search", container);
  const boxes = [...container.querySelectorAll("input[data-in]")];
  const inGroup = (gi) => boxes.filter((b) => b.dataset.in === String(gi));
  const labelOf = new Map(groups.flatMap((g) => g.options.map((o) => [o.value, o.label])));
  groups.forEach((g) => g.id && labelOf.set(groupPrefix + g.id, `All ${g.label}`));

  function get() {
    return groups.flatMap((g, gi) => {
      const mine = inGroup(gi);
      const checked = mine.filter((b) => b.checked);
      return g.id && mine.length && checked.length === mine.length ? [groupPrefix + g.id] : checked.map((b) => b.value);
    });
  }
  function sync() {
    groups.forEach((g, gi) => {
      if (!g.id) return;
      const mine = inGroup(gi);
      const n = mine.filter((b) => b.checked).length;
      const toggle = $(`[data-group-toggle="${gi}"]`, container);
      toggle.checked = n === mine.length;
      toggle.indeterminate = n > 0 && n < mine.length;
    });
    if (max) {
      const n = boxes.filter((b) => b.checked).length;
      boxes.forEach((b) => (b.disabled = !b.checked && n >= max));
    }
    const v = get();
    $(".picker-summary", container).textContent = !v.length
      ? allLabel
      : v.length <= 2
        ? v.map((x) => labelOf.get(x)).join(", ")
        : `${labelOf.get(v[0])} + ${v.length - 1} more`;
    btn.classList.toggle("has-value", v.length > 0);
  }
  function set(next = []) {
    const want = new Set(next);
    boxes.forEach((b) => {
      const g = groups[b.dataset.in];
      b.checked = want.has(b.value) || Boolean(g.id && want.has(groupPrefix + g.id));
    });
    sync();
  }
  const changed = () => {
    sync();
    onChange?.(get());
  };

  container.addEventListener("change", (e) => {
    const gi = e.target.dataset.groupToggle;
    if (gi != null) inGroup(gi).forEach((b) => (b.checked = e.target.checked));
    if (e.target.type === "checkbox") changed();
  });
  $("[data-picker-clear]", container).onclick = () => {
    boxes.forEach((b) => (b.checked = false));
    changed();
  };
  search?.addEventListener("input", () => {
    const q = normalize(search.value.trim());
    container.querySelectorAll(".picker-group").forEach((groupEl) => {
      let any = false;
      groupEl.querySelectorAll(".picker-opt:not(.picker-group-head)").forEach((opt) => {
        opt.hidden = Boolean(q) && !normalize(opt.textContent).includes(q);
        any ||= !opt.hidden;
      });
      groupEl.hidden = !any;
      const head = $(".picker-group-head", groupEl);
      if (head) head.hidden = Boolean(q);
    });
  });

  function open() {
    closePickers();
    pop.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    container.classList.add("open");
    // Keep the popover on screen.
    pop.style.left = "0px";
    const r = pop.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    let shift = r.right > vw - 8 ? vw - 8 - r.right : 0;
    if (r.left + shift < 8) shift = 8 - r.left;
    pop.style.left = `${shift}px`;
    (search || boxes[0])?.focus();
  }
  container._closePicker = () => {
    pop.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    container.classList.remove("open");
  };
  btn.onclick = () => (pop.hidden ? open() : container._closePicker());

  set(values);
  return { get, set };
}

function closePickers(except) {
  document.querySelectorAll(".picker.open").forEach((p) => p !== except && p._closePicker?.());
}
document.addEventListener("click", (e) => closePickers(e.target.closest(".picker")));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.querySelector(".picker.open")) {
    const open = document.querySelector(".picker.open");
    closePickers();
    $(".picker-btn", open)?.focus();
  }
});

export const categoryPicker = (container, values, onChange) =>
  createPicker(container, {
    label: "Award category",
    allLabel: "All categories",
    searchable: true,
    groupPrefix: "class:",
    groups: state.classes
      .map((cls) => ({
        id: cls.id,
        label: cls.label,
        options: state.categories
          .filter((c) => c.class === cls.id)
          .map((c) => ({ value: `cat:${c.name}`, label: catLabel(c.name) })),
      }))
      .filter((g) => g.options.length),
    values,
    onChange,
  });

export const genrePicker = (container, values, onChange) =>
  createPicker(container, {
    label: "Genre",
    allLabel: "All genres",
    groups: [{ options: state.genres.map(([g, n]) => ({ value: g, label: g, count: n })) }],
    values,
    onChange,
  });

export const RESULT_OPTIONS = `
  <option value="all">Winners &amp; nominees</option>
  <option value="won">🏆 Winners only</option>
  <option value="lost">Nominated, didn't win</option>`;

export const STATUS_OPTIONS = `
  <option value="all">All films</option>
  <option value="seen">Seen it</option>
  <option value="unseen">Haven't seen</option>
  <option value="want">Want to see</option>`;

export function sortOptions({ includeFriend }) {
  return SORTS.filter(([v]) => includeFriend || v !== "friend-rating")
    .map(([v, label]) => {
      const needs = v === "my-rating" ? ' data-needs="user"' : v === "friend-rating" ? ' data-needs="friend"' : "";
      return `<option value="${v}"${needs}>${label}</option>`;
    })
    .join("");
}

export function yearRange(f) {
  const attrs = `min="${state.minYear}" max="${state.maxYear}"`;
  return `<div class="field"><span>Award year</span>
    <div class="year-range">
      <input type="number" name="from" placeholder="${state.minYear}" ${attrs} value="${esc(f.from)}" aria-label="From year">
      <span>–</span>
      <input type="number" name="to" placeholder="${state.maxYear}" ${attrs} value="${esc(f.to)}" aria-label="To year">
    </div>
  </div>`;
}

// Nominations that match the active category filter (all of them if none).
let selectedCache = { key: null, set: null };
// Called when the film data changes, so selections are recomputed.
export function resetSelectedCache() {
  selectedCache = { key: null, set: null };
}
function selectedCategories(values) {
  // Filter lists are replaced, never mutated, so the array itself is a safe cache key.
  if (selectedCache.key !== values) {
    const set = new Set();
    for (const v of values) {
      if (v.startsWith("class:")) state.categories.forEach((c) => c.class === v.slice(6) && set.add(c.name));
      else if (v.startsWith("cat:")) set.add(v.slice(4));
    }
    selectedCache = { key: values, set };
  }
  return selectedCache.set;
}

export function relevantNoms(m, category = state.filters.category) {
  if (!category?.length) return m.n;
  const selected = selectedCategories(category);
  return m.n.filter((n) => selected.has(n.c));
}

export function filteredMovies() {
  const f = state.filters;
  const q = normalize(f.q.trim());
  const from = f.from ? Number(f.from) : null;
  const to = f.to ? Number(f.to) : null;
  const friendMaps = f.friends.map((uid) => state.friendMovies.get(uid) || new Map());

  const list = state.movies.filter((m) => {
    if (q && !m._search.includes(q)) return false;
    if (f.genre.length && !f.genre.some((g) => m.g.includes(g))) return false;
    if (from && m.ay < from) return false;
    if (to && m.ay > to) return false;

    const noms = relevantNoms(m);
    if (!noms.length) return false;
    if (f.result === "won" && !noms.some((n) => n.w)) return false;
    if (f.result === "lost" && noms.some((n) => n.w)) return false;

    if (state.user) {
      const iSaw = hasSeen(state.mine, m.id);
      if (f.status === "seen" && !iSaw) return false;
      if (f.status === "unseen" && iSaw) return false;
      if (f.status === "want" && !state.mine.get(m.id)?.want) return false;
      if (friendMaps.length) {
        const seenBy = friendMaps.filter((fm) => hasSeen(fm, m.id)).length;
        if (f.overlap === "neither" && (iSaw || seenBy)) return false; // none of us
        if (f.overlap === "both" && !(iSaw && seenBy === friendMaps.length)) return false; // all of us
        if (f.overlap === "friend-only" && !(seenBy && !iSaw)) return false; // one of them, not me
        if (f.overlap === "me-only" && !(iSaw && !seenBy)) return false; // me, none of them
      }
    }
    return true;
  });

  const byTitle = (a, b) => a.t.localeCompare(b.t);
  const byYearDesc = (a, b) => b.ay - a.ay || byTitle(a, b);
  const rating = (map, id) => entryOf(map, id)?.rating || 0;
  const friendsAvg = (id) => {
    const rs = friendMaps.map((fm) => rating(fm, id)).filter(Boolean);
    return rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : 0;
  };
  const topCat = (m) => Math.min(...relevantNoms(m).map((n) => state.catIndex.get(n.c) + (n.w ? 0 : 0.5)));

  const sorters = {
    "year-desc": byYearDesc,
    "year-asc": (a, b) => a.ay - b.ay || byTitle(a, b),
    title: byTitle,
    "noms-desc": (a, b) => relevantNoms(b).length - relevantNoms(a).length || byYearDesc(a, b),
    "wins-desc": (a, b) =>
      relevantNoms(b).filter((n) => n.w).length - relevantNoms(a).filter((n) => n.w).length || byYearDesc(a, b),
    category: (a, b) => topCat(a) - topCat(b) || byYearDesc(a, b),
    genre: (a, b) => (a.g[0] || "~").localeCompare(b.g[0] || "~") || byTitle(a, b),
    runtime: (a, b) => (a.rt || 9999) - (b.rt || 9999) || byTitle(a, b),
    "my-rating": (a, b) => rating(state.mine, b.id) - rating(state.mine, a.id) || byYearDesc(a, b),
    "friend-rating": (a, b) => friendsAvg(b.id) - friendsAvg(a.id) || byYearDesc(a, b),
  };
  return list.sort(sorters[f.sort] || byYearDesc);
}

