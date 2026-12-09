import { state } from "./state.js";
import { catLabel, normalize } from "./util.js";

// ---------- Watch party ballots: nominees, points and scores ----------
//
// Everything here comes from data/movies.json (nominees and winners, kept current by the
// awards automation) and data/schedule.json (dates). Pools store only names, points and picks.

const HOUR = 3_600_000;

// The ceremony a new pool is for: the next one that hasn't finished yet.
export function upcomingEdition(now = new Date()) {
  return state.schedule
    .filter((e) => e.ceremony && !e.winnersComplete && ceremonyTime(e) > now - 12 * HOUR)
    .sort((a, b) => a.edition - b.edition)[0] || null;
}

export const scheduleFor = (edition) => state.schedule.find((e) => e.edition === edition) || null;

// When the show starts. The schedule has the exact time; failing that, 5 PM Pacific.
export function ceremonyTime(e) {
  if (e?.ceremonyAt) return new Date(e.ceremonyAt);
  if (e?.ceremony) return new Date(`${e.ceremony}T17:00:00-08:00`);
  return null;
}

// Earlier ceremonies a pool can replay, newest first: [{ edition, year }] where year is the
// film year (e.g. the 98th honored 2025 films).
export function pastEditions() {
  const years = new Map();
  for (const m of state.movies) for (const n of m.n) if (!years.has(n.cer)) years.set(n.cer, String(n.ay).slice(0, 4));
  const next = upcomingEdition()?.edition ?? Infinity;
  return [...years].filter(([e]) => e < next).sort((a, b) => b[0] - a[0]).map(([edition, year]) => ({ edition, year }));
}

export const filmYear = (edition) => pastEditions().find((p) => p.edition === edition)?.year ?? "";

// A pool for an earlier ceremony; its results are revealed by the organizer, not the show.
export const isPast = (pool) => Boolean(pool?.past);
export const revealed = (pool, now = new Date()) => Boolean(pool?.locksAt && now >= pool.locksAt);
// Far enough ahead that a past pool's picks stay open until the organizer reveals the results.
export const NOT_REVEALED = new Date("2100-01-01T00:00:00Z");

// The ballot as the pool sees it: in a past pool with hidden winners, nobody has won yet
// until the results are revealed.
export function visibleBallot(pool, now = new Date()) {
  const ballot = ballotFor(pool.edition);
  if (!isPast(pool) || pool.showWinners || revealed(pool, now)) return ballot;
  return ballot.map((c) => ({ ...c, winners: new Set(), nominees: c.nominees.map((n) => ({ ...n, won: false })) }));
}

// Points per category. Bigger awards are worth more; the organizer can change any of them.
export function defaultPoints(cat) {
  if (cat === "BEST PICTURE") return 10;
  if (cat === "DIRECTING") return 7;
  if (/^(ACTOR|ACTRESS)/.test(cat)) return 6;
  if (/^WRITING/.test(cat)) return 5;
  if (/FEATURE/.test(cat)) return 4;
  if (/SHORT/.test(cat)) return 2;
  return 3;
}
export const MAX_POINTS = 50;

export const pointsFor = (pool, cat) => {
  const p = pool?.points?.[cat];
  return Number.isInteger(p) ? p : defaultPoints(cat);
};

// What a nominee is called on the ballot: the person for acting and directing, the song for
// Original Song, otherwise the film.
function nomineeLabel(cat, m, n) {
  if (/^(ACTOR|ACTRESS)|^DIRECTING$/.test(cat) && n.who) return { main: n.who, sub: m.t };
  if (cat === "MUSIC (Original Song)" && n.d) return { main: `“${n.d}”`, sub: m.t };
  if (cat === "INTERNATIONAL FEATURE FILM" && n.who) return { main: m.t, sub: n.who };
  return { main: m.t, sub: "" };
}

const slug = (s) => normalize(s || "").replace(/[^a-z0-9]+/g, "").slice(0, 16);

// The ballot for one ceremony: [{ name, label, nominees: [{ key, main, sub, won }], winners }],
// in the usual award order. Empty until that year's nominations are in movies.json.
// A pick is stored as the nominee's key: the IMDb id, plus the person or song when one film
// has more than one nominee in the category (e.g. two supporting actors).
const ballotCache = new Map();
export function ballotFor(edition) {
  const cacheKey = `${edition}@${state.generated}`;
  if (ballotCache.has(cacheKey)) return ballotCache.get(cacheKey);
  const cats = new Map();
  for (const m of state.movies) {
    for (const n of m.n) {
      if (n.cer !== edition) continue;
      if (!cats.has(n.c)) cats.set(n.c, []);
      cats.get(n.c).push({ m, n });
    }
  }
  const ballot = [];
  for (const [name, entries] of cats) {
    if (entries.length < 2) continue; // honorary awards aren't voted on
    const perFilm = new Map();
    entries.forEach(({ m }) => perFilm.set(m.id, (perFilm.get(m.id) || 0) + 1));
    const nominees = entries.map(({ m, n }) => ({
      key: perFilm.get(m.id) > 1 ? `${m.id}~${slug(n.d || n.who)}` : m.id,
      movieId: m.id,
      ...nomineeLabel(name, m, n),
      won: Boolean(n.w),
    }));
    nominees.sort((a, b) => a.main.localeCompare(b.main));
    ballot.push({
      name,
      label: catLabel(name),
      nominees,
      winners: new Set(nominees.filter((x) => x.won).map((x) => x.key)),
    });
  }
  ballot.sort((a, b) => (state.catIndex.get(a.name) ?? 999) - (state.catIndex.get(b.name) ?? 999));
  ballotCache.clear();
  ballotCache.set(cacheKey, ballot);
  return ballot;
}

// The categories to set points for before nominations are out: last year's.
export function templateCategories(edition) {
  for (let e = edition; e > edition - 3; e--) {
    const b = ballotFor(e);
    if (b.length) return b.map((c) => c.name);
  }
  return [];
}

// Voting is open once nominations are in, and closes per category when its winner is
// announced (or for every category when the show starts, if the organizer chose that).
export function votingState(pool, ballot, now = new Date()) {
  const started = pool.locksAt && now >= pool.locksAt;
  if (isPast(pool)) return started ? { open: false, reason: "revealed" } : { open: true };
  if (!ballot.length) return { open: false, reason: "nominations" };
  if (pool.mode === "start" && started) return { open: false, reason: "started" };
  return { open: true };
}

export function categoryClosed(pool, cat, now = new Date()) {
  if (isPast(pool)) return revealed(pool, now);
  if (cat.winners.size) return true;
  if (pool.closed?.[cat.name]) return true;
  return pool.mode === "start" && pool.locksAt && now >= pool.locksAt;
}

// { points, correct, decided, possible } for one member's picks.
export function score(pool, ballot, picks = {}) {
  let points = 0;
  let correct = 0;
  let decided = 0;
  let possible = 0;
  for (const cat of ballot) {
    const worth = pointsFor(pool, cat.name);
    if (cat.winners.size) {
      decided++;
      if (cat.winners.has(picks[cat.name])) {
        points += worth;
        correct++;
      }
    } else if (picks[cat.name]) {
      possible += worth;
    }
  }
  return { points, correct, decided, possible: points + possible };
}
