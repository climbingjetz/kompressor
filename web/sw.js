// Macht die App offline nutzbar. "__STAND__" ersetzt GitHub beim Veröffentlichen, dadurch bemerkt der Browser jede neue Version.
const CACHE = "kompressor-__STAND__";
const DATEIEN = ["./", "./index.html", "./style.css", "./app.js", "./manifest.webmanifest", "./icon.svg", "./icon-180.png", "./icon-512.png",
  "./js/db.js", "./js/modell.js", "./js/daten.js", "./js/google.js", "./js/sync.js", "./js/standard.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(DATEIEN.map((d) => new Request(d, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  // Nur eigene alte Stände löschen: Die Burgen-App teilt sich den Speicher mit uns
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith("kompressor-") && n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
