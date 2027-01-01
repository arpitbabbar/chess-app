// Games and settings, kept on this device only.
const GAMES = 'chess-games', SET = 'chess-settings';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
export const settings = { engine: 'lite', depth: 'normal', theme: 'auto', board: 'slate', reply: false, me: [], ...read(SET, {}) };
export function setSetting(k, v) { settings[k] = v; try { localStorage.setItem(SET, JSON.stringify(settings)); } catch (e) { /* full or private window */ } }

let list = read(GAMES, []);
export const games = () => list;
export const game = id => list.find(g => g.id === id);
/** Saves the list. If the phone's storage is full, the oldest games lose their saved engine work (never the game itself). */
function save() {
  for (;;) {
    try { localStorage.setItem(GAMES, JSON.stringify(list)); return true; } catch (e) {
      const old = [...list].reverse().find(g => g.results && g !== list[0]);
      if (!old) return false;
      delete old.results;
    }
  }
}
export function putGame(g) { list = [g, ...list.filter(x => x.id !== g.id)]; return save(); }
export function removeGame(id) { const i = list.findIndex(g => g.id === id), g = list[i]; list = list.filter(x => x.id !== id); save(); return () => { list.splice(i, 0, g); save(); }; }
