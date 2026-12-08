import { state } from "./state.js";

// ---------- Helpers ----------

export const $ = (sel, root = document) => root.querySelector(sel);
export const view = $("#view");

export const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const normalize = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export const ordinal = (n) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

export const plural = (n, word, pluralWord = word + "s") => `${n.toLocaleString()} ${n === 1 ? word : pluralWord}`;

const CATEGORY_LABELS = {
  "BEST PICTURE": "Best Picture",
  DIRECTING: "Best Director",
  "ACTOR IN A LEADING ROLE": "Best Actor",
  "ACTRESS IN A LEADING ROLE": "Best Actress",
  "ACTOR IN A SUPPORTING ROLE": "Supporting Actor",
  "ACTRESS IN A SUPPORTING ROLE": "Supporting Actress",
  "WRITING (Original Screenplay)": "Original Screenplay",
  "WRITING (Adapted Screenplay)": "Adapted Screenplay",
  "WRITING (Original Story)": "Original Story",
  "ANIMATED FEATURE FILM": "Animated Feature",
  "INTERNATIONAL FEATURE FILM": "International Feature",
  "DOCUMENTARY (Feature)": "Documentary Feature",
  "DOCUMENTARY (Short Subject)": "Documentary Short",
  "MUSIC (Original Score)": "Original Score",
  "MUSIC (Original Song)": "Original Song",
  "SHORT FILM (Animated)": "Animated Short",
  "SHORT FILM (Live Action)": "Live Action Short",
  "ART DIRECTION": "Production Design",
  "ART DIRECTION (Black-and-White)": "Art Direction (Black-and-White)",
  "ART DIRECTION (Color)": "Art Direction (Color)",
  "SOUND MIXING": "Sound",
};
const SMALL_WORDS = new Set(["and", "of", "in", "a", "the", "or", "for"]);

export function catLabel(cat) {
  if (CATEGORY_LABELS[cat]) return CATEGORY_LABELS[cat];
  let first = true;
  return cat.replace(/[A-Z][A-Z.&'-]+|[A-Z]\b/g, (word) => {
    const lower = word.toLowerCase();
    const out = !first && SMALL_WORDS.has(lower) ? lower : word[0] + lower.slice(1);
    first = false;
    return out;
  });
}

export const entryOf = (map, id) => map?.get(id);
export const hasSeen = (map, id) => Boolean(map?.get(id)?.seen);

function initials(name) {
  return (name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
}

export function avatar(profile, cls = "") {
  if (profile?.photoURL) {
    return `<img class="avatar ${cls}" src="${esc(profile.photoURL)}" alt="" referrerpolicy="no-referrer">`;
  }
  return `<span class="avatar ${cls}" aria-hidden="true">${esc(initials(profile?.displayName))}</span>`;
}

export function stars(rating) {
  if (!rating) return "";
  return `<span class="stars" aria-label="${rating} out of 5 stars">${"★".repeat(rating)}<span class="off">${"★".repeat(5 - rating)}</span></span>`;
}

// Posters come from TMDB's image CDN (paths are added to movies.json by scripts/fetch_tmdb.py).
const POSTER_BASE = "https://image.tmdb.org/t/p/";

function posterPlaceholder(m, cls) {
  const letter = m.t.replace(/^(the|a|an)\s+/i, "").trim().charAt(0).toUpperCase() || "?";
  return `<span class="poster placeholder ${cls}" aria-hidden="true">${esc(letter)}</span>`;
}

export function posterHtml(m, size, cls = "") {
  if (!m.p || !/^\/[\w.-]+$/.test(m.p)) return posterPlaceholder(m, cls);
  return `<img class="poster ${cls}" src="${POSTER_BASE}${size}${m.p}" alt="" loading="lazy" decoding="async"
    data-id="${m.id}" data-cls="${cls}" width="154" height="231">`;
}

// A poster that fails to load is swapped for the lettered placeholder.
document.addEventListener(
  "error",
  (e) => {
    const img = e.target;
    if (img.tagName !== "IMG" || !img.classList.contains("poster")) return;
    const m = state.byId.get(img.dataset.id);
    if (m) img.outerHTML = posterPlaceholder(m, img.dataset.cls);
  },
  true,
);

let toastTimer;
export function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

export function friendName(uid) {
  return state.friendProfiles.get(uid)?.displayName || "Friend";
}

