// Plain-words reasons for every label. Every sentence comes from something checked on the board or in the engine's line;
// when nothing concrete can be proved, it says so instead of inventing a reason.
import { PIECE, VAL, at, backRank, forkThreat, inDanger, isEndgame, isPassed, loose, motif, offer, other, pass, pawnsOnFile, pieces, playLine, swing, takeOn, targets, turnOf } from './tactics.js';
import { BAD, forSide, winAt, winOf } from './score.js';

const WHO = { w: 'White', b: 'Black' };
const pc = w => `${Math.round(w * 100)}%`;
const the = p => `the ${PIECE[p.type]} on ${p.sq}`;
const cap = s => s[0].toUpperCase() + s.slice(1);
const NUM = ['', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

/** ['n','p','p'] → "a knight and two pawns" */
export function haul(list) {
  const n = {}; for (const t of list) n[t] = (n[t] || 0) + 1;
  const parts = Object.entries(n).map(([t, k]) => (k === 1 ? `a ${PIECE[t]}` : `${NUM[k]} ${PIECE[t]}s`));
  return parts.length < 2 ? parts[0] || '' : parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1);
}
export function trade(gave, got) {
  if (gave.length === 1 && got.length === 1 && gave[0] === 'r' && 'bn'.includes(got[0])) return `the exchange (a rook for a ${PIECE[got[0]]})`;
  return haul(gave) + (got.length ? ` for ${haul(got)}` : '');
}
function motifText(m, san) {
  switch (m.kind) {
    case 'fork': return `${san} is a fork: it hits ${the(m.a)} and ${the(m.b)} at the same time`;
    case 'skewer': return `${san} is a skewer: it attacks ${the(m.a)}, and when that moves, ${the(m.b)} behind it falls`;
    case 'pin': return `${san} is a pin: ${the(m.a)} is stuck in front of ${the(m.b)}, and gets captured`;
    case 'discovered': return `${san} is a discovered attack: it opens the way for ${the(m.b)} to hit ${the(m.a)}`;
    case 'guard': return `${san} removes the ${PIECE[m.a.type]} that was guarding ${the(m.b)}`;
    case 'trap': return `${san} traps ${the(m.a)}: it has no safe square`;
  }
}
/** How the evaluation reads to a person. */
export function standing(r) {
  if (r.over) return r.over === 'draw' ? 'a draw' : `${r.win ? 'White' : 'Black'} has won`;
  const l = r.lines[0];
  if (l.mate != null) return `${l.mate > 0 ? 'White' : 'Black'} has a forced mate in ${Math.abs(l.mate)}`;
  const a = Math.abs(l.cp), who = l.cp > 0 ? 'White' : 'Black';
  return a < 35 ? 'the game is even' : a < 90 ? `${who} is slightly better` : a < 200 ? `${who} is clearly better` : `${who} is winning`;
}

/* ---------- what a good move does ---------- */
/** backTo = square the opponent just captured on (so taking there is a recapture); doomed = the side moving is getting mated anyway */
function purpose(fen, steps, mateIn, { backTo = null, doomed = false } = {}) {
  const m = steps[0], side = m.color, foe = other(side), me = WHO[side], out = [];
  const before = at(fen), ch = at(m.fen), moveNo = +fen.split(' ')[5];
  if (m.mate) return [backRank(m) ? 'It’s checkmate on the back row: the king is shut in by its own pawns.' : 'It’s checkmate.'];
  if (mateIn) {
    const last = steps[mateIn * 2 - 2];
    return [`It forces checkmate in ${mateIn}${last?.mate ? `, ending with ${last.san}${backRank(last) ? ' on the back row' : ''}` : ''}.`];
  }
  const s = doomed ? { net: 0, won: [], lost: [], end: -1 } : swing(fen, steps, side);
  const back = m.captured && backTo === m.to;
  const danger = inDanger(fen, side), hung = loose(m.fen);
  const takes = m.captured ? takeOn(before, m.to).gain : 0;
  if (back) out.push(`It takes back on ${m.to}.`);
  else if (s.net >= 1) {
    const mo = motif(fen, steps, s.end);
    if (mo && takes < s.net) out.push(`${motifText(mo, m.san)}. It wins ${trade(s.won, s.lost)}.`);
    else if (takes >= 1 && takes === s.net) out.push(before.attackers(m.to, foe).length ? `It wins ${trade(s.won, s.lost)} by taking on ${m.to}.` : `It takes ${the({ type: m.captured, sq: m.to })}, which nothing was defending.`);
    else if (m.promotion) out.push(`The pawn promotes to a ${PIECE[m.promotion]}.`);
    else out.push(`With best play from here ${me} wins ${trade(s.won, s.lost)}; step through the line to see how.`);
  }
  // pieces that were in trouble and no longer are
  if (out.length < 2 && !back) {
    const safe = danger.find(d => d.gain >= 1 && (d.sq === m.from ? !hung.some(h => h.sq === m.to) : at(m.fen).get(d.sq)?.color === side && !hung.some(h => h.sq === d.sq)));
    if (safe && safe.type !== 'p') out.push(safe.sq === m.from ? `It gets the ${PIECE[safe.type]} out of danger: ${safe.san} was threatened.` : `It deals with the threat of ${safe.san}, so ${the(safe)} is safe.`);
  }
  if (!out.length && m.captured) out.push(s.net === 0 && s.end > 0 && s.lost.length + s.won.length === 0 && steps[1]?.to === m.to ? `It trades ${haul([m.captured])} and keeps the material level.` : `It takes ${the({ type: m.captured, sq: m.to })}.`);
  if (out.length < 2 && !hung.some(h => h.sq === m.to) && !ch.isCheck()) {   // new threats (would win something if they ignored it)
    const old = new Set((before.isCheck() ? [] : loose(fen)).map(t => t.sq));
    const t = inDanger(m.fen, foe).find(t => !old.has(t.sq) && t.gain >= 2);
    const f = !t && !forkThreat(fen, m.from) && forkThreat(m.fen, m.to);
    if (t) out.push(`It threatens ${t.san}, going after ${the(t)}.`);
    else if (f) out.push(`It threatens ${f.san}, a fork of ${the(f.a)} and ${the(f.b)}.`);
  }
  if (out.length < 2 && m.castle) out.push('It tucks the king away and brings the rook into the game.');
  if (out.length < 2 && before.isCheck()) out.push('It gets out of check.');
  const home = side === 'w' ? '1' : '8', [file, rank] = m.to;
  if (out.length < 2 && moveNo <= 14 && 'nb'.includes(m.piece) && m.from[1] === home && rank !== home) out.push(`It develops the ${PIECE[m.piece]}${m.piece === 'n' && 'cdef'.includes(file) ? ' towards the centre' : ''}.`);
  if (out.length < 2 && m.piece === 'p' && moveNo <= 12 && 'de'.includes(file) && '45'.includes(rank)) out.push('It claims space in the centre.');
  if (out.length < 2 && m.piece === 'r' && !m.captured && file !== m.from[0] && !pawnsOnFile(ch, file, side)) out.push(`It puts the rook on ${pawnsOnFile(ch, file, foe) ? 'a half-open' : 'an open'} ${file}-file, where no pawn of its own blocks it.`);
  if (out.length < 2 && m.piece === 'p' && !m.promotion && isPassed(ch, m.to, side) && (side === 'w' ? +rank >= 4 : +rank <= 5)) out.push('It pushes a passed pawn: no enemy pawn can stop it any more.');
  if (out.length < 2 && m.piece === 'k' && !m.castle && isEndgame(fen)) {
    const mid = q => Math.max(Math.abs('abcdefgh'.indexOf(q[0]) - 3.5), Math.abs(+q[1] - 4.5));
    if (mid(m.to) < mid(m.from)) out.push('It brings the king towards the centre. In the endgame the king is a fighting piece.');
  }
  if (out.length < 2 && m.check && !out.some(x => x.includes('check'))) out.push('It gives check.');
  return out.slice(0, 2);
}

/* ---------- why material falls ---------- */
/** `played` is the bad move, `reply` the opponent's best answer, which captures something for free. */
function whyHanging(fen, played, reply) {
  const foe = WHO[reply.color], x = { type: reply.captured, sq: reply.to }, before = at(fen), after = at(played.fen), side = played.color;
  const guards = after.attackers(x.sq, side).length, by = PIECE[reply.piece];
  const loss = guards ? (VAL[reply.piece] < VAL[x.type] ? `a ${by} can take it, and a ${by} is worth less` : 'it’s attacked more times than it’s defended') : 'nothing defends it';
  if (x.sq === played.to) return played.captured
    ? `${played.san} takes a ${PIECE[played.captured]}, but the ${PIECE[x.type]} can be taken back: ${foe} plays ${reply.san}.`
    : `${played.san} puts the ${PIECE[x.type]} on a square where it can be won: ${loss}. ${foe} plays ${reply.san}.`;
  const was = inDanger(fen, side).find(d => d.sq === x.sq);
  if (was) return `${cap(the(x))} was already under attack, and ${played.san} does nothing about it. ${foe} plays ${reply.san}.`;
  if (before.attackers(x.sq, side).includes(played.from)) return `The ${PIECE[played.piece]} on ${played.from} was guarding ${the(x)}. Once it leaves, ${foe} can play ${reply.san}.`;
  if (!before.attackers(x.sq, reply.color).includes(reply.from)) return `${played.san} opens a line, and now the ${by} on ${reply.from} hits ${the(x)}. ${foe} plays ${reply.san}.`;
  return `It leaves ${the(x)} loose: ${loss}. ${foe} plays ${reply.san}.`;
}

/** True things about a quiet move that usually count against it. */
function downsides(fen, m) {
  const out = [], side = m.color, rights = fen.split(' ')[2], left = m.fen.split(' ')[2], before = at(fen), moveNo = +fen.split(' ')[5];
  const mine = r => [...r].filter(c => (side === 'w' ? 'KQ' : 'kq').includes(c)).length;
  if (!m.castle && 'kr'.includes(m.piece) && mine(left) < mine(rights)) out.push(mine(left) ? 'It gives up the right to castle on one side.' : 'It gives up the right to castle, so the king stays in the middle.');
  const k = before.findPiece({ type: 'k', color: side })[0], row = side === 'w' ? '1' : '8', start = side === 'w' ? '2' : '7';
  if (m.piece === 'p' && k[1] === row && !'de'.includes(k[0]) && m.from[1] === start && Math.abs(m.from.charCodeAt(0) - k.charCodeAt(0)) <= 1 && !isEndgame(fen)) out.push('It moves a pawn that was sheltering the king, and pawns can’t go back.');
  if (moveNo <= 8 && m.piece === 'q' && m.from === (side === 'w' ? 'd1' : 'd8') && !m.captured) out.push('It brings the queen out early, where weaker pieces can chase it and gain time.');
  const home = side === 'w' ? '1' : '8';
  if (moveNo <= 10 && 'nb'.includes(m.piece) && m.from[1] !== home && !m.captured && !inDanger(fen, side).some(d => d.sq === m.from) && pieces(before, side).some(p => 'nb'.includes(p.type) && p.sq[1] === home)) out.push('It moves the same piece again while others are still waiting at home.');
  if ('nb'.includes(m.piece) && !m.captured && 'ah'.includes(m.to[0]) && m.piece === 'n') out.push('A knight on the edge of the board reaches far fewer squares.');
  if (m.piece === 'p' && m.captured && pawnsOnFile(at(m.fen), m.to[0], side) > 1) out.push(`It leaves two pawns on the ${m.to[0]}-file, and they can’t protect each other.`);
  return out;
}

/**
 * c = { fen, uci, label, was, now, before, after }  (before / after = engine results, was / now = mover's winning chances)
 * → { short, why: [sentences], better: { san, why, steps } | null, next: { title, steps } | null }
 */
export function explain(c) { const e = reasons(c); return { ...e, short: e.short || e.why[0] }; }
function reasons(c) {
  const side = turnOf(c.fen), me = WHO[side], foe = WHO[other(side)];
  const played = playLine(c.fen, [c.uci])[0];
  const top = c.before.lines[0], mine = l => (l.mate == null ? 0 : side === 'w' ? l.mate : -l.mate);   // + = mover mates
  const best = playLine(c.fen, top.pv), reply = c.after.over ? [] : playLine(played.fen, c.after.lines[0].pv);
  const why = [], isBest = top.pv[0] === c.uci;
  const mateFor = Math.max(0, mine(top)), mateAgainst = c.after.over ? 0 : Math.max(0, -mine(c.after.lines[0]));
  const backTo = c.backTo || null, answerTo = played.captured ? played.to : null, doomed = mateAgainst > 0;
  const next = reply.length ? { title: BAD.has(c.label) ? `How ${foe} punishes it` : 'How it could go on', steps: reply } : null;
  const better = isBest || played.mate || c.label === 'forced' ? null : { san: best[0].san, steps: best, why: purpose(c.fen, best, mateFor, { backTo, doomed: mine(top) < 0 }) };
  if (better && !better.why.length) better.why.push(`A quiet move. With it, ${standing(c.before)}.`);

  if (!BAD.has(c.label)) {
    const line = [played, ...reply];
    const mateNow = !c.after.over && mine(c.after.lines[0]) > 0 ? mine(c.after.lines[0]) + 1 : 0;
    if (c.label === 'brilliant') {
      const o = offer(played);
      why.push(`${me} offers ${the(o)}: ${foe} can take it with ${o.san}. But ${me} still comes out with ${pc(c.now)} winning chances, so the sacrifice is sound.`);
    }
    if (c.label === 'forced') return { why: ['It was the only legal move.'], better: null, next };
    if (c.label === 'book') return { why: ['A known opening move, played in countless games.', ...purpose(c.fen, [played], 0, { backTo }).slice(0, 1)], better: null, next };
    if (c.label === 'great') {
      const l2 = c.before.lines[1], alt = playLine(c.fen, l2.pv.slice(0, 1))[0];
      why.push(`The only move that does the job. The next best, ${alt.san}, would leave ${me} with ${pc(forSide(winOf(l2), side))} winning chances instead of ${pc(c.was)}.`);
    }
    if (mateAgainst && mine(top) >= 0) why.push(`It does allow a forced checkmate in ${mateAgainst}, starting with ${reply[0].san}.`);
    why.push(...purpose(c.fen, line, mateNow, { backTo, doomed }));
    if (mateFor && mateFor <= 5 && !mateNow && !played.mate) why.push(`There was a faster finish, though: ${best[0].san} forces mate in ${mateFor}.`);
    if (!why.length) why.push(isBest ? `A quiet move, and the engine’s first choice. Nothing is hanging, and ${standing(c.after)}.` : `A quiet, solid move. Nothing is hanging, and ${standing(c.after)}.`);
    return { why, short: c.label === 'great' ? why[1] && `The only good move here. ${why[1]}` : c.label === 'brilliant' ? why[0].replace(/^(.*?)\..*$/, '$1, and it works.') : null, better: c.label === 'good' ? better : null, next };
  }

  // ---- bad moves: the strongest provable reason first
  const line = [played, ...reply], cost = swing(c.fen, line, side), could = swing(c.fen, best, side);
  let short = null;
  if (c.after.over === 'draw') why.push(`The game is a draw after this${at(played.fen).isStalemate() ? ': it’s stalemate, because the other king has no legal move and isn’t in check' : ''}.`);
  if (mateFor) why.push(`${me} had a forced checkmate in ${mateFor}, starting with ${best[0].san}. This lets it slip.`);
  if (mateAgainst && mine(top) >= 0) {
    const last = reply[mateAgainst * 2 - 2];
    why.push(mateAgainst === 1 ? `It allows checkmate on the next move: ${reply[0].san}${backRank(reply[0]) ? ', on the back row where the king is shut in by its own pawns' : ''}.`
      : `It allows a forced checkmate in ${mateAgainst}, starting with ${reply[0].san}${last?.mate ? ` and ending with ${last.san}${backRank(last) ? ' on the back row' : ''}` : ''}.`);
  } else if (reply.length && cost.net <= -1 && cost.net < could.net) {
    const r = reply[0], n = Math.max(0, cost.end - 1), free = r.captured ? takeOn(at(played.fen), r.to).gain : 0, net = free - (played.captured ? VAL[played.captured] : 0);
    const mo = motif(played.fen, reply, n);
    if (free > 0 && (net >= -cost.net || !mo)) why.push(whyHanging(c.fen, played, r));
    else if (mo) why.push(`It runs into a tactic. ${motifText(mo, r.san)}.`);
    else why.push(`${foe} answers ${r.san}, and the line that follows wins material.`);
    const worst = inDanger(played.fen, side)[0];
    if (worst && r.to !== worst.sq && worst.gain > free && worst.gain <= -cost.net + 1) why.push(`${cap(the(worst))} is also left hanging to ${worst.san}.`);
    why.push(cost.lost.length ? `Once the captures are over, ${me} has lost ${trade(cost.lost, cost.won)}${cost.theirNew ? `, and ${foe} has a new queen` : ''}.` : `${foe} gets a new queen.`);
  }
  if (!mateFor && could.net >= 1 && could.net > cost.net && why.length < 3) why.push(`There was material to win here with ${best[0].san}.`);
  if (!why.length) {
    const gift = reply.length && offer(reply[0]), r = reply[0];
    const taken = r?.captured && answerTo !== r.to && takeOn(at(played.fen), r.to).gain >= 2;
    const threat = forkThreat(c.fen, played.from) ? null : forkThreat(played.fen, played.to);
    if (threat) why.push(`The idea behind it: ${played.san} threatens ${threat.san}, a fork of ${the(threat.a)} and ${the(threat.b)}.`);
    if (taken && cost.net > -1) {
      short = whyHanging(c.fen, played, r);
      why.push(short, `${me} gets the material back in the line below, but ends up with less than after ${best[0].san}.`);
    } else why.push(cost.net <= -1 ? `${me} was losing material anyway, but this makes it worse.` : reply[0]?.captured && answerTo !== reply[0].to ? 'Counting pieces, this holds up; the damage is to the position.' : 'No material is lost right away; the damage is to the position.', ...downsides(c.fen, played).slice(0, 2));
    if (gift) why.push(`${foe} can even give up ${the(gift)} with ${reply[0].san}: the engine rates what ${foe} gets for it higher than the material.`);
    else if (reply.length && !taken) { const p = purpose(played.fen, reply, 0, { backTo: answerTo }); why.push(p.length ? `${foe}’s best answer is ${reply[0].san}. ${p[0]}` : `${foe}’s best answer is ${reply[0].san}.`); }
  }
  if (!short && /^(No material|Counting pieces|The idea behind)/.test(why[0])) short = `${better.san} was stronger. ${better.why[0]}`;
  // a mistake that only one reply punishes: worth knowing, because the opponent may well miss it
  const l2 = !c.after.over && c.after.lines[1], chance = l2 && forSide(winOf(l2), side);
  if (l2 && cost.net > -1 && !mateAgainst && reply[0].to !== played.to && chance - c.now >= 0.12 && chance >= c.was - 0.05) why.push(`It’s a tricky move to face, though: ${reply[0].san} is the only good answer. After the next best, ${playLine(played.fen, l2.pv.slice(0, 1))[0].san}, ${me} would have ${pc(chance)} winning chances.`);
  const a = standing(c.before), b = standing(c.after);
  why.push(a === b ? `${me}’s winning chances drop from ${pc(c.was)} to ${pc(c.now)}.` : `${me}’s winning chances drop from ${pc(c.was)} to ${pc(c.now)}: before, ${a}; now ${b}.`);
  return { why, short, better, next };
}
export { winAt };
