import * as fb from "./firebase.js";
import { $, esc, view } from "./util.js";
import { loadMovies, loadSchedule } from "./data.js";
import { route } from "./router.js";
import { renderAccount } from "./header.js";
import { accountsOffMessage } from "./profiles.js";
import { onUser } from "./session.js";
import { LIVE_POLL_MS, checkForUpdates, renderTopStrip } from "./live.js";

// ---------- Boot ----------

async function main() {
  const notice = $("#config-notice");
  notice.hidden = fb.isConfigured;
  if (fb.unavailable) notice.textContent = accountsOffMessage();
  try {
    await Promise.all([loadMovies(), loadSchedule()]);
  } catch (err) {
    view.innerHTML = `<p class="empty">${esc(err.message)}</p>`;
    return;
  }
  renderTopStrip();
  setInterval(checkForUpdates, LIVE_POLL_MS);
  document.addEventListener("visibilitychange", () => !document.hidden && checkForUpdates());
  window.addEventListener("hashchange", route);
  route();
  renderAccount();
  fb.onAuth(onUser);
}

// Offline support and installing as an app (see sw.js). Only on the real site, or on
// localhost with ?sw, so local development never serves stale files.
function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  if (local ? !new URLSearchParams(location.search).has("sw") : location.protocol !== "https:") return;
  navigator.serviceWorker.register("sw.js").catch((err) => console.warn("Service worker failed", err));
}

main();
registerServiceWorker();
