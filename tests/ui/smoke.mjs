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

// games from chess.com. Their site is played by a stand-in here, so the test never depends on a real person's games.
const game = (n, pgn, w, l) => ({ url: 'https://www.chess.com/game/live/9000000' + n, pgn, end_time: Math.floor(Date.now() / 1000) - n * 4000, time_class: 'rapid', rules: 'chess', eco: 'https://www.chess.com/openings/Italian-Game', white: { username: 'Asha', rating: 812, result: w }, black: { username: 'Ravi', rating: 790 + n, result: l } });
const months = { '2026/12': Array.from({ length: 12 }, (_, i) => game(12 - i, CLUB.replace('0-1"]', `0-1"]\n[Round "${12 - i}"]`), i % 3 ? 'win' : 'resigned', i % 3 ? 'resigned' : 'win')) };
await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `{ const real = window.fetch, months = ${JSON.stringify(months)}; window.asked = [];
  window.fetch = async (u, o) => { u = String(u.url || u); if (!u.startsWith('https://api.chess.com/')) return real(u, o); window.asked.push(u); await new Promise(r => setTimeout(r, 300));
    if (u.includes('/nobody/')) return new Response('{}', { status: 404 }); if (u.endsWith('/archives')) return Response.json({ archives: ['https://api.chess.com/pub/player/ravi/games/2026/12'] }); return Response.json({ games: months[u.slice(-7)] }); }; }` });
await b.goto(BASE);
ok(await b.eval(`window.asked.length === 0`), 'chess.com is not contacted before you type a username');
await b.type('#cc', 'nobody'); await b.click('[data-action="connect"]'); await sleep(500);
ok(/no chess.com player called “nobody”/.test(await b.text('#mine')), 'an unknown username gets a readable message');
await b.type('#cc', 'ravi'); await b.click('[data-action="connect"]');
ok(await waitFor(b, `document.querySelectorAll('.pick[data-i]').length === 8`, 5000), 'typing a username lists the recent games');
ok(/Asha\s+812[\s\S]*(Lost|Won)/.test(await b.text('.pick')), 'each shows the opponent and the result'); await b.shot(SHOTS + '00-chesscom.png');
await b.click('[data-action="older"]'); ok(await b.eval(`document.querySelectorAll('.pick[data-i]').length`) === 12, 'older games can be shown');
await b.click('.pick'); ok(await waitFor(b, `!!window.__chess.R?.sum && !window.__chess.R.job`, 60000), 'tapping a game reviews it');
ok(await b.eval('window.__chess.R.flip') === true, 'the board faces your side');
await b.click('[data-action="home"]'); ok(await b.eval(`!!document.querySelector('.pick .seen')`), 'reviewed games show your accuracy in the list');
await b.click('.pick'); ok(await b.eval(`JSON.parse(localStorage['chess-games']).length`) === 1, 'the same game is not reviewed twice');
await b.goto(BASE); ok(await waitFor(b, `document.querySelectorAll('.pick[data-i]').length === 8`, 5000), 'the username is remembered');
await b.click('[data-action="disconnect"]'); ok(await b.eval(`!!document.querySelector('#cc') && !JSON.parse(localStorage['chess-settings']).chesscom`), 'and can be changed');
await b.click('[data-action="remove"]');

// a bad paste
await b.type('#pgn', 'not a chess game');
await b.click('[data-action="start"]');
ok((await b.text('.err')).includes("doesn't look like a PGN"), 'a bad paste gets a readable message');
ok(await b.eval(`document.querySelector('#pgn').value === 'not a chess game'`), 'and keeps what was pasted');

// the main button: paste straight from the clipboard
await b.send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
await b.goto(BASE); await b.send('Page.bringToFront'); await b.send('Emulation.setFocusEmulationEnabled', { enabled: true }); await b.eval(`navigator.clipboard.writeText('1. d4 d5 2. c4')`); await b.click('[data-action="paste"]');
ok(await waitFor(b, `window.__chess.R?.game.moves.length === 3`, 5000), 'Paste a game starts the review in one tap');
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

// clocks, and a game lost on time
const TIMED = `[White "Asha"]\n[Black "Ravi"]\n[Result "0-1"]\n[TimeControl "180+0"]\n[Termination "Ravi won on time"]\n\n1. e4 {[%clk 0:02:59]} e5 {[%clk 0:02:58]} 2. Nf3 {[%clk 0:02:30]} Nc6 {[%clk 0:02:40]} 3. Bc4 {[%clk 0:00:21]} Nf6 {[%clk 0:02:10]} 4. Ng5 {[%clk 0:00:12.5]} Nxe4 {[%clk 0:02:01]} 0-1`;
await b.goto(BASE); await b.eval(`document.querySelector('#hand').open = true`); await b.type('#pgn', TIMED); await b.click('[data-action="start"]'); await waitFor(b, `!!window.__chess.R?.sum && !window.__chess.R.job`, 60000);
ok(/Ravi won on time/.test(await plain('.ended')) && /When the clock ran out, White/.test(await plain('.ended')), 'report says it ended on time, and who was better on the board'); await b.shot(SHOTS + '16-time-report.png');
ok(/2m 9s ?Bc4/.test(await plain('.times')), 'longest think is shown');
await b.click('.times button'); ok(/2m 9s · 0:21 left/.test(await plain('.took')), 'each move shows the time it took and what was left');
await b.click('[data-action="last"]'); ok(/won on time/.test(await plain('#panel')) && /^0:00$/.test((await plain('[data-side="w"] .clock')).trim()), 'the last move shows the flag fell'); await b.shot(SHOTS + '17-time-end.png');
await b.eval(`localStorage.setItem('chess-games', JSON.stringify(JSON.parse(localStorage['chess-games']).slice(1)))`);

// auto-reply: the other side answers with its best move, and the coach keeps talking about yours
await b.goto(BASE); await b.click('[data-action="free"]'); await waitFor(b, `document.querySelectorAll('.tops .row').length === 3`, 8000);
await b.send('Emulation.setTouchEmulationEnabled', { enabled: true });
await b.click('[data-action="reply"]'); await tap('f2'); await tap('f3');
ok(await waitFor(b, `window.__chess.R.line.steps.length === 2 && window.__chess.R.line.i === 1`, 6000), 'auto-reply: the other side answers');
ok(/^f3 is /.test((await plain('.coach h2')).trim()) && /Black replied/.test(await plain('#panel')), 'and the coach still talks about your move'); await b.shot(SHOTS + '14-reply.png');
await tap('g2'); await tap('g4');
ok(await waitFor(b, `/Qh4#$/.test(${line}) && /Qh4/.test(${line})`, 8000), 'it plays the best move: fool’s mate is punished');
await b.click('[data-action="first"]'); await sleep(1500); ok(await b.eval(`window.__chess.R.line.i`) === -1, 'stepping back does not set it off');
await b.click('[data-action="reply"]'); await tap('e2'); await tap('e4'); await sleep(2500); ok(await b.eval(line) === 'e4', 'switched off: you move both sides');
await b.send('Emulation.setTouchEmulationEnabled', { enabled: false });
// board colours
const dark = `getComputedStyle(document.querySelector('.sq.dark:not(.hl)')).backgroundColor`, was = await b.eval(dark);
await b.click('[data-action="settings"]'); await b.click('.swatches [data-value="green"]'); ok(await b.eval(dark) !== was, 'board colour changes at once'); await b.shot(SHOTS + '15-boards.png');
await b.click('[data-action="modal-close"]'); await b.goto(BASE + '#/board'); await waitFor(b, `!!document.querySelector('.sq.dark')`, 4000); ok(await b.eval(`document.documentElement.dataset.board`) === 'green', 'and is remembered');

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
