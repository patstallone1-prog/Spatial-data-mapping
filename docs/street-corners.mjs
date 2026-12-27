// One builder for a street corner (docs/183): the block's corner between two streets laid as one
// piece of pavement, with one kerb running from one street round into the other.
//
// A corner used to be what was left of nine things laid there one after another -- two walks, two
// kerbs, a square, a closing, strips, two ramps and their flares -- each ending where its own rule
// said. Where they did not agree a wedge of walk stood out in the road, the kerb stopped a metre or
// two short, and the ramps' sides showed their thickness. Here the ground of the corner is known
// first (its two kerb lines, how deep each walk is, how far along each street it goes) and is laid
// once: whatever was there is cut out along its outline.
//
// Pure: page metres (x, z) and heights over the flat model's ground; module 19 gives the kerb lines
// as drawn, the ramps and the driveways, cuts the old pieces and makes the meshes.
import { clipByShape, hull, inConvex, convexMeet } from "./crossing-ramps.mjs";

export const CORNER = {
  radius_m: 3.0, radius_least_m: 0.3,   // how a kerb is turned: as wide as the pads leave room for
  pad_clear_m: 0.25,                    // ... walk kept between the turn and a crossing's pad
  arc_deg: 9,                           // a side of the turn
  turn_deg: [35, 168],                  // the angle between the streets: less is a fork, more a bend
  lip_m: 0.1524,                        // the kerb's top, six inches
  cell_m: 1.0, fine_m: 0.25,            // the walk's cells, and where it is let down
  station_m: 0.5,                       // along the kerb
  past_m: 0.5,                          // straight kerb laid past the turn, at least
  ramp_past_m: 0.3,                     // ... and past a ramp's flare
  along_most_m: 14,                     // no further along a street than this
  street_m: 1.6,                        // how far out in the road scraps of the old corner are cleared
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const add = (p, u, s) => [p[0] + u[0] * s, p[1] + u[1] * s];

//: The line a street's kerb runs along near its corner, from places on it as drawn ([x, z] or null, one a
//: step out from the corner): { at, dir, off }, or null where they are not one straight line.
export function kerbLine(places, dir, { least = 4, off_m = 0.12 } = {}) {
  let list = places.filter(Boolean);
  for (let pass = 0; pass < 3 && list.length >= least; pass += 1) {
    const cx = list.reduce((s, p) => s + p[0], 0) / list.length, cz = list.reduce((s, p) => s + p[1], 0) / list.length;
    let xx = 0, xz = 0, zz = 0;
    for (const [x, z] of list) { xx += (x - cx) ** 2; xz += (x - cx) * (z - cz); zz += (z - cz) ** 2; }
    const turn = 0.5 * Math.atan2(2 * xz, xx - zz);
    let d = [Math.cos(turn), Math.sin(turn)];
    if (dot(d, dir) < 0) d = [-d[0], -d[1]];
    const offs = list.map((p) => Math.abs((p[0] - cx) * d[1] - (p[1] - cz) * d[0])), worst = Math.max(...offs);
    if (worst <= off_m) return dot(d, dir) > 0.94 ? { at: [cx, cz], dir: d, off: worst } : null;
    // (One place that is another street's kerb, or a step at a bus stop: the rest without the worst few.)
    const cut = offs.slice().sort((a, b) => a - b)[Math.floor(list.length * 0.7)];
    list = list.filter((_, i) => offs[i] <= Math.max(cut, off_m * 0.5));
  }
  return null;
}
//: Where two lines ({ at, dir }) meet, or null.
export function meet(a, b) {
  const den = a.dir[0] * b.dir[1] - a.dir[1] * b.dir[0];
  if (Math.abs(den) < 1e-6) return null;
  const w = [b.at[0] - a.at[0], b.at[1] - a.at[1]];
  return add(a.at, a.dir, (w[0] * b.dir[1] - w[1] * b.dir[0]) / den);
}

/**
 * A corner planned. ``a``, ``b``: { at, dir, depth, run } -- a kerb line with ``dir`` away from the corner, how
 * deep its walk is and how far along it the corner must go at least. ``pads``: the crossings' pads there
 * ([[x, z] x 4]). Returns null (``why`` in ``said``) or { K, turn, radius, out: [ua, ub], into: [na, nb], run: [ra, rb],
 * path: [{ p, n }], pieces: [ring, ring], wedge: [triangles of [x, z]], clear: [rings] }: the kerb's path from a's end
 * to b's with the way into the pavement at each point; the two convex rings the pavement is; the bit of road
 * outside the turn; and what is cleared of old pavement (the two rings, the bit of road, and the road beside).
 */
export function planCorner({ a, b, pads = [] }, C = CORNER, said = {}) {
  const no = (why) => { said.why = why; return null; };
  const K = meet(a, b);
  if (!K) return no("no meeting");
  const u = a.dir, v = b.dir, c = Math.max(-1, Math.min(1, dot(u, v))), turn = Math.acos(c), s = Math.sin(turn), deg = turn * 180 / Math.PI;
  if (deg < C.turn_deg[0] || deg > C.turn_deg[1]) return no("angle");
  const na = [(v[0] - c * u[0]) / s, (v[1] - c * u[1]) / s], nb = [(u[0] - c * v[0]) / s, (u[1] - c * v[1]) / s];
  const half = turn / 2, tan = Math.tan(half), L = Math.hypot(u[0] + v[0], u[1] + v[1]), mid = [(u[0] + v[0]) / L, (u[1] + v[1]) / L];
  // The outer lines' meeting: how far along each street the other's walk reaches.
  const oa = b.depth / s + a.depth * c / s, ob = a.depth / s + b.depth * c / s, O = add(add(K, u, oa), na, a.depth);
  if (!(oa > -2 && ob > -2)) return no("shape");
  const turned = (r) => ({ r, T: r / tan, centre: add(K, mid, r / Math.sin(half)) });
  // (A pad's corner in the tip the turn takes off: past the turn's circle, before its two ends.)
  const free = (t, clear = C.pad_clear_m) => pads.every((pad) => pad.every((p) => {
    const w = [p[0] - K[0], p[1] - K[1]];
    if (dot(w, na) < -0.5 || dot(w, nb) < -0.5 || dot(w, u) > t.T || dot(w, v) > t.T) return true;
    return Math.hypot(p[0] - t.centre[0], p[1] - t.centre[1]) <= t.r - clear;
  }));
  let t = null;
  for (let r = C.radius_m; r >= C.radius_least_m - 1e-9 && !t; r -= 0.3) {
    const q = turned(r);
    // (No further along a street than its walk's corner behind it: the turn stays the walk's own.)
    if (q.T <= Math.min(a.most ?? 99, b.most ?? 99) - C.past_m && r <= Math.min(a.depth, b.depth) * 1.6 && free(q)) t = q;
  }
  // (A pad in the very corner: the tightest turn, so long as the pad is still whole on the walk.)
  if (!t && free(turned(C.radius_least_m), 0.02)) t = turned(C.radius_least_m);
  if (!t) return no("no room to turn");
  const runs = [[a, oa], [b, ob]].map(([l, o]) => Math.max(t.T + C.past_m, o + 0.1, l.run || 0));
  if (runs[0] > Math.min(C.along_most_m, a.most ?? 99) || runs[1] > Math.min(C.along_most_m, b.most ?? 99)) return no("too long");
  // The kerb's path: in along a, round, out along b.
  const path = [], lay = (p, n) => { const q = path[path.length - 1]; if (!q || Math.hypot(q.p[0] - p[0], q.p[1] - p[1]) > 1e-4) path.push({ p, n }); };
  const straight = (dir, n, from, to) => { const k = Math.max(1, Math.ceil(Math.abs(to - from) / C.station_m)); for (let i = 0; i <= k; i += 1) lay(add(K, dir, from + (to - from) * i / k), n); };
  straight(u, na, runs[0], t.T);
  const steps = Math.max(2, 2 * Math.ceil((Math.PI - turn) * 90 / Math.PI / C.arc_deg)), way = Math.sign(na[0] * nb[1] - na[1] * nb[0]);
  for (let i = 1; i < steps; i += 1) {
    const w = way * (Math.PI - turn) * i / steps, n = [na[0] * Math.cos(w) - na[1] * Math.sin(w), na[0] * Math.sin(w) + na[1] * Math.cos(w)];
    lay(add(t.centre, n, -t.r), n);
  }
  straight(v, nb, t.T, runs[1]);
  const middle = path.findIndex((q) => Math.hypot(q.p[0] - add(t.centre, mid, -t.r)[0], q.p[1] - add(t.centre, mid, -t.r)[1]) < 1e-3);
  const ring = (inset) => {
    const at = path.map(({ p, n }) => add(p, n, inset)), endA = add(add(K, u, runs[0]), na, a.depth), endB = add(add(K, v, runs[1]), nb, b.depth);
    return [hull([...at.slice(0, middle + 1), O, endA]), hull([...at.slice(middle), O, endB])];
  };
  const clear = [...ring(0), hull([K, ...path.slice(path.findIndex((q) => Math.abs(dot([q.p[0] - K[0], q.p[1] - K[1]], u) - t.T) < 1e-3), path.length).filter((q) => dot([q.p[0] - K[0], q.p[1] - K[1]], v) <= t.T + 1e-3).map((q) => q.p)])];
  for (const [dir, n, run] of [[u, na, runs[0]], [v, nb, runs[1]]]) clear.push(hull([add(K, dir, -0.8), add(K, dir, run), add(add(K, dir, run), n, -C.street_m), add(add(K, dir, -0.8), n, -C.street_m)]));
  // The bit of road the turn leaves, a hand under the kerb and out into the road at its edges.
  const tip = add(K, mid, -0.06 / Math.sin(half)), arc = path.filter((q) => dot([q.p[0] - K[0], q.p[1] - K[1]], u) <= t.T + 0.05 && dot([q.p[0] - K[0], q.p[1] - K[1]], v) <= t.T + 0.05).map((q) => add(q.p, q.n, 0.04));
  const wedge = []; for (let i = 1; i < arc.length; i += 1) wedge.push([tip, arc[i - 1], arc[i]]);
  return { K, turn: deg, radius: t.r, tangent: t.T, out: [u, v], into: [na, nb], run: runs, depth: [a.depth, b.depth], path, middle, pieces: ring(C.lip_m), wedge, clear, inner: O };
}

//: Whether (x, z) is on the bit of road a corner's turn leaves outside its kerb.
export function onWedge(plan, x, z) {
  const w = [x - plan.K[0], z - plan.K[1]], T = plan.tangent, half = plan.turn * Math.PI / 360;
  if (dot(w, plan.into[0]) < 0 || dot(w, plan.into[1]) < 0 || dot(w, plan.out[0]) > T || dot(w, plan.out[1]) > T) return false;
  const L = Math.hypot(plan.out[0][0] + plan.out[1][0], plan.out[0][1] + plan.out[1][1]), d = plan.radius / Math.sin(half);
  return Math.hypot(w[0] - (plan.out[0][0] + plan.out[1][0]) / L * d, w[1] - (plan.out[0][1] + plan.out[1][1]) / L * d) > plan.radius;
}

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
  for (const ring of plan.pieces) {
    const near = shapes.filter((r) => convexMeet(ring, r.shape, 0)), xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    const cell = (x, z, size) => {
      if (size > C.fine_m + 1e-9 && fine(x, z, x + size, z + size)) { const h = size / 2; cell(x, z, h); cell(x + h, z, h); cell(x, z + h, h); cell(x + h, z + h, h); return; }
      const { inside } = clipByShape([[x, z], [x + size, z], [x + size, z + size], [x, z + size]].map((p) => ({ p })), ring, mixed);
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
      const L = Math.hypot(next.p[0] - q.p[0], next.p[1] - q.p[1]), k = Math.ceil(L / 0.13);
      for (let j = 1; j < k; j += 1) stations.push({ p: [q.p[0] + (next.p[0] - q.p[0]) * j / k, q.p[1] + (next.p[1] - q.p[1]) * j / k], n: q.n });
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

//: The gutter round a planned corner: its line at the kerb's foot, with the way into the pavement ([{ x, z, nx, nz }]).
export const cornerGutter = (plan) => plan.path.map(({ p, n }) => ({ x: p[0], z: p[1], nx: n[0], nz: n[1] }));

//: Whether a corner's pavement or its bit of road holds (x, z).
export const inCorner = (plan, x, z) => plan.clear.slice(0, 3).some((ring) => ring.length > 2 && inConvex(x, z, ring, 1e-6));
