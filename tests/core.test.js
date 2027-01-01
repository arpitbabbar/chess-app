import test from 'node:test';
import assert from 'node:assert/strict';
import { readGame, tidy, opening, key } from '../js/pgn.js';
import { label, winOf, scoreText, gameAccuracy } from '../js/score.js';
import { backRank, forkThreat, inDanger, loose, motif, offer, playLine, swing } from '../js/tactics.js';
import { explain, haul, trade } from '../js/explain.js';
import { finished, markMoves } from '../js/review.js';
import { parseInfo } from '../js/uci.js';
import { readFileSync } from 'node:fs';
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

test('reads a chess.com style PGN with clocks', () => {
  const g = readGame('[Event "Live Chess"]\n[White "a"]\n[Black "b"]\n[Result "1-0"]\n\n1. e4 {[%clk 0:09:58]} 1... e5 {[%clk 0:09:57.1]} 2. Nf3 {[%clk 0:09:50]} 1-0');
  assert.deepEqual(g.moves.map(m => m.san), ['e4', 'e5', 'Nf3']); assert.equal(g.headers.White, 'a'); assert.equal(g.fens.length, 4);
});
test('reads bare moves, zeros for castling, variations, comments, odd characters', () => {
  assert.equal(readGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. 0-0').moves.length, 7);
  assert.equal(readGame('1. e4 (1. d4 d5) e5 $1 {good} 2. Nf3\u00a0Nc6 ½–½').moves.length, 4);
  assert.equal(readGame('\ufeff[White “x”]\r\n\r\n1. d4 d5').headers.White, 'x');
});
test('takes the first of several games', () => {
  assert.equal(readGame('[Event "1"]\n\n1. e4 e5 1-0\n\n[Event "2"]\n\n1. d4 d5 2. c4 0-1').moves.length, 2);
});
test('games from a set position count moves from there', () => {
  const g = readGame('[SetUp "1"]\n[FEN "6k1/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 30"]\n\n30... h6 31. Ra8+');
  assert.deepEqual(g.moves.map(m => [m.no, m.side]), [[30, 'b'], [31, 'w']]);
});
test('errors a person can read', () => {
  assert.throws(() => readGame('  '), /Paste a game/); assert.throws(() => readGame('hello there'), /look like a PGN|No moves/);
  assert.throws(() => readGame('1. e4 e5 2. Ke3'), /Ke3.*legal/);
});
test('opening names', () => {
  const data = JSON.parse(readFileSync(new URL('../data/openings.json', import.meta.url)));
  const o = opening(readGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 h5'), data); assert.match(o.name, /Italian Game/); assert.equal(o.upto, 5);
  assert.equal(key(START), key(START.replace('0 1', '7 9')));
});
test('engine lines: score from White’s side', () => {
  const r = { lines: [] };
  parseInfo('info depth 16 seldepth 20 multipv 1 score cp 35 nodes 1 nps 2 hashfull 0 tbhits 0 time 3 pv e7e5 g1f3', 'b', r);
  parseInfo('info depth 16 seldepth 20 multipv 2 score mate -3 nodes 1 nps 2 time 3 pv a7a6', 'b', r);
  assert.equal(r.lines[0].cp, -35); assert.equal(r.lines[1].mate, 3); assert.deepEqual(r.lines[0].pv, ['e7e5', 'g1f3']);
  assert.equal(parseInfo('info depth 16 multipv 1 score cp 35 lowerbound nodes 1 pv e7e5', 'w', r), false);
});

const M = (o = {}) => ({ side: 'w', uci: 'e2e4', legal: 20, sacrifice: () => false, ...o });
const at = (cp, pv = 'a2a3', cp2 = cp) => ({ lines: [{ cp, pv: [pv] }, { cp: cp2, pv: ['h2h3'] }] });
test('labels follow the winning-chance cut-offs', () => {
  const l = after => label(M(), at(0), at(after)).label;
  assert.equal(l(-10), 'excellent'); assert.equal(l(-40), 'good'); assert.equal(l(-80), 'inaccuracy'); assert.equal(l(-150), 'mistake'); assert.equal(l(-300), 'blunder');
  assert.equal(label(M(), at(0, 'e2e4'), at(-60)).label, 'best');
  assert.equal(label(M({ side: 'b' }), at(0), at(300)).label, 'blunder');
});
test('special labels', () => {
  assert.equal(label(M({ legal: 1 }), at(0), at(-600)).label, 'forced'); assert.equal(label(M({ book: true }), at(0), at(-20)).label, 'book');
  assert.equal(label(M({ sacrifice: () => true }), at(50, 'e2e4'), at(50)).label, 'brilliant');
  assert.equal(label(M({ sacrifice: () => true }), at(1500, 'e2e4', 1400), at(1500)).label, 'best', 'already winning anyway');
  assert.equal(label(M(), at(0, 'e2e4', -300), at(0)).label, 'great'); assert.equal(label(M({ obvious: true }), at(0, 'e2e4', -300), at(0)).label, 'best');
  assert.equal(label(M(), at(400), at(20), 0.3).label, 'miss'); assert.equal(label(M(), at(400), at(20), 0).label, 'blunder');
  assert.equal(label(M(), at(-900), { lines: [{ mate: -2, pv: ['a7a6'] }] }).label, 'inaccuracy', 'walking into mate');
});
test('scores as text', () => { assert.equal(scoreText({ cp: 134 }), '+1.3'); assert.equal(scoreText({ mate: -2 }), '-M2'); assert.equal(winOf({ cp: 0 }), 0.5); });
test('accuracy: clean play is near 100, a blunder costs', () => {
  const side = i => (i % 2 ? 'b' : 'w'), clean = Array.from({ length: 20 }, (_, i) => ({ side: side(i), loss: 0 }));
  const a = gameAccuracy(Array(21).fill(0.5), clean); assert.ok(a.w > 99.9 && a.b > 99.9);
  const b = gameAccuracy([...Array(11).fill(0.5), ...Array(10).fill(0.1)], clean.map((m, i) => (i === 10 ? { ...m, loss: 0.4 } : m))); assert.ok(b.w < 85 && b.b > 99);
});

test('what hangs, counting recaptures', () => {
  assert.equal(loose('4k3/8/8/3p4/4N3/8/8/4K3 b - - 0 1')[0].sq, 'e4');
  assert.equal(loose('4k3/8/8/4r3/4N3/3P4/8/4K3 b - - 0 1').length, 0, 'guarded knight, attacked by a rook');
  assert.equal(inDanger('4k3/8/8/3p4/4N3/8/8/4K3 w - - 0 1', 'w').length, 1);
});
test('material over a line, even trades crossed out', () => {
  const fen = '4k3/3r4/8/8/3R4/2B5/8/4K3 w - - 0 1', s = swing(fen, playLine(fen, ['d4d7', 'e8d7']), 'w');
  assert.equal(s.net, 0); assert.deepEqual(s.lost, []);
  assert.equal(haul(['n', 'p', 'p']), 'a knight and two pawns'); assert.match(trade(['r'], ['n']), /the exchange/);
});
test('a promotion is a new queen, not a queen the other side lost', () => {
  const fen = 'r3k3/1P5p/8/8/8/8/8/4K3 b - - 0 1', s = swing(fen, playLine(fen, ['h7h6', 'b7a8q']), 'b');
  assert.deepEqual(s.lost, ['r']); assert.equal(s.theirNew, 1); assert.equal(s.net, -13);
  const w = swing('4k3/1P6/8/8/8/8/8/4K3 w - - 0 1', playLine('4k3/1P6/8/8/8/8/8/4K3 w - - 0 1', ['b7b8q', 'e8e7']), 'w'); assert.equal(haul(w.won), 'a new queen');
});
const pattern = (fen, ...line) => motif(fen, playLine(fen, line));
test('tactics are only named when the line proves them', () => {
  const fork = 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1';
  assert.equal(pattern(fork, 'd5c7', 'e8d7', 'c7a8').kind, 'fork'); assert.equal(pattern(fork, 'd5c7', 'e8d7', 'c7d5'), null);
  assert.equal(pattern('4q3/8/8/4k3/8/8/8/R5K1 w - - 0 1', 'a1e1', 'e5d5', 'e1e8').kind, 'skewer');
  assert.equal(pattern('4k3/8/8/4n3/8/3P4/8/R5K1 w - - 0 1', 'a1e1', 'e8d8', 'e1e5').kind, 'pin');
  assert.equal(pattern('q3k3/8/8/8/4N3/8/6B1/6K1 w - - 0 1', 'e4f6', 'e8e7', 'g2a8').kind, 'discovered');
});
test('back-row mate', () => {
  const fen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'; assert.equal(backRank(playLine(fen, ['a1a8'])[0]), true);
});
test('a sacrifice is an offer of a piece, not a trade', () => {
  assert.ok(offer(playLine('r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1', ['c4f7'])[0]));
  assert.equal(offer(playLine('4k3/3r4/8/8/3R4/2B5/8/4K3 w - - 0 1', ['d4d7'])[0]), null);
});

const say = (fen, uci, before, after) => { const mk = label({ side: fen.split(' ')[1], uci, legal: 30, sacrifice: () => false }, before, after); return { ...mk, ...explain({ fen, uci, ...mk, before, after }) }; };
test('explains a piece moved to a bad square, and the better move', () => {
  const e = say('4k3/8/3p4/8/8/5N2/8/4K3 w - - 0 1', 'f3e5', { lines: [{ cp: 300, pv: ['f3d4', 'e8d7'] }] }, { lines: [{ cp: -300, pv: ['d6e5', 'e1e2'] }] });
  assert.equal(e.label, 'blunder'); assert.match(e.why.join(' '), /puts the knight on a square where it can be won.*dxe5.*lost a knight/); assert.equal(e.better.san, 'Nd4');
});
test('explains a guard leaving its post', () => {
  const e = say('3rk3/8/8/3B4/8/2N5/8/4K3 w - - 0 1', 'c3a4', { lines: [{ cp: 200, pv: ['e1e2', 'e8e7'] }] }, { lines: [{ cp: -250, pv: ['d8d5', 'e1e2'] }] });
  assert.match(e.why[0], /knight on c3 was guarding the bishop on d5/);
});
test('explains allowing and missing mate', () => {
  const f = '6k1/5ppp/8/8/8/8/r4PPP/1R4K1 w - - 0 1';
  assert.match(say(f, 'b1c1', { lines: [{ mate: 1, pv: ['b1b8'] }] }, { lines: [{ cp: -50, pv: ['g7g6'] }] }).why[0], /forced checkmate in 1, starting with Rb8#/);
  assert.match(say('6k1/5ppp/8/8/8/4N3/r4PPP/6K1 w - - 0 1', 'e3d5', { lines: [{ cp: 0, pv: ['g1f1'] }] }, { lines: [{ mate: -1, pv: ['a2a1'] }] }).why[0], /checkmate on the next move: Ra1.*back row/);
});
test('never claims material when nothing provable happens', () => {
  const e = say(START, 'f2f3', { lines: [{ cp: 30, pv: ['e2e4', 'e7e5'] }] }, { lines: [{ cp: -80, pv: ['e7e5', 'e2e4'] }] });
  assert.match(e.why[0], /No material is lost right away/); assert.doesNotMatch(e.why.join(' '), /has lost|wins/);
});
test('finished games need no engine; gaps are fine while it works', () => {
  const g = readGame('1. f3 e5 2. g4 Qh4#'); assert.deepEqual(finished(g), { over: 'mate', win: 0 });
  const marks = markMoves(g, [at(20), at(-50)], 0); assert.ok(marks[0]); assert.equal(marks[1], undefined);
});

test('11. Nb5 from a real club game: says what it threatens, what it leaves hanging, and that only one reply works', () => {
  const fen = 'rn2k1nr/pbp1bpp1/1p2p1q1/6N1/3P3p/2N4P/PPP1BPP1/R1BQ1RK1 w kq - 1 11';
  assert.equal(forkThreat(playLine(fen, ['c3b5'])[0].fen, 'b5').san, 'Nxc7+');
  const L = (cp, pv) => ({ cp, pv: pv.split(' ') });
  const e = say(fen, 'c3b5', { lines: [L(330, 'e2d3 f7f5 f1e1 e7g5 d1g4'), L(130, 'e2b5 e8f8')] }, { lines: [L(90, 'e7g5 e2f3 c7c6 b5d6 e8d7 d6b7 d7c7 b7a5 b6a5 c2c4'), L(320, 'c7c6 b5c7 e8d7')] });
  const t = e.why.join(' ');
  assert.match(t, /threatens Nxc7\+, a fork of the king on e8 and the rook on a8/); assert.match(t, /knight on g5 was already under attack.*Bxg5/); assert.match(t, /Bxg5 is the only good answer\. After the next best, c6/); assert.equal(e.better.san, 'Bd3');
  assert.equal(forkThreat('4k3/8/8/8/8/8/8/N3K3 b - - 0 1', 'a1'), null);
});
test('a raw chess.com analysis export: wrapped comments, side lines, marks', () => {
  const g = readGame('[Event "Live Chess"]\n[CurrentPosition "7r/Q4pp1/1p2pk2/8/P2P2P1/2P1qPr1/1P3R2/5RK1 w - - 1 29"]\n[WhiteTitle ""]\n\n1. e4 {[%clk 0:03:02][%timestamp 1]} 1... d5 {[%clk 0:03:02][%timestamp 1]} 2.\nexd5 {[%clk 0:03:00.1][%timestamp 39]} 2... Qxd5 $6 {[%clk 0:03:03.4][%timestamp\n6]} 3. Nc3 (3. Nf3 $9) (3. d4) 3... Qe6+ {[%clk\n0:03:04.9][%timestamp 5]} 0-1');
  assert.deepEqual(g.moves.map(m => m.san), ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qe6+']);
});

const { brief, cleanName, gameNo, recent } = await import('../js/chesscom.js');
const cc = (n, o = {}) => ({ url: `https://www.chess.com/game/live/10000${n}`, pgn: '[White "Asha"]\n\n1. e4 e5 1-0', end_time: n, time_class: 'blitz', rules: 'chess', eco: 'https://www.chess.com/openings/Pirc-Defense-Modern-Defense-2...Nf6', white: { username: 'Asha', rating: 900, result: 'win' }, black: { username: 'Ravi', rating: 950, result: 'resigned' }, ...o });
test('chess.com: usernames, profile links, game numbers', () => {
  assert.equal(cleanName(' @Asha_1 '), 'Asha_1'); assert.equal(cleanName('https://www.chess.com/member/asha-1/?x=1'), 'asha-1'); assert.equal(cleanName('two words'), null); assert.equal(cleanName(''), null);
  assert.equal(gameNo('https://www.chess.com/analysis/game/live/191284085500/review?move=21'), gameNo('https://www.chess.com/game/live/191284085500'));
});
test('chess.com: a game from your side', () => {
  const g = brief(cc(1), 'RAVI'); assert.deepEqual([g.side, g.foe, g.rating, g.outcome, g.opening], ['b', 'Asha', 900, 'lost', 'Pirc Defense Modern Defense']);
  assert.equal(brief(cc(1, { white: { username: 'Asha', result: 'repetition' } }), 'asha').outcome, 'draw');
});
test('chess.com: newest first, goes back month by month, skips variants, readable errors', async () => {
  const real = globalThis.fetch, asked = [];
  const pages = { archives: { archives: ['m1', 'm2', 'm3'] }, m3: { games: [cc(30), cc(31), cc(32, { rules: 'chess960' })] }, m2: { games: [cc(20)] }, m1: { games: [cc(10)] } };
  try {
    globalThis.fetch = async u => { const k = u.split('/').pop(); asked.push(k); return { ok: true, status: 200, json: async () => pages[k] }; };
    const a = await recent('Asha', null, 3); assert.deepEqual(a.games.map(g => g.at / 1000), [31, 30, 20]); assert.deepEqual(a.older, ['m1']); assert.deepEqual(asked, ['archives', 'm3', 'm2']);
    const b = await recent('Asha', a.older, 3); assert.equal(b.games.length, 1); assert.deepEqual(b.older, []);
    globalThis.fetch = async () => ({ ok: false, status: 404 }); await assert.rejects(recent('nobody'), /no chess.com player called “nobody”/);
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); }; await assert.rejects(recent('x1'), /didn’t answer|offline/);
  } finally { globalThis.fetch = real; }
});

const { clockAt, clockText, spentText, timeStory } = await import('../js/time.js');
const timed = (term, control = '180+2', res = '0-1') => readGame(`[White "Asha"]\n[Black "Ravi"]\n[Result "${res}"]\n[TimeControl "${control}"]\n[Termination "${term}"]\n\n1. e4 {[%clk 0:03:02][%timestamp 1]} 1... e5 {[%clk 0:03:00.5]} 2. Nf3 {[%clk\n0:02:42]} (2. d4 {[%clk 0:00:01]}) 2... Nc6 {[%clk 0:02:30]} 3. Bc4 {[%clk 0:00:08.4]} ${res}`);
test('clocks: time left and time spent, with increment, ignoring side lines', () => {
  const g = timed('Ravi won on time'); assert.deepEqual(g.clock.left, [182, 180.5, 162, 150, 8.4]);
  assert.deepEqual(g.clock.spent.map(x => Math.round(x * 10) / 10), [0, 1.5, 22, 32.5, 155.6]);
  assert.equal(clockAt(g.clock, g.moves, 'w', 0), 180); assert.equal(clockAt(g.clock, g.moves, 'w', 4), 162);
  assert.equal(clockText(95.4), '1:35'); assert.equal(clockText(8.4), '0:08.4'); assert.equal(clockText(3700), '1:01:40'); assert.equal(spentText(72), '1m 12s'); assert.equal(spentText(59.7), '1m');
  assert.equal(timed('x', '1/86400').clock, null, 'daily games have no clock'); assert.equal(readGame('1. e4 e5').clock, null);
});
test('how the game ended: chess.com and Lichess wording', () => {
  const e = (...a) => timed(...a).ending;
  assert.deepEqual(e('Ravi won on time'), { how: 'time', loser: 'w', text: 'Ravi won on time' }); assert.equal(e('Time forfeit').text, 'Ravi won on time');
  assert.equal(e('Ravi won by resignation').text, 'Ravi won by resignation'); assert.equal(e('Normal').text, 'Ravi won by resignation'); assert.equal(e('Abandoned').text, 'Ravi won: Asha left the game');
  assert.equal(e('Game drawn by timeout vs insufficient material', '180', '1/2-1/2').text, 'Draw by timeout vs insufficient material'); assert.equal(e('').text, 'Ravi won');
  assert.equal(readGame('1. f3 e5 2. g4 Qh4#').ending.text, 'Black won by checkmate'); assert.equal(readGame('1. e4 e5').ending, null);
  const g = timed('Ravi won on time'); assert.equal(clockAt(g.clock, g.moves, 'w', 5, g.ending), 0, 'flag fell');
});
test('time story: longest think and mistakes made in time trouble', () => {
  const g = timed('Ravi won on time'), marks = ['best', 'best', 'mistake', 'best', 'blunder'].map(label => ({ label })), s = timeStory(g.clock, g.moves, marks, g.ending, new Set(['mistake', 'blunder']));
  assert.equal(s.w.slow, 4); assert.equal(s.w.errs, 2); assert.equal(s.w.end, 0); assert.equal(s.b.errs, 0);
});
