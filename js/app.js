// The app shell: the home screen, and a review with three tabs (Report, Review, Analyse) on one fixed screen.
import { APP_NAME, APP_VERSION, DEPTHS, ENGINES, REVIEW } from './config.js';
import { $, busy, closeSheet, esc, icon, openSheet, runUndo, sheetOpen, toast, undoBar } from './ui.js';
import { game, games, putGame, removeGame, setSetting, settings } from './store.js';
import { opening, readGame } from './pgn.js';
import { hasBigEngine, liveEngine, team } from './engine.js';
import { BAD, LABELS, explainMove, finished, judge, lookAgain, markMoves, summary } from './review.js';
import { scoreText, winAt } from './score.js';
import { at, playLine } from './tactics.js';
import { boardHtml, slide } from './board.js';
import { cleanName, gameNo, recent } from './chesscom.js';
import { clockAt, clockText, lowTime, spentText, timeStory } from './time.js';
import { standing } from './explain.js';

const SAMPLE = `[Event "A night at the opera, Paris 1858"]\n[White "Paul Morphy"]\n[Black "Duke Karl and Count Isouard"]\n[Date "1858.11.02"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;
let draft = '', problem = '', bigReady = false, openings = null;
const loadOpenings = async () => (openings ||= await (await fetch('data/openings.json')).json().catch(() => ({ names: {}, book: [] })));
const applyTheme = () => { document.documentElement.dataset.board = settings.board; const t = settings.theme; if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; };
const wide = matchMedia('(min-width: 700px) and (min-aspect-ratio: 1/1)');   // board and panel side by side

/* ---------- small pieces of text ---------- */
const FIG = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞' };
/** Nxc7+ → ♞xc7+ (on text that is already escaped) */
const fig = html => html.replace(/\b([KQRBN])(?=[a-h]?[1-8]?x?[a-h][1-8])/g, (_, p) => `<span class="fig" aria-label="${p}">${FIG[p]}</span>`).replace(/=([QRBN])/g, (_, p) => `=<span class="fig" aria-label="${p}">${FIG[p]}</span>`);
const text = t => fig(esc(t));
const mv = san => `<span>${fig(san)}</span>`;   // one unbroken move, also inside flex buttons
const badge = l => `<b class="badge l-${l}" title="${LABELS[l].name}">${LABELS[l].mark}</b>`;
const AN = { excellent: 'excellent', inaccuracy: 'an inaccuracy', mistake: 'a mistake', miss: 'a missed chance', blunder: 'a blunder', best: 'the best move', great: 'a great move', good: 'good', brilliant: 'brilliant', book: 'a book move', forced: 'forced' };
const who = (g, s) => g.headers[s === 'w' ? 'White' : 'Black'] || (s === 'w' ? 'White' : 'Black');
const result = g => (g.headers.Result || '').replace('1/2-1/2', '½–½').replace('-', '–');
const dots = m => `${m.no}${m.side === 'w' ? '.' : '…'}`;

/* ================= home ================= */
const seg = (name, opts) => `<div class="seg" role="group">${Object.entries(opts).map(([k, v]) => `<button data-action="set" data-key="${name}" data-value="${k}" aria-pressed="${settings[name] === k}" class="${settings[name] === k ? 'active' : ''}">${v}</button>`).join('')}</div>`;
const engineOptions = () => `<div class="opt"><p>Engine</p>${seg('engine', { lite: 'Stockfish Lite', full: 'Stockfish Full' })}
    <small>${settings.engine === 'full' && bigReady ? 'The strongest engine there is. Already on this device.' : ENGINES[settings.engine].note}</small></div>
  <div class="opt"><p>How hard it thinks</p>${seg('depth', Object.fromEntries(Object.entries(DEPTHS).map(([k, d]) => [k, d.name])))}</div>`;

function gameRow(g) {
  const acc = g.acc ? `<span class="accs"><i class="w">${Math.round(g.acc.w ?? 0)}</i><i class="b">${Math.round(g.acc.b ?? 0)}</i></span>` : '';
  const line = c => `<span class="p"><i class="dot ${c}"></i><span class="ellipsis">${esc(who(g, c))}</span>${(g.headers.Result === '1-0' && c === 'w') || (g.headers.Result === '0-1' && c === 'b') ? `<em>won${/on time|time forfeit/i.test(g.headers.Termination || '') ? ' on time' : ''}</em>` : ''}</span>`;
  return `<div class="game-row"><button class="open" data-action="open" data-id="${g.id}"><span class="ps">${line('w')}${line('b')}<small class="ellipsis">${[g.opening, g.headers.Date?.replace(/\./g, '-')].filter(Boolean).map(esc).join(' · ')}</small></span>${acc}</button>
    <button class="icon-btn quiet" data-action="remove" data-id="${g.id}" aria-label="Remove this game">${icon('trash-2')}</button></div>`;
}
/* ---------- your chess.com games ---------- */
let C = { games: [], older: null, shown: 8, at: 0, loading: false, error: '' };
const ago = t => { const m = (Date.now() - t) / 60000; return m < 2 ? 'just now' : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : m < 2880 ? 'yesterday' : m < 10080 ? `${Math.floor(m / 1440)} days ago` : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };
const reviewed = url => { const n = gameNo(url); return n && games().find(g => (g.src || g.headers.Link) && gameNo(g.src || g.headers.Link) === n); };
async function loadGames(more = false) {
  const name = settings.chesscom; if (!name || C.loading) return;
  const c = C; c.loading = true; c.error = ''; paintMine();
  try {
    const got = await recent(name, more ? c.older : null);
    if (C !== c) return;   // the username changed meanwhile
    c.games = more ? [...c.games, ...got.games] : got.games; c.older = got.older; c.at = Date.now(); c.loaded = true;
  } catch (e) { c.error = e.message; if (!c.loaded && /no chess.com player/.test(e.message)) { c.typed = name; setSetting('chesscom', ''); } }
  c.loading = false; if (C === c) paintMine();
}
const freshen = () => { if (!R && settings.chesscom && Date.now() - C.at > 60000) loadGames(); };
function mineHtml() {
  const name = settings.chesscom;
  if (!name) return `<h2>See what really happened in your game</h2><p>Every move checked and explained in plain words.</p>
    <label class="who" for="cc">Your chess.com username</label>
    <div class="ask"><input id="cc" value="${esc(C.typed || '')}" autocapitalize="off" autocomplete="username" spellcheck="false" enterkeyhint="go" placeholder="Username"><button class="btn primary" data-action="connect">Find my games</button></div>
    ${C.error ? `<p class="err" role="alert">${esc(C.error)}</p>` : ''}`;
  const rows = C.games.slice(0, C.shown).map((g, i) => {
    const old = reviewed(g.url), acc = old?.acc?.[g.side];
    return `<button class="pick" data-action="pick" data-i="${i}"><i class="dot ${g.side}" title="You played ${g.side === 'w' ? 'White' : 'Black'}"></i><span class="ps"><span class="p"><span class="ellipsis">${esc(g.foe)}</span><small>${g.rating || ''}</small></span><small class="ellipsis">${[ago(g.at), g.how, g.pace, g.opening].filter(Boolean).map(esc).join(' · ')}</small></span>${acc != null ? `<span class="seen" title="Your accuracy">${Math.round(acc)}</span>` : ''}<b class="out ${g.outcome}">${{ won: 'Won', lost: 'Lost', draw: 'Draw' }[g.outcome]}</b></button>`;
  }).join('');
  return `<h2>Which game shall we look at?</h2><p class="conn"><span class="ellipsis">${esc(name)} on chess.com</span><button data-action="reload" aria-label="Check for new games">${C.loading ? '<span class="spinner"></span>' : icon('refresh-cw')}</button><button data-action="disconnect">Change</button></p>
    ${C.error ? `<p class="err" role="alert">${esc(C.error)}</p>` : ''}
    <div class="picks">${rows || (C.loading ? '<div class="pick ghost"></div>'.repeat(5) : C.error ? '' : '<p class="muted">No games there yet. Play one and come back.</p>')}</div>
    ${C.games.length > C.shown || C.older?.length ? `<button class="btn block" data-action="older" ${C.loading ? 'disabled' : ''}>Show older games</button>` : ''}`;
}
function paintMine() { const el = $('#mine'); if (!el) return; const typing = document.activeElement?.id === 'cc'; el.innerHTML = mineHtml(); if (typing) $('#cc')?.focus(); }

function home() {
  const rows = games().map(gameRow).join('');
  return `<div class="home"><header class="home-head"><h1>${APP_NAME}</h1><button class="icon-btn" data-action="settings" aria-label="Settings">${icon('settings')}</button></header>
    <section class="hero"><div id="mine">${mineHtml()}</div></section>
    <section class="rest"><div class="tiles"><button data-action="paste">${icon('clipboard-paste')}<span><b>Paste a game</b><small>Any PGN</small></span></button><button data-action="free">${icon('sparkles')}<span><b>Analysis board</b><small>Try any moves</small></span></button></div>
      <details id="hand" ${problem || draft ? 'open' : ''}><summary>Type or paste a PGN by hand</summary>
        <textarea id="pgn" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Game PGN" placeholder="1. e4 e5 2. Nf3 Nc6 …">${esc(draft)}</textarea>
        <p class="err" role="alert" ${problem ? '' : 'hidden'}>${esc(problem)}</p>
        <button class="btn block" data-action="start" id="go" ${draft.trim() ? '' : 'hidden'}>Review this game ${icon('arrow-right')}</button>
        <p><b>chess.com:</b> open the game, tap Share, choose PGN, copy.<br><b>Lichess:</b> open the game, scroll to “FEN &amp; PGN”, copy the PGN.</p></details>
      ${rows ? `<h3>Reviewed</h3><div class="list">${rows}</div>` : ''}
      <p class="foot">${icon('shield-check')}<span>Reviews run on this device and stay here. <button class="link" data-action="sample">Try a famous game</button></span></p></section></div>`;
}

/* ================= the open review ================= */
let R = null;   // { id, rec, game, op, results, marks, known, says, sum, ply, tab, line, flip, more, job, … }
const isOpen = id => R && R.id === id;

async function openReview(id) {
  const rec = game(id); if (!rec) { location.hash = ''; return; }
  if (R) R.job?.stop();
  if (rec.v !== REVIEW) delete rec.results;   // reviewed with an older method: do it again
  const g = readGame(rec.pgn), me = [...settings.me, settings.chesscom].filter(Boolean).map(n => n.toLowerCase());
  const mine = { w: me.includes((rec.headers.White || '').toLowerCase()), b: me.includes((rec.headers.Black || '').toLowerCase()) };
  R = { id, rec, game: g, op: { upto: 0 }, results: rec.results ? [...rec.results] : [], marks: [], known: [], says: [], ply: 0, tab: 'report', line: null, flip: mine.b && !mine.w, more: false };
  const mineR = R; R.op = opening(g, await loadOpenings());
  if (R !== mineR) return;
  if (rec.opening !== (R.op.name || '')) { rec.opening = R.op.name || ''; putGame(rec); }
  refresh();
  if (!complete()) run(); else render();
}
const complete = () => R.game.fens.every((_, i) => R.results[i]);
function refresh() { R.marks = markMoves(R.game, R.results, R.op.upto, R.known); R.sum = complete() && R.marks.length === R.game.moves.length ? summary(R.game, R.results, R.marks) : null; }
const moments = () => (R.sum ? [...new Set([...R.sum.key, ...R.sum.special])].sort((a, b) => a - b) : []);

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
    Object.assign(me.rec, { results: me.results, engine: me.engine, depth: me.depth, v: REVIEW, acc: me.sum.accuracy });
    if (!putGame(me.rec)) toast('This browser’s storage is full, so the review won’t be kept.');
    paintWork(); if (!me.line) paint();
  }, e => { job.stop(); if (R !== me || e.name === 'AbortError') return; me.job = null; me.error = e.message; render(); });
}


const say = i => (R.says[i] ||= explainMove(R.game, R.results, R.marks[i], i));

/** A tappable line of moves. Its steps are kept in `shown` so a tap can put them on the board. */
let shown = [];
function lineHtml(baseFen, steps, title, max = 10) {
  const k = shown.push({ baseFen, steps: steps.slice(0, max), title }) - 1;
  let no = +baseFen.split(' ')[5], h = '';
  steps.slice(0, max).forEach((s, i) => { if (s.color === 'w') h += `<span>${no}.</span>`; else if (!i) h += `<span>${no}…</span>`; h += `<button data-action="line" data-k="${k}" data-i="${i}">${mv(s.san)}</button>`; if (s.color === 'b') no++; });
  return `<div class="line">${h}</div>`;
}

/* ---------- time ---------- */
/** "3+2" from "180+2" */
const control = () => { const m = /^(\d+)(?:\+(\d+))?$/.exec(R.rec.headers.TimeControl || ''); return m ? `${m[1] % 60 ? `${m[1]}s` : m[1] / 60}+${m[2] || 0}` : ''; };
/** How it ended, and for games that didn't end on the board, who was better at that moment. */
function endHtml() {
  const e = R.game.ending, r = R.results.at(-1); if (!e) return '';
  const extra = e.how === 'checkmate' || e.how === 'draw' || !r || r.over ? '' : `<small>${e.how === 'time' ? 'When the clock ran out' : 'At that moment'}, ${esc(standing(r).replace(' is ', ' was ').replace(' has ', ' had '))} on the board.</small>`;
  return `<div class="ended">${e.how === 'time' ? icon('clock') : ''}<span><b>${esc(e.text)}</b>${extra}</span></div>`;
}
function timeHtml() {
  const c = R.game.clock; if (!c) return '';
  const t = timeStory(c, R.game.moves, R.marks, R.game.ending, new Set(['mistake', 'miss', 'blunder'])), w = t.w, b = t.b; if (!w || !b) return '';
  const row = (f, label) => `<div><b>${f(w)}</b><span>${label}</span><b>${f(b)}</b></div>`;
  const slow = s => `<button data-action="go" data-ply="${s.slow + 1}">${spentText(c.spent[s.slow])} ${mv(R.game.moves[s.slow].san)}</button>`;
  const notes = ['w', 'b'].map(s => { const x = t[s], n = esc(who(R.rec, s)); return x.rushed >= 2 ? `${x.rushed} of ${n}’s ${x.errs} mistakes came with under ${t.low} seconds left.` : x.fast >= 2 ? `${x.fast} of ${n}’s ${x.errs} mistakes were played in under 3 seconds.` : ''; }).filter(Boolean);
  return `<h3>Time</h3><div class="counts times">${row(x => clockText(x.end), 'Left at the end')}${row(x => spentText(x.average), 'Average per move')}${row(slow, 'Longest think')}</div>${notes.map(n => `<p class="cap">${n}</p>`).join('')}`;
}
/** "18s · 1:35 left" for the move on the board */
function tookHtml(i) {
  const c = R.game.clock; if (!c || c.left[i] == null) return '';
  const low = c.left[i] < lowTime(c.base);
  return `<small class="took ${low ? 'low' : ''}">${icon('clock')}${c.spent[i] != null ? `${spentText(c.spent[i])} · ` : ''}${clockText(c.left[i])} left</small>`;
}

/* ---------- Report ---------- */
function reportHtml() {
  const s = R.sum, g = R.game, w = R.rec.headers.Result;
  if (!s) return R.error ? '' : `<div class="wait"><span class="spinner"></span><p>Checking your game…</p></div>`;
  const win = w === '1-0' ? 'w' : w === '0-1' ? 'b' : null, list = moments();
  const side = c => `<div class="side-acc ${win === c ? 'won' : ''}"><span class="p"><i class="dot ${c}"></i><span class="ellipsis">${esc(who(R.rec, c))}</span></span><b>${s.accuracy[c] == null ? '–' : s.accuracy[c].toFixed(1)}</b><small>${win === c ? 'accuracy · won' : 'accuracy'}</small></div>`;
  return `<p class="cap top">${[R.op.name, R.rec.headers.Date?.replace(/\./g, '-'), control()].filter(Boolean).map(esc).join(' · ')}</p>${endHtml()}<div class="versus">${side('w')}${side('b')}</div>
    <div class="graph" id="graph">${graphHtml()}</div><p class="cap">White’s winning chances. Tap anywhere to go there.</p>
    ${list.length ? `<h3>Key moments</h3><div class="moments">${list.map(i => `<button data-action="go" data-ply="${i + 1}">${badge(R.marks[i].label)}<span><b>${dots(g.moves[i])} ${fig(g.moves[i].san)}</b><small>${text(say(i).short)}</small></span>${icon('chevron-right')}</button>`).join('')}</div>` : '<p class="calm">No big mistakes by either side. A steady game.</p>'}
    ${timeHtml()}<h3>All moves</h3><div class="counts">${Object.keys(LABELS).filter(l => s.counts.w[l] || s.counts.b[l]).map(l => `<div><b>${s.counts.w[l] || 0}</b><span>${badge(l)}${LABELS[l].name}</span><b>${s.counts.b[l] || 0}</b></div>`).join('')}</div>`;
}

/* ---------- Review: one move at a time ---------- */
function coach(title, label, score, e, body, took = '') {
  return `<article class="coach ${label ? 'l-' + label : ''}"><header>${label ? badge(label) : '<span class="spinner"></span>'}<div class="ttl"><h2>${title}</h2>${took}</div>${score ? `<span class="score">${score}</span>` : ''}</header>
    ${e ? `<p class="short">${text(e.short)}</p>${body}` : '<p class="short muted">The engine is checking this move…</p>'}</article>`;
}
function whyHtml(e, lines) {
  if (!R.more) return '';
  const rest = e.why.filter(t => t !== e.short);
  return `<div class="why">${rest.map(t => `<p>${text(t)}</p>`).join('')}${lines}</div>`;
}
function reviewHtml() {
  const i = R.ply - 1, g = R.game;
  if (R.line) {   // showing an engine line on the board
    const l = R.line; shown = [];
    return `<article class="coach demo"><header><h2>${text(l.title)}</h2><button class="btn small" data-action="line-close">Back to the game</button></header>${lineHtml(l.baseFen, l.steps, l.title)}<p class="short muted">Use the arrows to step through it.</p></article>`;
  }
  if (i < 0) return `<article class="coach"><header><h2>Start of the game</h2></header><p class="short">${esc(R.op.name || 'Press the arrow to begin.')}</p></article>${movesHtml()}`;
  const m = g.moves[i], k = R.marks[i], title = `${fig(m.san)} ${k ? `is ${AN[k.label]}` : ''}`;
  const over = R.ply === g.moves.length && g.ending && g.ending.how !== 'checkmate' ? endHtml() : '';   // the last move: say how it ended
  if (!k) return over + coach(title, null, '', null, '', tookHtml(i)) + movesHtml();
  const e = say(i), bad = BAD.has(k.label), fen = g.fens[i], show = bad || k.label === 'good';
  const acts = `<div class="acts">${show && e.better ? `<button class="act best" data-action="demo" data-what="better">${icon('circle-check')} <span>Best: ${fig(e.better.san)}</span></button>` : ''}${bad && e.next ? `<button class="act" data-action="demo" data-what="next"><span>Then ${fig(e.next.steps[0].san)}</span></button>` : ''}<button class="act" data-action="more" aria-expanded="${R.more}">${R.more ? 'Less' : 'Why?'}</button></div>`;
  const lines = (show && e.better ? `<h4>Better: ${fig(e.better.san)}</h4>${e.better.why.filter(t => !e.short.includes(t)).map(t => `<p>${text(t)}</p>`).join('')}${lineHtml(fen, e.better.steps, `If ${e.better.san}`)}` : '')
    + (e.next ? `<h4>${esc(e.next.title)}</h4>${lineHtml(g.fens[i + 1], e.next.steps, e.next.title)}` : '');
  return over + coach(title, k.label, scoreText(R.results[i + 1]), e, acts + whyHtml(e, lines), tookHtml(i)) + movesHtml();
}
const moveBtn = (m, i, time) => `<button data-action="go" data-ply="${i + 1}" class="${R.ply === i + 1 && !R.line?.mine ? 'on' : ''}">${R.marks[i] ? badge(R.marks[i].label) : ''}${mv(m.san)}${time && R.game.clock?.spent[i] != null ? `<small>${spentText(R.game.clock.spent[i])}</small>` : ''}</button>`;
function movesHtml() {
  let h = '';
  R.game.moves.forEach((m, i) => { if (m.side === 'w' || !i) h += `<span>${m.no}</span>`; if (!i && m.side === 'b') h += '<span></span>'; h += moveBtn(m, i, true); });
  return `<div class="ml" id="moves">${h}</div>`;
}
const stripHtml = () => R.game.moves.map((m, i) => (m.side === 'w' || !i ? `<span>${dots(m)}</span>` : '') + moveBtn(m, i)).join('');

/** White's winning chances through the game. The move list is the same data as text. */
function graphHtml() {
  const n = R.game.moves.length, pts = [];
  for (let i = 0; i <= n && R.results[i]; i++) pts.push([(i / n) * 100, (1 - winAt(R.results[i])) * 100]);
  const path = pts.length > 1 ? `M0 100L${pts.map(p => p.map(x => x.toFixed(2)).join(' ')).join('L')}L${pts.at(-1)[0].toFixed(2)} 100z` : '';
  const key = new Set(moments());
  const marks = R.marks.map((k, i) => (key.has(i) ? `<i class="mark l-${k.label}" style="left:${((i + 1) / n) * 100}%;top:${Math.min(92, Math.max(8, pts[i + 1]?.[1] ?? 50))}%"></i>` : '')).join('');
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="White’s winning chances, move by move"><path d="${path}"/><line x1="0" x2="100" y1="50" y2="50" vector-effect="non-scaling-stroke"/></svg>${marks}${R.ply ? `<i class="now" style="left:${(R.ply / n) * 100}%"></i>` : ''}<span class="tip" hidden></span>`;
}

/* ---------- Analyse: your own moves, with the engine watching ---------- */
const lineFen = () => (R.line.i < 0 ? R.line.baseFen : R.line.steps[R.line.i].fen);
const fenNow = () => (R.line ? lineFen() : R.game.fens[R.ply]);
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
    if (!old || r.depth >= old.depth || (r.lines.length > old.lines.length && r.depth >= 14)) seen.set(fen, r);
    if (R === me && R.line?.mine && lineFen() === fen) paintTry();
  });
}
function tryOut() {   // start exploring from the position on the board
  if (R.line?.mine) return;
  const l = R.line, i = R.ply;
  R.tab = 'analyse';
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
  l.i++; paint(); watch(); autoReply();
}
/** With Auto-reply on: once the engine has had a proper look, the other side answers your move with its best one. */
let replyTimer = 0;
function autoReply() {
  clearTimeout(replyTimer);
  if (!settings.reply || !R?.line?.mine || R.line.i < 0) return;
  const me = R, fen = lineFen(), t0 = performance.now(); R.waiting = fen;
  const look = () => {
    if (R !== me || !R.line?.mine || lineFen() !== fen || !settings.reply) return;   // you moved on
    const r = seen.get(fen); if (r?.over) { R.waiting = null; return; }
    const ready = r && (r.final || r.depth >= 16 || (r.depth >= 10 && performance.now() - t0 > 1500));
    if (!ready || drag || R.picked) { replyTimer = setTimeout(look, 120); return; }
    const l = R.line, s = playLine(fen, r.lines[0].pv.slice(0, 1))[0];
    R.waiting = null; l.steps = [...l.steps.slice(0, l.i + 1), { ...s, auto: true }]; l.i++; paint(); watch();
  };
  replyTimer = setTimeout(look, 450);   // let your own move land first
}
let sheetAt = -1e9;   // on a phone, the tap that opens the promotion sheet also "clicks" it: ignore that one
async function movePiece(from, to) {
  const ms = at(fenNow()).moves({ square: from, verbose: true }).filter(m => m.to === to);
  if (!ms.length) return false;
  if (ms.length === 1) { playMove(from + to); return true; }
  sheetAt = performance.now();
  openSheet(`<h2>Promote to</h2><div class="promo">${['q', 'r', 'b', 'n'].map(p => `<button data-action="promote" data-uci="${from + to + p}" aria-label="${{ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[p]}"><img src="vendor/pieces/${ms[0].color}${p.toUpperCase()}.svg" alt=""></button>`).join('')}</div>`);
  return true;
}
function analyseHtml() {
  const l = R.line, fen = lineFen(), r = seen.get(fen), now = l.steps[l.i];
  const mine = now?.auto && l.i > 0 ? l.i - 1 : l.i, s = l.steps[mine], j = s ? verdict(mine) : null;   // after an automatic reply, keep talking about your move
  let no = +l.baseFen.split(' ')[5], moves = '';
  l.steps.forEach((x, i) => { if (x.color === 'w') moves += `<span>${no}.</span>`; else if (!i) moves += `<span>${no}…</span>`; moves += `<button data-action="try-go" data-i="${i}" class="${i === l.i ? 'on' : ''}">${x.judged ? badge(x.judged.label) : ''}${mv(x.san)}</button>`; if (x.color === 'b') no++; });
  const top = !r ? '<p class="muted"><span class="spinner"></span> Looking…</p>' : r.over ? `<p>${r.over === 'mate' ? 'Checkmate.' : 'It’s a draw.'}</p>`
    : r.lines.map(x => `<div class="row"><b class="score ${(x.mate ?? x.cp) < 0 ? 'neg' : ''}">${scoreText(x)}</b>${lineHtml(fen, playLine(fen, x.pv), 'Engine line', 9)}</div>`).join('');
  const acts = j ? `<div class="acts">${j.better && (BAD.has(j.label) || j.label === 'good') ? `<button class="act best" data-action="instead" data-uci="${j.better.steps[0].uci}">${icon('circle-check')} <span>Play ${fig(j.better.san)} instead</span></button>` : ''}${j.why.length > 1 ? `<button class="act" data-action="more" aria-expanded="${R.more}">${R.more ? 'Less' : 'Why?'}</button>` : ''}</div>` : '';
  return `${s ? coach(`${fig(s.san)} ${j ? `is ${AN[j.label]}` : ''}`, j?.label, r ? scoreText(r) : '', j, j ? acts + whyHtml(j, '') : '') : `<article class="coach"><header><h2>Your move</h2></header><p class="short">${settings.reply ? 'Make a move. The other side will answer with its best one.' : 'Move any piece, for either side. You’ll see at once if the idea works.'}</p></article>`}
    ${now?.auto && mine !== l.i ? `<p class="replied"><span>${now.color === 'w' ? 'White' : 'Black'} replied <b>${fig(now.san)}</b>. Your turn.</span></p>` : R.waiting === fen && settings.reply ? `<p class="replied"><span class="spinner"></span>${fen.split(' ')[1] === 'w' ? 'White' : 'Black'} is thinking…</p>` : ''}
    ${moves ? `<div class="mine-line"><div class="line">${moves}</div><button class="act" data-action="clear">Clear</button></div>` : ''}
    <div class="tops"><h4>Best moves now <small>${r && !r.over ? `depth ${r.depth}` : ''}</small></h4>${top}</div>`;
}
/** Redraws the analysis text, and the board only if nothing is being dragged. */
function paintTry() { if (!R?.line?.mine || !$('#panel')) return; shown = []; $('#panel').innerHTML = analyseHtml(); if (!drag) paintBoard(); }

/* ---------- the board and its surroundings ---------- */
function boardState() {
  const fen = fenNow(), o = { fen, flip: R.flip, mover: fen.split(' ')[1], picked: R.picked, dots: R.picked ? [...new Set(at(fen).moves({ square: R.picked, verbose: true }).map(m => m.to))] : null };
  const arrow = u => (u ? [{ from: u.slice(0, 2), to: u.slice(2, 4), kind: 'best' }] : []);
  if (R.line) {
    const l = R.line, j = l.mine && l.i >= 0 && !l.steps[l.i].auto ? verdict(l.i) : null;
    return { ...o, last: l.i >= 0 ? l.steps[l.i] : l.last, label: j?.label, arrows: l.mine ? arrow(seen.get(fen)?.lines?.[0].pv[0]) : [] };
  }
  const i = R.ply - 1, k = R.marks[i];
  return { ...o, last: R.game.moves[i], label: k?.label, arrows: k && BAD.has(k.label) ? arrow(R.results[i].lines[0].pv[0]) : [] };
}
const playerHtml = c => `<i class="dot ${c}"></i><span class="ellipsis">${esc(who(R.rec, c))}</span>${R.rec.headers[c === 'w' ? 'WhiteElo' : 'BlackElo'] ? `<small>${esc(R.rec.headers[c === 'w' ? 'WhiteElo' : 'BlackElo'])}</small>` : ''}${clockHtml(c)}`;
/** The clock at this point of the game; without clocks, the accuracy. */
function clockHtml(c) {
  const k = R.game.clock; if (!k) return R.sum?.accuracy[c] != null ? `<b title="Accuracy">${R.sum.accuracy[c].toFixed(1)}</b>` : '';
  const ply = R.tab === 'report' ? R.game.moves.length : R.ply, t = clockAt(k, R.game.moves, c, ply, R.game.ending);
  return `<b class="clock ${t < lowTime(k.base) ? 'low' : ''}" title="Time left">${icon('clock')}${clockText(t)}</b>`;
}
function paintEval() {
  const r = R.line ? seen.get(lineFen()) : R.results[R.ply], el = $('#eval'); if (!r) return;
  el.style.setProperty('--w', winAt(r)); el.title = `White’s winning chances: ${Math.round(winAt(r) * 100)}%`;
  el.querySelector('span').textContent = scoreText(r).replace(/^[+-]/, ''); el.classList.toggle('black', winAt(r) < 0.5);
}
let boardFen = null, movingUntil = 0, later = 0;
function paintBoard() {
  const el = $('#board'); if (!el) return;
  const wait = movingUntil - performance.now();   // don't cut a sliding piece short
  const st = boardState();
  if (wait > 0 && st.fen === boardFen) { clearTimeout(later); later = setTimeout(() => R && !drag && paintBoard(), wait + 10); paintEval(); return; }
  el.innerHTML = boardHtml(st); paintEval();
  if (!R.snap) movingUntil = performance.now() + slide(el, boardFen, st.fen);
  R.snap = false; boardFen = st.fen;
  const l = R.line, n = R.game.moves.length, set = (a, off) => { const b = $(`.controls [data-action="${a}"]`); if (b) b.disabled = off; };
  const end = l ? l.i >= l.steps.length - 1 : R.ply >= n, start = l?.mine ? l.i < 0 : !l && !R.ply;
  set('first', start); set('prev', start); set('next', end); set('last', end); set('moment', !!l || !moments().some(i => i + 1 > R.ply));
  document.querySelectorAll('.demo .line button').forEach((b, i) => b.classList.toggle('on', !!l && i === l.i));
}
function controlsHtml() {
  if (R.tab === 'report') return `<button class="btn primary big" data-action="begin" ${R.marks.length ? '' : 'disabled'}>Start review ${icon('arrow-right')}</button>`;
  const b = (a, ic, label) => `<button data-action="${a}" aria-label="${label}" title="${label}">${icon(ic)}</button>`;
  return b('first', 'chevrons-left', 'Start') + b('prev', 'chevron-left', 'Previous move') + `<button class="next" data-action="next" aria-label="Next move">${icon('chevron-right')}</button>` + b('last', 'chevrons-right', 'End')
    + (R.tab === 'review' ? `<button class="moment" data-action="moment">${icon('zap')} Key move</button>` : `<button class="moment reply" data-action="reply" role="switch" aria-checked="${!!settings.reply}" title="The other side answers your moves with its best move"><i></i>Auto-reply</button>`);
}
const TABS = { report: 'Report', review: 'Review', analyse: 'Analyse' };
function review() {
  const top = R.flip ? 'w' : 'b', bottom = R.flip ? 'b' : 'w';
  return `<div class="rv" id="rv"><header class="bar"><button class="icon-btn" data-action="home" aria-label="Back to my games">${icon('arrow-left')}</button>
      ${R.free ? '<h1>Analysis board</h1>' : `<nav class="tabs" role="tablist">${Object.entries(TABS).map(([k, v]) => `<button role="tab" data-action="tab" data-tab="${k}">${v}</button>`).join('')}</nav>`}
      <button class="icon-btn" data-action="flip" aria-label="Turn the board round">${icon('arrow-up-down')}</button><button class="icon-btn" data-action="settings" aria-label="Settings">${icon('settings')}</button><div id="work"></div></header>
    <section class="stage"><div class="player" data-side="${top}"></div><div class="bd ${R.flip ? 'flip' : ''}"><div class="eval" id="eval" style="--w:.5"><div></div><span></span></div><div class="board" id="board"></div></div><div class="player" data-side="${bottom}"></div></section>
    <section class="side"><div id="panel" class="panel"></div><div id="strip" class="strip"></div><div class="controls" id="controls"></div></section></div>`;
}
function workHtml() {
  if (R.error) return `<div class="oops" role="alert">${icon('circle-alert')}<span>${esc(R.error)}</span><button class="btn small" data-action="retry">Try again</button></div>`;
  if (!R.job) return '';
  const p = R.down != null ? R.down : R.done / (R.total || 1);
  return `<div class="prog" title="${esc(R.down != null ? 'Downloading the full engine, once' : R.stage)}"><i style="width:${Math.round(p * 100)}%"></i></div>${R.down != null ? `<p class="stage-text">Downloading the full engine, once… ${Math.round(p * 100)}%</p>` : ''}`;
}
function paintWork() { const el = $('#work'); if (el && R) el.innerHTML = workHtml(); }
/** While the engine works: new badges appear, but the text someone is reading is only redrawn if its verdict changed. */
function paintLive(changed) {
  if (!$('#rv') || R.line) return;
  if (R.tab === 'report' || changed) paintPanel(); else { const el = $('#moves'); if (el) { const y = el.scrollTop; el.outerHTML = movesHtml(); $('#moves').scrollTop = y; } }
  paintStrip(); paintEval();
}
function paintStrip() {
  const el = $('#strip'); if (!el || R.free) return;
  const x = el.scrollLeft; el.innerHTML = stripHtml(); el.scrollLeft = x;
  const on = el.querySelector('.on'); if (on) el.scrollTo({ left: on.offsetLeft - el.clientWidth / 2 + on.offsetWidth / 2, behavior: 'smooth' });
}
function paintPanel() {
  const el = $('#panel'); shown = [];
  el.innerHTML = R.tab === 'report' ? reportHtml() : R.tab === 'analyse' ? analyseHtml() : reviewHtml();
  const on = el.querySelector('.ml .on'), ml = $('#moves'); if (on) ml.scrollTop = on.offsetTop - ml.clientHeight / 2;
}
function paint() {
  $('#rv').dataset.tab = R.tab;
  document.querySelectorAll('.tabs button').forEach(b => { b.classList.toggle('on', b.dataset.tab === R.tab); b.setAttribute('aria-selected', b.dataset.tab === R.tab); });
  document.querySelectorAll('.player').forEach(p => { p.innerHTML = playerHtml(p.dataset.side); });
  $('#controls').innerHTML = controlsHtml(); paintWork(); paintPanel(); paintStrip(); paintBoard();
}
function go(ply) { R.ply = Math.max(0, Math.min(R.game.moves.length, ply)); R.line = null; R.picked = null; R.tab = 'review'; live.rest(); paint(); $('#panel').scrollTop = 0; }
function step(d) {
  const l = R.line;
  if (!l) return go(R.ply + d);
  R.picked = null;
  if (l.mine) { l.i = Math.max(-1, Math.min(l.steps.length - 1, l.i + d)); paint(); watch(); return; }
  if (l.i + d < 0) return closeLine();
  l.i = Math.min(l.steps.length - 1, l.i + d); paintBoard();
}
function closeLine() { if (!R.line || R.free) return; R.line = null; R.picked = null; R.tab = 'review'; live.rest(); paint(); }
function openTab(t) {
  if (t === R.tab) return;
  if (t === 'analyse') { tryOut(); paint(); watch(); return; }
  R.line = null; R.picked = null; live.rest(); R.tab = t; paint(); $('#panel').scrollTop = 0;
}
function openFree() {
  if (R) R.job?.stop();
  const fen = at('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1').fen();
  R = { id: 'board', free: true, tab: 'analyse', rec: { headers: {} }, game: { moves: [], fens: [fen] }, op: {}, results: [], marks: [], says: [], ply: 0, flip: false, line: { mine: true, baseFen: fen, steps: [], i: -1 } };
}

/* ================= shell ================= */
function render() {
  const app = $('#app'), id = location.hash === '#/board' ? 'board' : /^#\/game\/(.+)$/.exec(location.hash)?.[1];
  boardFen = null;
  if (!id) { if (R) { R.job?.stop(); R = null; live.rest(); } app.innerHTML = home(); freshen(); return; }
  if (id === 'board' && !isOpen(id)) { openFree(); app.innerHTML = review(); paint(); watch(); return; }
  if (!isOpen(id)) { live.rest(); openReview(id).catch(e => { console.error(e); toast(e.message); }); return; }
  app.innerHTML = review(); paint();
}
function start(pgn, src) {
  let g; try { g = readGame(pgn); } catch (e) { problem = e.message; draft = pgn; render(); return; }
  problem = ''; draft = '';
  const same = games().find(x => x.pgn === g.pgn) || reviewed(src || g.headers.Link);   // the same game again: open it instead of keeping two
  const id = same?.id || Date.now().toString(36);
  if (!same) putGame({ id, pgn: g.pgn, headers: g.headers, at: Date.now(), src });
  location.hash = `#/game/${id}`;
}
const BOARDS = { slate: 'Slate', green: 'Green', brown: 'Brown', blue: 'Blue', purple: 'Purple', grey: 'Grey' };
const boardOptions = () => `<div class="opt"><p>Board colour</p><div class="swatches" role="group">${Object.entries(BOARDS).map(([k, v]) => `<button data-action="set" data-key="board" data-value="${k}" data-board="${k}" aria-pressed="${settings.board === k}" class="${settings.board === k ? 'active' : ''}"><i><b></b><b></b><b></b><b></b></i>${v}</button>`).join('')}</div></div>`;
const settingsHtml = () => `<h2>Settings</h2>${boardOptions()}${engineOptions()}${R && !R.free ? `<button class="btn primary block" data-action="rerun">${icon('refresh-cw')} Review this game again</button>` : ''}
  <div class="opt"><p>Look</p>${seg('theme', { auto: 'Auto', dark: 'Dark', light: 'Light' })}</div>
  <label class="field">Other usernames you play under, so the board faces your side<input id="me" value="${esc(settings.me.join(', '))}" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="For example your Lichess name"></label>
  <p class="foot">${APP_NAME} ${APP_VERSION} · <a href="privacy.html">Privacy</a> · <a href="https://github.com/arpitbabbar/chess-app" target="_blank" rel="noopener">Source code (GPL-3.0)</a></p>`;

const actions = {
  paste: async () => {
    let t; try { t = await navigator.clipboard.readText(); } catch (e) { $('#hand').open = true; $('#pgn').focus(); toast('Press and hold in the box, then choose Paste'); return; }
    if (t.trim()) start(t); else toast('Nothing copied yet. Copy the PGN first.');
  },
  connect: () => {
    const name = cleanName($('#cc').value);
    C = { games: [], older: null, shown: 8, at: 0, loading: false, error: name ? '' : 'Type your chess.com username, like in your profile link.', typed: $('#cc').value };
    if (!name) { paintMine(); return; }
    setSetting('chesscom', name); loadGames();
  },
  disconnect: () => { C = { games: [], older: null, shown: 8, at: 0, loading: false, error: '', typed: settings.chesscom }; setSetting('chesscom', ''); paintMine(); $('#cc').focus(); $('#cc').select(); },
  reload: () => { loadGames(); },
  older: () => { C.shown += 8; if (C.games.length < C.shown && C.older?.length) loadGames(true); else paintMine(); },
  pick: el => { const g = C.games[el.dataset.i]; start(g.pgn, g.url); },
  sample: () => start(SAMPLE),
  start: () => start($('#pgn').value),
  free: () => { location.hash = '#/board'; },
  open: el => { location.hash = `#/game/${el.dataset.id}`; },
  remove: el => { const undo = removeGame(el.dataset.id); render(); undoBar('Game removed', () => { undo(); render(); }); },
  undo: runUndo, settings: () => openSheet(settingsHtml()), 'modal-close': () => { if (performance.now() - sheetAt > 400) closeSheet(); },
  set: el => { const t = $('#pgn'); if (t) draft = t.value; setSetting(el.dataset.key, el.dataset.value); applyTheme(); if (sheetOpen()) $('#modal-body').innerHTML = settingsHtml(); },
  home: () => { location.hash = ''; },
  flip: () => { R.flip = !R.flip; render(); },
  tab: el => openTab(el.dataset.tab),
  begin: () => { const first = R.op.upto; go(R.ply || Math.max(1, Math.min(first + 1, R.game.moves.length))); },   // skip the known opening moves
  more: () => { R.more = !R.more; if (R.line?.mine) paintTry(); else paintPanel(); },
  demo: el => { const e = say(R.ply - 1), better = el.dataset.what === 'better'; R.line = better ? { baseFen: R.game.fens[R.ply - 1], steps: e.better.steps.slice(0, 10), title: `If ${e.better.san}`, i: 0 } : { baseFen: R.game.fens[R.ply], steps: e.next.steps.slice(0, 10), title: e.next.title, i: 0 }; paint(); },
  instead: el => { const l = R.line; l.i -= l.steps[l.i].auto && l.i > 0 ? 2 : 1; playMove(el.dataset.uci); },
  reply: () => {
    setSetting('reply', !settings.reply); clearTimeout(replyTimer); R.waiting = null;
    toast(settings.reply ? 'Auto-reply on: make a move' : 'Auto-reply off: you move both sides');
    const l = R.line; if (settings.reply && l.i >= 0 && l.i === l.steps.length - 1 && !l.steps[l.i].auto) autoReply();   // your move is waiting for an answer
    paint();
  },
  clear: () => { R.line.steps = []; R.line.i = -1; paint(); watch(); },
  'try-go': el => { R.line.i = +el.dataset.i; R.picked = null; paint(); watch(); },
  promote: el => { closeSheet(); playMove(el.dataset.uci); },
  first: () => (R.line?.mine ? step(-999) : go(0)), prev: () => step(-1), next: () => step(1), last: () => (R.line?.mine ? step(999) : go(R.game.moves.length)),
  moment: () => { const n = moments().find(i => i + 1 > R.ply); if (n != null) go(n + 1); },
  go: el => go(+el.dataset.ply),
  line: el => {
    const l = shown[el.dataset.k], i = +el.dataset.i;
    if (R.line?.mine) { const m = R.line, extra = l.steps.slice(0, i + 1); m.steps = [...m.steps.slice(0, m.i + 1), ...extra]; m.i += extra.length; paint(); watch(); return; }
    if (R.line) { R.line.i = i; paintBoard(); return; }
    R.line = { ...l, i }; paint();
  },
  'line-close': closeLine,
  retry: () => run(),
  rerun: () => { closeSheet(); R.job?.stop(); live.rest(); Object.assign(R, { results: [], marks: [], says: [], sum: null, ply: 0, line: null, known: [], tab: 'report' }); run(); },
};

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
  const m = R.game.moves[p - 1]; tip.textContent = `${m ? `${dots(m)} ${m.san}` : 'Start'} · White ${Math.round(winAt(r) * 100)}%`;
  tip.style.left = `${Math.max(18, Math.min(82, (p / R.game.moves.length) * 100))}%`;
});
document.addEventListener('input', ev => { if (ev.target.id === 'pgn') { draft = ev.target.value; $('#go').hidden = !ev.target.value.trim(); if (problem) { problem = ''; $('#hand .err').hidden = true; } } });
document.addEventListener('change', ev => { if (ev.target.id === 'me') setSetting('me', ev.target.value.split(',').map(s => s.trim()).filter(Boolean)); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) freshen(); });   // back from a game on chess.com: show it
document.addEventListener('keydown', ev => {
  if (ev.key === 'Enter' && ev.target.id === 'cc') { actions.connect(); return; }
  if (ev.key === 'Escape') { if (sheetOpen()) closeSheet(); else if (R?.line && !R.free) closeLine(); return; }
  if (!R || sheetOpen() || !$('#board') || /INPUT|TEXTAREA/.test(ev.target.tagName) || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  const f = { ArrowRight: actions.next, ArrowLeft: actions.prev, Home: actions.first, End: actions.last, ArrowDown: R.line ? null : actions.moment }[ev.key];
  if (f) { ev.preventDefault(); f(); }
});
wide.addEventListener('change', () => { if (R) render(); });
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
  if (d.moved) { const to = ev.type === 'pointerup' && sqAt(ev.clientX, ev.clientY); R.picked = null; R.snap = true; if (to && to !== d.sq) movePiece(d.sq, to).then(ok => { if (!ok) paintBoard(); }); else paintBoard(); } else if (d.again) { R.picked = null; paintBoard(); }
};
document.addEventListener('pointerup', drop); document.addEventListener('pointercancel', drop);
addEventListener('hashchange', () => { scrollTo(0, 0); if (sheetOpen()) closeSheet(); render(); });

applyTheme(); render(); loadOpenings();
hasBigEngine().then(y => { bigReady = y; if (y && !R && !$('#pgn')?.value) render(); });
if ('serviceWorker' in navigator && !['127.0.0.1', 'localhost'].includes(location.hostname)) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__chess = { get R() { return R; }, settings };   // for the headless UI test
