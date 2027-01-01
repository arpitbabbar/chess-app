// Reads the engine's "info …" lines into a result with scores from White's side.
export const PV_KEEP = 12;
export function parseInfo(line, turn, r) {
  const m = /^info .*?\bdepth (\d+) .*?\bmultipv (\d+) score (cp|mate) (-?\d+) (?!lowerbound|upperbound).*?\bpv (.+)$/.exec(line);
  if (!m) return false;
  const v = +m[4] * (turn === 'w' ? 1 : -1) || 0;
  r.lines[+m[2] - 1] = { [m[3]]: v, pv: m[5].trim().split(' ').slice(0, PV_KEEP) };
  r.depth = +m[1];
  return true;
}
