// App settings you may need to change. Nothing secret lives here.
export const APP_NAME = 'Chess Review';   // working name: change it here (and in index.html, manifest.json)
export const APP_VERSION = '0.1.0';       // bump together with CACHE in sw.js

export const ENGINES = {
  lite: {
    name: 'Stockfish 19 Lite', note: '2 MB, fast. Far stronger than any human.',
    js: 'vendor/stockfish/stockfish-19-lite-single.js', workers: cores => Math.max(1, Math.min(4, cores - 1)),
  },
  full: {
    name: 'Stockfish 19 Full', note: 'The strongest engine there is. One 95 MB download; best on a laptop.',
    js: 'vendor/stockfish/stockfish-19-single.js', workers: cores => (cores >= 8 ? 2 : 1),
    // Too big for the repo, so it comes from the npm mirror (pinned version, checked against this fingerprint) and is kept on the device.
    wasm: 'https://unpkg.com/stockfish@19.0.2/bin/stockfish-19-single.wasm', bytes: 99169054,
    sha256: '991bede2f253ebb08ff01fcc48270f4b9c8e66b12d5bd5f8d6f52eb3e3b3a740',
  },
};
export const DEPTHS = { quick: { name: 'Quick', depth: 12 }, normal: { name: 'Normal', depth: 16 }, deep: { name: 'Deep', depth: 20 } };
export const LINES = 3;   // how many candidate moves the engine reports per position
