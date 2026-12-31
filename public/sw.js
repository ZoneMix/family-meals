// Keeps the app usable without a connection. Changes made offline are kept by the page, not here.
const SHELL = "meals-shell-v1";
const DATA = "meals-data-v1";
const PHOTOS = "meals-photos-v1";
const LIMITS = { [SHELL]: 150, [DATA]: 300, [PHOTOS]: 300 };
const FILES = ["/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"];
const DOWN = [502, 503, 504];

const keepable = (response) => response.ok && response.type === "basic" && !response.redirected;

async function keep(name, request, response) {
  if (!keepable(response)) return;
  const cache = await caches.open(name);
  await cache.put(request, response);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - LIMITS[name])).map((key) => cache.delete(key)));
}

/** Saves the page with every file it names, so the first visit is enough to open it offline. */
async function keepShell(response) {
  if (!keepable(response)) return;
  const html = await response.clone().text();
  const cache = await caches.open(SHELL);
  const named = [...new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) ?? [])];
  const missing = (await Promise.all(named.map(async (file) => ((await cache.match(file)) ? null : file)))).filter(Boolean);
  await Promise.all(missing.map(async (file) => keep(SHELL, file, await fetch(file))));
  await cache.put("/", response);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      await keepShell(await fetch("/", { cache: "no-cache" }));
      await (await caches.open(SHELL)).addAll(FILES);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => name.startsWith("meals-") && !(name in LIMITS)).map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

/** Marked, so the page knows it is looking at what was saved earlier. */
async function savedData(request) {
  const saved = await (await caches.open(DATA)).match(request);
  if (!saved) return null;
  const headers = new Headers(saved.headers);
  headers.set("x-meals-saved", "1");
  return new Response(saved.body, { status: saved.status, headers });
}

async function networkFirst(event) {
  try {
    const response = await fetch(event.request);
    if (DOWN.includes(response.status)) return (await savedData(event.request)) ?? response;
    event.waitUntil(keep(DATA, event.request, response.clone()));
    return response;
  } catch (error) {
    const saved = await savedData(event.request);
    if (saved) return saved;
    throw error;
  }
}

async function savedFirst(event, name) {
  const saved = await (await caches.open(name)).match(event.request);
  const fresh = fetch(event.request).then((response) => {
    event.waitUntil(keep(name, event.request, response.clone()));
    return response;
  });
  if (!saved) return fresh;
  event.waitUntil(fresh.catch(() => undefined));
  return saved;
}

async function openPage(event) {
  try {
    const response = await fetch(event.request);
    event.waitUntil(keepShell(response.clone()));
    return response;
  } catch (error) {
    const shell = await (await caches.open(SHELL)).match("/");
    if (shell) return shell;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    if (url.pathname === "/") event.respondWith(openPage(event));
  } else if (/^\/api\/recipes\/[a-z0-9-]+\/photo$/.test(url.pathname)) {
    event.respondWith(savedFirst(event, PHOTOS));
  } else if (url.pathname.startsWith("/api/pantry/photos/")) {
    // Large, and only looked at until they are reviewed, so the browser's own cache is enough.
  } else if (url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/bot/")) {
    event.respondWith(networkFirst(event));
  } else if (url.pathname.startsWith("/_next/static/") || FILES.includes(url.pathname)) {
    event.respondWith(savedFirst(event, SHELL));
  }
});
