// A player's recent public games from chess.com's Published Data API (https://www.chess.com/news/view/published-data-api).
// The browser asks chess.com directly; nobody else sees the username. One request at a time, as they ask.
const API = 'https://api.chess.com/pub/player/';

/** "  @Magnus " or a profile link → "Magnus"; null if it can't be a username */
export function cleanName(text) {
  const t = String(text).trim().replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop().replace(/^@/, '');
  return /^[A-Za-z0-9_-]{2,40}$/.test(t) ? t : null;
}
async function ask(url, name) {
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(15000) }); } catch (e) {
    throw new Error(navigator.onLine === false ? 'You’re offline. Connect to the internet to see new games.' : 'chess.com didn’t answer. Try again in a minute, or paste the game instead.');
  }
  if (res.status === 404 || res.status === 410) throw new Error(`There’s no chess.com player called “${name}”.`);
  if (res.status === 429) throw new Error('chess.com is busy. Try again in a minute.');
  if (!res.ok) throw new Error(`chess.com couldn’t send your games (error ${res.status}). You can still paste one.`);
  return res.json();
}
const DRAW = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);
/** One game as the list needs it, seen from `name`'s side. */
export function brief(g, name) {
  const mine = g.white.username.toLowerCase() === name.toLowerCase() ? 'white' : 'black', me = g[mine], foe = g[mine === 'white' ? 'black' : 'white'];
  const eco = (g.eco || '').split('/openings/')[1] || '';
  const why = me.result === 'win' ? foe.result : me.result;
  return {
    how: { timeout: 'on time', resigned: 'resigned', checkmated: 'checkmate', abandoned: 'left the game', timevsinsufficient: 'time ran out', stalemate: 'stalemate', repetition: 'repetition', agreed: 'agreed' }[why] || '',
    url: g.url, pgn: g.pgn, side: mine[0], foe: foe.username, rating: foe.rating, at: g.end_time * 1000, pace: g.time_class,
    outcome: me.result === 'win' ? 'won' : DRAW.has(me.result) ? 'draw' : 'lost',
    opening: decodeURIComponent(eco).replace(/-?\d+\.+.*$/, '').replace(/-/g, ' ').trim(),
  };
}
/** The number in a game's address: the same game pasted from a review page or fetched here has the same one. */
export const gameNo = link => /(\d{6,})/.exec(link || '')?.[1] || null;

/** Newest games first. Pass the last answer's `older` to get the ones before. → { games, older } (older is empty when there are no more) */
export async function recent(name, older = null, want = 10) {
  let months = older || (await ask(`${API}${encodeURIComponent(name.toLowerCase())}/games/archives`, name)).archives;
  const games = [];
  while (months.length && games.length < want) {
    const month = await ask(months.at(-1), name); months = months.slice(0, -1);
    games.push(...month.games.filter(g => g.rules === 'chess' && g.pgn && / 1[. ]|^1\./m.test(g.pgn)).map(g => brief(g, name)).sort((a, b) => b.at - a.at));
  }
  return { games, older: months };
}
