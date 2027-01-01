// Puts a whole review together from the game and the engine's results. No DOM.
import { label, gameAccuracy, winAt, LABELS, BAD } from './score.js';
import { at, offer, playLine, takeOn } from './tactics.js';
import { Chess } from '../vendor/chess.js';
import { explain } from './explain.js';

/** Result for a finished position, which the engine has nothing to say about. */
export const finished = game => (game.end === 'mate' ? { over: 'mate', win: game.moves.at(-1).side === 'w' ? 1 : 0 } : game.end === 'draw' ? { over: 'draw', win: 0.5 } : null);

/** results[i] = engine result for position i (may have gaps while it is still working). → marks[i] for move i, or undefined */
export function markMoves(game, results, bookUpto, old = []) {
  const marks = [];
  game.moves.forEach((m, i) => {
    if (old[i]) { marks[i] = old[i]; return; }
    if (!results[i] || !results[i + 1] || (i && !marks[i - 1])) return;
    const fen = game.fens[i], prev = game.moves[i - 1];
    marks[i] = label({
      side: m.side, uci: m.uci, book: i < bookUpto, legal: new Chess(fen).moves().length,
      // taking back, or taking something that was simply free, is never "Great"
      obvious: !!m.captured && ((prev?.captured && prev.to === m.to) || takeOn(at(fen), m.to).gain >= 1),
      sacrifice: () => !!offer(playLine(fen, [m.uci])[0]),
    }, results[i], results[i + 1], i && marks[i - 1].label !== 'book' ? marks[i - 1].loss : 0);
  });
  return marks;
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
