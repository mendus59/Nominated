const PAGE_SIZE = { cards: 60, compact: 200 };
export const LAYOUT_KEY = "oscarTracker.layout";

export function loadLayout() {
  try {
    return localStorage.getItem(LAYOUT_KEY) === "compact" ? "compact" : "cards";
  } catch {
    return "cards";
  }
}

export const DEFAULT_FILTERS = {
  q: "",
  category: [], // "cat:<CATEGORY>" or "class:<CLASS>" values; any match counts
  genre: [], // any match counts
  from: "",
  to: "",
  result: "all",
  status: "all",
  friends: [], // uids of friends being compared (at most MAX_COMPARE)
  overlap: "any",
  sort: "year-desc",
};

// Filters a user can save as their defaults (search text and friend comparison aren't).
// Comparing reads each selected friend's whole seen list (one Firestore read per film they've
// marked; the free tier is 50,000 reads/day for the whole project), and each compared friend
// adds a mark to every card. Five keeps both bounded. See README → Comparing with friends.
export const MAX_COMPARE = 5;
export const FRIEND_DATA_TTL = 10 * 60_000; // reuse a loaded friend list for 10 minutes

export const SAVED_FILTER_KEYS = ["category", "genre", "from", "to", "result", "status", "sort"];
export const SORTS = [
  ["year-desc", "Year (newest first)"],
  ["year-asc", "Year (oldest first)"],
  ["title", "Title (A–Z)"],
  ["category", "Award category"],
  ["genre", "Genre"],
  ["noms-desc", "Most nominations"],
  ["wins-desc", "Most wins"],
  ["runtime", "Runtime (shortest)"],
  ["my-rating", "My rating"],
  ["friend-rating", "Friends' rating"],
];

export const state = {
  movies: [],
  byId: new Map(),
  categories: [],
  catIndex: new Map(),
  classes: [],
  genres: [],
  minYear: 1927,
  maxYear: new Date().getFullYear(),

  user: null,
  profile: null,
  mine: new Map(), // movieId -> { seen, rating, review, updatedAt }
  friends: [], // uids
  friendProfiles: new Map(),
  friendMovies: new Map(), // uid -> Map(movieId -> entry), loaded on demand (comparing / profile)
  friendLoadedAt: new Map(), // uid -> time the list above was fetched
  friendEntries: new Map(), // "uid/movieId" -> entry or null, single-film lookups from the details dialog
  incoming: [],
  outgoing: [],
  settings: null, // { filters, layout } saved to the signed-in user's account
  schedule: [], // data/schedule.json editions (upcoming dates and automation progress)
  generated: null, // movies.json build time, used to spot live updates

  filters: { ...DEFAULT_FILTERS },
  layout: loadLayout(), // "cards" or "compact" (one line per film)
  shown: 0,
};
export const pageSize = () => PAGE_SIZE[state.layout];
state.shown = pageSize();

export const subs = { user: [] };

