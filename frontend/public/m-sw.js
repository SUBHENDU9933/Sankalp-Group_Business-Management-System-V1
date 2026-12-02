/* Sankalp BMS mobile app service worker. Registered only by the mobile app with
   scope /m/, so it never touches the desktop web app's pages.
   Data is always live from the server (no offline editing); this worker only:
   - shows a friendly offline page when a mobile screen can't load,
   - shows push notifications and opens the right screen when one is tapped. */
const CACHE = "sankalp-m-v1";
const OFFLINE_URL = "/m-offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE_URL, "/m-icons/icon-192.png"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("sankalp-m-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode !== "navigate") return; // everything else goes straight to the network
  event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
});

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) { data = { title: "Sankalp BMS", body: event.data && event.data.text() }; }
  const title = data.title || "Sankalp BMS";
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || "",
    icon: "/m-icons/icon-192.png",
    badge: "/m-icons/icon-192.png",
    tag: data.tag || data.id || undefined,
    renotify: Boolean(data.urgent),
    requireInteraction: Boolean(data.urgent),
    vibrate: data.urgent ? [300, 150, 300, 150, 300] : [200],
    data: { url: data.url || "/m/alerts" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/m/alerts";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.includes("/m/") && "focus" in c) { c.navigate(url); return c.focus(); }
      }
      return self.clients.openWindow(url);
    })
  );
});
