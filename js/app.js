// The app shell: shows the paste screen or a review, and routes every tap.
import { APP_NAME, APP_VERSION, DEPTHS, ENGINES, REVIEW } from './config.js';
import { $, busy, closeSheet, esc, icon, openSheet, runUndo, sheetOpen, toast, undoBar } from './ui.js';
import { game, games, putGame, removeGame, setSetting, settings } from './store.js';
import { opening, readGame } from './pgn.js';
import { hasBigEngine, liveEngine, team } from './engine.js';
import { BAD, LABELS, explainMove, finished, judge, lookAgain, markMoves, summary } from './review.js';
import { scoreText, winAt } from './score.js';
import { at, playLine } from './tactics.js';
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
    <button class="btn block" data-action="free">${icon('sparkles')} Open an empty analysis board</button>
    ${rows ? `<h3>Your games</h3><div class="list">${rows}</div>` : ''}
    <p class="muted small center pad">${icon('shield-check')} Everything runs on this device. Your games aren’t uploaded.</p>`;
}

/* ================= review ================= */
let R = null;   // the open review: { id, rec, game, op, results, marks, ply, line, flip, job, progress, down, error, sum }
const isOpen = id => R && R.id === id;

async function openReview(id) {
  const rec = game(id); if (!rec) { location.hash = ''; return; }
  if (R) R.job?.stop();
  if (rec.v !== REVIEW) delete rec.results;   // reviewed with an older method: do it again
  const g = readGame(rec.pgn), me = settings.me.map(n => n.toLowerCase());
  const mine = { w: me.includes((rec.headers.White || '').toLowerCase()), b: me.includes((rec.headers.Black || '').toLowerCase()) };
  R = { id, rec, game: g, op: { upto: 0 }, results: rec.results ? [...rec.results] : [], marks: [], ply: 0, line: null, flip: mine.b && !mine.w, says: [], known: [] };
  const mineR = R; R.op = opening(g, await loadOpenings());
  if (R !== mineR) return;
  if (rec.opening !== (R.op.name || '')) { rec.opening = R.op.name || ''; putGame(rec); }
  refresh();
  if (!complete()) run(); else render();
}
const complete = () => R.game.fens.every((_, i) => R.results[i]);
function refresh() { R.marks = markMoves(R.game, R.results, R.op.upto, R.known); R.sum = complete() && R.marks.length === R.game.moves.length ? summary(R.game, R.results, R.marks) : null; }

function run() {
  const me = R, g = R.game, last = g.fens.length - 1, fin = finished(g);
  R.error = null; R.engine = settings.engine; R.depth = settings.depth;
  if (fin) R.results[last] = fin;
  const d = DEPTHS[R.depth];
  const todo = g.fens.map((_, i) => i).filter(i => !R.results[i]).map(i => ({ i, think: d.first }));
  const job = R.job = team({ engine: R.engine, startFen: g.startFen, ucis: g.moves.map(m => m.uci), onDownload: p => { if (R !== me) return; me.down = p; paintWork(); } });
  const got = (i, r) => {
    if (R !== me) return;
    const was = me.marks[me.ply - 1]?.label;
    me.results[i] = r; me.says[i] = me.says[i - 1] = undefined; me.done++;
    refresh(); paintWork(); paintLive(me.marks[me.ply - 1]?.label !== was);
  };
  const pass = (list, text) => { me.stage = text; me.done = 0; me.total = list.length; paintWork(); return job.work(list, got); };
  render();
  (async () => {
    await pass(todo, 'Checking every move');
    if (R !== me) return;
    refresh(); me.quick = true; render();   // everything has a label now; the moves that matter get a second, deeper look
    const done = new Map();
    for (let round = 0; round < 3 && R === me; round++) {   // a deeper look can turn up new suspects next door
      const list = lookAgain(g, me.results, me.marks, me.known, d, done); if (!list.length) break;
      await pass(list, 'Looking deeper at the moves that matter');
    }
  })().then(() => {
    job.stop(); if (R !== me) return;
    me.job = null; me.says = []; refresh(); bigReady ||= me.engine === 'full';
    Object.assign(me.rec, { results: me.results, engine: me.engine, depth: me.depth, v: REVIEW });
    if (!putGame(me.rec)) toast('This browser’s storage is full, so the review won’t be kept.');
    paintWork(); if (!me.line) paint();
  }, e => { job.stop(); if (R !== me || e.name === 'AbortError') return; me.job = null; me.error = e.message; render(); });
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

const lineFen = () => (R.line.i < 0 ? R.line.baseFen : R.line.steps[R.line.i].fen);
const fenNow = () => (R.line ? lineFen() : R.game.fens[R.ply]);
function boardState() {
  const fen = fenNow(), o = { fen, flip: R.flip, mover: fen.split(' ')[1], picked: R.picked, dots: R.picked ? [...new Set(at(fen).moves({ square: R.picked, verbose: true }).map(m => m.to))] : null };
  const arrow = u => (u ? [{ from: u.slice(0, 2), to: u.slice(2, 4), kind: 'best' }] : []);
  if (R.line) {
    const l = R.line, j = l.mine && l.i >= 0 ? verdict(l.i) : null;
    return { ...o, last: l.i >= 0 ? l.steps[l.i] : R.line.last, label: j?.label, arrows: l.mine ? arrow(seen.get(fen)?.lines[0].pv[0]) : [] };
  }
  const i = R.ply - 1, k = R.marks[i];
  return { ...o, last: R.game.moves[i], label: k?.label, arrows: k && BAD.has(k.label) ? arrow(R.results[i].lines[0].pv[0]) : [] };
}

/* ---------- analysis board: your own moves, with the engine watching ---------- */
const seen = new Map();   // position → deepest engine result so far
const live = liveEngine(e => { toast(e.message); });
const overAt = fen => { const c = at(fen); return c.isCheckmate() ? { over: 'mate', win: c.turn() === 'w' ? 0 : 1 } : c.isDraw() ? { over: 'draw', win: 0.5 } : null; };
/** What we think of move i of the line you are trying (needs both positions looked at). */
function verdict(i) {
  const l = R.line, s = l.steps[i], fen = i ? l.steps[i - 1].fen : l.baseFen, a = seen.get(fen), b = seen.get(s.fen);
  if (!a || a.over || !b || (!b.over && b.depth < 10)) return null;
  const id = `${a.depth}/${b.depth}`;
  if (s.id !== id) { s.id = id; s.judged = judge(fen, s.uci, a, b, i ? l.steps[i - 1] : l.last); }
  return s.judged;
}
function watch() {
  if (!R?.line?.mine) { live.rest(); return; }
  const fen = lineFen(), me = R, over = overAt(fen);
  if (over) { seen.set(fen, over); live.rest(); paintTry(); return; }
  if (seen.get(fen)?.final) { live.rest(); paintTry(); return; }
  live.watch(fen, settings.engine === 'full' && bigReady ? 'full' : 'lite', r => {
    const old = seen.get(fen);
    if (!old || r.depth >= old.depth) seen.set(fen, r);
    if (R === me && R.line?.mine && lineFen() === fen) paintTry();
  });
}
function tryOut() {   // start exploring from the position on the board
  if (R.line?.mine) return;
  const l = R.line, i = R.ply;
  R.line = l ? { ...l, mine: true, steps: l.steps.slice(0, l.i + 1) } : { mine: true, baseFen: R.game.fens[i], steps: [], i: -1, last: R.game.moves[i - 1] };
  if (!l && R.results[i] && !seen.has(R.game.fens[i])) seen.set(R.game.fens[i], { ...R.results[i], final: false });
  if (l && !seen.has(l.baseFen)) { const k = R.game.fens.indexOf(l.baseFen); if (R.results[k]) seen.set(l.baseFen, R.results[k]); }
}
function playMove(uci) {
  R.picked = null;
  if (!R.line && R.game.moves[R.ply]?.uci === uci) { step(1); return; }   // you played the game's own move
  tryOut();
  const l = R.line, s = playLine(lineFen(), [uci])[0]; if (!s) return;
  if (l.steps[l.i + 1]?.uci !== uci) l.steps = [...l.steps.slice(0, l.i + 1), s];
  l.i++; paintBoard(); paintTry(); watch();
}
let sheetAt = -1e9;   // on a phone, the tap that opens the promotion sheet also "clicks" it: ignore that one
async function movePiece(from, to) {
  const ms = at(fenNow()).moves({ square: from, verbose: true }).filter(m => m.to === to);
  if (!ms.length) return false;
  if (ms.length === 1) { playMove(from + to); return true; }
  sheetAt = performance.now();
  openSheet(`<div class="sheet-head"><h2>Promote to</h2></div><div class="promo">${['q', 'r', 'b', 'n'].map(p => `<button data-action="promote" data-uci="${from + to + p}" aria-label="${{ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[p]}"><img src="vendor/pieces/${ms[0].color}${p.toUpperCase()}.svg" alt=""></button>`).join('')}</div>`);
  return true;
}
function tryHtml() {
  const l = R.line, fen = lineFen(), r = seen.get(fen), s = l.steps[l.i], j = l.i >= 0 ? verdict(l.i) : null;
  let no = +l.baseFen.split(' ')[5], moves = '';
  l.steps.forEach((x, i) => { if (x.color === 'w') moves += `<span>${no}.</span>`; else if (!i) moves += `<span>${no}…</span>`; const k = x.judged?.label; moves += `<button data-action="try-go" data-i="${i}" class="${i === l.i ? 'on' : ''}">${k ? `<b class="badge l-${k}" title="${LABELS[k].name}">${LABELS[k].mark}</b> ` : ''}${x.san}</button>`; if (x.color === 'b') no++; });
  const top = !r ? '<p class="muted"><span class="spinner"></span> The engine is looking…</p>' : r.over ? `<p>${r.over === 'mate' ? 'Checkmate.' : 'This is a draw.'}</p>`
    : `<div class="tops">${r.lines.map(x => `<div class="row"><b>${scoreText(x)}</b>${lineHtml(fen, playLine(fen, x.pv), 'Engine line', 8)}</div>`).join('')}</div><p class="muted small mt8">Looking ${r.depth} half-moves ahead${r.final ? '' : '…'} · tap a move to play it</p>`;
  return `<div class="card say"><h2>${icon('sparkles')} Analysis board</h2>${l.steps.length ? `<div class="line try">${moves}</div>` : '<p class="muted">Move any piece, for either side. Tap it and then a square, or drag it.</p>'}</div>
    ${s ? `<div class="card say"><div class="verdict">${j ? badge(j.label) : '<span class="spinner"></span>'}<h2>${s.san}${j ? ` is ${AN[j.label]}` : ''}</h2>${r ? `<span class="score">${scoreText(r)}</span>` : ''}</div>${j ? j.why.map(t => `<p>${esc(t)}</p>`).join('') + (j.better ? `<h3><b>Better: ${j.better.san}</b></h3>${j.better.why.map(t => `<p>${esc(t)}</p>`).join('')}` : '') : '<p class="muted">Checking your move…</p>'}</div>` : ''}
    <div class="card"><h2>Best moves now</h2>${top}</div>`;
}
/** Redraws the analysis text, and the board only if nothing is being dragged. */
function paintTry() { if (!R?.line?.mine || !$('#panel')) return; shown = []; $('#panel').innerHTML = tryHtml(); if (!drag) paintBoard(); }

const playerHtml = c => `<i class="${c}"></i><span class="ellipsis">${esc(who(R.rec, c))}</span>${R.rec.headers[c === 'w' ? 'WhiteElo' : 'BlackElo'] ? `<span class="muted small">${esc(R.rec.headers[c === 'w' ? 'WhiteElo' : 'BlackElo'])}</span>` : ''}${R.sum?.accuracy[c] != null ? `<span class="acc" title="Accuracy">${R.sum.accuracy[c].toFixed(1)}</span>` : ''}`;
function evalHtml() {
  const r = R.line ? seen.get(lineFen()) : R.results[R.ply]; if (!r) return '<div style="height:50%"></div>';
  const w = winAt(r), t = scoreText(r).replace(/^[+-]/, ''), top = (w >= 0.5) === R.flip;
  return `<div style="height:${w * 100}%"></div><span style="${top ? 'top:4px' : 'bottom:4px'};color:${w >= 0.5 ? '#1c1c1e' : '#fff'}">${t}</span>`;
}
function workHtml() {
  if (R.error) return `<div class="note-warn card">${icon('circle-alert')}<span class="grow">${esc(R.error)}</span><button class="btn small" data-action="retry">Try again</button></div>`;
  if (!R.job) return '';
  if (R.down != null) return `<div class="work"><span>Downloading the full engine, once…</span><progress max="1" value="${R.down}"></progress><span>${Math.round(R.down * 100)}%</span></div>`;
  return `<div class="work"><span>${R.stage}</span><progress max="${R.total || 1}" value="${R.done}"></progress><span>${R.done} of ${R.total}</span></div>`;
}

function review() {
  const g = R.game, top = R.flip ? 'w' : 'b', bottom = R.flip ? 'b' : 'w';
  return `<header class="review-head"><button class="icon-btn" data-action="home" aria-label="Back">${icon('arrow-left')}</button>
      <div class="t"><h1>${R.free ? 'Analysis board' : `${esc(who(R.rec, 'w'))} – ${esc(who(R.rec, 'b'))}`}</h1><p class="muted small">${esc([R.op.name, R.rec.headers.Result?.replace('1/2-1/2', '½-½')].filter(Boolean).join(' · '))}</p></div>
      <button class="icon-btn" data-action="flip" aria-label="Turn the board round">${icon('arrow-up-down')}</button></header>
    <div id="work" aria-live="off">${workHtml()}</div>
    <div class="two"><div class="left">
      <div class="player">${playerHtml(top)}</div>
      <div class="board-wrap"><div class="evalbar ${R.flip ? 'flip' : ''}" id="eval"></div><div class="board" id="board"></div></div>
      <div class="player">${playerHtml(bottom)}</div>
      <div id="line-note"></div>
      <div class="controls"><button data-action="first" aria-label="First position">${icon('chevrons-left')}</button><button data-action="prev" aria-label="Previous move">${icon('chevron-left')}</button><button class="next" data-action="next" aria-label="Next move">${icon('chevron-right')}</button><button data-action="last" aria-label="Last move">${icon('chevrons-right')}</button>${R.free ? '' : `<button class="try-btn" id="try" data-action="try">${icon('sparkles')}<span>Analyse</span></button>`}</div>
      ${R.free ? '' : `<div class="graph" id="graph"></div><div class="graph-cap"><span>White’s winning chances</span><span>${g.moves.at(-1).no} moves</span></div>`}
    </div><div class="right"><div id="panel"></div>${R.free ? '' : '<div class="card moves-card"><h2>Moves</h2><div class="ml" id="moves"></div></div>'}</div></div>`;
}
function paintWork() { const el = $('#work'); if (el && R) el.innerHTML = workHtml(); }
/** While the engine works: redraw the graph and badges, but leave the text someone is reading alone unless it just became ready. */
function paintLive(panel) { if (!$('#graph')) return; $('#graph').innerHTML = graphHtml(); paintMoves(); if (!R.line) { $('#eval').innerHTML = evalHtml(); if (panel) paint(); } }
function paintMoves() { const el = $('#moves'), y = el.scrollTop; el.innerHTML = movesHtml(); el.scrollTop = y; const on = el.querySelector('.on'); if (on) { const t = on.offsetTop - el.offsetTop; if (t < el.scrollTop || t > el.scrollTop + el.clientHeight - 40) el.scrollTop = t - el.clientHeight / 2; } }
function paintBoard() {
  $('#board').innerHTML = boardHtml(boardState()); $('#eval').innerHTML = evalHtml();
  const l = R.line;
  $('#line-note').innerHTML = l && !R.free ? `<div class="line-note"><span class="grow">${l.mine ? 'Trying your own moves' : `${esc(l.title)}: move ${l.i + 1} of ${l.steps.length}`}</span><button class="btn small soft" data-action="line-close">Back to the game</button></div>` : '';
  $('#try')?.classList.toggle('on', !!l?.mine);
  if (!l?.mine) document.querySelectorAll('.line button').forEach(b => b.classList.toggle('on', !!l && shown[b.dataset.k]?.steps === l.steps && +b.dataset.i === l.i));
  const n = R.game.moves.length, set = (a, off) => { $(`.controls [data-action="${a}"]`).disabled = off; };
  const end = l ? l.i >= l.steps.length - 1 : R.ply >= n, start = R.free ? l.i < 0 : !l && !R.ply;
  set('first', start); set('prev', start); set('next', end); set('last', R.free || l?.mine ? end : !l && end);
}
function paint() {
  if (R.line?.mine) { paintBoard(); paintTry(); if (!R.free) { paintMoves(); $('#graph').innerHTML = graphHtml(); } return; }
  shown = []; $('#panel').innerHTML = R.ply ? moveHtml() : summaryHtml();
  $('#tops')?.addEventListener('toggle', e => { R.topsOpen = e.target.open; });
  paintBoard(); paintMoves(); $('#graph').innerHTML = graphHtml();
}
function go(ply) { R.ply = Math.max(0, Math.min(R.game.moves.length, ply)); R.line = null; R.picked = null; live.rest(); paint(); }
function step(d) {
  const l = R.line;
  if (!l) return go(R.ply + d);
  R.picked = null;
  if (l.mine) { if (l.i + d < -1 && !R.free) return closeLine(); l.i = Math.max(-1, Math.min(l.steps.length - 1, l.i + d)); paintBoard(); paintTry(); watch(); return; }
  if (l.i + d < 0) R.line = null; else l.i = Math.min(l.steps.length - 1, l.i + d);
  paintBoard();
}

function closeLine() { if (!R.line) return; const mine = R.line.mine; R.line = null; R.picked = null; live.rest(); if (mine) paint(); else paintBoard(); }
function openFree() {
  if (R) R.job?.stop();
  const fen = at('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1').fen();
  R = { id: 'board', free: true, rec: { headers: {} }, game: { moves: [], fens: [fen] }, op: {}, results: [], marks: [], says: [], ply: 0, flip: false, line: { mine: true, baseFen: fen, steps: [], i: -1 } };
}

/* ================= shell ================= */
function render() {
  const app = $('#app'), id = location.hash === '#/board' ? 'board' : /^#\/game\/(.+)$/.exec(location.hash)?.[1];
  app.classList.toggle('wide', !!id);
  if (!id) { if (R) { R.job?.stop(); R = null; live.rest(); } app.innerHTML = home(); return; }
  if (id === 'board' && !isOpen(id)) { openFree(); app.innerHTML = review(); paint(); watch(); return; }
  if (!isOpen(id)) { live.rest(); openReview(id).catch(e => { console.error(e); toast(e.message); }); return; }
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
  undo: runUndo, settings: () => openSheet(settingsHtml()), 'modal-close': () => { if (performance.now() - sheetAt > 400) closeSheet(); },
  set: el => {
    const t = $('#pgn'); if (t) draft = t.value;
    setSetting(el.dataset.key, el.dataset.value); applyTheme();
    if (sheetOpen()) { const again = $('#modal-body').querySelector('[data-action="rerun"]'); $('#modal-body').innerHTML = again ? againHtml() : settingsHtml(); }
    if (!R) render();
  },
  home: () => { location.hash = ''; },
  flip: () => { R.flip = !R.flip; render(); },
  free: () => { location.hash = '#/board'; },
  try: () => { if (R.line?.mine) return closeLine(); tryOut(); paint(); watch(); if (innerWidth < 900) scrollTo({ top: 0 }); },
  'try-go': el => { R.line.i = +el.dataset.i; R.picked = null; paintBoard(); paintTry(); watch(); },
  promote: el => { closeSheet(); playMove(el.dataset.uci); },
  first: () => (R.line?.mine ? step(-999) : go(0)), prev: () => step(-1), next: () => step(1), last: () => (R.line?.mine ? step(999) : go(R.game.moves.length)),
  go: el => { go(+el.dataset.ply); if (innerWidth < 900) scrollTo({ top: 0 }); },
  line: el => {
    const l = shown[el.dataset.k];
    if (R.line?.mine) { const m = R.line, extra = l.steps.slice(0, +el.dataset.i + 1); m.steps = [...m.steps.slice(0, m.i + 1), ...extra]; m.i += extra.length; paintBoard(); paintTry(); watch(); return; } R.line = { ...l, i: +el.dataset.i }; paintBoard(); if (innerWidth < 900) scrollTo({ top: 0, behavior: 'smooth' }); },
  'line-close': closeLine,
  retry: () => run(),
  again: () => openSheet(againHtml()),
  rerun: () => { closeSheet(); R.job?.stop(); Object.assign(R, { results: [], marks: [], says: [], sum: null, ply: 0, line: null, known: [], quick: false }); run(); },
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
  if (ev.key === 'Escape') { if (sheetOpen()) closeSheet(); else if (R?.line && !R.free) closeLine(); return; }
  if (!R || sheetOpen() || !$('#board') || /INPUT|TEXTAREA/.test(ev.target.tagName) || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  const f = { ArrowRight: () => step(1), ArrowLeft: () => step(-1), Home: actions.first, End: actions.last }[ev.key];
  if (f) { ev.preventDefault(); f(); }
});
/* ---------- moving pieces: tap-tap or drag ---------- */
let drag = null;
const sqAt = (x, y) => document.elementFromPoint(x, y)?.closest?.('#board .sq')?.dataset.sq;
document.addEventListener('pointerdown', ev => {
  const el = ev.target.closest?.('#board .sq'); if (!el || !R || ev.button) return;
  const sq = el.dataset.sq;
  if (R.picked && R.picked !== sq && !el.classList.contains('mine')) { const from = R.picked; R.picked = null; movePiece(from, sq).then(ok => { if (!ok) paintBoard(); }); return; }
  if (!el.classList.contains('mine')) { if (R.picked) { R.picked = null; paintBoard(); } return; }
  const again = R.picked === sq; R.picked = sq; paintBoard();
  try { $('#board').setPointerCapture(ev.pointerId); } catch (e) { /* already let go */ }
  drag = { sq, again, x: ev.clientX, y: ev.clientY, id: ev.pointerId, img: $(`#board [data-sq="${sq}"] img`), moved: false };
});
document.addEventListener('pointermove', ev => {
  if (!drag || ev.pointerId !== drag.id) return;
  const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 6) return;
  drag.moved = true; drag.img.classList.add('dragging'); drag.img.style.transform = `translate(${dx}px, ${dy}px)`;
});
const drop = ev => {
  if (!drag || ev.pointerId !== drag.id) return;
  const d = drag; drag = null;
  if (d.moved) { const to = ev.type === 'pointerup' && sqAt(ev.clientX, ev.clientY); R.picked = null; if (to && to !== d.sq) movePiece(d.sq, to).then(ok => { if (!ok) paintBoard(); }); else paintBoard(); } else if (d.again) { R.picked = null; paintBoard(); }
};
document.addEventListener('pointerup', drop); document.addEventListener('pointercancel', drop);
addEventListener('hashchange', () => { scrollTo(0, 0); if (sheetOpen()) closeSheet(); render(); });

applyTheme(); render(); loadOpenings();
hasBigEngine().then(y => { bigReady = y; if (y && !R && !$('#pgn')?.value) render(); });
if ('serviceWorker' in navigator && !['127.0.0.1', 'localhost'].includes(location.hostname)) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__chess = { get R() { return R; }, settings };   // for the headless UI test
