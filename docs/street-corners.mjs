// The meshes of a street corner (docs/184): its pavement and its kerb, from a plan of docs/street-outline.mjs.
//
// A corner used to be what was left of nine things laid there one after another, each ending where its own rule said:
// where they did not agree a wedge of walk stood out in the road and the kerb stopped a metre or two short. Now the
// road's outline says where the kerb is, whatever the angle, and both are made here from that one line.
//
// Pure: page metres (x, z) and heights over the flat model's ground; module 19 gives the ramps and the driveways, cuts
// the old pieces and makes the meshes.
import { clipByShape, convexMeet, hull } from "./crossing-ramps.mjs";

export const CORNER = {
  lip_m: 0.1524,                        // the kerb's top, six inches
  cell_m: 1.0, fine_m: 0.25,            // the walk's cells, and where it is let down
  bend_m: 0.003,                        // ... unless its height there is a plane's to this much
};
const add = (p, u, s) => [p[0] + u[0] * s, p[1] + u[1] * s];
const mixed = (p, q, t) => ({ p: [p.p[0] + (q.p[0] - p.p[0]) * t, p.p[1] + (q.p[1] - p.p[1]) * t] });
/**
 * The pavement of a planned corner as triangles: { walk: [...], ramp: [...] }, nine numbers each, facing up. ``top(x, z)``
 * its height; ``shapes`` the ramps there ({ shape, level }: cut along their outlines, their inside in ``ramp``);
 * ``fine(x0, z0, x1, z1)`` whether anything lets the walk down in that box.
 */
export function cornerWalk(plan, { top, shapes = [], fine = () => false }, C = CORNER) {
  const out = { walk: [], ramp: [] };
  const lay = (poly, list) => {
    for (let k = 1; k + 1 < poly.length; k += 1) {
      const [p, q, r] = [poly[0].p, poly[k].p, poly[k + 1].p], up = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      if (Math.abs(up) < 1e-7) continue;
      for (const w of up > 0 ? [p, r, q] : [p, q, r]) list.push(w[0], top(w[0], w[1]), w[1]);
    }
  };
  for (const ring of plan.joined || joinConvex(plan.pieces)) {
    const near = shapes.filter((r) => convexMeet(ring, r.shape, 0)), xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    //: Whether the walk bends within a cell: its height at the middle and the sides against the plane of three corners.
    const bends = (x, z, size) => {
      const a = top(x, z), ux = (top(x + size, z) - a) / 4, uz = (top(x, z + size) - a) / 4;
      for (let i = 0; i <= 4; i += 1) for (let j = 0; j <= 4; j += 1) if (Math.abs(top(x + size * i / 4, z + size * j / 4) - a - ux * i - uz * j) > C.bend_m) return true;
      return false;
    };
    const cell = (x, z, size) => {
      if (size > C.fine_m + 1e-9 && fine(x, z, x + size, z + size) && bends(x, z, size)) { const h = size / 2; cell(x, z, h); cell(x + h, z, h); cell(x, z + h, h); cell(x + h, z + h, h); return; }
      // (Wholly in the ring, or beside it: seen from its edges alone.)
      let inside = [[x, z], [x + size, z], [x + size, z + size], [x, z + size]].map((p) => ({ p })), whole = true;
      for (let i = 0; i < ring.length; i += 1) {
        const a = ring[i], b = ring[(i + 1) % ring.length]; let out = 0;
        for (const { p } of inside) if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) < 0) out += 1;
        if (out === 4) return;
        if (out) whole = false;
      }
      if (!whole) ({ inside } = clipByShape(inside, ring, mixed));
      if (!inside) return;
      let rest = [inside];
      for (const r of near) {
        const next = [];
        for (const poly of rest) {
          if (!convexMeet(poly.map((q) => q.p), r.shape, 0)) { next.push(poly); continue; }
          const cut = clipByShape(poly, r.shape, mixed);
          next.push(...cut.outside);
          if (!cut.inside) continue;
          const flat = clipByShape(cut.inside, r.level, mixed);
          for (const part of [flat.inside, ...flat.outside]) if (part) lay(part, out.ramp);
        }
        rest = next;
      }
      for (const poly of rest) lay(poly, out.walk);
    };
    for (let x = Math.floor(Math.min(...xs) / C.cell_m) * C.cell_m; x < Math.max(...xs); x += C.cell_m)
      for (let z = Math.floor(Math.min(...zs) / C.cell_m) * C.cell_m; z < Math.max(...zs); z += C.cell_m) cell(x, z, C.cell_m);
  }
  return out;
}

/**
 * The kerb round a planned corner, unbroken from end to end: { position, uv, index }. Across it: its flat top in from
 * the walk, the rounded nose, the battered face and a foot under the road, the page's kerb (module 5 KERB_PROFILE);
 * where a ramp lets it down the same section is pressed flat. ``top(x, z)`` as the walk's, ``road`` the road's height.
 */
export function cornerKerb(plan, { top, road, profile, uv_m = 0.9144, fine = () => false }, C = CORNER) {
  const position = [], uv = [], index = [], rows = [];
  let along = 0, was = null;
  const stations = [];
  plan.path.forEach((q, i) => {
    const next = plan.path[i + 1];
    stations.push(q);
    if (next && fine(Math.min(q.p[0], next.p[0]) - 0.1, Math.min(q.p[1], next.p[1]) - 0.1, Math.max(q.p[0], next.p[0]) + 0.1, Math.max(q.p[1], next.p[1]) + 0.1)) {
      const L = Math.hypot(next.p[0] - q.p[0], next.p[1] - q.p[1]), k = Math.ceil(L / 0.13), at = (j) => { const c = add([q.p[0] + (next.p[0] - q.p[0]) * j / k, q.p[1] + (next.p[1] - q.p[1]) * j / k], q.n, 0.01); return top(...c); }, h0 = at(0), h1 = at(k);
      // (Level or in one slope there: no more of them.)
      let even = true; for (let j = 1; j < k && even; j += 1) even = Math.abs(at(j) - h0 - (h1 - h0) * j / k) < C.bend_m;
      if (!even) for (let j = 1; j < k; j += 1) stations.push({ p: [q.p[0] + (next.p[0] - q.p[0]) * j / k, q.p[1] + (next.p[1] - q.p[1]) * j / k], n: q.n });
    }
  });
  for (const { p, n } of stations) {
    if (was) along += Math.hypot(p[0] - was[0], p[1] - was[1]);
    was = p;
    const inner = add(p, n, C.lip_m), hi = top(...inner), edge = top(p[0] + n[0] * 0.01, p[1] + n[1] * 0.01), high = Math.max(0, edge - road);
    const nose = Math.min(profile.nose, high / 2), face = Math.min(profile.face, high * 0.98), foot = profile.batter * Math.max(0, face - nose), row = [[C.lip_m, hi]];
    for (let k = 0; k <= profile.noseSteps; k += 1) { const w = k / profile.noseSteps * Math.PI / 2; row.push([nose * (1 - Math.sin(w)), edge - nose * (1 - Math.cos(w))]); }
    row.push([-foot, edge - face], [-foot, Math.min(edge - face, road) - 0.03]);
    let across = 0;
    rows.push(row.map(([o, y], k) => {
      if (k) across += Math.hypot(o - row[k - 1][0], y - row[k - 1][1]);
      const q = add(p, n, o); position.push(q[0], y, q[1]); uv.push(along / uv_m, across / uv_m); return position.length / 3 - 1;
    }));
  }
  // (Which way round faces out: the path's own hand.)
  const p0 = plan.path[0], p1 = plan.path[1], hand = (p1.p[0] - p0.p[0]) * p0.n[1] - (p1.p[1] - p0.p[1]) * p0.n[0] > 0;
  for (let i = 1; i < rows.length; i += 1) for (let k = 1; k < rows[i].length; k += 1) {
    const [a, b, c, d] = [rows[i - 1][k - 1], rows[i][k - 1], rows[i][k], rows[i - 1][k]];
    index.push(...(hand ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
  }
  return { position, uv, index };
}

// ---- what lay there before, taken away ----

const boxOf = (r) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of r) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } return [x0 - 0.002, x1 + 0.002, z0 - 0.002, z1 + 0.002]; };
const areaOf = (r) => { let s = 0; for (let i = 0; i < r.length; i += 1) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };
//: Rings that share a side and are convex together, as one (to 2 mm along the way): a piece's walk comes as triangles and
//: its kerb as half-metre steps, and every side of them would be a cut in what lies there.
export function joinConvex(rings) {
  const out = [], same = (p, q) => Math.abs(p[0] - q[0]) < 0.0015 && Math.abs(p[1] - q[1]) < 0.0015;
  for (const ring of rings) {
    if (ring.length < 3) continue;
    let r = { ring, m2: areaOf(ring), box: boxOf(ring) };
    for (let i = 0; i < out.length; i += 1) {
      const o = out[i]; let shared = 0;
      if (o.box[0] > r.box[1] || o.box[1] < r.box[0] || o.box[2] > r.box[3] || o.box[3] < r.box[2]) continue;
      for (const p of r.ring) for (const q of o.ring) if (same(p, q)) { shared += 1; break; }
      if (shared < 2) continue;
      const both = hull([...o.ring, ...r.ring]), m2 = areaOf(both); let round = 0; both.forEach((p, k) => { const q = both[(k + 1) % both.length]; round += Math.hypot(p[0] - q[0], p[1] - q[1]); });
      if (m2 > o.m2 + r.m2 + 0.001 * round) continue;
      r = { ring: both, m2, box: boxOf(both) }; out.splice(i, 1); i = -1;
    }
    out.push(r);
  }
  return out.map((o) => o.ring);
}
/**
 * A piece round the end of a narrow island, whose two ends face each other where the walk stops, stood open there: walk a
 * step high with no kerb. The kerb goes straight across, the walk up to it, and scraps of old walk in front of it go.
 * ``plan.front`` is the ground in front of it, road from now on.
 * Where walk goes on past the ends (``paved(x, z)``) the piece stays open. True where it was closed.
 */
export function closeNose(plan, paved, { most_m = 7, least_m = 1.2, back_m = 1.2, front_m = 2.5 } = {}, C = CORNER) {
  const n = plan.path.length, path = [...plan.path];
  if (plan.closed || n < 4) return false;
  let a = path[0], b = path[n - 1], w = [b.p[0] - a.p[0], b.p[1] - a.p[1]], L = Math.hypot(...w);
  const by = (p, q) => p[0] * q[0] + p[1] * q[1];
  if (L > most_m || L < least_m || by(a.n, b.n) > -0.8 || by(w, a.n) < 0.8 * L) return false;
  const mid = plan.path.reduce((m, q) => [m[0] + q.p[0] / n, m[1] + q.p[1] / n], [0, 0]);
  let u = [-w[1] / L, w[0] / L]; if (by(u, [mid[0] - a.p[0], mid[1] - a.p[1]]) > 0) u = [-u[0], -u[1]];
  // (Square to the island: the side that runs on further is cut back to where the other stops.)
  const side = [a.n[0] - b.n[0], a.n[1] - b.n[1]], S = Math.hypot(...side), t0 = [-side[1] / S, side[0] / S]; u = by(t0, u) < 0 ? [-t0[0], -t0[1]] : t0;
  const past = (q, o) => by([q.p[0] - o.p[0], q.p[1] - o.p[1]], u), trim = (list, o) => { while (list.length > 3 && past(list[1], o) > 0) list.shift(); const [q, r] = list, d = past(q, o), e = past(r, o); if (d > 0 && e < 0) list[0] = { ...q, p: [q.p[0] + (r.p[0] - q.p[0]) * d / (d - e), q.p[1] + (r.p[1] - q.p[1]) * d / (d - e)] }; };
  if (past(a, b) > 0) trim(path, b); else { path.reverse(); trim(path, a); path.reverse(); }
  a = path[0]; b = path[path.length - 1]; w = [b.p[0] - a.p[0], b.p[1] - a.p[1]]; L = Math.hypot(...w);
  const at = (t, o) => [a.p[0] + w[0] * t + u[0] * o, a.p[1] + w[1] * t + u[1] * o], ts = [0.2, 0.35, 0.5, 0.65, 0.8], walked = (os) => os.flatMap((o) => ts.map((t) => paved(...at(t, o)))).filter(Boolean).length / (os.length * ts.length);
  if (walked([0.5, 0.9, 1.4]) > 0.2 || walked([-0.9, -1.4]) < 0.6) return false;
  const back = [-u[0], -u[1]], mitre = (q) => { const k = 1 + by(q, back); return [(q[0] + back[0]) / k, (q[1] + back[1]) / k]; }, na = mitre(a.n), nb = mitre(b.n);
  // (What lies further back than ``back_m`` stays; from there to the kerb is one sheet.)
  const depth = (p) => by([p[0] - a.p[0], p[1] - a.p[1]], back) - back_m, kept = plan.pieces.map((ring) => ring.flatMap((p, i) => { const q = ring[(i + 1) % ring.length], d = depth(p), e = depth(q); return [...(d >= 0 ? [p] : []), ...(d * e < 0 ? [[p[0] + (q[0] - p[0]) * d / (d - e), p[1] + (q[1] - p[1]) * d / (d - e)]] : [])]; })).filter((ring) => ring.length > 2);
  const sheet = [add(a.p, na, C.lip_m), add(b.p, nb, C.lip_m), add(add(b.p, b.n, C.lip_m), back, back_m), add(add(a.p, a.n, C.lip_m), back, back_m)], pieces = [...kept, sheet];
  plan.clear = [...pieces, ...plan.clear.slice(plan.pieces.length), [add(a.p, back, C.lip_m), add(b.p, back, C.lip_m), ...[0.4, front_m].map((o) => add(add(b.p, b.n, -0.4), u, o)), ...[front_m, 0.4].map((o) => add(add(a.p, a.n, -0.4), u, o))]];
  plan.front = plan.clear[plan.clear.length - 1];
  plan.pieces = pieces;
  plan.path = [{ ...a, n: na }, ...path.slice(1, -1), { ...b, n: nb }, { ...a, n: na }];
  plan.closed = true;
  return true;
}
/** Convex rings by the cells of ``cell`` metres they stand in, each with its edges as half planes: for cutAwaySteps. */
export class CutGrid {
  constructor(cell = 6) { this.cell = cell; this.cells = new Map(); }
  add(ring) {
    if (ring.length < 3) return;
    const planes = new Float64Array(ring.length * 3), s = { ring, planes, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, seen: null };
    ring.forEach(([x, z], i) => {
      const b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - x, b[1] - z) || 1, nx = -(b[1] - z) / L, nz = (b[0] - x) / L;
      planes.set([nx, nz, nx * x + nz * z], i * 3);
      s.x0 = Math.min(s.x0, x); s.x1 = Math.max(s.x1, x); s.z0 = Math.min(s.z0, z); s.z1 = Math.max(s.z1, z);
    });
    for (let i = Math.floor(s.x0 / this.cell); i <= Math.floor(s.x1 / this.cell); i += 1) for (let j = Math.floor(s.z0 / this.cell); j <= Math.floor(s.z1 / this.cell); j += 1) {
      const k = i * 1048576 + j, list = this.cells.get(k); if (list) list.push(s); else this.cells.set(k, [s]);
    }
  }
}
//: Whether a point lies in a ring of ``grid``, whichever way round the ring runs.
export function inGrid(grid, x, z) {
  for (const { planes } of grid.cells.get(Math.floor(x / grid.cell) * 1048576 + Math.floor(z / grid.cell)) || []) {
    let left = true, right = true;
    for (let i = 0; i < planes.length && (left || right); i += 3) { const d = planes[i] * x + planes[i + 1] * z - planes[i + 2]; if (d < 0) left = false; if (d > 0) right = false; }
    if (left || right) return true;
  }
  return false;
}
//: A crosswalk's stripes that the new walk covers a good part of, whole: what was left of one stuck out beside the corner
//: as a white stub. A crosswalk is one ribbon with its stripes in the picture, one to each whole step of ``u`` and across
//: all of ``v`` (0 to 1), so a stripe's outline follows from any triangle on it. ``bar``: where in the step the paint is.
export function* coveredStripes(P, U, I, count, grid, { share = 0.25, bar = [0, 0.5] } = {}) {
  const rings = [], asked = new Set(), n = (I ? I.length : count) / 3;
  if (!grid.cells.size) return rings;
  for (let t = 0; t < n; t += 1) {
    if (t % 4096 === 4095) yield;
    const v = [0, 1, 2].map((k) => (I ? I[t * 3 + k] : t * 3 + k)), p = v.map((i) => [P[i * 3], P[i * 3 + 2]]), q = v.map((i) => [U[i * 2], U[i * 2 + 1]]);
    if (![...p, [(p[0][0] + p[1][0] + p[2][0]) / 3, (p[0][1] + p[1][1] + p[2][1]) / 3]].some(([x, z]) => inGrid(grid, x, z))) continue;
    const [a, b, c, d] = [q[1][0] - q[0][0], q[2][0] - q[0][0], q[1][1] - q[0][1], q[2][1] - q[0][1]], det = a * d - b * c;
    if (Math.abs(det) < 1e-5) continue;       // (a sliver says nothing of the way the ribbon runs)
    const at = (u, w) => { const du = u - q[0][0], dw = w - q[0][1], s = (d * du - b * dw) / det, r = (a * dw - c * du) / det; return [0, 1].map((k) => p[0][k] + (p[1][k] - p[0][k]) * s + (p[2][k] - p[0][k]) * r); };
    for (let k = Math.floor(Math.min(...q.map((s) => s[0]))); k <= Math.floor(Math.max(...q.map((s) => s[0]))); k += 1) {
      const mid = at(k + (bar[0] + bar[1]) / 2, 0.5), name = mid.map((s) => Math.round(s * 4)).join(":");
      if (asked.has(name)) continue;
      asked.add(name);
      let on = 0;
      for (let i = 0; i < 4; i += 1) for (let j = 0; j < 16; j += 1) if (inGrid(grid, ...at(k + bar[0] + (bar[1] - bar[0]) * (i + 0.5) / 4, (j + 0.5) / 16))) on += 1;
      if (on >= share * 64) { const e = 0.02; rings.push([at(k - 0.2, -e), at(k + bar[1] + 0.2, -e), at(k + bar[1] + 0.2, 1 + e), at(k - 0.2, 1 + e)]); }
    }
  }
  return rings;
}
const NEAR = 1e-6;
const apart = (ring, xa, za, xb, zb, xc, zc) => {
  const hand = (xb - xa) * (zc - za) - (zb - za) * (xc - xa) > 0 ? 1 : -1;
  const past = (x, z, dx, dz) => { const L = Math.hypot(dx, dz), e = NEAR * L; if (L < 1e-6) return false; for (const p of ring) if (hand * (dx * (p[1] - z) - dz * (p[0] - x)) > e) return false; return true; };
  return past(xa, za, xb - xa, zb - za) || past(xb, zb, xc - xb, zc - zb) || past(xc, zc, xa - xc, za - zc);
};
/**
 * A mesh without what lies in the rings of ``grid``. ``attrs`` its attributes ([{ array, itemSize }]), ``pi`` which of
 * them is the position, ``I`` its index or null, ``count`` its corners. Returns null where nothing was touched, else
 * { extra: [[...] an attribute, for the new corners], index: Uint32Array, cut: triangles gone }. A triangle wholly in a
 * ring goes as it is; only those on a ring's edge are cut, and what they carry (normals too) is mixed along the edge.
 */
export function* cutAwaySteps(attrs, pi, I, count, grid) {
  const P = attrs[pi].array, n = (I ? I.length : count) / 3, { cells, cell } = grid;
  if (!cells.size) return null;
  let out = null, used = 0, next = count, cut = 0, worked = 0;
  const extra = attrs.map(() => []), stamp = {}, near = [];
  const push = (a, b, c) => {
    if (used + 3 > out.length) { const more = new Uint32Array(Math.ceil(out.length * 1.3) + 3072); more.set(out); out = more; }
    out[used] = a; out[used + 1] = b; out[used + 2] = c; used += 3;
  };
  const begin = (t) => { out = new Uint32Array(n * 3 + 3072); if (I) out.set(I.subarray(0, t * 3)); else for (let i = 0; i < t * 3; i += 1) out[i] = i; used = t * 3; };
  const rowOf = (v) => { const rows = []; for (const { array, itemSize: n } of attrs) { const r = new Array(n); for (let c = 0; c < n; c += 1) r[c] = array[v * n + c]; rows.push(r); } return rows; };
  const lerp = (a, b, t) => { const rows = a.rows.map((r, k) => r.map((x, c) => x + (b.rows[k][c] - x) * t)); return { v: -1, rows, p: [rows[pi][0], rows[pi][2]] }; };
  // (Real area, not seen from above: a kerb's face stands upright.)
  const real = (l) => { let sx = 0, sy = 0, sz = 0; const o = l[0].rows[pi]; for (let k = 1; k + 1 < l.length; k += 1) { const p = l[k].rows[pi], q = l[k + 1].rows[pi], ux = p[0] - o[0], uy = p[1] - o[1], uz = p[2] - o[2], vx = q[0] - o[0], vy = q[1] - o[1], vz = q[2] - o[2]; sx += uy * vz - uz * vy; sy += uz * vx - ux * vz; sz += ux * vy - uy * vx; } return Math.hypot(sx, sy, sz) > 2e-6; };
  //: What of a polygon is outside a ring, in convex parts; null where none of it is inside.
  const without = (poly, L) => {
    const outside = []; let cur = poly;
    for (let k = 0; k < L.length; k += 3) {
      const side = (q) => L[k] * q.p[0] + L[k + 1] * q.p[1] - L[k + 2], inn = [], off = [];
      for (let i = 0; i < cur.length; i += 1) {
        const p = cur[i], q = cur[(i + 1) % cur.length], sp = side(p), sq = side(q);
        if (sp >= -NEAR) inn.push(p); if (sp <= NEAR) off.push(p);
        if ((sp > NEAR && sq < -NEAR) || (sp < -NEAR && sq > NEAR)) { const m = lerp(p, q, sp / (sp - sq)); inn.push(m); off.push(m); }
      }
      if (inn.length < 3 || !real(inn)) return null;
      if (off.length > 2 && real(off)) outside.push(off);
      cur = inn;
    }
    return outside;
  };
  const idOf = (q) => { if (q.v < 0) { q.rows.forEach((r, k) => { for (const v of r) extra[k].push(v); }); q.v = next; next += 1; } return q.v; };
  for (let t = 0; t < n; t += 1) {
    if ((t & 16383) === 16383 || worked >= 96) { worked = 0; yield; }
    const a = I ? I[t * 3] : t * 3, b = I ? I[t * 3 + 1] : t * 3 + 1, c = I ? I[t * 3 + 2] : t * 3 + 2;
    const xa = P[a * 3], za = P[a * 3 + 2], xb = P[b * 3], zb = P[b * 3 + 2], xc = P[c * 3], zc = P[c * 3 + 2];
    const x0 = Math.min(xa, xb, xc), x1 = Math.max(xa, xb, xc), z0 = Math.min(za, zb, zc), z1 = Math.max(za, zb, zc);
    let inside = false; near.length = 0;
    const mark = t;
    for (let i = Math.floor(x0 / cell), i1 = Math.floor(x1 / cell); i <= i1 && !inside; i += 1) for (let j = Math.floor(z0 / cell), j1 = Math.floor(z1 / cell); j <= j1 && !inside; j += 1) {
      const list = cells.get(i * 1048576 + j);
      if (list) for (const s of list) {
        if ((s.seen === stamp && s.at === mark) || s.x1 < x0 || s.x0 > x1 || s.z1 < z0 || s.z0 > z1) continue;
        s.seen = stamp; s.at = mark;
        const L = s.planes; let off = false, all = true;
        for (let k = 0; k < L.length; k += 3) {
          const da = L[k] * xa + L[k + 1] * za - L[k + 2], db = L[k] * xb + L[k + 1] * zb - L[k + 2], dc = L[k] * xc + L[k + 1] * zc - L[k + 2];
          if (da <= NEAR && db <= NEAR && dc <= NEAR) { off = true; break; }
          if (da < -NEAR || db < -NEAR || dc < -NEAR) all = false;
        }
        if (off) continue;
        if (all) { inside = true; break; }
        near.push(s);
      }
    }
    if (inside) { if (!out) begin(t); cut += 1; continue; }
    if (!near.length) { if (out) push(a, b, c); continue; }
    // (Apart along a side of the triangle's own?)
    for (let k = near.length - 1; k >= 0; k -= 1) if (apart(near[k].ring, xa, za, xb, zb, xc, zc)) near.splice(k, 1);
    if (!near.length) { if (out) push(a, b, c); continue; }
    worked += 1;
    let pieces = [[a, b, c].map((v) => ({ v, rows: rowOf(v), p: [P[v * 3], P[v * 3 + 2]] }))], touched = false;
    for (const s of near) {
      const rest = [];
      for (const poly of pieces) {
        const left = without(poly, s.planes);
        if (!left) { rest.push(poly); continue; }
        touched = true; rest.push(...left);
      }
      pieces = rest;
    }
    if (!touched) { if (out) push(a, b, c); continue; }
    if (!out) begin(t);
    cut += 1;
    for (const poly of pieces) { const ids = poly.map(idOf); for (let k = 1; k + 1 < ids.length; k += 1) push(ids[0], ids[k], ids[k + 1]); }
  }
  return out ? { extra, index: out.slice(0, used), cut } : null;
}

/**
 * A mesh's attributes ([{ array, itemSize }]) and what a cut added to them (``extra``, cutAwaySteps) as new arrays, without
 * the corners no triangle uses any more. ``index`` is renumbered in place.
 */
export function* tidySteps(attrs, extra, count, index) {
  const all = count + extra[0].length / attrs[0].itemSize, to = new Int32Array(all).fill(-1); let n = 0;
  for (let i = 0; i < index.length; i += 1) { if (to[index[i]] < 0) { to[index[i]] = n; n += 1; } index[i] = to[index[i]]; }
  yield;
  const out = [];
  for (const [k, { array, itemSize: m }] of attrs.entries()) {
    const got = new array.constructor(n * m), add = extra[k];
    for (let v = 0; v < all; v += 1) { const w = to[v]; if (w >= 0) for (let c = 0; c < m; c += 1) got[w * m + c] = v < count ? array[v * m + c] : add[(v - count) * m + c]; }
    out.push(got);
    yield;
  }
  return out;
}

// ---- meshes put together a piece at a time ----

//: Triangles that bring each corner of theirs by itself (nine numbers each), with the corners they share stored once: the
//: same place to a millimetre and the same slope. A walk's squares meet six to a corner, and every one was kept.
function shared(position) {
  const n = position.length / 3; let size = 16; while (size < n * 2) size *= 2;
  const slots = new Int32Array(size).fill(-1), index = new Uint32Array(n), from = new Uint32Array(n), code = new Int32Array(n); let used = 0;
  const mm = (v) => Math.round(v * 1000);
  for (let t = 0; t < n; t += 3) {
    const a = t * 3, ux = position[a + 6] - position[a + 3], uy = position[a + 7] - position[a + 4], uz = position[a + 8] - position[a + 5], vx = position[a] - position[a + 3], vy = position[a + 1] - position[a + 4], vz = position[a + 2] - position[a + 5];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, L = Math.hypot(nx, ny, nz) || 1, face = (Math.round(nx / L * 32) + 32) * 128 + Math.round(nz / L * 32) + 32;
    for (let k = t; k < t + 3; k += 1) {
      const x = mm(position[k * 3]), y = mm(position[k * 3 + 1]), z = mm(position[k * 3 + 2]); let h = (Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ Math.imul(y, 83492791) ^ Math.imul(face, 2654435)) & (size - 1);
      for (;;) {
        const v = slots[h];
        if (v < 0) { slots[h] = used; from[used] = k; code[used] = face; index[k] = used; used += 1; break; }
        const o = from[v] * 3; if (code[v] === face && mm(position[o]) === x && mm(position[o + 2]) === z && mm(position[o + 1]) === y) { index[k] = v; break; }
        h = (h + 1) & (size - 1);
      }
    }
  }
  const p = new Float32Array(used * 3); for (let v = 0; v < used; v += 1) for (let k = 0; k < 3; k += 1) p[v * 3 + k] = position[from[v] * 3 + k];
  return { p, index };
}
/** A piece's triangles ready for a mesh: { position, uv, normal, index } as typed arrays, ``uv`` the ground's own (metres / uv_m) unless given. */
export function meshBlock(position, { uv = null, index = null, uv_m = 0.9144 } = {}) {
  const once = index ? null : shared(position), p = once ? once.p : Float32Array.from(position), ix = once ? once.index : Uint32Array.from(index), n = p.length / 3, t = uv ? Float32Array.from(uv) : new Float32Array(n * 2), normal = new Float32Array(n * 3);
  if (!uv) for (let i = 0; i < n; i += 1) { t[i * 2] = p[i * 3] / uv_m; t[i * 2 + 1] = p[i * 3 + 2] / uv_m; }
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
    const ux = p[c] - p[b], uy = p[c + 1] - p[b + 1], uz = p[c + 2] - p[b + 2], vx = p[a] - p[b], vy = p[a + 1] - p[b + 1], vz = p[a + 2] - p[b + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { normal[k] += nx; normal[k + 1] += ny; normal[k + 2] += nz; }
  }
  for (let i = 0; i < normal.length; i += 3) { const L = Math.hypot(normal[i], normal[i + 1], normal[i + 2]) || 1; normal[i] /= L; normal[i + 1] /= L; normal[i + 2] /= L; }
  return { position: p, uv: t, normal, index: ix };
}
/** Blocks as one. */
export function joinBlocks(blocks) {
  const sum = (k) => blocks.reduce((s, b) => s + b[k].length, 0), out = { position: new Float32Array(sum("position")), uv: new Float32Array(sum("uv")), normal: new Float32Array(sum("normal")), index: new Uint32Array(sum("index")) };
  let v = 0, i = 0;
  for (const b of blocks) {
    out.position.set(b.position, v * 3); out.normal.set(b.normal, v * 3); out.uv.set(b.uv, v * 2);
    for (let k = 0; k < b.index.length; k += 1) out.index[i + k] = b.index[k] + v;
    v += b.position.length / 3; i += b.index.length;
  }
  return out;
}

/** A street's line ([[x, z, half]...]) in parts of about ``most`` metres, without the segments ``mine(x, z)`` holds neither end of. */
export function stretches(road, mine = () => true, most = 40) {
  const out = []; let part = null, long = 0;
  for (let i = 1; i < road.length; i += 1) {
    const a = road[i - 1], b = road[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // (A long segment crosses the ground though neither end stands in it.)
    if (![0, 0.25, 0.5, 0.75, 1].some((t) => mine(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))) { part = null; continue; }
    if (!part || long >= most) { out.push(part = [a]); long = 0; }
    part.push(b); long += L;
  }
  return out;
}
