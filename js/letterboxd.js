// Letterboxd import and export.
//
// Letterboxd has no open API (access is by application only, and there is no write
// access), so the two directions work through files:
//   In:  the ZIP (or its CSVs) from letterboxd.com/settings/data → seen, rating, review.
//   Out: a CSV in Letterboxd's import format (imdbID, Title, Year, Rating, Review)
//        for letterboxd.com/import.
// Everything runs in the browser; nothing is sent anywhere except the user's own
// Firestore writes for the films that change.

const REVIEW_MAX = 500; // matches firestore.rules
const IMPORT_MAX_BYTES = 1_000_000; // Letterboxd's importer limit per file

// ---------- CSV ----------

// RFC 4180 parser (quoted fields, "" escapes, newlines inside quotes). Returns objects keyed
// by the header row.
export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows.filter((r) => r.some((v) => v !== ""));
  if (!header) return [];
  const keys = header.map((h) => h.trim());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ""])));
}

// Letterboxd's importer asks for quotes inside a field to be escaped with a backslash.
const csvField = (value) => {
  const s = String(value ?? "");
  return /[",\n\r\\]/.test(s) ? `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"` : s;
};

// ---------- ZIP (export archives are small; read with the browser's own inflate) ----------

export async function readZip(buffer, wanted) {
  const bytes = new Uint8Array(buffer);
  const dv = new DataView(buffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("That file isn't a ZIP archive.");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = {};
  for (let n = 0; n < count && dv.getUint32(p, true) === 0x02014b50; n++) {
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!wanted.includes(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    if (method === 0) out[name] = new TextDecoder().decode(data);
    else if (method === 8) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      out[name] = await new Response(stream).text();
    }
  }
  return out;
}

// ---------- Reading an export ----------

const EXPORT_FILES = ["watched.csv", "ratings.csv", "reviews.csv", "diary.csv"];

// Which export file a CSV is, from its columns (for people who upload CSVs, not the ZIP).
function kindOf(rows, fileName) {
  const base = fileName.toLowerCase().split("/").pop();
  if (EXPORT_FILES.includes(base)) return base;
  const cols = Object.keys(rows[0] || {});
  if (cols.includes("Review")) return "reviews.csv";
  if (cols.includes("Rewatch")) return "diary.csv";
  if (cols.includes("Rating")) return "ratings.csv";
  if (cols.includes("Name")) return "watched.csv";
  return null;
}

// Files → { "watched.csv": rows, ... }. Accepts the export ZIP and/or its CSVs.
export async function readExportFiles(files) {
  const tables = {};
  for (const file of files) {
    if (/\.zip$/i.test(file.name) || file.type.includes("zip")) {
      const texts = await readZip(await file.arrayBuffer(), EXPORT_FILES);
      for (const [name, text] of Object.entries(texts)) tables[name] = parseCsv(text);
    } else {
      const rows = parseCsv(await file.text());
      const kind = kindOf(rows, file.name);
      if (kind) tables[kind] = rows;
    }
  }
  if (!Object.keys(tables).length) {
    throw new Error("No Letterboxd data found. Choose the ZIP from Letterboxd's Export your data, or the CSVs inside it.");
  }
  return tables;
}

// Letterboxd reviews may carry a few HTML tags; Nominated stores plain text.
function plainText(html) {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .trim();
}

// Letterboxd rates 0.5–5 in half stars; Nominated uses whole stars 1–5. Halves round up.
export const toStars = (value) => {
  const n = parseFloat(value);
  return n > 0 ? Math.min(5, Math.max(1, Math.round(n))) : 0;
};

// One record per film: { name, year, rating, review } (rating 0 = unrated).
export function collectFilms(tables) {
  const films = new Map();
  const film = (r) => {
    // Diary and review rows link to the entry, not the film, so key on title + year.
    const key = `${r.Name}|${r.Year}`;
    if (!films.has(key)) films.set(key, { name: r.Name, year: parseInt(r.Year, 10), rating: 0, ratingDate: "", review: "", reviewDate: "" });
    return films.get(key);
  };
  const when = (r) => r["Watched Date"] || r.Date || "";
  for (const r of tables["watched.csv"] || []) if (r.Name) film(r);
  // The diary keeps the rating given on each watch; ratings.csv has the current one and wins.
  for (const r of tables["diary.csv"] || []) {
    if (!r.Name) continue;
    const f = film(r);
    const stars = toStars(r.Rating);
    if (stars && when(r) >= f.ratingDate) Object.assign(f, { rating: stars, ratingDate: when(r) });
  }
  for (const r of tables["ratings.csv"] || []) {
    if (!r.Name) continue;
    const f = film(r);
    const stars = toStars(r.Rating);
    if (stars) Object.assign(f, { rating: stars, ratingDate: "9999" });
  }
  for (const r of tables["reviews.csv"] || []) {
    if (!r.Name) continue;
    const f = film(r);
    const text = plainText(r.Review || "");
    if (text && when(r) >= f.reviewDate) Object.assign(f, { review: text, reviewDate: when(r) });
    if (!f.rating && toStars(r.Rating)) f.rating = toStars(r.Rating);
  }
  return [...films.values()];
}

// ---------- Matching to Nominated's films (Letterboxd exports carry no IMDb ids) ----------

export const titleKey = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/^(the|a|an) /, "")
    .replace(/[^a-z0-9]+/g, "");

export function buildIndex(movies) {
  const index = new Map();
  for (const m of movies) {
    const k = `${titleKey(m.t)}|${m.y}`;
    if (!index.has(k)) index.set(k, []);
    index.get(k).push(m.id);
  }
  return index;
}

// Exact title + year first, then a year either side (release years differ between
// databases for festival and late-year films). Ambiguous titles are skipped.
export function matchFilm(index, name, year) {
  const t = titleKey(name || "");
  if (!t || !year) return null;
  for (const y of [year, year - 1, year + 1]) {
    const ids = index.get(`${t}|${y}`);
    if (ids?.length === 1) return ids[0];
    if (ids?.length > 1) return null;
  }
  return null;
}

// What an import would change. `mine` is the user's current Map(id -> entry).
export function planImport(films, movies, mine, { overwrite = false } = {}) {
  const index = buildIndex(movies);
  const changes = [];
  const seenIds = new Set();
  let matched = 0;
  let truncated = 0;
  for (const f of films) {
    const id = matchFilm(index, f.name, f.year);
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    matched++;
    const cur = mine.get(id) || { seen: false, rating: 0, review: "" };
    let review = f.review;
    if (review.length > REVIEW_MAX) {
      review = review.slice(0, REVIEW_MAX - 1).trimEnd() + "…";
      truncated++;
    }
    const next = {
      seen: true,
      rating: f.rating && (overwrite || !cur.rating) ? f.rating : cur.rating || 0,
      review: review && (overwrite || !cur.review) ? review : cur.review || "",
    };
    if (next.seen !== Boolean(cur.seen) || next.rating !== (cur.rating || 0) || next.review !== (cur.review || "")) {
      changes.push({ id, entry: next, newSeen: !cur.seen, newRating: next.rating !== (cur.rating || 0), newReview: next.review !== (cur.review || "") });
    }
  }
  return {
    total: films.length,
    matched,
    truncated,
    changes,
    seen: changes.filter((c) => c.newSeen).length,
    ratings: changes.filter((c) => c.newRating).length,
    reviews: changes.filter((c) => c.newReview).length,
  };
}

// ---------- Export in Letterboxd's import format ----------

// Returns one or more CSV strings, each under Letterboxd's 1 MB limit.
export function buildExportCsv(mine, byId, { reviews = true } = {}) {
  const header = "imdbID,Title,Year,Rating,Review";
  const rows = [];
  for (const [id, e] of mine) {
    const m = byId.get(id);
    if (!m || !e.seen) continue;
    rows.push([id, m.t, m.y, e.rating || "", reviews ? e.review || "" : ""].map(csvField).join(","));
  }
  const files = [];
  let current = [header];
  let size = header.length + 1;
  for (const row of rows) {
    const bytes = new TextEncoder().encode(row).length + 1;
    if (size + bytes > IMPORT_MAX_BYTES && current.length > 1) {
      files.push(current.join("\n") + "\n");
      current = [header];
      size = header.length + 1;
    }
    current.push(row);
    size += bytes;
  }
  if (current.length > 1) files.push(current.join("\n") + "\n");
  return { files, count: rows.length };
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Settings panel ----------

// ctx: { uid, movies, byId, mine: () => Map, saveEntries: (uid, changes) => Promise, toast, esc, plural }
export function mountLetterboxdPanel(el, ctx) {
  const { esc, plural } = ctx;
  el.innerHTML = `
    <section class="panel letterboxd">
      <h2>Letterboxd</h2>
      <p class="muted">Letterboxd doesn't offer an open API, so syncing works through its own export and import files.
        Only nominated films carry over, since Nominated tracks only those.</p>

      <h3>Bring in from Letterboxd</h3>
      <ol class="steps">
        <li>On Letterboxd, open <a href="https://letterboxd.com/settings/data/" target="_blank" rel="noopener">Settings → Data</a> and choose <strong>Export your data</strong>.</li>
        <li>Choose the ZIP it downloads here (or the CSVs inside it).</li>
      </ol>
      <div class="row">
        <label class="btn" for="lb-file">Choose Letterboxd export…</label>
        <input type="file" id="lb-file" accept=".zip,.csv,application/zip,text/csv" multiple hidden>
        <label class="choice"><input type="checkbox" id="lb-overwrite"> Replace ratings and reviews I already have here</label>
      </div>
      <div id="lb-preview" class="lb-preview" aria-live="polite"></div>

      <h3>Send to Letterboxd</h3>
      <p class="muted" style="margin-top:0">Download your seen films as a CSV, then upload it at
        <a href="https://letterboxd.com/import/" target="_blank" rel="noopener">letterboxd.com/import</a>.
        Films are matched by IMDb id, and you can review the matches there before importing.</p>
      <div class="row">
        <button type="button" class="btn" id="lb-export">Download CSV for Letterboxd</button>
        <label class="choice"><input type="checkbox" id="lb-reviews" checked> Include reviews</label>
      </div>
      <p class="muted small-note">Letterboxd adds each imported review as a new one, so leave reviews out for films you've already reviewed there.</p>
    </section>`;

  const preview = el.querySelector("#lb-preview");
  const fileInput = el.querySelector("#lb-file");
  const overwrite = el.querySelector("#lb-overwrite");
  let films = null;

  const showPlan = () => {
    if (!films) return;
    const plan = planImport(films, ctx.movies, ctx.mine(), { overwrite: overwrite.checked });
    const parts = [
      plan.seen && `mark ${plural(plan.seen, "film")} as seen`,
      plan.ratings && `set ${plural(plan.ratings, "rating")}`,
      plan.reviews && `add ${plural(plan.reviews, "review")}`,
    ].filter(Boolean);
    preview.innerHTML = `
      <p>Found ${plural(plan.total, "film")} in your Letterboxd export, <strong>${plan.matched.toLocaleString()}</strong> of them nominated films.</p>
      ${
        plan.changes.length
          ? `<p>Importing will ${esc(parts.join(", "))}. Nothing here is unmarked or deleted.</p>
             ${plan.truncated ? `<p class="muted">${plural(plan.truncated, "review")} longer than ${REVIEW_MAX} characters will be shortened.</p>` : ""}
             <div class="row"><button type="button" class="btn primary" id="lb-import">Import ${plural(plan.changes.length, "film")}</button>
             <button type="button" class="btn" id="lb-cancel">Cancel</button></div>`
          : `<p class="muted">Everything is already up to date here.</p>`
      }`;
    const go = preview.querySelector("#lb-import");
    if (!go) return;
    preview.querySelector("#lb-cancel").onclick = reset;
    go.onclick = async () => {
      go.disabled = true;
      go.textContent = "Importing…";
      try {
        await ctx.saveEntries(ctx.uid, plan.changes);
        ctx.toast(`Imported ${plural(plan.changes.length, "film")} from Letterboxd`);
        preview.innerHTML = `<p>Done. ${plural(plan.changes.length, "film")} updated. <a href="#/me">See My Movies</a></p>`;
        films = null;
      } catch (err) {
        console.error(err);
        go.disabled = false;
        go.textContent = "Try again";
        ctx.toast("Import stopped partway. Try again to finish; films already done are kept.");
      }
    };
  };

  const reset = () => {
    films = null;
    fileInput.value = "";
    preview.innerHTML = "";
  };

  fileInput.onchange = async () => {
    if (!fileInput.files.length) return;
    preview.innerHTML = `<p class="muted">Reading…</p>`;
    try {
      films = collectFilms(await readExportFiles([...fileInput.files]));
      showPlan();
    } catch (err) {
      console.error(err);
      films = null;
      preview.innerHTML = `<p class="error">${esc(err.message || "Couldn't read that file.")}</p>`;
    }
  };
  overwrite.onchange = showPlan;

  el.querySelector("#lb-export").onclick = () => {
    const { files, count } = buildExportCsv(ctx.mine(), ctx.byId, { reviews: el.querySelector("#lb-reviews").checked });
    if (!count) {
      ctx.toast("Mark some films as seen first");
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    files.forEach((text, i) => download(`nominated-letterboxd-${stamp}${files.length > 1 ? `-${i + 1}` : ""}.csv`, text));
    ctx.toast(`Downloaded ${plural(count, "film")} for Letterboxd`);
  };
}
