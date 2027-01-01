// Builds data/openings.json from the Lichess opening list (CC0). Run: npm run openings
// { names: { "<position>": "C50 Italian Game" }, book: ["<position>", …] }  position = first 4 FEN fields, hashed
import { Chess } from '../vendor/chess.js';
import { key } from '../js/pgn.js';
import { writeFileSync } from 'node:fs';
const names = {}, all = new Set();
for (const l of 'abcde') {
  const tsv = await (await fetch(`https://raw.githubusercontent.com/lichess-org/chess-openings/master/${l}.tsv`)).text();
  for (const row of tsv.trim().split('\n').slice(1)) {
    const [eco, name, pgn] = row.split('\t'); const ch = new Chess();
    for (const san of pgn.split(' ').filter(t => !/^\d+\.$/.test(t))) { ch.move(san); all.add(key(ch.fen())); }
    names[key(ch.fen())] = `${eco} ${name}`;
  }
}
const book = [...all].filter(k => !names[k]);
writeFileSync(new URL('../data/openings.json', import.meta.url), JSON.stringify({ names, book }));
console.log(Object.keys(names).length, 'named,', book.length, 'in between');
