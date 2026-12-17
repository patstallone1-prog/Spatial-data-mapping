// Parking down the middle of a street (module 15, docs/135c): the island beside the stalls laid as
// one width along a fitted kerb -- a wedge or a saw tooth the survey drew on it gone -- a row of
// 45-degree stalls along its kerb leaning with the lane's traffic, an end island at each end of the
// row as deep as the stalls, and every corner rounded.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const M15 = readFileSync(new URL("../src/smc/renderer/page/module/15-interchanges-every-deck-s-height.js", import.meta.url), "utf8");
const a = M15.indexOf("//: ---- centre parking (pure) ----"), b = M15.indexOf("//: ---- centre parking end ----");
assert.ok(a > 0 && b > a, "the pure centre-parking block is marked");
const K = new Function(`${M15.slice(a, b)}\nreturn { CENTRE_PARKING, cpFrame, cpUV, cpXZ, cpCross, cpSection, cpMedian, cpPoly, cpRobustFit, cpMedianRuns, cpStallRow, cpRows, cpIslandOutline, cpFillet, cpClipU, cpNose };`)();
const C = K.CENTRE_PARKING;

// A median along u from 0 to 100, 1.2 m wide (v 0..1.2), with a saw-toothed wedge on its stall
// side between u 40 and 70 (the survey's at Fillmore north of Chestnut).
function jagged() {
  const ring = [];
  for (let u = 0; u <= 100; u += 1) ring.push([u, 0]);
  for (let u = 100; u >= 0; u -= 1) { let v = 1.2; if (u > 40 && u < 70) v += 3 * (1 - Math.abs((u - 55) / 15)) + ((u % 6) < 3 ? 0.8 : 0); ring.push([u, v]); }
  return ring;
}
const flat = { ox: 0, oz: 0, ux: 1, uz: 0, nx: 0, nz: 1 };
const sections = (F, rings) => { const out = []; for (let u = 0.25; u < 100; u += 0.5) { const s = K.cpSection(F, rings, u); if (s) out.push({ u, lo: s[0], hi: s[1] }); } return out; };
const area = (r) => { let s = 0; for (let i = 0; i < r.length; i += 1) { const p = r[i], q = r[(i + 1) % r.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };
const crosses = (p, q, r, s) => { const d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); return d(p, q, r) * d(p, q, s) < 0 && d(r, s, p) * d(r, s, q) < 0; };
const simple = (r) => { for (let i = 0; i < r.length; i += 1) for (let j = i + 2; j < r.length; j += 1) { if (i === 0 && j === r.length - 1) continue; if (crosses(r[i], r[(i + 1) % r.length], r[j], r[(j + 1) % r.length])) return false; } return true; };

test("the frame of a thin strip runs along it, whichever way it lies", () => {
  const th = 0.3, c = Math.cos(th), s = Math.sin(th), at = (u, v) => [10 + c * u - s * v, -5 + s * u + c * v];
  const F = K.cpFrame([at(0, 0), at(80, 0), at(80, 6), at(0, 6)]);
  assert.ok(Math.abs(Math.abs(F.ux * c + F.uz * s) - 1) < 1e-6, "along the strip");
  assert.ok(Math.abs(F.u1 - F.u0 - 80) < 1e-6 && Math.abs(F.v1 - F.v0 - 6) < 1e-6);
  const [u, v] = K.cpUV(F, ...K.cpXZ(F, 3, -2));
  assert.ok(Math.abs(u - 3) < 1e-9 && Math.abs(v + 2) < 1e-9);
});

test("a robust fit is not bent by a wedge on one side", () => {
  const us = [], vs = [];
  for (let u = 0; u <= 100; u += 1) { us.push(u); vs.push(u > 40 && u < 70 ? 3 : 0.02 * u); }
  const f = K.cpRobustFit(us, vs);
  assert.ok(Math.abs(f.at(55) - 1.1) < 0.1, `${f.at(55)}`);
  assert.ok(f.spread < 0.05);
});

test("the island down the strip is one width along its kerb: the saw-toothed wedge is gone", () => {
  const runs = K.cpMedianRuns(sections(flat, [jagged()]), 1);
  assert.equal(runs.length, 1);
  const R = runs[0];
  assert.ok(Math.abs(R.w - 1.2) < 1e-6, `width ${R.w}`);
  for (const u of [5, 30, 50, 55, 60, 90]) {
    assert.ok(Math.abs(R.kerb(u) - 1.2) < 0.02, `kerb at ${u}: ${R.kerb(u)}`);
    assert.ok(Math.abs(R.far(u)) < 0.02, `far side at ${u}: ${R.far(u)}`);
  }
  // A gap wider than bridge_m (a crossing cut through it): two runs.
  const cut = sections(flat, [jagged()]).filter((s) => s.u < 20 || s.u > 24);
  assert.equal(K.cpMedianRuns(cut, 1).length, 2);
});

test("stalls along the kerb: 45 degrees, leaning with the lane's traffic, heads at the kerb, a stall's width apart", () => {
  const R = K.cpMedianRuns(sections(flat, [jagged()]), 1)[0];
  for (const lean of [1, -1]) {
    const row = K.cpStallRow(R, R.u0 + C.end_min_m, R.u1 - C.end_min_m, lean);
    assert.ok(row.length >= 20, `${row.length} stalls`);
    const P = C.stall_w_m / Math.sin(Math.PI / 4);
    for (let k = 1; k < row.length; k += 1) assert.ok(Math.abs(row[k].u - row[k - 1].u - P) < 1e-9);
    for (const q of row) {
      // Foot out over the stalls' depth, head on the kerb.
      assert.ok(Math.abs(q.corners[0][1] - (1.2 + C.depth_m)) < 0.03 && Math.abs(q.corners[2][1] - 1.2) < 0.03);
      // In toward the kerb, along the traffic: 45 degrees.
      assert.ok(Math.abs(q.dir[0] - lean * Math.SQRT1_2) < 1e-6 && Math.abs(q.dir[1] + Math.SQRT1_2) < 1e-6, `${q.dir}`);
      for (const [u] of q.corners) assert.ok(u >= R.u0 + C.end_min_m - 1e-6 && u <= R.u1 - C.end_min_m + 1e-6);
    }
    // A stall refused (a crossing over it): two rows.
    const split = K.cpRows(K.cpStallRow(R, R.u0 + C.end_min_m, R.u1 - C.end_min_m, lean, (q) => Math.abs(q.u - 50) > 3));
    assert.equal(split.length, 2);
  }
  // No side: no stalls.
  assert.equal(K.cpStallRow({ ...R, side: 0 }, 0, 100, 1).length, 0);
});

test("the island laid again: a simple outline, end islands as deep as the stalls, every corner rounded", () => {
  const R = K.cpMedianRuns(sections(flat, [jagged()]), 1)[0];
  const rows = K.cpRows(K.cpStallRow(R, R.u0 + C.end_min_m, R.u1 - C.end_min_m, 1));
  const ring = K.cpIslandOutline(R, rows);
  assert.ok(simple(ring), "no side crosses another");
  let vmax = -Infinity, vmin = Infinity;
  for (const [, v] of ring) { vmax = Math.max(vmax, v); vmin = Math.min(vmin, v); }
  assert.ok(vmin > -0.01, `nothing past the far kerb (${vmin})`);
  assert.ok(Math.abs(vmax - (1.2 + C.depth_m - C.bulb_inset_m)) < 0.05, `end islands out over the stalls (${vmax})`);
  // In the middle of the row the island is its one width: no stall stands on it.
  const mid = K.cpSection(flat, [ring], 50);
  assert.ok(Math.abs(mid[0]) < 0.02 && Math.abs(mid[1] - 1.2) < 0.02, `${mid}`);
  for (const q of rows.flat()) for (const [u, v] of q.corners) {
    const at = K.cpSection(flat, [ring], u);
    if (at) assert.ok(!(v > at[0] + 0.05 && v < at[1] - 0.05) || v <= 1.25, `stall corner ${u},${v} on the island`);
  }
  // Every corner rounded: no turn of more than 60 degrees at one point.
  for (let i = 0; i < ring.length; i += 1) {
    const A = ring[(i - 1 + ring.length) % ring.length], P = ring[i], B = ring[(i + 1) % ring.length];
    const d1 = [P[0] - A[0], P[1] - A[1]], d2 = [B[0] - P[0], B[1] - P[1]];
    const ang = Math.abs(Math.atan2(d1[0] * d2[1] - d1[1] * d2[0], d1[0] * d2[0] + d1[1] * d2[1]));
    assert.ok(ang < Math.PI / 3 + 1e-6, `a sharp corner at ${P} (${(ang * 57.3).toFixed(0)} degrees)`);
  }
  // Where there are no stalls (no side), a plain strip with rounded ends.
  const plain = K.cpIslandOutline({ ...R, side: 0 }, []);
  assert.ok(simple(plain));
  for (const [, v] of plain) assert.ok(v > -0.01 && v < 1.21);
  assert.ok(Math.abs(Math.abs(area(plain)) - 1.2 * (R.u1 - R.u0)) < 1.5, `${area(plain)}`);
});

test("fillet rounds a square's corners and keeps its turn", () => {
  const r = K.cpFillet([[0, 0], [4, 0], [4, 4], [0, 4]]);
  assert.ok(r.length > 12);
  // (Each corner's quarter circle of fillet_m in place of its square: 16 - 4 r^2 (1 - pi/4).)
  const want = 16 - 4 * C.fillet_m ** 2 * (1 - Math.PI / 4);
  assert.ok(Math.abs(area(r) - want) < 0.12, `${area(r)} vs ${want}`);
  for (const [x, z] of r) assert.ok(x >= -1e-9 && x <= 4 + 1e-9 && z >= -1e-9 && z <= 4 + 1e-9);
});

test("the survey's nose past a run's end is kept as drawn, and the run's end there left square", () => {
  // A median 1.2 m wide from u 0 to 80, widening to a 4 m nose from u 80 to 90 (a crossing's refuge).
  const ring = [[0, 0], [80, 0], [80, -1.4], [90, -1.4], [90, 2.6], [80, 2.6], [80, 1.2], [0, 1.2]];
  const nose = K.cpClipU(flat, ring, 80, 95);
  assert.ok(Math.abs(Math.abs(area(nose)) - 40) < 1e-6, `${area(nose)}`);
  assert.equal(K.cpClipU(flat, ring, 100, 120).length, 0);
  const mid = K.cpClipU(flat, ring, 10, 20);
  assert.ok(Math.abs(Math.abs(area(mid)) - 12) < 1e-6);
  const secs = [];
  for (let u = 0.25; u < 80; u += 0.5) secs.push({ u, lo: 0, hi: 1.2 });
  const R = K.cpMedianRuns(secs, 1)[0];
  const sq = K.cpIslandOutline(R, [], C, 8, { low: false, high: true });
  // Square at the high end: its two corners there as they are; round at the low end.
  const atEnd = sq.filter(([u]) => Math.abs(u - R.u1) < 1e-6);
  assert.equal(atEnd.length, 2, JSON.stringify(atEnd));
  assert.ok(sq.filter(([u]) => u < R.u0 + C.fillet_m && u > R.u0 + 1e-3).length >= 2, "rounded at the low end");
});

test("a nose kept is a clean shape: the hull of the survey's notched piece, rounded but where it meets the run", () => {
  // A notched nose from u 80 to 90 (a traced outline's saw teeth on its end).
  const piece = [[80, -1.4], [86, -1.4], [87, -0.6], [88, -1.4], [90, -1.4], [89.2, 0.6], [90, 2.6], [80, 2.6]];
  const nose = K.cpNose(flat, piece, 80, NaN);
  assert.ok(simple(nose));
  // Convex: every turn the same way.
  let sign = 0;
  for (let i = 0; i < nose.length; i += 1) {
    const A = nose[i], B = nose[(i + 1) % nose.length], D = nose[(i + 2) % nose.length], c = (B[0] - A[0]) * (D[1] - B[1]) - (B[1] - A[1]) * (D[0] - B[0]);
    if (Math.abs(c) < 1e-9) continue;
    if (!sign) sign = Math.sign(c); else assert.equal(Math.sign(c), sign, `a notch at ${B}`);
  }
  // Its edge on u = 80 (where the run ends) kept square: both corners there as they were.
  assert.equal(nose.filter(([u]) => Math.abs(u - 80) < 1e-9).length, 2);
  // And its tip, the survey's own end, rounded.
  for (const c of [[90, -1.4], [90, 2.6]]) assert.ok(!nose.some(([u, v]) => Math.hypot(u - c[0], v - c[1]) < 1e-6), `the corner ${c} left sharp`);
});
