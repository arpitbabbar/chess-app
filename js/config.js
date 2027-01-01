// App settings you may need to change. Nothing secret lives here.
export const APP_NAME = 'Chess Review';   // working name: change it here (and in index.html, manifest.json)
export const APP_VERSION = '0.6.0';       // bump together with CACHE in sw.js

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
// first = quick look at every position; then the moves that matter (mistakes, big swings, only moves) get `again`, and sacrifices `sac`
export const DEPTHS = {   // [how deep, at most this many milliseconds per position]
  quick: { name: 'Quick', first: [10, 500], again: [15, 600], sac: [18, 1500] },
  normal: { name: 'Normal', first: [12, 1000], again: [18, 1500], sac: [22, 4000] },
  deep: { name: 'Deep', first: [15, 2500], again: [22, 5000], sac: [26, 12000] },
};
export const REVIEW = 2;       // bump when reviews should be redone with a better method
export const LINES = 2;        // candidate moves per position in a review (two are needed to spot "the only good move")
export const LIVE = { lines: 3, depth: 24 };   // the analysis board
