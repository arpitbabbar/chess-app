// Runs Stockfish on this device, in background workers. Several one-thread engines each take a position,
// which is as quick as one big multi-threaded engine and needs no special server settings.
import { ENGINES, LINES } from './config.js';
import { parseInfo } from './uci.js';

const BIG_CACHE = 'engine-files';   // kept across app updates (see sw.js)

/** Full engine: download once (with progress), check the fingerprint, keep it on the device. Returns a blob: address. */
let bigUrl = null;
async function bigEngine(e, onProgress, signal) {
  if (bigUrl) return bigUrl;
  const cache = 'caches' in globalThis ? await caches.open(BIG_CACHE).catch(() => null) : null;
  let blob = await (await cache?.match(e.wasm))?.blob();
  if (!blob) {
    let res; try { res = await fetch(e.wasm, { signal }); } catch (x) { if (signal?.aborted) throw x; throw new Error("The full engine couldn't be downloaded. Check your internet, or switch to the Lite engine."); }
    if (!res.ok) throw new Error(`The full engine couldn't be downloaded (error ${res.status}). Try the Lite engine.`);
    const parts = [], rd = res.body.getReader(); let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onProgress?.(Math.min(1, got / e.bytes)); }
    blob = new Blob(parts, { type: 'application/wasm' });
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(x => x.toString(16).padStart(2, '0')).join('');
    if (hash !== e.sha256) throw new Error("The engine download was damaged. Try again, or use the Lite engine.");
    await cache?.put(e.wasm, new Response(blob, { headers: { 'content-type': 'application/wasm' } })).catch(() => {});
  }
  return (bigUrl = URL.createObjectURL(blob));
}
export const hasBigEngine = async () => { try { return !!(await (await caches.open(BIG_CACHE)).match(ENGINES.full.wasm)); } catch (e) { return false; } };

class Worker1 {
  constructor(js, wasm) {
    this.w = new Worker(js + (wasm ? '#' + encodeURIComponent(wasm) : ''));
    this.w.onmessage = ev => this.on?.(String(ev.data));
    this.w.onerror = ev => { ev.preventDefault?.(); this.fail?.(new Error("The engine couldn't start on this browser. Update your browser, or try the Lite engine.")); };
  }
  ask(cmds, end, { each, ms } = {}) {
    return new Promise((res, rej) => {
      const t = ms && setTimeout(() => rej(new Error("The engine didn't start in time. Reload and try again.")), ms);
      this.fail = e => { clearTimeout(t); rej(e); };
      this.on = l => { each?.(l); if (l.startsWith(end)) { clearTimeout(t); res(); } };
      for (const c of cmds) this.w.postMessage(c);
    });
  }
  async start() {
    await this.ask(['uci'], 'uciok', { ms: 90000 });
    await this.ask([`setoption name MultiPV value ${LINES}`, 'setoption name Hash value 32', 'isready'], 'readyok', { ms: 90000 });
  }
}

/**
 * Work through every position in `todo`. Calls onResult(i, result) as each one finishes.
 * Returns { done: Promise, stop() }. Stopping rejects `done` with an error whose name is "AbortError".
 */
export function analyse({ engine, depth, startFen, ucis, todo, onResult, onDownload }) {
  const e = ENGINES[engine], ctl = new AbortController(), ws = [];
  let kill; const stopped = new Promise((_, rej) => { kill = () => rej(new DOMException('stopped', 'AbortError')); });
  const end = () => ws.forEach(w => w.w.terminate());
  const first = startFen.split(' ')[1], queue = [...todo];
  const run = async () => {
    const wasm = e.wasm && await bigEngine(e, onDownload, ctl.signal);
    onDownload?.(null);
    const n = Math.min(queue.length, e.workers(navigator.hardwareConcurrency || 2));
    await Promise.all(Array.from({ length: n }, async () => {
      if (ctl.signal.aborted) return;
      const w = new Worker1(e.js, wasm); ws.push(w);
      await w.start();
      while (queue.length) {
        const i = queue.shift(), r = { depth: 0, lines: [] }, turn = (first === 'w') === (i % 2 === 0) ? 'w' : 'b';
        // the whole move list, not just the position, so the engine knows about repetitions
        await w.ask([`position fen ${startFen}${i ? ' moves ' + ucis.slice(0, i).join(' ') : ''}`, `go depth ${depth}`], 'bestmove', { each: l => parseInfo(l, turn, r) });
        if (!r.lines[0]) throw new Error('The engine gave no answer for one position. Try again.');
        onResult(i, r);
      }
    }));
  };
  const work = run(); work.catch(() => {});
  return { done: Promise.race([work, stopped]).finally(end), stop() { ctl.abort(); kill(); end(); } };
}
