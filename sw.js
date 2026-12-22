/* Emekel Music - service worker (offline support)
 *
 *  - On install it saves the app (page, code, icons, fonts) in the browser's cache.
 *    A file that doesn't exist never breaks the install: it is simply skipped.
 *  - After that the app opens and plays your music with no internet at all.
 *    (Your music lives in IndexedDB, see app.js, so it never needs the network.)
 *  - When you ARE online, files are fetched fresh first, so code updates show up straight away.
 *    On a connection that hangs, the saved copy is used after 3 seconds.
 *  - The page (app.js) asks this worker to double-check the cache and to save every other
 *    file the page loaded, so files you add to the app later are picked up automatically.
 *
 * If you replace a font or image but keep its filename, change VERSION below
 * so browsers download the new copy.
 */
const VERSION = "v2";
const CACHE = "emekel-music-" + VERSION;
const NETWORK_TIMEOUT_MS = 3000; // on a hanging connection, use the saved copy after this long
const STALL_MEMORY_MS = 15000;   // after one timeout, don't make every other file wait again
const MATCH = { ignoreSearch: true, ignoreVary: true };
let networkStalledAt = 0;

// The app can't start offline without these. The page checks they are saved.
const CRITICAL = ["./index.html", "./styles.css", "./app.js", "./ui-icons.svg"];
// Saved at install as well, but skipped quietly if a file doesn't exist.
const EXTRAS = [
  "./", "./manifest.json", "./favicon.svg", "./fingerprint-mark.png",
  "./icon-192.png", "./icon-512.png", "./icon-512-maskable.png",
  "./Montserrat-Variable.ttf", "./Montserrat-Regular.ttf", "./Montserrat-Medium.ttf",
  "./Montserrat-SemiBold.ttf", "./Montserrat-Bold.ttf"
];

const absolute = (path) => new URL(path, self.registration.scope).href;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled([...CRITICAL, ...EXTRAS].map((path) => download(cache, path, true)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(
      names.filter((n) => n.startsWith("emekel-music-") && n !== CACHE).map((n) => caches.delete(n))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  if (request.cache === "only-if-cached" && request.mode !== "same-origin") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Fonts never change: use the saved copy. Everything else: fresh from the network when possible.
  const isFont = /\.(?:ttf|otf|woff2?)$/i.test(url.pathname);
  event.respondWith((isFont ? cacheFirst(event) : networkFirst(event)).catch(() => fetch(request)));
});

// The page can ask for a self-check ("CACHE_URLS"): save anything missing, then report back.
self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type !== "CACHE_URLS") return;
  const answer = (message) => { try { (event.ports[0] || event.source).postMessage(message); } catch (e) {} };
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const wanted = new Set(CRITICAL.map(absolute));
    for (const u of Array.isArray(data.urls) ? data.urls.slice(0, 300) : []) {
      try {
        const url = new URL(u, self.registration.scope);
        url.hash = "";
        if (url.href.startsWith(self.registration.scope) && !url.pathname.endsWith("/sw.js")) wanted.add(url.href);
      } catch (e) {}
    }
    await Promise.allSettled([...wanted].map((url) => download(cache, url, false)));
    answer(await status(cache));
  })());
});

async function status(cache) {
  const missing = [];
  for (const path of CRITICAL) if (!(await cache.match(absolute(path), MATCH))) missing.push(path);
  return { type: "STATUS", version: VERSION, ready: missing.length === 0, missing };
}

async function networkFirst(event) {
  const request = event.request;
  const isPage = request.mode === "navigate";
  const cache = await caches.open(CACHE);

  const saved =
    (await cache.match(request, MATCH)) ||
    (isPage ? await cache.match(absolute("./index.html"), MATCH) : undefined);

  const network = fetch(request, { cache: "no-cache" }).then((response) => {
    networkStalledAt = 0;
    save(event, cache, request, response);
    return response;
  });

  if (!saved) return network.catch(() => offlineResponse(isPage));

  event.waitUntil(network.catch(() => {})); // let the cache refresh finish even if we answered from the saved copy
  const stalled = Date.now() - networkStalledAt < STALL_MEMORY_MS;
  let timer;
  const tooSlow = new Promise((resolve) => {
    timer = setTimeout(() => { networkStalledAt = Date.now(); resolve(saved); }, stalled ? 0 : NETWORK_TIMEOUT_MS);
  });
  network.then(() => clearTimeout(timer), () => clearTimeout(timer)); // the network answered (or failed) first: no timeout
  return Promise.race([network, tooSlow]).catch(() => saved);
}

async function cacheFirst(event) {
  const request = event.request;
  const cache = await caches.open(CACHE);
  const saved = await cache.match(request, MATCH);
  if (saved) return saved;
  const response = await fetch(request);
  save(event, cache, request, response);
  return response;
}

async function download(cache, path, fresh) {
  const url = absolute(path);
  if (!fresh && (await cache.match(url, MATCH))) return;
  const response = await fetch(new Request(url, { cache: "reload" }));
  if (worthKeeping(url, response)) await cache.put(url, await clean(response));
}

function save(event, cache, request, response) {
  if (!worthKeeping(request.url, response)) return;
  event.waitUntil(clean(response.clone()).then((r) => cache.put(request, r)).catch(() => {}));
}

// Only keep good answers. Some hosts answer a missing file with their home page (status 200);
// that must never be saved as, say, favicon.svg.
function worthKeeping(url, response) {
  if (response.status !== 200) return false;
  const path = new URL(url).pathname;
  const isPage = path.endsWith("/") || /\.html?$/i.test(path);
  return isPage || !/text\/html/i.test(response.headers.get("Content-Type") || "");
}

// A redirected response can't be used to answer a page load, so re-wrap it first.
async function clean(response) {
  if (!response.redirected) return response;
  return new Response(await response.blob(), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers
  });
}

function offlineResponse(isPage) {
  if (!isPage) return new Response("", { status: 503, statusText: "Offline" });
  return new Response(
    "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>Offline</title>" +
    "<body style='margin:0;padding:2rem;background:#111110;color:#eee9df;font-family:sans-serif'>" +
    "<h1>You're offline</h1><p>Open Emekel Music once while connected so it can be saved for offline use.</p>",
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}
