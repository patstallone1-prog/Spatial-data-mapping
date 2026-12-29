// The ground's straight end where the city's squares stop (docs/190-triangles-and-gutter-strip.md).
//
// A square of the city takes the triangles whose middles lie in it. Between two squares that is no matter: what one
// leaves out the other has. At the outer line there is no other: the ground ended in teeth, metres long, over the far
// land. There, and only there, a triangle is cut at the line, and the square keeps what is on its side.
import { readFileSync } from "node:fs";

//: The squares the city is built of ("ix:iz", 250 m each), whichever of them an export makes.
export const CITY_TILES = new Set(JSON.parse(readFileSync(new URL("./city-tiles.json", import.meta.url), "utf8")));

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

//: Whether the triangle of these corners lies over the city's outer line: over a square of the city's and one that is not.
function overEdge(xs, zs, size, tiles) {
  const i0 = Math.floor(Math.min(...xs) / size), i1 = Math.floor(Math.max(...xs) / size), j0 = Math.floor(Math.min(...zs) / size), j1 = Math.floor(Math.max(...zs) / size);
  if (i0 === i1 && j0 === j1) return null;
  let some = false, all = true;
  for (let i = i0; i <= i1; i += 1) for (let j = j0; j <= j1; j += 1) if (tiles.has(`${i}:${j}`)) some = true; else all = false;
  return some && !all ? [i0, i1, j0, j1] : null;
}

/**
 * The triangles (corners ``start`` to ``end``) that cross the city's outer line, cut there so that each piece lies in one
 * square: { over: their first corners, pieces: [corner, ...] }, a corner as ``corner(i)`` gives it ([x, y, z, ...]). Null
 * where none does. ``size``: a square's side (m).
 */
export function cutAtCityEdge(corner, start, end, size, tiles = CITY_TILES) {
  const over = [], pieces = [];
  for (let t = start; t + 3 <= end; t += 3) {
    const whole = [corner(t), corner(t + 1), corner(t + 2)], at = overEdge(whole.map((p) => p[0]), whole.map((p) => p[2]), size, tiles);
    if (!at) continue;
    over.push(t);
    for (let i = at[0]; i <= at[1]; i += 1) for (let j = at[2]; j <= at[3]; j += 1) {
      const p = [[0, i * size, 1], [0, (i + 1) * size, -1], [2, j * size, 1], [2, (j + 1) * size, -1]].reduce((c, [axis, line, way]) => (c.length > 2 ? side(c, axis, line, way) : c), whole);
      for (let k = 1; k + 1 < p.length; k += 1) pieces.push(p[0], p[k], p[k + 1]);
    }
  }
  return over.length ? { over, pieces } : null;
}
