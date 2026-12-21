/* GifsLab Service Worker — Offline-First + Safe Auto-Update */
const CACHE_NAME = 'gifslab-v2.1.0';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './db.js',
  './download.js',
  './favicon.png',

  './engine/core/constants.js',
  './engine/core/memory-guard.js',
  './engine/core/scheduler.js',
  './engine/core/codec.js',
  './engine/core/palette.js',
  './engine/core/dither.js',
  './engine/core/disposal.js',

  './engine/utils/time.js',
  './engine/utils/color.js',
  './engine/utils/bitrate.js',
  './engine/utils/logger.js',
  './engine/utils/event-bus.js',
  './engine/utils/presets.js',

  './engine/pipeline/timeline.js',
  './engine/pipeline/delta-analyzer.js',
  './engine/pipeline/lzw-continuous.js',
  './engine/pipeline/gif-writer.js',
  './engine/pipeline/gif-decoder.js',
  './engine/pipeline/video-muxer.js',
  './engine/pipeline/audio-encoder.js',
  './engine/pipeline/frame-store.js',
  './engine/pipeline/wasm-bridge.js',

  './engine/storage/idb-engine.js',
  './engine/storage/opfs-engine.js',
  './engine/storage/php-bridge.js',

  './engine/engine.js',

  './engine/workers/decode-worker.js',
  './engine/workers/tile-diff-worker.js',
  './engine/workers/quant-dither-worker.js',
  './engine/workers/gif-lzw-worker.js',

  './ui/home.js',
  './ui/trim-timeline.js',
  './ui/editor.js',
  './ui/editor-tools.js',
  './ui/workspace.js',
  './ui/library.js',
  './ui/camera.js',
  './ui/gif-to-video.js',
  './ui/compress.js',
  './ui/images-to-gif.js'
];

/* ================= INSTALL ================= */
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      // cache: 'reload' => HTTP cache bypass karke fresh file download karo
      const requests = PRECACHE_ASSETS.map(url => {
        const req = new Request(url, { cache: 'reload' });
        return cache.add(req).catch(() => null);
      });
      return Promise.allSettled(requests);
    }).then(() => self.skipWaiting())
  );
});

/* ================= ACTIVATE ================= */
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      );
    }).then(() => self.clients.claim())
  );
});

/* ================= FETCH ================= */
self.addEventListener('fetch', event => {
  const req = event.request;

  // Sirf GET requests handle karo
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  // Cross-origin (PHP bridge, external APIs) ko SW se bypass karo
  if (url.origin !== self.location.origin) return;

  // PHP server / local bridge ko kabhi cache mat karo
  if (url.pathname.includes('/server/') || url.pathname.endsWith('.php')) return;

  // Browser extension / chrome-extension requests ignore
  if (!url.protocol.startsWith('http')) return;

  // Navigation / HTML requests: Network-first with cache fallback
  // (Offline hote hi turant cached index.html serve hoga)
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) return cached;
          const fallback = await caches.match('./index.html');
          if (fallback) return fallback;
          return new Response(
            '<!doctype html><html><body style="background:#070a10;color:#f1f5f9;font-family:sans-serif;padding:24px"><h2>GifsLab Offline</h2><p>App cache load nahi ho paya. Ek baar internet se open karke reload karo.</p></body></html>',
            { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        })
    );
    return;
  }

  // Static assets (JS, CSS, workers, images): Cache-first for instant offline
  event.respondWith(
    caches.match(req).then(cached => {
      if (cached) {
        // Background me silent refresh (agar online hai to latest copy update ho jaye)
        event.waitUntil(
          fetch(req).then(res => {
            if (res && res.ok) {
              return caches.open(CACHE_NAME).then(c => c.put(req, res.clone()));
            }
          }).catch(() => {})
        );
        return cached;
      }

      // Cache me nahi mila => network se fetch karo aur cache me daal do
      return fetch(req).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => {
        // Offline + cache miss: JS/CSS ke liye clear error response
        if (url.pathname.endsWith('.js')) {
          return new Response('/* Offline: asset not cached */', {
            status: 200,
            headers: { 'Content-Type': 'application/javascript' }
          });
        }
        if (url.pathname.endsWith('.css')) {
          return new Response('/* Offline: style not cached */', {
            status: 200,
            headers: { 'Content-Type': 'text/css' }
          });
        }
        return new Response('', { status: 504, statusText: 'Offline' });
      });
    })
  );
});

/* ================= MESSAGE (optional manual skip) ================= */
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
