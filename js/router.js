import { renderAccount } from "./header.js";
import { renderBrowse, renderCompareBox, renderList, renderStatusFilter } from "./browse.js";
import { renderFriendSections, renderFriends } from "./friends.js";
import { renderMe, renderUser } from "./profiles.js";
import { renderSettings } from "./settings.js";
import { refreshPool, renderJoin, renderPool, renderPools } from "./pools.js";

// ---------- Router ----------

const routes = {
  browse: renderBrowse,
  friends: renderFriends,
  me: renderMe,
  user: renderUser,
  settings: renderSettings,
  pools: renderPools,
  pool: renderPool,
  join: renderJoin,
};

export function currentRoute() {
  const [name, arg] = location.hash.replace(/^#\/?/, "").split("/");
  return { name: routes[name] ? name : "browse", arg };
}

export function route() {
  const { name, arg } = currentRoute();
  const tab = name === "pool" || name === "join" ? "pools" : name;
  document.querySelectorAll("#main-nav a").forEach((a) => a.classList.toggle("active", a.dataset.route === tab));
  routes[name](arg);
}

// Re-render whatever is on screen after data changes, without clobbering inputs.
export function refresh() {
  renderAccount();
  const { name, arg } = currentRoute();
  if (name === "browse") {
    renderCompareBox();
    renderStatusFilter();
    renderList();
  } else if (name === "friends") {
    renderFriendSections();
  } else if (name === "pool") {
    refreshPool();
  } else if (!["settings", "pools", "join"].includes(name)) {
    // (Settings and pool forms are left alone so live updates don't wipe unsaved changes.)
    routes[name](arg);
  }
}

