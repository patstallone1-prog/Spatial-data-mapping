// The ground inside a house with rooms, taken away (docs/147-unreal-parity.md, "Going indoors").
// The page draws its yards, paving and hill straight through every building and hides them with a
// shader once you are inside; in Unreal they lay over the floors, solid, up to a metre deep.
import { ShapeUtils, Vector2 } from "three";

//: How far inside the walls the ground still runs (m), so no gap shows at a threshold.
export const UNDER_WALL_M = 0.05;

//: A building's outline ([[x, z]]) as convex pieces to cut with: {box, pieces: [[[x, z] x 3]]}.
export function footprint(ring) {
  const pts = ring.map(([x, z]) => new Vector2(x, z));
  if (pts.length > 1 && pts[0].distanceTo(pts[pts.length - 1]) < 1e-6) pts.pop();
  if (pts.length < 3) return null;
  const area = ShapeUtils.area(pts);
  if (Math.abs(area) < 0.5) return null;
  // Drawn in by UNDER_WALL_M along each corner's bisector.
  const way = Math.sign(area), n = pts.length;
  const edge = (i) => { const a = pts[i], b = pts[(i + 1) % n], l = a.distanceTo(b) || 1; return [-(b.y - a.y) / l * way, (b.x - a.x) / l * way]; };
  const inner = pts.map((p, i) => {
    const e = edge((i + n - 1) % n), f = edge(i), k = Math.max(0.3, 1 + e[0] * f[0] + e[1] * f[1]);
    return new Vector2(p.x + (e[0] + f[0]) / k * UNDER_WALL_M, p.y + (e[1] + f[1]) / k * UNDER_WALL_M);
  });
  const pieces = ShapeUtils.triangulateShape(inner, []).map((t) => t.map((i) => [inner[i].x, inner[i].y]))
    .map((t) => ((t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[2][0] - t[0][0]) * (t[1][1] - t[0][1]) < 0 ? [t[0], t[2], t[1]] : t));
  const xs = pts.map((p) => p.x), zs = pts.map((p) => p.y);
  return { box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], pieces };
}

//: A garage's opening in front of its door, as a four-sided piece ([[x, z] x 4]) the ground still
//: runs into: the rooms stop behind the door (docs/garage-openings.mjs clearOfGarages), which
//: stands ``deep`` metres back in its wall. ``f`` is the page's frame, its plan y the page's -z.
export function garageSlot(f, deep) {
  const w = f.width / 2, at = (s, d) => [f.cx + f.ux * s - f.nx * d, -(f.cy + f.uy * s - f.ny * d)];
  const q = [at(-w, -1), at(w, -1), at(w, deep), at(-w, deep)];
  return (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]) < 0 ? q.reverse() : q;
}

//: The squares ("ix:iz", ``size`` m a side) a house's box lies over: its ground is taken out of each. (By its middle
//: alone, a house over the line kept the ground of its other half, over the floor.)
export function squaresOver({ minX, maxX, minZ, maxZ }, size) {
  const out = [];
  for (let i = Math.floor(minX / size); i * size < maxX; i += 1) for (let j = Math.floor(minZ / size); j * size < maxZ; j += 1) out.push(`${i}:${j}`);
  return out;
}

//: The houses of a tile whose rooms' floors are known, for cutGround. ``rows``: { floor, ring
//: ([[x, z]]), garages: [the page's frames] }; ``deep``: how far a garage's door stands back.
export function housesToClear(rows, deep) {
  return rows.filter((r) => r.floor !== null && r.floor !== undefined && r.floor !== "" && Number.isFinite(Number(r.floor)) && r.ring)
    .map((r) => ({ floor: Number(r.floor), ...footprint(r.ring), slots: (r.garages || []).filter((f) => f && f.depth > 0).map((f) => garageSlot(f, deep)) }))
    .filter((h) => h.pieces);
}

const cross = (a, b, p) => (b[0] - a[0]) * (p[2] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
//: The two sides of a convex polygon of vertices ([x, y, z, ...]) cut by the line a-b.
function split(poly, a, b) {
  const inside = [], outside = [];
  for (let i = 0; i < poly.length; i += 1) {
    const p = poly[i], q = poly[(i + 1) % poly.length], dp = cross(a, b, p), dq = cross(a, b, q);
    if (dp >= 0) inside.push(p);
    if (dp <= 0) outside.push(p);
    if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) { const t = dp / (dp - dq), m = p.map((v, k) => v + (q[k] - v) * t); inside.push(m); outside.push(m); }
  }
  return [inside, outside];
}
const area = (poly) => { let s = 0; for (let i = 1; i + 1 < poly.length; i += 1) s += Math.abs((poly[i][0] - poly[0][0]) * (poly[i + 1][2] - poly[0][2]) - (poly[i + 1][0] - poly[0][0]) * (poly[i][2] - poly[0][2])); return s / 2; };

//: Triangles (``data``: ``stride`` numbers a vertex, x, y, z first) without what lies inside the
//: ``houses`` ([{floor, box, pieces, slots: [garageSlot()]}]) and out of their slots, higher than just under their floors. Null where nothing did.
export function cutGround(data, stride, houses, { under = 0.05 } = {}) {
  const out = [];
  let cut = false;
  for (let t = 0; t + 3 * stride <= data.length; t += 3 * stride) {
    const tri = [0, 1, 2].map((k) => Array.from(data.slice(t + k * stride, t + (k + 1) * stride)));
    const x = tri.map((p) => p[0]), z = tri.map((p) => p[2]), top = Math.max(...tri.map((p) => p[1]));
    let left = [tri], touched = false;
    for (const h of houses) {
      if (top <= h.floor - under || Math.max(...x) <= h.box[0] || Math.min(...x) >= h.box[2] || Math.max(...z) <= h.box[1] || Math.min(...z) >= h.box[3]) continue;
      for (const piece of h.pieces) {
        const next = [];
        for (const poly of left) {
          let inside = poly; const kept = [];
          for (let e = 0; e < 3 && inside.length > 2; e += 1) {
            const [i, o] = split(inside, piece[e], piece[(e + 1) % 3]);
            if (o.length > 2 && area(o) > 1e-7) kept.push(o);
            inside = i;
          }
          // (Upright pieces have no area on the ground: gone by where their middle is.)
          const mid = [0, 1, 2].map((k) => poly.reduce((s, p) => s + p[k], 0) / poly.length), flat = area(poly) > 1e-7;
          const within = [0, 1, 2].every((e) => cross(piece[e], piece[(e + 1) % 3], mid) >= 0);
          if (!(flat ? inside.length > 2 && area(inside) > 1e-7 : within)) { next.push(poly); continue; }
          if (!flat) { if ((h.slots || []).some((q) => q.every((a, e) => cross(a, q[(e + 1) % 4], mid) >= 0))) next.push(poly); else touched = true; continue; }
          // What of it lies in front of a garage's door stays; the rest of it goes.
          let gone = [inside];
          for (const q of h.slots || []) {
            const rest = [];
            for (const g of gone) {
              let within = g; const beyond = [];
              for (let e = 0; e < 4 && within.length > 2; e += 1) {
                const [i, o] = split(within, q[e], q[(e + 1) % 4]);
                if (o.length > 2 && area(o) > 1e-7) beyond.push(o);
                within = i;
              }
              if (within.length > 2 && area(within) > 1e-7) { kept.push(within); rest.push(...beyond); } else rest.push(g);
            }
            gone = rest;
          }
          if (gone.length) { touched = true; next.push(...kept); } else next.push(poly);
        }
        left = next;
      }
    }
    if (!touched) { for (const p of tri) out.push(...p); continue; }
    cut = true;
    for (const poly of left) for (let i = 1; i + 1 < poly.length; i += 1) out.push(...poly[0], ...poly[i], ...poly[i + 1]);
  }
  return cut ? out : null;
}
