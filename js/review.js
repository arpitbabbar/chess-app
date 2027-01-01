// Puts a whole review together from the game and the engine's results. No DOM.
import { label, gameAccuracy, winAt, LABELS, BAD } from './score.js';
import { at, offer, playLine, takeOn } from './tactics.js';
import { explain } from './explain.js';

/** Result for a finished position, which the engine has nothing to say about. */
export const finished = game => (game.end === 'mate' ? { over: 'mate', win: game.moves.at(-1).side === 'w' ? 1 : 0 } : game.end === 'draw' ? { over: 'draw', win: 0.5 } : null);

/** Things about a move that don't depend on the engine. prev = the move before it, if any ({ to, captured }) */
export function facts(fen, uci, prev) {
  const step = playLine(fen, [uci])[0], ch = at(fen), sac = !!offer(step);
  return {
    step, side: step.color, uci, legal: ch.moves().length, sacrifice: () => sac, sac,
    // taking back, or taking something that was simply free, is never "Great"
    obvious: !!step.captured && ((prev?.captured && prev.to === step.to) || takeOn(ch, step.to).gain >= 1),
  };
}
/** results[i] = engine result for position i (may have gaps while it is still working). → marks[i] for move i, or undefined. `known` keeps the facts between calls. */
export function markMoves(game, results, bookUpto, known = []) {
  const marks = [];
  game.moves.forEach((m, i) => {
    if (!results[i] || !results[i + 1] || (i && !marks[i - 1])) return;
    known[i] ||= facts(game.fens[i], m.uci, game.moves[i - 1]);
    marks[i] = label({ ...known[i], book: i < bookUpto }, results[i], results[i + 1], i && marks[i - 1].label !== 'book' ? marks[i - 1].loss : 0);
  });
  return marks;
}
/** After the quick look: which positions deserve a deeper one. → [{ i, think }] */
export function lookAgain(game, results, marks, known, d, done = new Map()) {
  const want = new Map(), add = (i, think) => { if (!results[i].over && !(want.get(i)?.[0] > think[0]) && !(done.get(i) >= think[0])) want.set(i, think); };
  marks.forEach((k, i) => {
    if (k.label === 'book' || k.label === 'forced' || k.was < 0.1) return;   // theory, no choice, or already lost
    const think = known[i].sac ? d.sac : k.loss >= 0.02 || k.label === 'great' ? d.again : null;
    if (think) { add(i, think); add(i + 1, think); }
  });
  want.forEach((think, i) => done.set(i, think[0]));
  return [...want].map(([i, think]) => ({ i, think }));
}
/** Label and explain a move tried on the analysis board. */
export function judge(fen, uci, before, after, prev) {
  const mark = label(facts(fen, uci, prev), before, after);
  return { ...mark, ...explain({ fen, uci, backTo: prev?.captured ? prev.to : null, ...mark, before, after }) };
}
export const explainMove = (game, results, mark, i) => explain({ fen: game.fens[i], uci: game.moves[i].uci, backTo: game.moves[i].captured && game.moves[i - 1]?.captured ? game.moves[i - 1].to : null, ...mark, before: results[i], after: results[i + 1] });

export function summary(game, results, marks) {
  const wins = results.map(winAt);
  const counts = { w: {}, b: {} };
  marks.forEach((k, i) => { const c = counts[game.moves[i].side]; c[k.label] = (c[k.label] || 0) + 1; });
  const moves = game.moves.map((m, i) => ({ side: m.side, loss: marks[i].loss }));
  // the moments that decided the game: the biggest swings, in the order they happened
  const key = marks.map((k, i) => ({ i, loss: k.loss })).filter(k => k.loss >= 0.1 && BAD.has(marks[k.i].label)).sort((a, b) => b.loss - a.loss).slice(0, 5).sort((a, b) => a.i - b.i).map(k => k.i);
  const special = marks.flatMap((k, i) => (k.label === 'brilliant' ? [i] : []));
  return { accuracy: gameAccuracy(wins, moves), counts, key, special };
}
export { LABELS, BAD };
