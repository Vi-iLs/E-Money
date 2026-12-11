const CACHE_NAME = "e-money-v52";
const APP_FILES = [
  "./",
  "./index.html",
  "./styles.css?v=52",
  "./app.js?v=52",
  "./version.json",
  "./manifest.webmanifest",
  "./icons/icon-192.jpg",
  "./icons/icon-512.jpg",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png"
];

async function refreshAppCache(cacheName) {
  const cache = await caches.open(cacheName);

  // Ambil semua aset lebih dahulu. Cache lama tidak disentuh jika ada file yang gagal diunduh.
  const downloaded = await Promise.all(APP_FILES.map(async (path, index) => {
    const assetURL = new URL(path, self.registration.scope);
    const freshURL = new URL(assetURL.href);
    freshURL.searchParams.set("__force_refresh", Date.now() + "-" + index);

    const response = await fetch(new Request(freshURL.href, { cache: "no-store" }));
    if (!response.ok) throw new Error("Gagal mengambil " + path + " (HTTP " + response.status + ").");
    return { url: assetURL.href, response };
  }));

  // Baru perbarui cache setelah semua aset berhasil diambil.
  await Promise.all(downloaded.map(item => cache.put(item.url, item.response)));
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    await refreshAppCache(CACHE_NAME);
    self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith("e-money-") && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
  })());
});

self.addEventListener("message", event => {
  if (!event.data || event.data.type !== "FORCE_REFRESH") return;
  event.waitUntil((async () => {
    try {
      await refreshAppCache(CACHE_NAME);
      if (event.ports && event.ports[0]) event.ports[0].postMessage({ ok: true });
    } catch (error) {
      if (event.ports && event.ports[0]) event.ports[0].postMessage({ ok: false, error: error.message });
    }
  })());
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    const copy = response.clone();
    if (new URL(event.request.url).origin === self.location.origin) {
      caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
    }
    return response;
  }).catch(() => caches.match("./index.html"))));
});
