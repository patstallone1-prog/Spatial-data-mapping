// The kerb corners worked out ahead (docs/184): docs/street-plans/<i>_<j>.json, one file for each 500 m, made by
// `node tools/build_street_plans.mjs` from the page's own roads. Working a junction out takes a tenth of a second and
// more; reading it takes none.
//
// Every junction keeps the ground it was made from: the roads, their joins, the kerb extensions and the warning pads
// about it. Where the page's differ (or there is no file) the page works the junction out for itself.
//
// Pure. Lengths in the files are millimetres from the junction, angles ten-thousandths of a radian.
import { clearOf } from "./street-outline.mjs";

export const PLANS = { schema: "kerbside.street_plans/2", tile_m: 500, near_m: 34, off_m: 0.08 };

export const tileOf = (x, z) => `${Math.floor(x / PLANS.tile_m)}_${Math.floor(z / PLANS.tile_m)}`;

/**
 * The ground a junction is made from, in millimetres from it: ``spot`` its place, ``roads`` ([[x, z, half]...]) and
 * ``nodes`` ([x, z, half]) about it, ``bulbs`` ({ K, sides }) and ``pads`` ([[x, z] x 4]). Points on the way are left
 * out: a page that shows a window of the city divides the same road into fewer of them.
 */
export function groundOf(spot, { roads = [], nodes = [], bulbs = [], pads = [] }) {
  const [x0, z0] = spot, R = PLANS.near_m + 3, mm = (v) => Math.round(v * 1000), runs = [];
  const beside = (a, b) => Math.min(a[0], b[0]) - (a[2] || 0) < x0 + R && Math.max(a[0], b[0]) + (a[2] || 0) > x0 - R && Math.min(a[1], b[1]) - (a[2] || 0) < z0 + R && Math.max(a[1], b[1]) + (a[2] || 0) > z0 - R;
  const straight = (a, m, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 1e-6) return false; const t = ((m[0] - a[0]) * dx + (m[1] - a[1]) * dz) / (L * L); return t > 0 && t < 1 && Math.abs((m[0] - a[0]) * dz - (m[1] - a[1]) * dx) / L < 0.01 && Math.abs(m[2] - a[2] - (b[2] - a[2]) * t) < 0.01; };
  for (const pts of roads) {
    let run = null;
    for (let i = 1; i < pts.length; i += 1) {
      if (!beside(pts[i - 1], pts[i])) { run = null; continue; }
      if (!run) runs.push(run = [pts[i - 1]]);
      run.push(pts[i]);
    }
  }
  const plain = (run) => { const out = [run[0]]; let from = 0; for (let i = 2; i < run.length; i += 1) { let ok = true; for (let k = from + 1; k < i && ok; k += 1) ok = straight(run[from], run[k], run[i]); if (!ok) { from = i - 1; out.push(run[from]); } } out.push(run[run.length - 1]); return out; };
  return { r: runs.map((run) => plain(run).flatMap(([x, z, h]) => [mm(x - x0), mm(z - z0), mm(h)])), n: nodes.filter((n) => beside(n, n)).flatMap(([x, z, h]) => [mm(x - x0), mm(z - z0), mm(h)]),
    b: bulbs.filter((b) => beside(b.K, b.K)).map((b) => [mm(b.K[0] - x0), mm(b.K[1] - z0), ...b.sides.flatMap((s) => [mm(s.bulb), mm(s.run)])]), p: pads.filter((p) => beside(p[0], p[0])).map((p) => [0, 1].map((k) => mm(p.reduce((s, q) => s + q[k], 0) / p.length - spot[k]))) };
}
/** Whether two of them are the same ground: every road, join, extension and pad of each within ``off_m`` of the other's. */
export function sameGround(a, b) {
  const off = PLANS.off_m * 1000, R = (PLANS.near_m - 1) * 1000, inside = (x, z) => Math.abs(x) < R && Math.abs(z) < R;
  const legs = (g) => g.r.flatMap((l) => { const out = []; for (let i = 3; i < l.length; i += 3) out.push(l.slice(i - 3, i + 3)); return out; });
  const on = ([ax, az, ah, bx, bz, bh], x, z, h) => { const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); return Math.abs(ah + (bh - ah) * t - h) <= off && Math.hypot(ax + dx * t - x, az + dz * t - z) <= off; };
  const held = (A, B) => A.every(([ax, az, ah, bx, bz, bh]) => { const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 3000)); for (let i = 0; i <= n; i += 1) { const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; if (inside(x, z) && !B.some((l) => on(l, x, z, ah + (bh - ah) * t))) return false; } return true; });
  const threes = (l) => { const out = []; for (let i = 0; i < l.length; i += 3) out.push(l.slice(i, i + 3)); return out; };
  const near = (A, B) => A.every((v) => !inside(v[0], v[1]) || B.some((w) => w.length === v.length && v.every((q, i) => Math.abs(q - w[i]) <= off)));
  const both = (f, A, B) => f(A, B) && f(B, A);
  return both(near, threes(a.n), threes(b.n)) && both(near, a.b, b.b) && both(near, a.p, b.p) && both(held, legs(a), legs(b));
}

const TURN = 10000, unitOf = (w) => [Math.cos(w / TURN), Math.sin(w / TURN)];
const off = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); return L < 1e-9 ? Math.hypot(p[0] - a[0], p[1] - a[1]) : Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / L; };
//: A ring without the points on the way between their neighbours (2 mm).
const bends = (r) => { const out = [...r]; for (let i = 0; i < out.length && out.length > 3;) { if (off(out[i], out[(i + out.length - 1) % out.length], out[(i + 1) % out.length]) < 0.002) out.splice(i, 1); else i += 1; } return out; };
//: A path's stations as its bends alone: [index of the station] where the kerb turns, or what is cleared before it changes.
const kept = (p) => p.path.map((_, i) => i).filter((i) => {
  if (i === 0 || i === p.path.length - 1) return true;
  const [a, q, b] = [p.path[i - 1], p.path[i], p.path[i + 1]];
  return a.turn || q.turn || b.turn || off(q.p, a.p, b.p) > 0.002 || q.n[0] * a.n[0] + q.n[1] * a.n[1] < 0.99999 || Math.abs(p.outs[i] - p.outs[i - 1]) > 0.01;
});
/** What was worked out at a junction ({ plans, strays, thorns, left }) as a row of its file, with the ground it was made from. */
export function packSpot(spot, ground, { plans = [], strays = [], thorns = [], left = [] }) {
  const [x0, z0] = spot, at = (p) => [Math.round((p[0] - x0) * 1000), Math.round((p[1] - z0) * 1000)], ring = (r) => r.flatMap(at), mm = (v) => Math.round(v * 1000);
  return { at: spot.map((v) => +v.toFixed(3)), ground,
    plans: plans.map((p) => [p, kept(p)]).map(([p, stations]) => ({ K: at(p.K), r: mm(p.radius), l: mm(p.length), ...(p.closed ? { closed: 1 } : {}),
      // (x, z, the normal's angle, a turn, and how far out it is cleared from there on: tenths.)
      path: stations.flatMap((i) => { const q = p.path[i]; return [...at(q.p), Math.round(Math.atan2(q.n[1], q.n[0]) * TURN), q.turn ? 1 : 0, Math.round((p.outs[i] ?? 0) * 10)]; }),
      walk: p.walk.map((rings) => rings.map((r) => ring(bends(r)))), wedge: p.wedge.map(ring), turns: p.turns.map((t) => [...at([t.x, t.z]), mm(t.r)]),
      ramps: p.ramps.map((r) => ({ level: ring(r.level), shape: ring(r.shape), rise: r.rise.map(ring), inner: mm(r.inner), end: mm(r.levelEnd), slope: mm(r.slope), half: mm(r.half), kerb: at(r.kerb), out: Math.round(Math.atan2(r.out[1], r.out[0]) * TURN), pads: r.pads.map(({ of }) => at([0, 1].map((k) => of.reduce((m, p) => m + p[k], 0) / of.length))), ...(r.corner ? { corner: 1 } : {}) })) })),
    strays: strays.map(ring), thorns: thorns.map(ring), left: left.map(([x, z, why]) => [...at([x, z]), why]) };
}
/** The row as it was: ``triangulate(ring, holes)`` the page's own. */
export function unpackSpot(row, triangulate) {
  const [x0, z0] = row.at, at = (x, z) => [x0 + x / 1000, z0 + z / 1000], ring = (l) => { const out = []; for (let i = 0; i < l.length; i += 2) out.push(at(l[i], l[i + 1])); return out; };
  const plans = row.plans.map((p) => {
    const path = [], outs = [];
    for (let i = 0; i < p.path.length; i += 5) {
      const q = { p: at(p.path[i], p.path[i + 1]), n: unitOf(p.path[i + 2]), turn: p.path[i + 3] === 1 }, a = path[path.length - 1];
      // (Stations no more than half a metre apart between two bends, as they were.)
      if (a) { const out = p.path[i - 1] / 10, k = Math.max(1, Math.ceil(Math.hypot(q.p[0] - a.p[0], q.p[1] - a.p[1]) / 0.51)); for (let j = 1; j < k; j += 1) { path.push({ p: [a.p[0] + (q.p[0] - a.p[0]) * j / k, a.p[1] + (q.p[1] - a.p[1]) * j / k], n: a.n, turn: false }); outs.push(out); } outs.push(out); }
      path.push(q);
    }
    const ramps = p.ramps.map((r) => {
      const shape = ring(r.shape), xs = shape.map((q) => q[0]), zs = shape.map((q) => q[1]), out = unitOf(r.out);
      return { level: ring(r.level), shape, rise: r.rise.map(ring), inner: r.inner / 1000, levelEnd: r.end / 1000, slope: r.slope / 1000, half: r.half / 1000, kerb: at(...r.kerb), out, across: [-out[1], out[0]], pads: r.pads.map((p) => ({ of: [at(...p)] })), corner: Boolean(r.corner), ramp: true, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
    });
    return clearOf({ K: at(...p.K), radius: p.r / 1000, length: p.l / 1000, closed: Boolean(p.closed), path, outs, walk: p.walk.map((rings) => rings.map(ring)), wedge: p.wedge.map(ring), turns: p.turns.map(([x, z, r]) => { const c = at(x, z); return { x: c[0], z: c[1], r: r / 1000 }; }), ramps }, triangulate);
  });
  return { plans, strays: row.strays.map(ring), thorns: row.thorns.map(ring), left: row.left.map(([x, z, why]) => [...at(x, z), why]) };
}
