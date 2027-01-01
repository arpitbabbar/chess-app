# Chess Review (working name)

Type your chess.com username and pick a game, or paste any PGN. Get every move labelled (brilliant, great, best … mistake, blunder), and **told why** in plain words.

- **Reasons you can check.** Each explanation comes from the board and the engine's own line: what hangs, what a fork hits, which piece stopped guarding
  what, what it costs in the end. When nothing concrete can be proved, it says the damage is positional instead of inventing a reason.
- **The better move, and why**, plus how the opponent punishes the mistake. Every line can be stepped through on the board.
- **Analysis board.** Move any piece from any position in the game (or from an empty board): a live engine shows the three best lines, and your own
  moves get labelled and explained too. With Auto-reply on, the other side answers with its best move.
- **Time.** Clocks for every move, longest think, mistakes made in time trouble, and how the game ended (on time, resignation, checkmate…).
- **Moments that decided the game**, accuracy for both sides, a winning-chances graph, the opening's name.
- **Stockfish 19 on your own device.** Lite (2 MB) by default; the full engine (95 MB, one download) if you want it. No account, and reviews never leave the device.
- Works offline once opened, installs to the home screen, keeps your games in the browser.

Plain HTML/CSS/JS (ES modules), no build step.

## Run it on this laptop
```sh
npm start            # = python3 -m http.server 8792 --bind 127.0.0.1
```
Open http://127.0.0.1:8792

## Tests
```sh
npm test                       # reading PGNs, labels, tactics, explanations
npm start & npm run test:ui    # clicks through the whole app in headless Chrome; screenshots in tests/ui/shots
```

## Files
| | |
|---|---|
| `js/pgn.js` | reads and tidies a pasted game; finds the opening |
| `js/chesscom.js` | a player's recent public games, straight from chess.com's public API |
| `js/engine.js` · `js/uci.js` | runs several Stockfish workers side by side, and the live one for the analysis board · reads what they say |
| `js/score.js` | engine score → winning chances → label, and accuracy |
| `js/tactics.js` | checkable facts: hanging pieces, material a line wins, forks, pins, skewers, discovered attacks, traps, back-row mates |
| `js/explain.js` | turns those facts into sentences |
| `js/time.js` | clocks, time per move, how the game ended |
| `js/review.js` | puts a whole review together |
| `js/app.js` · `js/board.js` · `js/store.js` | the screens · the board · games and settings saved in the browser |
| `tools/build-openings.mjs` | rebuilds `data/openings.json` |

## Licence
GPL-3.0-or-later (it ships Stockfish, which is GPL-3.0). See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
