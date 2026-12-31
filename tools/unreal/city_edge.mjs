// The ground's straight end where the city's squares stop (docs/190-triangles-and-gutter-strip.md).
//
// A square of the city takes the triangles whose middles lie in it. Between two squares that is no matter: what one
// leaves out the other has. At the outer line there is no other: the ground ended in teeth, metres long, over the far
// land. There, and only there, a triangle is cut at the line, and the square keeps what is on its side.
import { readFileSync } from "node:fs";

//: The squares the city is built of ("ix:iz", 250 m each), whichever of them an export makes.
export const CITY_TILES = new Set(JSON.parse(readFileSync(new URL("./city-tiles.json", import.meta.url), "utf8")));
//: Squares that came to it later (30 December: the Moscone playground, the slope of Fort Mason). The ones beside them were cut
//: straight at that line and took the houses on it whole, so these meet them at the same line and leave them those houses.
export const LATER_TILES = new Set(JSON.parse(readFileSync(new URL("./city-tiles-later.json", import.meta.url), "utf8")));
const laterOf = (tiles) => (tiles === CITY_TILES ? LATER_TILES : new Set());

//: ``corners`` ([x, y, z, ...] each) on the side of ``axis`` = ``at`` that ``way`` (1 or -1) points to.
function side(corners, axis, at, way) {
  const out = [];
  for (let i = 0; i < corners.length; i += 1) {
    const p = corners[i], q = corners[(i + 1) % corners.length], a = (p[axis] - at) * way, b = (q[axis] - at) * way;
    if (a >= 0) out.push(p);
    if ((a > 0 && b < 0) || (a < 0 && b > 0)) { const t = a / (a - b), m = p.map((v, k) => v + (q[k] - v) * t); m[axis] = at; out.push(m); }
  }
  return out;
}

//: Whether the triangle of these corners lies over a line where the city stops, or stopped: over squares of the city's and one
//: that is not, or over an old square and one that came ``later``.
function overEdge(xs, zs, size, tiles, later) {
  const i0 = Math.floor(Math.min(...xs) / size), i1 = Math.floor(Math.max(...xs) / size), j0 = Math.floor(Math.min(...zs) / size), j1 = Math.floor(Math.max(...zs) / size);
  if (i0 === i1 && j0 === j1) return null;
  const kinds = new Set();
  for (let i = i0; i <= i1; i += 1) for (let j = j0; j <= j1; j += 1) kinds.add(tiles.has(`${i}:${j}`) ? 1 : later.has(`${i}:${j}`) ? 2 : 0);
  return kinds.size > 1 ? [i0, i1, j0, j1] : null;
}

/**
 * The triangles (corners ``start`` to ``end``) that cross the city's outer line, cut there so that each piece lies in one
 * square: { over: their first corners, pieces: [corner, ...] }, a corner as ``corner(i)`` gives it ([x, y, z, ...]). Null
 * where none does. ``size``: a square's side (m). ``place``: x, y, z of every corner in one row, to pass by quickly what lies
 * whole in one square, as nearly all does (read corner by corner this took half an hour of an export).
 */
export function cutAtCityEdge(corner, start, end, size, tiles = CITY_TILES, place = null, later = laterOf(tiles)) {
  const over = [], pieces = [];
  for (let t = start; t + 3 <= end; t += 3) {
    if (place) {
      const k = t * 3, ix = Math.floor(place[k] / size), iz = Math.floor(place[k + 2] / size);
      if (Math.floor(place[k + 3] / size) === ix && Math.floor(place[k + 6] / size) === ix && Math.floor(place[k + 5] / size) === iz && Math.floor(place[k + 8] / size) === iz) continue;
    }
    const whole = [corner(t), corner(t + 1), corner(t + 2)], at = overEdge(whole.map((p) => p[0]), whole.map((p) => p[2]), size, tiles, later);
    if (!at) continue;
    over.push(t);
    for (let i = at[0]; i <= at[1]; i += 1) for (let j = at[2]; j <= at[3]; j += 1) {
      const p = [[0, i * size, 1], [0, (i + 1) * size, -1], [2, j * size, 1], [2, (j + 1) * size, -1]].reduce((c, [axis, line, way]) => (c.length > 2 ? side(c, axis, line, way) : c), whole);
      for (let k = 1; k + 1 < p.length; k += 1) pieces.push(p[0], p[k], p[k + 1]);
    }
  }
  return over.length ? { over, pieces } : null;
}

//: How far out from its outline what hangs on a house may be (m): sills, cornices, a stoop's side.
const HOUSE_SKIRT_M = 1.2;
/**
 * The houses that stand over the city's outer line, each whole in one square: ``rings`` ([[x, z], ...] each) -> (x, z) => the
 * city's square its house belongs to ("ix:iz", the one that has most of it), or null. (Of a house on the line the square kept the
 * triangles whose middles it had, and nobody had the rest: it stood open, docs/193.)
 */
export function edgeHouses(rings, size, tiles = CITY_TILES, later = laterOf(tiles)) {
  const kept = [];
  for (const ring of rings) {
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]), box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    if (!overEdge([box[0] - HOUSE_SKIRT_M, box[2] + HOUSE_SKIRT_M], [box[1] - HOUSE_SKIRT_M, box[3] + HOUSE_SKIRT_M], size, tiles, later)) continue;
    const share = new Map(), old = new Map();      // (one that stands in an old square too is that one's: it was built there)
    for (let i = 0; i < 12; i += 1) for (let j = 0; j < 12; j += 1) {
      const x = box[0] + (box[2] - box[0]) * (i + 0.5) / 12, z = box[1] + (box[3] - box[1]) * (j + 0.5) / 12, key = `${Math.floor(x / size)}:${Math.floor(z / size)}`;
      const of = tiles.has(key) ? old : later.has(key) ? share : null;
      if (of && within(x, z, ring)) of.set(key, (of.get(key) || 0) + 1);
    }
    const most = [...(old.size ? old : share)].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    if (most) kept.push({ ring, box, key: most[0] });
  }
  return (x, z) => {
    let best = null, near = HOUSE_SKIRT_M;
    for (const h of kept) {
      if (x < h.box[0] - HOUSE_SKIRT_M || x > h.box[2] + HOUSE_SKIRT_M || z < h.box[1] - HOUSE_SKIRT_M || z > h.box[3] + HOUSE_SKIRT_M) continue;
      const d = within(x, z, h.ring) ? 0 : Math.min(...h.ring.map((p, i) => toEdge(x, z, p, h.ring[(i + 1) % h.ring.length])));
      if (d <= near) { near = d; best = h.key; if (!d) break; }
    }
    return best;
  };
}
function within(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) if ((ring[i][1] > z) !== (ring[j][1] > z) && x < (ring[j][0] - ring[i][0]) * (z - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) inside = !inside;
  return inside;
}
function toEdge(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
