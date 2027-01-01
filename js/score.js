// Turning engine scores into winning chances, move labels and accuracy. Pure functions, no DOM.
// A "position result" is { lines: [{ cp | mate, pv: [uci…] }], depth } with scores from White's side,
// or { over: 'mate' | 'draw', win } when the game is finished there.

/** White's winning chances, 0..1. Curve fitted by Lichess on real games. */
export function winOf(line) {
  if (line.mate != null) return line.mate > 0 ? 1 : 0;
  const cp = Math.max(-1000, Math.min(1000, line.cp));
  return 1 / (1 + Math.exp(-0.00368208 * cp));
}
export const winAt = r => (r.over ? r.win : winOf(r.lines[0]));
export const forSide = (w, side) => (side === 'w' ? w : 1 - w);

/** "+1.3", "-0.4", "M3", "-M2" */
export function scoreText(r) {
  if (r.over) return r.over === 'draw' ? '½' : r.win ? '1-0' : '0-1';
  const l = r.lines ? r.lines[0] : r;
  if (l.mate != null) return (l.mate < 0 ? '-' : '') + 'M' + Math.abs(l.mate);
  const p = l.cp / 100;
  return (p > 0 ? '+' : p < 0 ? '-' : '') + Math.abs(p).toFixed(Math.abs(p) >= 10 ? 0 : 1);
}

export const LABELS = {
  brilliant: { name: 'Brilliant', mark: '!!' },
  great: { name: 'Great', mark: '!' },
  best: { name: 'Best', mark: '★' },
  excellent: { name: 'Excellent', mark: '✓' },
  good: { name: 'Good', mark: '✓' },
  book: { name: 'Book', mark: 'B' },
  forced: { name: 'Forced', mark: '→' },
  inaccuracy: { name: 'Inaccuracy', mark: '?!' },
  mistake: { name: 'Mistake', mark: '?' },
  miss: { name: 'Miss', mark: '✕' },
  blunder: { name: 'Blunder', mark: '??' },
};
export const BAD = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

/**
 * Label one move. Cut-offs follow chess.com's published "expected points" table.
 * m = { side, uci, legal (number of legal moves), book, obvious, sacrifice: () => bool }
 * prevLoss = how much the opponent's move just before this one threw away.
 */
export function label(m, before, after, prevLoss = 0) {
  const top = before.lines[0];
  const was = forSide(winOf(top), m.side);
  const now = forSide(winAt(after), m.side);
  const isBest = top.pv[0] === m.uci || (after.over === 'mate');
  const loss = isBest ? 0 : Math.max(0, was - now);
  const out = l => ({ label: l, loss, was, now });
  if (m.book && loss < 0.1) return out('book');
  if (m.legal === 1) return out('forced');
  const second = before.lines[1] && forSide(winOf(before.lines[1]), m.side);
  const other = isBest ? second : was;   // what the best alternative would have given
  // walking into a forced mate is never a good move, even in a lost position (longer mates: nobody would see them)
  const mated = l => l && l.mate != null && Math.abs(l.mate) <= 5 && (l.mate > 0) !== (m.side === 'w');
  if (!isBest && !after.over && mated(after.lines[0]) && !mated(top) && loss < 0.05) return out('inaccuracy');
  if (after.over === 'mate') return out('best');
  if (loss <= 0.05 && now >= 0.45 && (other == null || other < 0.95) && m.sacrifice()) return out('brilliant');   // best or nearly best
  if (loss <= 0.02) {
    if (isBest && second != null && !m.obvious && was >= 0.4 && second < 0.9 && was - second >= 0.15) return out('great');
    return out(isBest ? 'best' : 'excellent');
  }
  if (loss < 0.05) return out('good');
  if (loss < 0.1) return out('inaccuracy');
  // The opponent just slipped, and this lets them off the hook without being worse yourself
  if (prevLoss >= 0.1 && was >= 0.65 && now >= 0.4) return out('miss');
  return out(loss < 0.2 ? 'mistake' : 'blunder');
}

/* ---------- accuracy (Lichess's published formula) ---------- */
export const moveAccuracy = loss => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss * 100) - 3.1669));
/** wins = White's chances at every position (n+1 of them); moves = [{ side, loss }] */
export function gameAccuracy(wins, moves) {
  const size = Math.max(2, Math.min(8, Math.floor(moves.length / 10)));
  const sd = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };
  const res = {};
  for (const side of ['w', 'b']) {
    let sw = 0, sum = 0, inv = 0, n = 0;
    moves.forEach((m, i) => {
      if (m.side !== side) return;
      const end = Math.max(size, i + 2);   // the swingier the moment, the more the move counts
      const w = Math.max(0.5, Math.min(12, sd(wins.slice(end - size, end)) * 100));
      const acc = moveAccuracy(m.loss);
      sw += w; sum += w * acc; inv += 1 / Math.max(acc, 1); n++;
    });
    res[side] = n ? (sum / sw + n / inv) / 2 : null;
  }
  return res;
}
