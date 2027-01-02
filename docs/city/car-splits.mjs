// A car's big triangles cut smaller, for a body that is to be bent (docs/220-cars.md): a van's side is a handful of triangles, and
// what goes in between their corners stays flat, with the trim behind it coming through. It looks the same whole: every new corner
// is the middle of an edge. An edge is cut by its own length alone, so the two triangles on either side of one cut it in the same
// place, whatever part they are in, and no gap opens.

//: The longest an edge of a body is left (m): a bus is bent in longer waves than a hatchback (car-dents.mjs has as many places along either).
export const LONGEST_M = 0.14, longestOf = (long) => Math.max(LONGEST_M, long * 0.036);
//: Finer where a car folds: this share of its length from either end, this much of the longest.
export const ENDS = { front: 0.28, rear: 0.18, share: 0.55, middle: 0.9 };
//: How long an edge may be by where its middle is along a car ``long`` (z to the rear, its middle at 0).
export const finerAt = (long) => { const most = longestOf(long); return (z) => most * (z < -long * (0.5 - ENDS.front) || z > long * (0.5 - ENDS.rear) ? ENDS.share : ENDS.middle); };
const DEEPEST = 7;

//: ``longest``: a length, or one by the middle of an edge: (z) => length.
//: ``attrs``: {name: {array, size}} with ``position`` of size 3; ``index``: triangles. ``longest`` in the units of the positions.
//: {attrs (the same with the new corners after the old), index}; null when there is nothing to cut.
export function split(attrs, index, longest = LONGEST_M) {
  const names = Object.keys(attrs), grown = Object.fromEntries(names.map((n) => [n, Array.from(attrs[n].array)])), P = grown.position, most = typeof longest === "function" ? 0 : longest * longest, most2 = typeof longest === "function" ? (a, b) => longest((P[a * 3 + 2] + P[b * 3 + 2]) / 2) ** 2 : null, mids = new Map(); let count = P.length / 3; const was = count;
  const far = (a, b) => { const x = P[a * 3] - P[b * 3], y = P[a * 3 + 1] - P[b * 3 + 1], z = P[a * 3 + 2] - P[b * 3 + 2]; return x * x + y * y + z * z > (most2 ? most2(a, b) : most); };
  const mid = (a, b) => {
    const key = a < b ? a * 2 ** 26 + b : b * 2 ** 26 + a; let m = mids.get(key); if (m !== undefined) return m;
    m = count; count += 1;
    for (const n of names) { const s = attrs[n].size, A = grown[n]; for (let k = 0; k < s; k += 1) A.push((A[a * s + k] + A[b * s + k]) / 2); if (n === "normal") { const i = m * s, L = Math.hypot(A[i], A[i + 1], A[i + 2]); if (L > 1e-6) for (let k = 0; k < 3; k += 1) A[i + k] /= L; } }
    mids.set(key, m); return m;
  };
  const out = [], cut = (a, b, c, deep) => {
    const ab = deep < DEEPEST && far(a, b), bc = deep < DEEPEST && far(b, c), ca = deep < DEEPEST && far(c, a), n = ab + bc + ca, d = deep + 1;
    if (!n) { out.push(a, b, c); return; }
    if (n === 3) { const p = mid(a, b), q = mid(b, c), r = mid(c, a); cut(a, p, r, d); cut(p, b, q, d); cut(r, q, c, d); cut(p, q, r, d); return; }
    if (n === 1) { if (ab) { const p = mid(a, b); cut(a, p, c, d); cut(p, b, c, d); } else if (bc) { const p = mid(b, c); cut(a, b, p, d); cut(a, p, c, d); } else { const p = mid(c, a); cut(a, b, p, d); cut(p, b, c, d); } return; }
    if (!ab) { const q = mid(b, c), r = mid(c, a); cut(r, q, c, d); cut(a, b, q, d); cut(a, q, r, d); } else if (!bc) { const p = mid(a, b), r = mid(c, a); cut(a, p, r, d); cut(p, b, c, d); cut(p, c, r, d); } else { const p = mid(a, b), q = mid(b, c); cut(p, b, q, d); cut(a, p, q, d); cut(a, q, c, d); }
  };
  for (let i = 0; i + 2 < index.length; i += 3) cut(index[i], index[i + 1], index[i + 2], 0);
  return count === was ? null : { attrs: Object.fromEntries(names.map((n) => [n, { array: new Float32Array(grown[n]), size: attrs[n].size }])), index: new Uint32Array(out) };
}
