// Facts about a position that can be checked on the board: what hangs, what a line wins, forks, pins…
// Nothing here guesses. The explanations are built only from what these functions return.
import { Chess } from '../vendor/chess.js';

export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king', Q: 'new queen' };
export const other = c => (c === 'w' ? 'b' : 'w');
export const at = fen => new Chess(fen, { skipValidation: true });
export const turnOf = fen => fen.split(' ')[1];
/** Same position with the other side to move ("what if they could move again?"). */
export const pass = fen => { const f = fen.split(' '); f[1] = other(f[1]); f[3] = '-'; return f.join(' '); };

/* ---------- geometry ---------- */
const FILES = 'abcdefgh';
const xy = s => [FILES.indexOf(s[0]), +s[1] - 1];
const sqAt = (x, y) => (x < 0 || x > 7 || y < 0 || y > 7 ? null : FILES[x] + (y + 1));
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const JUMP = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const dirs = t => (t === 'b' ? DIAG : t === 'r' ? STRAIGHT : t === 'q' ? [...DIAG, ...STRAIGHT] : []);
/** The pieces met along one direction, nearest first: [{ sq, type, color }] */
function ray(ch, from, [dx, dy]) {
  const hit = []; let [x, y] = xy(from);
  for (;;) { x += dx; y += dy; const s = sqAt(x, y); if (!s) return hit; const p = ch.get(s); if (p) hit.push({ sq: s, ...p }); }
}
/** Enemy pieces that the piece on `from` attacks right now. */
export function targets(ch, from) {
  const me = ch.get(from); if (!me) return [];
  const [x, y] = xy(from); let hits;
  if (me.type === 'n' || me.type === 'k' || me.type === 'p') {
    const steps = me.type === 'n' ? JUMP : me.type === 'k' ? [...DIAG, ...STRAIGHT] : [[1, me.color === 'w' ? 1 : -1], [-1, me.color === 'w' ? 1 : -1]];
    hits = steps.map(([dx, dy]) => sqAt(x + dx, y + dy)).filter(s => s && ch.get(s)).map(s => ({ sq: s, ...ch.get(s) }));
  } else hits = dirs(me.type).map(d => ray(ch, from, d)[0]).filter(Boolean);
  return hits.filter(h => h.color !== me.color);
}

/* ---------- captures ---------- */
/** What the side to move nets by capturing on `sq`, both sides using their cheapest piece first. */
export function takeOn(ch, sq) {
  const t = ch.get(sq), me = ch.turn();
  if (!t || t.color === me || t.type === 'k') return { gain: 0 };
  const from = ch.attackers(sq, me).sort((a, b) => VAL[ch.get(a).type] - VAL[ch.get(b).type]);
  for (const f of from) {
    let m; try { m = ch.move({ from: f, to: sq, promotion: 'q' }); } catch (e) { continue; }   // pinned
    const gain = VAL[t.type] + (m.promotion ? 8 : 0) - takeOn(ch, sq).gain;
    ch.undo();
    return { gain: Math.max(0, gain), from: f, san: m.san };
  }
  return { gain: 0 };
}
const pieces = (ch, color) => ch.board().flat().filter(p => p && p.color === color).map(p => ({ sq: p.square, type: p.type }));
/** Enemy pieces the side to move can win by simply capturing, biggest gain first. */
export function loose(fen) {
  const ch = at(fen);
  return pieces(ch, other(ch.turn())).map(p => ({ ...p, ...takeOn(ch, p.sq) })).filter(p => p.gain > 0).sort((a, b) => b.gain - a.gain);
}
/** Pieces of `side` that are in danger (as if it were the opponent's turn). */
export function inDanger(fen, side) {
  if (turnOf(fen) !== side) return loose(fen);
  return at(fen).isCheck() ? [] : loose(pass(fen));
}

/* ---------- lines ---------- */
export function playLine(fen, ucis) {
  const ch = at(fen), out = [];
  for (const u of ucis) {
    let m; try { m = ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch (e) { break; }
    out.push({ uci: u, san: m.san, from: m.from, to: m.to, piece: m.piece, captured: m.captured, promotion: m.promotion, color: m.color,
      castle: m.isKingsideCastle() || m.isQueensideCastle(), fen: ch.fen(), check: ch.isCheck(), mate: ch.isCheckmate() });
  }
  return out;
}
const count = fen => { const c = { w: {}, b: {} }; for (const x of fen.split(' ')[0]) { if (!/[a-z]/i.test(x)) continue; const s = x === x.toUpperCase() ? 'w' : 'b', t = x.toLowerCase(); c[s][t] = (c[s][t] || 0) + 1; } return c; };
/**
 * What a line does to the material for `side`, measured where the captures have stopped (looks at most `max` moves in).
 * { net, lost: ['n'], won: ['p'], end } with equal trades already crossed out.
 * A pawn that promotes counts as 'Q' (a new piece) in `won`, and in `theirNew` when the other side does it.
 */
export function swing(fen, steps, side, max = 8) {
  let end = -1;
  for (let i = 0; i < Math.min(max, steps.length); i++) {
    const nx = steps[i + 1];
    const calm = steps[i].mate || (nx ? !nx.captured && !nx.promotion : loose(steps[i].fen).length === 0);
    if (calm) end = i;
  }
  if (end < 0) return { net: 0, lost: [], won: [], end: -1 };
  const lost = [], won = []; let theirNew = 0;
  for (const m of steps.slice(0, end + 1)) {
    if (m.captured) (m.color === side ? won : lost).push(m.captured);
    if (m.promotion) { if (m.color === side) won.push('Q'); else theirNew++; }
  }
  const total = (f, s) => Object.entries(count(f)[s]).reduce((n, [t, k]) => n + (t === 'k' ? 0 : VAL[t] * k), 0), lead = f => total(f, side) - total(f, other(side));
  const net = lead(steps[end].fen) - lead(fen);
  for (const t of ['q', 'r', 'b', 'n', 'p']) while (lost.includes(t) && won.includes(t)) { lost.splice(lost.indexOf(t), 1); won.splice(won.indexOf(t), 1); }   // even trades
  for (const [x, y] of [['b', 'n'], ['n', 'b']]) while (lost.includes(x) && won.includes(y)) { lost.splice(lost.indexOf(x), 1); won.splice(won.indexOf(y), 1); }
  const order = l => l.sort((a, b) => 'Qqrbnp'.indexOf(a) - 'Qqrbnp'.indexOf(b));
  return { net, lost: order(lost), won: order(won), theirNew, end };
}

/* ---------- patterns ---------- */
const worth = (ch, t, by) => t.type === 'k' || VAL[t.type] > VAL[by] || ch.attackers(t.sq, t.color).length === 0;
/**
 * The tactic behind the first move of a line, if the line itself proves it: the piece really is captured (or it's mate).
 * { kind, a, b } where a / b are { sq, type }.
 */
export function motif(fen, steps, end = steps.length - 1) {
  const m = steps[0]; if (!m) return null;
  const before = at(fen), ch = at(m.fen), me = m.color;
  const later = steps.slice(1, end + 1).filter(s => s.color === me && s.captured);
  // follow a target if it runs away and gets caught anyway
  const falls = t => { let sq = t.sq; for (const s of steps.slice(1, end + 1)) { if (s.color !== me && s.from === sq) sq = s.to; else if (s.color === me && s.captured && s.to === sq) return true; } return false; };
  const type = m.promotion || m.piece;

  const hit = targets(ch, m.to).filter(t => worth(ch, t, type) && t.type !== 'p');
  if (hit.length >= 2 && hit.some(t => t.type !== 'k' && falls(t))) {
    hit.sort((a, b) => VAL[b.type] - VAL[a.type]);
    return { kind: 'fork', a: hit[0], b: hit[1] };
  }
  for (const d of dirs(type)) {
    const [x, y] = ray(ch, m.to, d);
    if (!x || !y || x.color === me || y.color === me) continue;
    if (VAL[x.type] > VAL[y.type] && y.type !== 'p' && falls(y)) return { kind: 'skewer', a: x, b: y };
    if (VAL[y.type] > VAL[x.type] && x.type !== 'p' && later.some(s => s.to === x.sq)) return { kind: 'pin', a: x, b: y };
  }
  for (const p of pieces(ch, me)) {   // a piece behind the one that moved
    if (p.sq === m.to || !dirs(p.type).length || before.get(p.sq)?.type !== p.type) continue;
    const old = new Set(targets(before, p.sq).map(t => t.sq));
    const t = targets(ch, p.sq).find(t => !old.has(t.sq) && t.sq !== m.to && worth(ch, t, p.type) && (t.type === 'k' ? later.length : falls(t)));
    if (t) return { kind: 'discovered', a: t, b: p };
  }
  if (m.captured) {
    const next = later[0];
    if (next && next.to !== m.to && before.get(next.to)?.color === other(me) && before.attackers(next.to, other(me)).includes(m.to)) return { kind: 'guard', a: { sq: m.to, type: m.captured }, b: { sq: next.to, type: next.captured } };
  }
  const t = targets(ch, m.to).find(t => t.type !== 'k' && t.type !== 'p' && falls(t) && worth(ch, t, type));
  if (t && !ch.isCheck() && stuck(m.fen, t)) return { kind: 'trap', a: t };
  return null;
}
/** A fork the piece on `sq` threatens to play next, from a square where it can't simply be taken. → { san, a, b } */
export function forkThreat(fen, sq) {
  const ch = at(fen), me = ch.get(sq)?.color;
  if (!me || (ch.turn() !== me && ch.isCheck())) return null;
  const c = ch.turn() === me ? ch : at(pass(fen));
  for (const m of c.moves({ square: sq, verbose: true })) {
    c.move(m);
    const safe = takeOn(c, m.to).gain === 0, hit = safe ? targets(c, m.to).filter(t => t.type !== 'p' && worth(c, t, m.promotion || m.piece)) : [];
    c.undo();
    if (hit.length >= 2) { hit.sort((a, b) => VAL[b.type] - VAL[a.type]); return { san: m.san, a: hit[0], b: hit[1] }; }
  }
  return null;
}
/** True if the attacked piece has no safe square to go to. */
function stuck(fen, t) {
  const ch = at(fen);
  return ch.moves({ square: t.sq, verbose: true }).every(m => { ch.move(m); const lost = takeOn(ch, m.to).gain - (m.captured ? VAL[m.captured] : 0); ch.undo(); return lost > 0; });
}
/** A real offer: after the move, the opponent can take a piece (not a pawn) and come out at least two pawns ahead. */
export function offer(step) {
  const t = loose(step.fen).find(p => p.type !== 'p');
  return t && t.gain - (step.captured ? VAL[step.captured] : 0) - (step.promotion ? 8 : 0) >= 2 ? t : null;
}
/** Mate along the last row, with the king shut in by its own pawns. */
export function backRank(step) {
  if (!step?.mate || !'rq'.includes(step.promotion || step.piece)) return false;
  const ch = at(step.fen), loser = ch.turn(), row = loser === 'w' ? '1' : '8';
  const k = ch.findPiece({ type: 'k', color: loser })[0];
  if (k[1] !== row || step.to[1] !== row) return false;
  const [x] = xy(k), y = loser === 'w' ? 1 : 6;
  return [-1, 0, 1].map(d => sqAt(x + d, y)).filter(Boolean).filter(s => { const p = ch.get(s); return p && p.color === loser && p.type === 'p'; }).length >= 2;
}
export const pawnsOnFile = (ch, file, color) => pieces(ch, color).filter(p => p.type === 'p' && p.sq[0] === file).length;
/** No enemy pawn can stop or take it on its way. */
export function isPassed(ch, sq, color) {
  const [x, y] = xy(sq);
  return !pieces(ch, other(color)).some(p => p.type === 'p' && Math.abs(xy(p.sq)[0] - x) <= 1 && (color === 'w' ? +p.sq[1] - 1 > y : +p.sq[1] - 1 < y));
}
export const isEndgame = fen => { const c = count(fen); const big = s => (c[s].q || 0) * 9 + (c[s].r || 0) * 5 + ((c[s].b || 0) + (c[s].n || 0)) * 3; return big('w') <= 13 && big('b') <= 13; };
export { pieces };
