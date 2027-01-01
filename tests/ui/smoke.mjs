// Clicks through the whole app in headless Chrome, like a first-time user. Needs `npm start` running (or BASE=the live address).
// Screenshots go to tests/ui/shots/ (not saved in git). FULL=1 also downloads and tries the 95 MB engine.
import { launch, sleep } from './browser.mjs';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.env.BASE || 'http://127.0.0.1:8792/';
const SHOTS = fileURLToPath(new URL('./shots/', import.meta.url));
mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✔' : '✖'} ${msg}`); if (!cond) failures++; };
async function waitFor(b, expr, ms = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await b.eval(expr).catch(() => false)) return true; await sleep(200); }
  return false;
}
const CLUB = `[White "Asha"]\n[Black "Ravi"]\n[Result "0-1"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1`;
const plain = async sel => (await b.text(sel)).replace(/♚/g, 'K').replace(/♛/g, 'Q').replace(/♜/g, 'R').replace(/♝/g, 'B').replace(/♞/g, 'N').replace(/\s+/g, ' ');
const b = await launch();
await b.scheme(true);
await b.goto(BASE);
await waitFor(b, `!!document.querySelector('#pgn')`);
await b.shot(SHOTS + '01-home.png');

// a bad paste
await b.type('#pgn', 'not a chess game');
await b.click('[data-action="start"]');
ok((await b.text('.err')).includes("doesn't look like a PGN"), 'a bad paste gets a readable message');
ok(await b.eval(`document.querySelector('#pgn').value === 'not a chess game'`), 'and keeps what was pasted');

// the main button: paste straight from the clipboard
await b.send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
await b.goto(BASE); await b.send('Page.bringToFront'); await b.send('Emulation.setFocusEmulationEnabled', { enabled: true }); await b.eval(`navigator.clipboard.writeText('1. d4 d5 2. c4')`); await b.click('[data-action="paste"]');
ok(await waitFor(b, `window.__chess.R?.game.moves.length === 3`, 5000), 'Paste my game starts the review in one tap');
await b.goto(BASE); await b.click('[data-action="remove"]');
// a real game, default settings
await b.type('#pgn', CLUB);
const t0 = Date.now();
await b.click('[data-action="start"]');
ok(await waitFor(b, `document.querySelectorAll('.board img').length === 32`, 5000), 'the board shows straight away');
await b.shot(SHOTS + '02-working.png');
ok(await waitFor(b, `!!window.__chess.R?.sum`, 90000), `every move has a label after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
ok(await waitFor(b, `!window.__chess.R.job`, 90000), `second look finished after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
ok(/key moments/i.test(await b.text('#panel')), 'summary lists the key moments');
ok(/Italian Game/.test(await b.eval(`window.__chess.R.op.name`)), 'opening is recognised');
await b.shot(SHOTS + '03-summary.png');

// one screen: nothing but the panel ever scrolls
const fits = `document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1`;
ok(await b.eval(fits), 'report fits the screen');
await b.click('[data-action="begin"]');
ok(/4\. Nxe5|Nxe5 is|Nd4/.test(await plain('#panel')), 'Start review skips the known opening moves');
while (await b.eval('window.__chess.R.ply') < 7) await b.click('[data-action="next"]');
while (await b.eval('window.__chess.R.ply') > 7) await b.click('[data-action="prev"]');
const nxe5 = await plain('#panel'); console.log('  ' + nxe5);
ok(/Nxe5 is (a|an) (mistake|blunder|inaccuracy|missed)/.test(nxe5), '4. Nxe5 is called out');
ok(await b.eval(`(() => { const p = document.querySelector('#panel').getBoundingClientRect(), c = document.querySelector('.coach').getBoundingClientRect(); return c.bottom <= p.bottom + 1; })()`), 'the whole coach message shows without scrolling');
ok(await b.eval(fits), 'review fits the screen');
ok(await b.eval(`!!document.querySelector('.arrows .best') && !!document.querySelector('.sq .badge')`), 'board shows the better move and a badge');
await sleep(300); await b.shot(SHOTS + '04-mistake.png');
await b.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 640, deviceScaleFactor: 2, mobile: true }); await sleep(200);
ok(await b.eval(`document.querySelector('.coach').getBoundingClientRect().bottom <= document.querySelector('#panel').getBoundingClientRect().bottom + 1`) && await b.eval(fits), 'small phone: still all on one screen');
await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(200);
await b.click('[data-action="more"]'); ok(/winning chances drop/.test(await plain('#panel')), 'Why? opens the full reasons');
await b.shot(SHOTS + '05-explanation.png'); await b.click('[data-action="more"]');

// play a line on the board, and come back
const fen = `[...document.querySelectorAll('.sq')].map(s => s.querySelector('img')?.alt[0] || '-').join('')`;
const before = await b.eval(fen);
await b.click('.act.best');
ok(await b.eval(fen) !== before && /^If Nxd4/.test(await plain('#panel')), 'Best: shows the better move on the board');
await b.click('[data-action="next"]'); ok(await b.eval('window.__chess.R.line.i') === 1, 'arrows step inside the line');
await sleep(300); await b.shot(SHOTS + '06-line.png');
await b.click('[data-action="line-close"]'); ok(await b.eval(fen) === before, 'back to the game');
await b.click('[data-action="moment"]'); ok(await b.eval('window.__chess.R.ply') > 7, 'Key move jumps to the next one that mattered');

await b.click('[data-action="last"]');
ok(/checkmate/.test(await plain('#panel')), 'the last move is explained as checkmate');
await b.click('[data-action="flip"]');
ok(await b.eval(`document.querySelector('.sq').dataset.sq === 'h1'`), 'board turns round');
await b.click('[data-tab="report"]');
await b.eval(`document.querySelector('#graph').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: document.querySelector('#graph').getBoundingClientRect().left + 2 }))`);
ok(await b.eval(`window.__chess.R.ply === 0 && window.__chess.R.tab === 'review'`), 'tapping the graph jumps to that move');

// analysis board from the game: move pieces with real touches and a real mouse
const mid = sq => b.eval(`(() => { const r = document.querySelector('#board [data-sq="${sq}"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
const tap = async sq => { const [x, y] = await mid(sq); await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(120); };
const pull = async (from, to) => { const [x, y] = await mid(from), [u, v] = await mid(to); const m = (type, x, y) => b.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }); await m('mousePressed', x, y); await m('mouseMoved', (x + u) / 2, (y + v) / 2); await m('mouseMoved', u, v); await m('mouseReleased', u, v); await sleep(150); };
const line = `window.__chess.R.line?.steps.map(s => s.san).join(' ')`;
await b.send('Emulation.setTouchEmulationEnabled', { enabled: true });
await b.click('[data-action="flip"]');
await b.click('#strip [data-ply="6"]');
await tap('f3');
ok(await b.eval(`document.querySelectorAll('.dot-to, .take').length > 3`), 'tapping a piece shows where it can go');
await b.shot(SHOTS + '10-picked.png');
await tap('d4');
ok(await b.eval(line) === 'Nxd4', 'tapping a square plays your own move');
ok(await waitFor(b, `document.querySelector('.coach .badge') && document.querySelectorAll('.tops .row').length === 3`, 8000), 'your move is labelled and the live engine shows 3 lines');
await pull('e5', 'd4');
ok(await b.eval(line) === 'Nxd4 exd4', 'dragging a piece works too');
ok(await waitFor(b, `!!document.querySelector('.coach .badge')`, 8000), 'the reply is labelled');
await b.shot(SHOTS + '11-analysis.png');
await pull('d1', 'd8'); ok(await b.eval(line) === 'Nxd4 exd4', 'illegal moves snap back');
await tap('d1'); await tap('h5'); await b.click('[data-action="prev"]'); await tap('e1'); await tap('g1');
ok(await b.eval(line) === 'Nxd4 exd4 O-O', 'going back and playing something else replaces the line');
await waitFor(b, `document.querySelectorAll('.tops .line button').length > 5`, 8000);
await b.click('.tops .line button:nth-of-type(2)');
ok((await b.eval(line)).split(' ').length === 5, 'tapping an engine move adds it to your line');
ok(await b.eval(fits), 'analysis fits the screen');
await b.click('[data-tab="review"]');
ok(await b.eval(`!window.__chess.R.line && window.__chess.R.ply === 6`) && /is a book move/.test(await plain('#panel')), 'the Review tab goes back to where you left the game');
await b.click('[data-tab="analyse"]'); ok(await waitFor(b, `window.__chess.R.tab === 'analyse' && document.querySelectorAll('.tops .row').length === 3`, 8000), 'the Analyse tab opens it too');

// empty analysis board, with a promotion
await b.goto(BASE); await b.click('[data-action="free"]');
ok(await waitFor(b, `document.querySelectorAll('.tops .row').length === 3`, 8000), 'empty analysis board: the engine is live');
for (const [f, t] of ['a2a4', 'b7b5', 'a4b5', 'a7a6', 'b5a6', 'c8b7', 'a6b7', 'h7h6'].map(m => [m.slice(0, 2), m.slice(2)])) { await tap(f); await tap(t); }
await tap('b7'); await tap('a8'); await b.shot(SHOTS + '12-promote.png');
await b.click('[data-action="promote"][data-uci="b7a8n"]');
ok((await b.eval(line)).endsWith('bxa8=N'), 'you choose what a pawn becomes');
await b.send('Emulation.setTouchEmulationEnabled', { enabled: false });
await sleep(2500); await b.shot(SHOTS + '13-free.png');
ok(!(await b.eval(`[...document.querySelectorAll('#panel')].map(e => e.innerText).join().includes('undefined')`)), 'no stray text');

// saved, and no second wait
await b.goto(BASE);
ok((await b.text('.list')).includes('Asha'), 'the game is kept in the list');
await b.click('.game-row .open');
ok(await waitFor(b, `!!window.__chess.R?.sum && !window.__chess.R.job`, 1500), 'opening it again is instant');
await b.click('[data-action="home"]');
const rows = () => b.eval(`document.querySelectorAll('.game-row').length`), had = await rows();
await b.click('[data-action="remove"]'); ok(await rows() === had - 1, `a game can be removed (${had} → ${await rows()})`);
await b.click('[data-action="undo"]'); ok(await rows() === had, 'and brought back');

// the sample, on a laptop screen in light mode
await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
await b.scheme(false);
await b.click('[data-action="sample"]');
const t1 = Date.now();
ok(await waitFor(b, `!!window.__chess.R?.sum`, 120000), `famous game: labels after ${((Date.now() - t1) / 1000).toFixed(1)} s`);
ok(await waitFor(b, `!window.__chess.R.job`, 120000), `famous game: done after ${((Date.now() - t1) / 1000).toFixed(1)} s`);
await b.shot(SHOTS + '07-laptop.png');
await b.click('[data-action="begin"]'); await b.click('#moves [data-ply="31"]');
ok((await b.text('#panel')).includes('is brilliant'), "Morphy's queen sacrifice is brilliant");
ok(await b.eval(fits), 'laptop layout fits the screen'); await sleep(300);
await b.shot(SHOTS + '08-brilliant.png');

// leaving while it works, then coming back, picks up again
await b.goto(BASE); await b.click('[data-action="sample"]'); await sleep(600);
await b.click('[data-action="home"]'); await b.click('.game-row .open');
ok(await waitFor(b, `!!window.__chess.R?.sum`, 120000), 'leaving mid-review and coming back works');

if (process.env.FULL) {
  await b.click('[data-action="settings"]');
  await b.click('#modal-body [data-key="engine"][data-value="full"]'); await b.click('#modal-body [data-key="depth"][data-value="quick"]');
  await b.shot(SHOTS + '09-again.png');
  const t2 = Date.now(); await b.click('[data-action="rerun"]');
  ok(await waitFor(b, `!!(window.__chess.R?.sum && !window.__chess.R.job) || !!window.__chess.R?.error`, 400000) && !(await b.eval(`window.__chess.R.error`)), `full engine: downloaded and reviewed in ${((Date.now() - t2) / 1000).toFixed(1)} s ${await b.eval(`window.__chess.R.error || ''`)}`);
  ok(await b.eval(`window.__chess.R.rec.engine === 'full'`), 'the review was done by the full engine');
  ok(await b.eval(`caches.open('engine-files').then(c => c.keys()).then(k => k.length === 1)`), 'full engine is kept on the device');
}
ok(b.errors.length === 0, 'no errors in the console' + (b.errors.length ? ': ' + b.errors.join(' | ') : ''));
await b.close();
console.log(failures ? `\n${failures} failed` : '\nall good');
process.exit(failures ? 1 : 0);
