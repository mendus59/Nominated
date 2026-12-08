import { state } from "./state.js";
import { $, normalize } from "./util.js";
import { resetSelectedCache } from "./filters.js";

// ---------- Data ----------

// "no-cache" revalidates with the server each time (cheap 304s), so updates published on
// nominations morning and ceremony night show up without waiting for the browser cache.
export async function fetchJson(path) {
  const res = await fetch(path, { cache: "no-cache" });
  if (!res.ok) throw new Error(`Couldn't load ${path} (${res.status})`);
  return res.json();
}

export async function loadMovies() {
  applyData(await fetchJson("data/movies.json"));
}

export async function loadSchedule() {
  try {
    state.schedule = (await fetchJson("data/schedule.json")).editions || [];
  } catch {
    state.schedule = [];
  }
}

export function applyData(data) {
  state.generated = data.generated;
  state.classes = data.classes;
  state.categories = data.categories;
  state.catIndex = new Map(data.categories.map((c, i) => [c.name, i]));
  state.byId = new Map();
  resetSelectedCache();

  const genreCounts = new Map();
  for (const m of data.movies) {
    m.wins = m.n.filter((n) => n.w).length;
    m.cer = m.n[0].cer;
    const text = [m.t, ...m.n.flatMap((n) => [n.who, n.d])].filter(Boolean).join(" ");
    m._search = normalize(text);
    m.g.forEach((g) => genreCounts.set(g, (genreCounts.get(g) || 0) + 1));
    state.byId.set(m.id, m);
  }
  state.movies = data.movies;
  state.genres = [...genreCounts].sort((a, b) => a[0].localeCompare(b[0]));
  state.minYear = Math.min(...data.movies.map((m) => m.ay));
  state.maxYear = Math.max(...data.movies.map((m) => m.ay));
  const generated = new Date(data.generated);
  $("#data-date").textContent = `Data updated ${isNaN(generated) ? data.generated : generated.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}`;
}

