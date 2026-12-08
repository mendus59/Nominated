import * as fb from "./firebase.js";
import { DEFAULT_FILTERS, SAVED_FILTER_KEYS, state } from "./state.js";
import { $, esc, plural, toast, view } from "./util.js";
import { RESULT_OPTIONS, STATUS_OPTIONS, applyDefaults, categoryPicker, genrePicker, sanitizeFilters, sortOptions, yearRange } from "./filters.js";
import { signedOutPage } from "./profiles.js";
import { mountLetterboxdPanel } from "./letterboxd.js";

// ---------- Settings ----------

export function renderSettings() {
  if (!state.user) {
    view.innerHTML = signedOutPage("Settings", "Sign in to save your default filters and view, and to import from Letterboxd.");
    return;
  }
  const saved = { ...DEFAULT_FILTERS, ...state.settings?.filters };
  const layout = state.settings?.layout || state.layout;

  view.innerHTML = `
    <div class="page-head"><div>
      <h1>Settings</h1>
      <p class="muted">Choose how Browse looks when you open the site. These are saved to your account and apply on every device.</p>
    </div></div>

    <form id="settings-form" class="settings">
      <section class="panel">
        <h2>Default view</h2>
        <div class="choice-row">
          <label class="choice"><input type="radio" name="layout" value="cards"> ▦ Cards <span class="muted">— details and award tags for each film</span></label>
          <label class="choice"><input type="radio" name="layout" value="compact"> ☰ Compact <span class="muted">— one line per film, grouped by year</span></label>
        </div>
      </section>

      <section class="panel">
        <h2>Default search</h2>
        <p class="muted" style="margin-top:0">Browse starts with these filters, and "Reset to my defaults" returns to them.</p>
        <div class="filters flat">
          <div id="settings-category"></div>
          <div id="settings-genre"></div>
          <label class="field">Result<select name="result">${RESULT_OPTIONS}</select></label>
          ${yearRange(saved)}
          <label class="field">My status<select name="status">${STATUS_OPTIONS}</select></label>
          <label class="field">Sort by<select name="sort">${sortOptions({ includeFriend: false })}</select></label>
        </div>
        <div class="row" style="margin-top:12px">
          <button type="button" class="btn small" id="use-current">Copy my current Browse filters</button>
          <button type="button" class="btn small" id="use-app-defaults">Reset to app defaults</button>
        </div>
      </section>

      <div class="row">
        <button type="submit" class="btn primary">Save settings</button>
        <span class="muted" id="settings-status"></span>
      </div>
    </form>
    <div id="letterboxd-panel"></div>`;

  mountLetterboxdPanel($("#letterboxd-panel"), {
    uid: state.user.uid,
    movies: state.movies,
    byId: state.byId,
    mine: () => state.mine,
    saveEntries: fb.saveMovieEntries,
    toast,
    esc,
    plural,
  });

  const form = $("#settings-form");
  const pickers = {
    category: categoryPicker($("#settings-category"), saved.category),
    genre: genrePicker($("#settings-genre"), saved.genre),
  };
  const fill = (filters, layoutValue) => {
    for (const key of SAVED_FILTER_KEYS) {
      const value = filters[key] ?? DEFAULT_FILTERS[key];
      if (pickers[key]) pickers[key].set(value);
      else form.elements[key].value = value;
    }
    form.querySelector(`[name="layout"][value="${layoutValue}"]`).checked = true;
  };
  fill(saved, layout);

  $("#use-current").onclick = () => fill({ ...DEFAULT_FILTERS, ...sanitizeFilters(state.filters) }, state.layout);
  $("#use-app-defaults").onclick = () => fill(DEFAULT_FILTERS, "cards");

  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type="submit"]');
    const raw = Object.fromEntries(SAVED_FILTER_KEYS.map((k) => [k, pickers[k] ? pickers[k].get() : form.elements[k].value]));
    const settings = { filters: sanitizeFilters(raw), layout: form.elements.layout.value };
    btn.disabled = true;
    try {
      await fb.saveSettings(state.user.uid, settings);
      state.settings = settings;
      applyDefaults();
      toast("Settings saved");
      $("#settings-status").innerHTML = `Saved. <a href="#/browse">Go to Browse</a>`;
    } catch (err) {
      console.error(err);
      toast("Couldn't save settings — please try again");
    } finally {
      btn.disabled = false;
    }
  };
}

