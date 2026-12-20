const CACHE_NAME = 'gifslab-v2.0.0';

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

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return Promise.allSettled(
        PRECACHE_ASSETS.map(url => cache.add(url).catch(() => null))
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never cache PHP bridge / local API / cross-origin requests
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/server/')) return;
  if (url.pathname.endsWith('.php')) return;

  // Network-first for navigation / HTML
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(
      fetch(req).then(res => {
        const copy = res.clone();
        caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match(req).then(r => r || caches.match('./index.html')))
    );
    return;
  }

  // Cache-first for static assets
  event.respondWith(
    caches.match(req).then(cached => {
      if (cached) return cached;
      return fetch(req).then(res => {
        if (res && res.ok && (url.pathname.endsWith('.js') || url.pathname.endsWith('.css') || url.pathname.endsWith('.png'))) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
    })
  );
});
