// Runs Stockfish on this device, in background workers. Several one-thread engines each take a position,
// which is as quick as one big multi-threaded engine and needs no special server settings.
import { ENGINES, LINES, LIVE } from './config.js';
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
  async start(lines) {
    await this.ask(['uci'], 'uciok', { ms: 90000 });
    await this.ask([`setoption name MultiPV value ${lines}`, 'setoption name Hash value 32', 'isready'], 'readyok', { ms: 90000 });
  }
}

/**
 * A team of engines for one game. work([{ i, think: [depth, ms] }], onResult) may be called several times; stop() ends it,
 * and the running work() then rejects with an error whose name is "AbortError".
 */
export function team({ engine, startFen, ucis, onDownload }) {
  const e = ENGINES[engine], ctl = new AbortController(), ws = [], first = startFen.split(' ')[1];
  let kill; const stopped = new Promise((_, rej) => { kill = () => rej(new DOMException('stopped', 'AbortError')); }); stopped.catch(() => {});
  let wasm = null;
  const run = async (todo, onResult) => {
    if (e.wasm && !wasm) { wasm = await bigEngine(e, onDownload, ctl.signal); onDownload?.(null); }
    const queue = [...todo], n = Math.min(queue.length, e.workers(navigator.hardwareConcurrency || 2));
    await Promise.all(Array.from({ length: n }, async (_, k) => {
      if (ctl.signal.aborted) return;
      if (!ws[k]) { ws[k] = new Worker1(e.js, wasm); ws[k].ready = ws[k].start(LINES); }
      await ws[k].ready;
      while (queue.length) {
        const { i, think: [depth, ms] } = queue.shift(), r = { depth: 0, lines: [] }, turn = (first === 'w') === (i % 2 === 0) ? 'w' : 'b';
        // the whole move list, not just the position, so the engine knows about repetitions
        // ucinewgame: forget the last position, so the same game always gets the same verdict
        await ws[k].ask(['ucinewgame', `position fen ${startFen}${i ? ' moves ' + ucis.slice(0, i).join(' ') : ''}`, `go depth ${depth} movetime ${ms}`], 'bestmove', { each: l => parseInfo(l, turn, r) });
        if (!r.lines[0]) throw new Error('The engine gave no answer for one position. Try again.');
        onResult(i, r);
      }
    }));
  };
  const end = () => ws.forEach(w => w.w.terminate());
  return { work(todo, onResult) { const p = run(todo, onResult); p.catch(() => {}); return Promise.race([p, stopped]); }, stop() { ctl.abort(); kill(); end(); } };
}

/** The analysis board's engine: watch(fen, cb) keeps calling cb(result) as it sees deeper, until the next watch() or rest(). */
export function liveEngine(onError) {
  let w = null, kind = null, next = null, busy = false, cut = false;
  const loop = async () => {
    busy = true;
    try {
      while (next) {
        const j = next; next = null;
        if (!w || kind !== j.engine) { w?.w.terminate(); const e = ENGINES[j.engine]; w = new Worker1(e.js, e.wasm && await bigEngine(e)); kind = j.engine; await w.start(LIVE.lines); }
        if (next) continue;   // the board moved on while the engine was starting
        const r = { depth: 0, lines: [] }, turn = j.fen.split(' ')[1]; let sent = 0;
        cut = false;
        await w.ask([`position fen ${j.fen}`, `go depth ${LIVE.depth}`], 'bestmove', { each: l => {
          if (next || !parseInfo(l, turn, r) || performance.now() - sent < 120 || r.depth < 6) return;
          sent = performance.now(); j.cb(structuredClone(r));
        } });
        if (!cut && r.lines[0]) j.cb({ ...r, final: true });
      }
    } catch (e) { w?.w.terminate(); w = null; next = null; onError(e); } finally { busy = false; }
  };
  const halt = () => { cut = true; w?.w.postMessage('stop'); };
  return {
    watch(fen, engine, cb) { next = { fen, engine, cb }; if (busy) halt(); else loop(); },
    rest() { next = null; if (busy) halt(); },
  };
}
