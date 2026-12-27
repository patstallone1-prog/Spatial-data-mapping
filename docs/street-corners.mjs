// The meshes of a street corner (docs/183): its pavement and its kerb, from a plan of docs/street-outline.mjs.
//
// A corner used to be what was left of nine things laid there one after another, each ending where its own rule said:
// where they did not agree a wedge of walk stood out in the road and the kerb stopped a metre or two short. Now the
// road's outline says where the kerb is, whatever the angle, and both are made here from that one line.
//
// Pure: page metres (x, z) and heights over the flat model's ground; module 19 gives the ramps and the driveways, cuts
// the old pieces and makes the meshes.
import { clipByShape, convexMeet } from "./crossing-ramps.mjs";

export const CORNER = {
  lip_m: 0.1524,                        // the kerb's top, six inches
  cell_m: 1.0, fine_m: 0.25,            // the walk's cells, and where it is let down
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
