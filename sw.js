// Lets the app open without internet. Always asks the network first so updates show up at once.
const CACHE = 'chess-v7';   // bump together with APP_VERSION in js/config.js
const KEEP = [CACHE, 'engine-files'];   // engine-files = the big optional engine, kept across updates (js/engine.js)
const PIECES = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'].map(p => `./vendor/pieces/${p}.svg`);
const FILES = ['./', './index.html', './styles.css', './manifest.json', './privacy.html', './icon.svg', './icon-180.png', './icon-192.png', './icon-512.png', './data/openings.json',
  './js/app.js', './js/board.js', './js/chesscom.js', './js/config.js', './js/engine.js', './js/explain.js', './js/icons.js', './js/pgn.js', './js/review.js', './js/score.js', './js/store.js', './js/tactics.js', './js/time.js', './js/uci.js', './js/ui.js',
  './vendor/chess.js', './vendor/stockfish/stockfish-19-lite-single.js', './vendor/stockfish/stockfish-19-lite-single.wasm', './vendor/stockfish/stockfish-19-single.js', ...PIECES];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('chess-') && !KEEP.includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(new Request(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }))
      .then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return res; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
