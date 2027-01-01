// Reading a pasted game.
import { Chess } from '../vendor/chess.js';
import { clocks, ending } from './time.js';

/** Short fingerprint of a position (pieces, turn, castling, en passant), used to look up openings. */
export function key(fen) {
  const s = fen.split(' ').slice(0, 4).join(' ');
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Make text copied from websites, chats and PDFs look like a normal PGN. */
export function tidy(text) {
  let t = String(text).replace(/\r\n?/g, '\n').replace(/[\u200b-\u200f\u2060\ufeff]/g, '').replace(/\u00a0/g, ' ')
    .replace(/[“”]/g, '"').replace(/[‐‑–—]/g, '-').replace(/½/g, '1/2').replace(/…/g, '...').trim();
  // several games: keep the first
  const second = t.slice(1).search(/\n\s*\n\s*\[Event /);
  if (second > 0 && /\d\.|\d-\d/.test(t.slice(0, second + 1).replace(/^\s*\[.*\]\s*$/gm, ''))) t = t.slice(0, second + 1).trim();
  const tags = [], body = [];
  for (const line of t.split('\n')) (/^\s*\[\s*\w+\s+".*"\s*\]\s*$/.test(line) ? tags : body).push(line.trim());
  const moves = body.join('\n').replace(/\b0-0-0\b/g, 'O-O-O').replace(/\b0-0\b/g, 'O-O').trim();
  return (tags.length ? tags.join('\n') + '\n\n' : '') + moves;
}

/** Text → { headers, startFen, moves: [{ ply, side, san, uci, … }], fens: [n+1] }. Throws an Error a person can read. */
export function readGame(text) {
  if (!String(text).trim()) throw new Error('Paste a game first.');
  const pgn = tidy(text), ch = new Chess();
  try { ch.loadPgn(pgn); } catch (e) {
    const bad = /Invalid move in PGN: (.+)/.exec(e.message);
    throw new Error(bad && /^([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8]|O-O)/.test(bad[1]) ? `“${bad[1]}” isn't a legal move at that point in the game. Check that the whole PGN was copied.` : "This doesn't look like a PGN. Copy the full game text, for example: 1. e4 e5 2. Nf3 Nc6");
  }
  const hist = ch.history({ verbose: true });
  if (!hist.length) throw new Error('No moves found in that text.');
  const headers = Object.fromEntries(Object.entries(ch.getHeaders()).filter(([, v]) => v && !/^[?.*]+$/.test(v)));
  const fens = [hist[0].before, ...hist.map(m => m.after)];
  const end = ch.isCheckmate() ? 'mate' : ch.isDraw() ? 'draw' : null;   // draw: stalemate, repetition, bare kings, 50 moves
  const no = +fens[0].split(' ')[5] * 2 + (hist[0].color === 'b' ? 1 : 0) - 2;   // for games that start from a set position
  const said = new Map(ch.getComments().map(c => [c.fen, c.comment]));
  const moves = hist.map((m, i) => ({ ply: i, no: Math.floor((no + i) / 2) + 1, side: m.color, san: m.san, uci: m.from + m.to + (m.promotion || ''), from: m.from, to: m.to, piece: m.piece, captured: m.captured }));
  return { headers, pgn, fens, startFen: fens[0], end, moves, clock: clocks(moves, hist.map(m => said.get(m.after)), headers.TimeControl), ending: ending(headers, moves, end) };
}

/** Which positions are known theory, and the opening's name. Stops at the first move out of book. */
export function opening(game, data) {
  const book = new Set(data.book); let name = null, upto = 0;
  for (let i = 1; i < game.fens.length; i++) {
    const k = key(game.fens[i]);
    if (data.names[k]) name = data.names[k]; else if (!book.has(k)) break;
    upto = i;
  }
  return { name: name && name.slice(4), eco: name && name.slice(0, 3), upto };
}
