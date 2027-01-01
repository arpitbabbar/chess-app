// Draws the board: pieces, last move, the label badge, arrows.
import { LABELS } from './score.js';
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

/** o = { fen, flip, last: { from, to }, label, arrows: [{ from, to, kind }], picked, dots: [squares] } */
export function boardHtml(o) {
  const rows = o.fen.split(' ')[0].split('/').map(r => r.replace(/\d/g, d => '.'.repeat(+d)));
  const order = o.flip ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  let h = '';
  order.forEach((r, ri) => order.forEach((f, fi) => {
    const sq = 'abcdefgh'[f] + (8 - r), x = rows[r][f], dark = (r + f) % 2;
    const hl = o.last && (o.last.from === sq || o.last.to === sq);
    const p = x !== '.' && (x === x.toUpperCase() ? 'w' : 'b') + x.toUpperCase();
    h += `<div class="sq${fi === 7 ? ' e-r' : ''}${ri === 0 ? ' e-t' : ''} ${dark ? 'dark' : 'light'}${o.picked === sq ? ' picked' : ''}${o.dots?.includes(sq) ? (p ? ' take' : ' dot-to') : ''}${p && o.mover === p[0] ? ' mine' : ''}${hl ? ' hl' + (o.label ? ' l-' + o.label : '') : ''}" data-sq="${sq}">`
      + (fi === 0 ? `<i class="rank">${8 - r}</i>` : '') + (ri === 7 ? `<i class="file">${'abcdefgh'[f]}</i>` : '')
      + (p ? `<img src="vendor/pieces/${p}.svg" alt="${p[0] === 'w' ? 'white' : 'black'} ${NAMES[x.toLowerCase()]}" draggable="false">` : '')
      + (o.label && o.last?.to === sq ? `<b class="badge l-${o.label}" title="${LABELS[o.label].name}">${LABELS[o.label].mark}</b>` : '') + '</div>';
  }));
  return h + arrows(o.arrows || [], o.flip);
}
function arrows(list, flip) {
  if (!list.length) return '';
  const c = s => { const x = 'abcdefgh'.indexOf(s[0]), y = 8 - s[1]; return flip ? [7.5 - x, 7.5 - y] : [x + 0.5, y + 0.5]; };
  return `<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true">${list.map(a => {
    const [x1, y1] = c(a.from), [x2, y2] = c(a.to), len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    const bx = x2 - ux * 0.42, by = y2 - uy * 0.42, w = 0.24;
    return `<g class="${a.kind}"><line x1="${x1 + ux * 0.3}" y1="${y1 + uy * 0.3}" x2="${bx}" y2="${by}"/><path d="M${x2 - ux * 0.05} ${y2 - uy * 0.05}L${bx - uy * w} ${by + ux * w}L${bx + uy * w} ${by - ux * w}z"/></g>`;
  }).join('')}</svg>`;
}

/** Slides the pieces that changed square between two positions (works forwards, backwards and for castling). */
export function slide(el, oldFen, newFen) {
  if (!oldFen || oldFen === newFen || matchMedia('(prefers-reduced-motion: reduce)').matches) return 0;
  const read = fen => { const m = {}; fen.split(' ')[0].split('/').forEach((r, y) => { let x = 0; for (const c of r) { if (+c) x += +c; else m['abcdefgh'[x++] + (8 - y)] = c; } }); return m; };
  const a = read(oldFen), b = read(newFen), gone = Object.keys(a).filter(s => a[s] !== b[s]), came = Object.keys(b).filter(s => b[s] !== a[s]);
  if (came.length > 3) return 0;   // a jump, not a move
  for (const to of came) {
    const from = gone.find(s => a[s] === b[to]) || gone.find(s => /p/i.test(a[s]) && (a[s] === 'p') === (b[to] === b[to].toLowerCase())); if (!from) continue;
    const q = s => el.querySelector(`[data-sq="${s}"]`), img = q(to)?.querySelector('img'); if (!img) continue;
    const f = q(from).getBoundingClientRect(), t = q(to).getBoundingClientRect();
    img.style.zIndex = 4; img.style.position = 'relative';
    img.animate([{ transform: `translate(${f.left - t.left}px, ${f.top - t.top}px)` }, { transform: 'none' }], { duration: 170, easing: 'cubic-bezier(.2,.7,.3,1)' });
  }
  return 170;
}
