// The gates of the courts in a finished square, read off their own nets: over each hangs one sheet of net as wide as the gate, level
// at head height (module 17 COURT_GATE). [{a: [x, z], b: [x, z], y}] of a list of faces [x, y, z, x, y, z, x, y, z].
const { hypot, abs, min, max } = Math;
export const GATE = { w: 1.5, off: 0.06, level: 0.02, least_h: 0.2 };
export function courtGatesIn(faces) {
  const out = [];
  for (const f of faces) {
    const v = [[f[0], f[1], f[2]], [f[3], f[4], f[5]], [f[6], f[7], f[8]]];
    for (const [i, j, k] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) {
      const a = v[i], b = v[j], c = v[k], w = hypot(a[0] - b[0], a[2] - b[2]);
      // (The sheet's lower edge: level, the gate's width, the third corner straight over one of its ends.)
      if (abs(w - GATE.w) > GATE.off || abs(a[1] - b[1]) > GATE.level || c[1] < a[1] + GATE.least_h || min(hypot(c[0] - a[0], c[2] - a[2]), hypot(c[0] - b[0], c[2] - b[2])) > 0.02) continue;
      if (!out.some((g) => hypot((g.a[0] + g.b[0] - a[0] - b[0]) / 2, (g.a[1] + g.b[1] - a[2] - b[2]) / 2) < 0.1)) out.push({ a: [a[0], a[2]], b: [b[0], b[2]], y: a[1] });
    }
  }
  return out;
}
