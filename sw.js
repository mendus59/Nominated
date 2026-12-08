// Service worker: lets Nominated open and browse offline, and makes it installable.
//
// Everything is network-first, so online visitors always get the latest deploy (and live
// nominations/winners). Responses are kept in a cache and used only when the network fails.
// Accounts need Firebase, so offline you can browse but not sign in or save.

const CACHE = "nominated-v1";

// The app shell and data, fetched on install so the first offline visit works.
// tests/e2e/offline.spec.js fails if a module is missing here.
const PRECACHE = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/styles.css",
  "js/app.js",
  "js/auth-modal.js",
  "js/ballot.js",
  "js/browse.js",
  "js/data.js",
  "js/details.js",
  "js/filters.js",
  "js/firebase-config.js",
  "js/firebase.js",
  "js/friends.js",
  "js/header.js",
  "js/letterboxd.js",
  "js/live.js",
  "js/pools.js",
  "js/print-ballot.js",
  "js/profiles.js",
  "js/router.js",
  "js/session.js",
  "js/settings.js",
  "js/state.js",
  "js/util.js",
  "data/movies.json",
  "data/schedule.json",
  "icons/icon-192.png",
];

// Cross-origin files worth keeping for offline use (the Firebase SDK and fonts).
const CACHEABLE_HOSTS = ["www.gstatic.com", "fonts.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin && !CACHEABLE_HOSTS.includes(url.hostname)) return;
  if (url.hostname === "www.gstatic.com" && !url.pathname.startsWith("/firebasejs/")) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request, { ignoreSearch: true });
        if (cached) return cached;
        if (request.mode === "navigate") return caches.match("index.html");
        throw new Error("offline and not cached");
      }),
  );
});
