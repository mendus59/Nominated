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

main();
