// Cache-first, everything precached, so an overnight reload with no network still loads.
// Bump CACHE whenever any listed file changes. SHEEP_FORMAT "svg" switches back to the fallback art.
const CACHE = "alarm-v49";
const SHEEP_FORMAT = "webp"; // must match SHEEP_FORMAT in app.js (test.js checks)
const STATES = ["tier1", "tier2", "tier3", "tier4", "ringing", "task", "snooze", "stopped", "cantring"];
const sheepFiles = s => SHEEP_FORMAT === "svg" ? [s + ".svg"] : [s + ".webp", s + "-still.webp"];
const FILES = [
  "./", "index.html", "style.css", "countdown.js", "logic.js", "lines.js", "alarm.js", "tasks.js", "app.js",
  "manifest.webmanifest", "img/sheepalin-icon-192.png", "img/sheepalin-icon-512.png", "img/fence.webp", "img/moon.webp", "img/hill.webp",
  "fonts/nunito-latin-var.woff2", "fonts/dm-sans-latin-var.woff2",
  ...(SHEEP_FORMAT === "webp" ? ["img/sheep/tier1-frames.webp", "img/sheep/tier2-frames.webp"] : []),
  ...STATES.flatMap(sheepFiles).map(f => "img/sheep/" + f),
];

self.addEventListener("install", e => {
  // cache: "reload" so a new version never precaches stale files from the HTTP cache
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith("alarm-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
