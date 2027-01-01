// The app shell: shows the paste screen or a review, and routes every tap.
import { APP_NAME, APP_VERSION, DEPTHS, ENGINES } from './config.js';
import { $, busy, closeSheet, esc, icon, openSheet, runUndo, sheetOpen, toast, undoBar } from './ui.js';
import { game, games, putGame, removeGame, setSetting, settings } from './store.js';
import { opening, readGame } from './pgn.js';
import { analyse, hasBigEngine } from './engine.js';
import { BAD, LABELS, explainMove, finished, markMoves, summary } from './review.js';
import { scoreText, winAt } from './score.js';
import { playLine } from './tactics.js';
import { boardHtml } from './board.js';

const SAMPLE = `[Event "A night at the opera, Paris 1858"]\n[White "Paul Morphy"]\n[Black "Duke Karl and Count Isouard"]\n[Date "1858.11.02"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;
let draft = '', problem = '', bigReady = false, openings = null;
const loadOpenings = async () => (openings ||= await (await fetch('data/openings.json')).json().catch(() => ({ names: {}, book: [] })));
const applyTheme = () => { const t = settings.theme; if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; };

/* ================= paste screen ================= */
const seg = (name, opts) => `<div class="seg" role="group">${Object.entries(opts).map(([k, v]) => `<button data-action="set" data-key="${name}" data-value="${k}" aria-pressed="${settings[name] === k}" class="${settings[name] === k ? 'active' : ''}">${v}</button>`).join('')}</div>`;
const engineOptions = () => `<div class="opt"><p>Engine</p>${seg('engine', Object.fromEntries(Object.entries(ENGINES).map(([k, e]) => [k, e.name.replace('Stockfish 19', 'Stockfish')])))}
    <small>${settings.engine === 'full' && bigReady ? 'The strongest engine there is. Already on this device.' : ENGINES[settings.engine].note}</small></div>
  <div class="opt"><p>How hard it thinks</p>${seg('depth', Object.fromEntries(Object.entries(DEPTHS).map(([k, d]) => [k, d.name])))}</div>`;
const who = (g, s) => g.headers[s === 'w' ? 'White' : 'Black'] || (s === 'w' ? 'White' : 'Black');

function home() {
  const rows = games().map(g => `<div class="game-row"><button class="open" data-action="open" data-id="${g.id}"><strong>${esc(who(g, 'w'))} – ${esc(who(g, 'b'))}</strong>
      <span class="muted small">${[g.headers.Result && g.headers.Result.replace('1/2-1/2', '½-½'), g.opening, g.headers.Date?.replace(/\.\?\?/g, '').replace(/\./g, '-')].filter(Boolean).map(esc).join(' · ')}</span></button>
      <button class="icon-btn small" data-action="remove" data-id="${g.id}" aria-label="Remove this game">${icon('trash-2')}</button></div>`).join('');
  return `<header class="page-head row-between"><h1>${APP_NAME}</h1><button class="icon-btn" data-action="settings" aria-label="Settings">${icon('settings')}</button></header>
    <div class="card"><label for="pgn"><h2>Paste your game</h2></label>
      <textarea id="pgn" class="paste" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="1. e4 e5 2. Nf3 Nc6 …">${esc(draft)}</textarea>
      ${problem ? `<p class="err mt8" role="alert">${esc(problem)}</p>` : ''}
      <div class="btn-row tight"><button class="btn small" data-action="paste">${icon('clipboard-paste')} Paste</button><button class="btn small ghost" data-action="sample">Try a famous game</button></div>
      ${engineOptions()}
      <button class="btn primary block mt12" data-action="start">${icon('zap')} Review this game</button>
      <details class="mt12 small"><summary>Where do I find the PGN?</summary><p class="muted"><b>chess.com:</b> open the game, tap Share, then PGN, and copy it.<br><b>Lichess:</b> open the game, scroll to “FEN &amp; PGN”, and copy the PGN.</p></details>
    </div>
    ${rows ? `<h3>Your games</h3><div class="list">${rows}</div>` : ''}
    <p class="muted small center pad">${icon('shield-check')} Everything runs on this device. Your games aren’t uploaded.</p>`;
}

/* ================= review ================= */
let R = null;   // the open review: { id, rec, game, op, results, marks, ply, line, flip, job, progress, down, error, sum }
const isOpen = id => R && R.id === id;

async function openReview(id) {
  const rec = game(id); if (!rec) { location.hash = ''; return; }
  if (R) R.job?.stop();
  const g = readGame(rec.pgn), me = settings.me.map(n => n.toLowerCase());
  const mine = { w: me.includes((rec.headers.White || '').toLowerCase()), b: me.includes((rec.headers.Black || '').toLowerCase()) };
  R = { id, rec, game: g, op: { upto: 0 }, results: rec.results ? [...rec.results] : [], marks: [], ply: 0, line: null, flip: mine.b && !mine.w, says: [] };
  const mineR = R; R.op = opening(g, await loadOpenings());
  if (R !== mineR) return;
  if (rec.opening !== (R.op.name || '')) { rec.opening = R.op.name || ''; putGame(rec); }
  refresh();
  if (!complete()) run(); else render();
}
const complete = () => R.game.fens.every((_, i) => R.results[i]);
function refresh() { R.marks = markMoves(R.game, R.results, R.op.upto, R.marks); R.sum = complete() && R.marks.length === R.game.moves.length ? summary(R.game, R.results, R.marks) : null; }

function run() {
  const me = R, g = R.game, last = g.fens.length - 1, fin = finished(g);
  R.error = null; R.engine = settings.engine; R.depth = settings.depth;
  if (fin) R.results[last] = fin;
  const todo = g.fens.map((_, i) => i).filter(i => !R.results[i]);
  R.job = analyse({
    engine: R.engine, depth: DEPTHS[R.depth].depth, startFen: g.startFen, ucis: g.moves.map(m => m.uci), todo,
    onDownload: p => { if (R !== me) return; me.down = p; paintWork(); },
    onResult: (i, r) => { if (R !== me) return; me.results[i] = r; const had = !!me.marks[me.ply - 1]; refresh(); paintWork(); paintLive(!had && !!me.marks[me.ply - 1]); },
  });
  render();
  R.job.done.then(() => {
    if (R !== me) return;
    me.job = null; refresh(); bigReady ||= me.engine === 'full';
    Object.assign(me.rec, { results: me.results, engine: me.engine, depth: me.depth });
    if (!putGame(me.rec)) toast('This browser’s storage is full, so the review won’t be kept.');
    render();
  }, e => { if (R !== me || e.name === 'AbortError') return; me.job = null; me.error = e.message; render(); });
}

const say = i => (R.says[i] ||= explainMove(R.game, R.results, R.marks[i], i));
const badge = l => `<b class="badge l-${l}" aria-hidden="true">${LABELS[l].mark}</b>`;
const AN = { excellent: 'an excellent move', inaccuracy: 'an inaccuracy', mistake: 'a mistake', miss: 'a missed chance', blunder: 'a blunder', best: 'the best move', great: 'a great move', good: 'a good move', brilliant: 'brilliant', book: 'a book move', forced: 'forced' };
const moveName = m => `${m.no}${m.side === 'w' ? '.' : '…'} ${m.san}`;

/** A clickable line of moves. Its steps are kept in `shown` so a tap can put them on the board. */
let shown = [];
function lineHtml(baseFen, steps, title, max = 10) {
  const k = shown.push({ baseFen, steps: steps.slice(0, max), title }) - 1, f = baseFen.split(' ');
  let no = +f[5], h = '';
  steps.slice(0, max).forEach((s, i) => { if (s.color === 'w') h += `<span>${no}.</span>`; else if (!i) h += `<span>${no}…</span>`; h += `<button data-action="line" data-k="${k}" data-i="${i}">${s.san}</button>`; if (s.color === 'b') no++; });
  return `<div class="line">${h}</div>`;
}

function summaryHtml() {
  const s = R.sum, g = R.game;
  if (!s) return `<div class="card"><h2>${icon('sparkles')} ${R.error ? 'The review stopped' : 'Reviewing your game…'}</h2><p class="muted">${R.error ? 'Moves that were already checked can still be opened.' : 'You can already step through the moves. Explanations appear as soon as the engine has checked them.'}</p></div>`;
  const moments = [...new Set([...s.key, ...s.special])].sort((a, b) => a - b);
  const names = Object.keys(LABELS).filter(l => s.counts.w[l] || s.counts.b[l]);
  const acc = x => (x == null ? '–' : x.toFixed(1));
  const first = i => { const w = say(i).why; return w[0].startsWith('No material is lost') && w[1] ? w[1] : w[0]; };
  return `<div class="card"><h2>How it went</h2>
      <div class="sum-acc">${['w', 'b'].map(c => `<div><small>${esc(who(R.rec, c))}</small><b>${acc(s.accuracy[c])}</b><small>accuracy</small></div>`).join('')}</div>
      ${moments.length ? `<h3>Moments that decided the game</h3>${moments.map(i => `<button class="moment" data-action="go" data-ply="${i + 1}">${badge(R.marks[i].label)}<span><strong>${moveName(g.moves[i])}</strong> is ${AN[R.marks[i].label]}<small>${esc(first(i))}</small></span></button>`).join('')}` : '<p>No big mistakes by either side. A steady game.</p>'}
    </div>
    <div class="card"><h2>Moves by quality</h2><table class="counts"><tr><th></th><th>White</th><th>Black</th></tr>${names.map(l => `<tr><td>${badge(l)}${LABELS[l].name}</td><td>${s.counts.w[l] || 0}</td><td>${s.counts.b[l] || 0}</td></tr>`).join('')}</table>
      <p class="muted small mt12">Checked with ${ENGINES[R.rec.engine]?.name || 'Stockfish'}, ${(DEPTHS[R.rec.depth]?.name || '').toLowerCase()} setting. <button class="link-btn" data-action="again">${icon('refresh-cw')} Review again with other settings</button></p></div>`;
}
function moveHtml() {
  const i = R.ply - 1, m = R.game.moves[i], k = R.marks[i];
  if (!k) return `<div class="card"><div class="verdict"><span class="spinner"></span><h2>${moveName(m)}</h2></div><p class="muted">${R.error ? 'The engine hadn’t reached this move.' : 'The engine is still working on this move…'}</p></div>`;
  const e = say(i), fen = R.game.fens[i], tops = R.results[i].lines;
  return `<div class="card say"><div class="verdict">${badge(k.label)}<h2>${moveName(m)} is ${AN[k.label]}</h2><span class="score" title="Engine score after this move">${scoreText(R.results[i + 1])}</span></div>
      ${e.why.map(t => `<p>${esc(t)}</p>`).join('')}
      ${e.better ? `<h3><b>Better: ${e.better.san}</b></h3>${e.better.why.map(t => `<p>${esc(t)}</p>`).join('')}${lineHtml(fen, e.better.steps, `If ${e.better.san}`)}` : ''}
      ${e.next ? `<h3><b>${esc(e.next.title)}</b></h3>${lineHtml(R.game.fens[i + 1], e.next.steps, e.next.title)}` : ''}</div>
    <details class="card" ${R.topsOpen ? 'open' : ''} id="tops"><summary>The engine’s top moves here</summary><div class="tops">${tops.map(l => `<div class="row"><b>${scoreText(l)}</b>${lineHtml(fen, playLine(fen, l.pv), 'Engine line', 8)}</div>`).join('')}</div></details>`;
}
function movesHtml() {
  let h = ''; const ms = R.game.moves;
  ms.forEach((m, i) => {
    if (m.side === 'w' || !i) h += `<span>${m.no}.</span>`;
    if (!i && m.side === 'b') h += '<span></span>';
    h += `<button data-action="go" data-ply="${i + 1}" class="${R.ply === i + 1 ? 'on' : ''}">${R.marks[i] ? `<b class="badge l-${R.marks[i].label}" title="${LABELS[R.marks[i].label].name}">${LABELS[R.marks[i].label].mark}</b>` : ''}${m.san}</button>`;
  });
  return h;
}

/** White's winning chances through the game. The move list below it is the same data as text. */
function graphHtml() {
  const n = R.game.moves.length, pts = [];
  for (let i = 0; i <= n && R.results[i]; i++) pts.push([(i / n) * 100, (1 - winAt(R.results[i])) * 100]);
  const path = pts.length > 1 ? `M0 100L${pts.map(p => p.map(x => x.toFixed(2)).join(' ')).join('L')}L${pts.at(-1)[0].toFixed(2)} 100z` : '';
  const dots = R.marks.map((k, i) => (k && ['blunder', 'mistake', 'miss', 'brilliant'].includes(k.label) ? `<i class="dot l-${k.label}" style="left:${((i + 1) / n) * 100}%;top:${Math.min(92, Math.max(8, pts[i + 1]?.[1] ?? 50))}%"></i>` : '')).join('');
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="White’s winning chances, move by move"><path d="${path}" fill="#f4f4f4"/><line x1="0" x2="100" y1="50" y2="50" stroke="#8e8e93" stroke-width="1" vector-effect="non-scaling-stroke"/></svg>${dots}<i class="now" style="left:${(R.ply / n) * 100}%"></i><span class="tip" hidden></span>`;
}

function boardState() {
  if (R.line) {
    const { steps, baseFen, i } = R.line, s = steps[i];
    return { fen: s ? s.fen : baseFen, last: s, flip: R.flip };
  }
  const i = R.ply - 1, m = R.game.moves[i], k = R.marks[i];
  const top = k && BAD.has(k.label) ? R.results[i].lines[0].pv[0] : null;
  return { fen: R.game.fens[R.ply], last: m, label: k?.label, flip: R.flip, arrows: top ? [{ from: top.slice(0, 2), to: top.slice(2, 4), kind: 'best' }] : [] };
}
const playerHtml = c => `<i class="${c}"></i><span class="ellipsis">${esc(who(R.rec, c))}</span>${R.rec.headers[c === 'w' ? 'WhiteElo' : 'BlackElo'] ? `<span class="muted small">${esc(R.rec.headers[c === 'w' ? 'WhiteElo' : 'BlackElo'])}</span>` : ''}${R.sum?.accuracy[c] != null ? `<span class="acc" title="Accuracy">${R.sum.accuracy[c].toFixed(1)}</span>` : ''}`;
function evalHtml() {
  const r = R.results[R.ply]; if (!r || R.line) return '<div style="height:50%"></div>';
  const w = winAt(r), t = scoreText(r).replace(/^[+-]/, ''), top = (w >= 0.5) === R.flip;
  return `<div style="height:${w * 100}%"></div><span style="${top ? 'top:4px' : 'bottom:4px'};color:${w >= 0.5 ? '#1c1c1e' : '#fff'}">${t}</span>`;
}
function workHtml() {
  if (R.error) return `<div class="note-warn card">${icon('circle-alert')}<span class="grow">${esc(R.error)}</span><button class="btn small" data-action="retry">Try again</button></div>`;
  if (!R.job) return '';
  if (R.down != null) return `<div class="work"><span>Downloading the full engine, once…</span><progress max="1" value="${R.down}"></progress><span>${Math.round(R.down * 100)}%</span></div>`;
  const n = R.game.fens.length, d = R.results.filter(Boolean).length;
  return `<div class="work"><span>Checking positions</span><progress max="${n}" value="${d}"></progress><span>${d} of ${n}</span></div>`;
}

function review() {
  const g = R.game, top = R.flip ? 'w' : 'b', bottom = R.flip ? 'b' : 'w';
  return `<header class="review-head"><button class="icon-btn" data-action="home" aria-label="Back">${icon('arrow-left')}</button>
      <div class="t"><h1>${esc(who(R.rec, 'w'))} – ${esc(who(R.rec, 'b'))}</h1><p class="muted small">${esc([R.op.name, R.rec.headers.Result?.replace('1/2-1/2', '½-½')].filter(Boolean).join(' · '))}</p></div>
      <button class="icon-btn" data-action="flip" aria-label="Turn the board round">${icon('arrow-up-down')}</button></header>
    <div id="work" aria-live="off">${workHtml()}</div>
    <div class="two"><div class="left">
      <div class="player">${playerHtml(top)}</div>
      <div class="board-wrap"><div class="evalbar ${R.flip ? 'flip' : ''}" id="eval"></div><div class="board" id="board"></div></div>
      <div class="player">${playerHtml(bottom)}</div>
      <div id="line-note"></div>
      <div class="controls"><button data-action="first" aria-label="First position">${icon('chevrons-left')}</button><button data-action="prev" aria-label="Previous move">${icon('chevron-left')}</button><button class="next" data-action="next" aria-label="Next move">${icon('chevron-right')}</button><button data-action="last" aria-label="Last move">${icon('chevrons-right')}</button></div>
      <div class="graph" id="graph"></div><div class="graph-cap"><span>White’s winning chances</span><span>${g.moves.at(-1).no} moves</span></div>
    </div><div class="right"><div id="panel"></div><div class="card moves-card"><h2>Moves</h2><div class="ml" id="moves"></div></div></div></div>`;
}
function paintWork() { const el = $('#work'); if (el && R) el.innerHTML = workHtml(); }
/** While the engine works: redraw the graph and badges, but leave the text someone is reading alone unless it just became ready. */
function paintLive(panel) { if (!$('#board')) return; $('#graph').innerHTML = graphHtml(); paintMoves(); if (!R.line) { $('#eval').innerHTML = evalHtml(); if (panel) paint(); } }
function paintMoves() { const el = $('#moves'), y = el.scrollTop; el.innerHTML = movesHtml(); el.scrollTop = y; const on = el.querySelector('.on'); if (on) { const t = on.offsetTop - el.offsetTop; if (t < el.scrollTop || t > el.scrollTop + el.clientHeight - 40) el.scrollTop = t - el.clientHeight / 2; } }
function paintBoard() {
  $('#board').innerHTML = boardHtml(boardState()); $('#eval').innerHTML = evalHtml();
  const l = R.line;
  $('#line-note').innerHTML = l ? `<div class="line-note"><span class="grow">${esc(l.title)}: move ${l.i + 1} of ${l.steps.length}</span><button class="btn small soft" data-action="line-close">Back to the game</button></div>` : '';
  document.querySelectorAll('.line button').forEach(b => b.classList.toggle('on', !!l && shown[b.dataset.k]?.steps === l.steps && +b.dataset.i === l.i));
  const n = R.game.moves.length, set = (a, off) => { $(`.controls [data-action="${a}"]`).disabled = off; };
  set('first', !l && !R.ply); set('prev', !l && !R.ply); set('next', l ? l.i >= l.steps.length - 1 : R.ply >= n); set('last', !l && R.ply >= n);
}
function paint() {
  shown = []; $('#panel').innerHTML = R.ply ? moveHtml() : summaryHtml();
  $('#tops')?.addEventListener('toggle', e => { R.topsOpen = e.target.open; });
  paintBoard(); paintMoves(); $('#graph').innerHTML = graphHtml();
}
function go(ply) { R.ply = Math.max(0, Math.min(R.game.moves.length, ply)); R.line = null; paint(); }
function step(d) {
  const l = R.line;
  if (!l) return go(R.ply + d);
  if (l.i + d < 0) R.line = null; else l.i = Math.min(l.steps.length - 1, l.i + d);
  paintBoard();
}

/* ================= shell ================= */
function render() {
  const app = $('#app'), id = /^#\/game\/(.+)$/.exec(location.hash)?.[1];
  app.classList.toggle('wide', !!id);
  if (!id) { if (R) { R.job?.stop(); R = null; } app.innerHTML = home(); return; }
  if (!isOpen(id)) { openReview(id).catch(e => { console.error(e); toast(e.message); }); return; }
  app.innerHTML = review(); paint();
}
function start(text) {
  let g; try { g = readGame(text); } catch (e) { problem = e.message; draft = text; render(); return; }
  problem = ''; draft = '';
  const id = Date.now().toString(36);
  putGame({ id, pgn: g.pgn, headers: g.headers, at: Date.now() });
  location.hash = `#/game/${id}`;
}
const settingsHtml = () => `<div class="sheet-head"><h2>Settings</h2></div>${engineOptions()}
  <div class="opt"><p>Look</p>${seg('theme', { auto: 'Auto', dark: 'Dark', light: 'Light' })}</div>
  <label class="field">Your username (turns the board to your side)<input id="me" value="${esc(settings.me.join(', '))}" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="For example: magnuscarlsen"></label>
  <p class="muted small mt12">${APP_NAME} ${APP_VERSION} · <a href="privacy.html">Privacy</a> · <a href="https://github.com/arpitbabbar/chess-app" target="_blank" rel="noopener">Source code (GPL-3.0)</a></p>`;

const actions = {
  paste: async () => { try { draft = await navigator.clipboard.readText(); problem = draft.trim() ? '' : 'The clipboard is empty. Copy the PGN first.'; render(); } catch (e) { $('#pgn').focus(); toast('Press and hold in the box, then choose Paste'); } },
  sample: () => start(SAMPLE),
  start: () => start($('#pgn').value),
  open: el => { location.hash = `#/game/${el.dataset.id}`; },
  remove: el => { const undo = removeGame(el.dataset.id); render(); undoBar('Game removed', () => { undo(); render(); }); },
  undo: runUndo, settings: () => openSheet(settingsHtml()), 'modal-close': closeSheet,
  set: el => {
    const t = $('#pgn'); if (t) draft = t.value;
    setSetting(el.dataset.key, el.dataset.value); applyTheme();
    if (sheetOpen()) { const again = $('#modal-body').querySelector('[data-action="rerun"]'); $('#modal-body').innerHTML = again ? againHtml() : settingsHtml(); }
    if (!R) render();
  },
  home: () => { location.hash = ''; },
  flip: () => { R.flip = !R.flip; render(); },
  first: () => go(0), prev: () => step(-1), next: () => step(1), last: () => go(R.game.moves.length),
  go: el => { go(+el.dataset.ply); if (innerWidth < 900) scrollTo({ top: 0 }); },
  line: el => { const l = shown[el.dataset.k]; R.line = { ...l, i: +el.dataset.i }; paintBoard(); if (innerWidth < 900) scrollTo({ top: 0, behavior: 'smooth' }); },
  'line-close': () => { R.line = null; paintBoard(); },
  retry: () => run(),
  again: () => openSheet(againHtml()),
  rerun: () => { closeSheet(); R.job?.stop(); Object.assign(R, { results: [], marks: [], says: [], sum: null, ply: 0, line: null }); run(); },
};
const againHtml = () => `<div class="sheet-head"><h2>Review again</h2></div>${engineOptions()}<button class="btn primary block mt12" data-action="rerun">${icon('refresh-cw')} Review again</button>`;

document.addEventListener('click', ev => {
  const g = ev.target.closest('#graph');
  if (g && R) { go(plyAt(g, ev)); return; }
  const el = ev.target.closest('[data-action]'); if (!el || el.disabled) return;
  try { busy(el, actions[el.dataset.action]?.(el)); } catch (e) { console.error(e); toast('Something went wrong: ' + e.message); }
});
const plyAt = (g, ev) => { const b = g.getBoundingClientRect(); return Math.round(Math.max(0, Math.min(1, (ev.clientX - b.left) / b.width)) * R.game.moves.length); };
document.addEventListener('pointermove', ev => {
  const g = ev.target.closest?.('#graph'), tip = $('#graph .tip'); if (!tip) return;
  const p = g && R ? plyAt(g, ev) : 0, r = g && R.results[p];
  tip.hidden = !r; if (!r) return;
  tip.textContent = `${p ? moveName(R.game.moves[p - 1]) : 'Start'} · White ${Math.round(winAt(r) * 100)}%`;
  tip.style.left = `${Math.max(16, Math.min(84, (p / R.game.moves.length) * 100))}%`;
});
document.addEventListener('change', ev => { if (ev.target.id === 'me') setSetting('me', ev.target.value.split(',').map(s => s.trim()).filter(Boolean)); });
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape') { if (sheetOpen()) closeSheet(); else if (R?.line) actions['line-close'](); return; }
  if (!R || sheetOpen() || !$('#board') || /INPUT|TEXTAREA/.test(ev.target.tagName) || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  const f = { ArrowRight: () => step(1), ArrowLeft: () => step(-1), Home: () => go(0), End: () => go(R.game.moves.length) }[ev.key];
  if (f) { ev.preventDefault(); f(); }
});
addEventListener('hashchange', () => { scrollTo(0, 0); if (sheetOpen()) closeSheet(); render(); });

applyTheme(); render(); loadOpenings();
hasBigEngine().then(y => { bigReady = y; if (y && !R && !$('#pgn')?.value) render(); });
if ('serviceWorker' in navigator && !['127.0.0.1', 'localhost'].includes(location.hostname)) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__chess = { get R() { return R; }, settings };   // for the headless UI test
