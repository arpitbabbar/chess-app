// Clocks and how the game ended, read from the PGN. Pure functions, no DOM.
const WHO = { w: 'White', b: 'Black' };
const secs = t => t.split(':').reduce((s, x) => s * 60 + +x, 0);

/**
 * comments[i] = the PGN comment after move i. → { base, inc, left: [seconds on the mover's clock after move i], spent: [seconds] } or null.
 * Daily games have no running clock, so they give null.
 */
export function clocks(moves, comments, control = '') {
  const left = moves.map((_, i) => { const m = /%clk\s+(\d+:\d+:\d+(?:\.\d+)?)/.exec(comments[i] || ''); return m ? secs(m[1]) : null; });
  if (control.includes('/') || left.filter(x => x != null).length < moves.length / 2) return null;
  const [, b, i] = /^(\d+)(?:\+(\d+))?$/.exec(control) || [], inc = +(i || 0), base = b ? +b : null, prev = { w: base, b: base }, first = { w: true, b: true };
  const spent = left.map((t, k) => {
    const s = moves[k].side, was = prev[s], start = first[s]; prev[s] = t ?? was; first[s] = false;
    if (t == null || was == null || (start && inc && t === base)) return null;   // Lichess: the first move is free
    return Math.max(0, was - t + inc);
  });
  return { base, inc, left, spent };
}
/** Seconds on `side`'s clock when `ply` moves have been played. */
export function clockAt(c, moves, side, ply, end) {
  if (end?.how === 'time' && end.loser === side && ply >= moves.length) return 0;
  for (let i = ply - 1; i >= 0; i--) if (moves[i].side === side && c.left[i] != null) return c.left[i];
  return c.base;
}
/** 95.4 → "1:35", 8.2 → "0:08.2", 3700 → "1:01:40" */
export function clockText(s) {
  if (s == null) return '';
  const p = n => String(n).padStart(2, '0'), t = Math.floor(s), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60;
  if (s > 0 && s < 20) { const d = Math.floor(s * 10); return `0:${p(Math.floor(d / 10))}.${d % 10}`; }
  return h ? `${h}:${p(m)}:${p(t % 60)}` : `${m}:${p(t % 60)}`;
}
/** 2.3 → "2.3s", 17.5 → "18s", 72 → "1m 12s" */
export const spentText = s => { if (s == null) return ''; if (s < 9.95) return `${s.toFixed(1)}s`; const r = Math.round(s); return r < 60 ? `${r}s` : `${Math.floor(r / 60)}m${r % 60 ? ` ${r % 60}s` : ''}`; };
/** When you'd call it time trouble, for this length of game. */
export const lowTime = base => (base == null ? 30 : base <= 120 ? 10 : base <= 300 ? 30 : base <= 900 ? 60 : 120);

/** How the game finished. → { how, loser: 'w' | 'b' | null, text: "neo619u won on time" } or null if the PGN doesn't say. */
export function ending(h, moves, boardEnd) {
  const res = h.Result, term = h.Termination || '', win = res === '1-0' ? 'w' : res === '0-1' ? 'b' : boardEnd === 'mate' ? moves.at(-1).side : null;
  const name = s => h[s === 'w' ? 'White' : 'Black'] || WHO[s];
  if (win) {
    const loser = win === 'w' ? 'b' : 'w';
    const how = boardEnd === 'mate' || /checkmate/i.test(term) ? 'checkmate' : /on time|time forfeit/i.test(term) ? 'time' : /abandon/i.test(term) ? 'abandoned' : /resign/i.test(term) || /^normal$/i.test(term) ? 'resignation' : '';
    return { how, loser, text: `${name(win)} won${{ checkmate: ' by checkmate', time: ' on time', abandoned: `: ${name(loser)} left the game`, resignation: ' by resignation' }[how] || ''}` };
  }
  if (res === '1/2-1/2' || boardEnd === 'draw') return { how: 'draw', loser: null, text: `Draw${/drawn( by .+)/i.exec(term)?.[1] || ''}` };
  return null;
}

/** The time story of a game. marks[i].label decides what counts as a mistake. */
export function timeStory(c, moves, marks, end, bad) {
  const low = lowTime(c.base), out = { low, w: null, b: null };
  for (const side of ['w', 'b']) {
    const mine = moves.map((m, i) => i).filter(i => moves[i].side === side && c.spent[i] != null);
    if (!mine.length) continue;
    const slow = mine.reduce((a, i) => (c.spent[i] > c.spent[a] ? i : a)), errs = moves.map((m, i) => i).filter(i => moves[i].side === side && bad.has(marks[i].label));
    // what was on the clock when they started thinking
    const before = i => clockAt(c, moves, side, i, null), rushed = errs.filter(i => before(i) != null && before(i) < low);
    out[side] = { end: clockAt(c, moves, side, moves.length, end), average: mine.reduce((s, i) => s + c.spent[i], 0) / mine.length, slow, errs: errs.length, rushed: rushed.length, fast: errs.filter(i => c.spent[i] != null && c.spent[i] < 3).length };
  }
  return out;
}
