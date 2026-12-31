// The courthouse as Unreal has it (docs/city/courthouse.mjs, tools/unreal/export_court.mjs): no two faces of
// different stuff in one place where you can see them (they flicker), everything solid but what swings, and still a
// way for a body to your chair; every doorway with a leaf, or barred, or an arch on purpose.
import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { COURT_PLAN, buildCourthouse, seatsOf } from "../docs/city/courthouse.mjs";
import { courtDoors, courtFills, courtLamps } from "../server/live/play-court.mjs";
import { courtInUnreal } from "../server/live/serve.mjs";

const paper = new Proxy({}, { get: (t, k) => (/Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => paper }) };
const { group } = buildCourthouse(THREE, { judge: "" }); delete globalThis.document; group.updateMatrixWorld(true);
const swings = (o) => { for (let q = o; q; q = q.parent) if (q.userData?.leaf) return true; return false; };
//: Every triangle that stands still: [corners, stuff].
const TRIS = [];
group.traverse((o) => {
  if (!o.isMesh || swings(o) || o.material.transparent) return; const g = o.geometry, p = g.attributes.position, idx = g.index ? g.index.array : Array.from({ length: p.count }, (_, i) => i), v = new THREE.Vector3(), own = new THREE.Matrix4();
  for (let k = 0; k < (o.isInstancedMesh ? o.count : 1); k += 1) { const m = o.matrixWorld.clone(); if (o.isInstancedMesh) { o.getMatrixAt(k, own); m.multiply(own); }
    const at = Array.from({ length: p.count }, (_, i) => { v.fromBufferAttribute(p, i).applyMatrix4(m); return [v.x, v.y, v.z]; }); for (let i = 0; i < idx.length; i += 3) TRIS.push([[at[idx[i]], at[idx[i + 1]], at[idx[i + 2]]], o.material]); }
});

test("no two faces in one place where they can be seen", () => {
  const planes = new Map(), walls = { x: new Set(COURT_PLAN.rooms.flatMap((r) => [r.x0, r.x1])), z: new Set(COURT_PLAN.rooms.flatMap((r) => [r.z0, r.z1])) };
  for (const [[a, b, c], m] of TRIS) {
    const u = b.map((q, k) => q - a[k]), w = c.map((q, k) => q - a[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...n); if (L < 1e-7) continue;
    const ax = [0, 1, 2].find((k) => Math.abs(n[k]) / L > 0.999); if (ax === undefined) continue;
    // (Inside a wall, under the floor, and on top of what is over your head, nobody sees them.)
    if (ax === 1 && (a[1] < 0.02 ? n[1] < 0 : a[1] > 1.95 && n[1] > 0)) continue; if (ax !== 1 && [...walls[ax ? "z" : "x"]].some((q) => Math.abs(q - a[ax]) < 0.075)) continue;
    const [i, j] = [0, 1, 2].filter((k) => k !== ax), key = `${ax}|${Math.sign(n[ax])}|${Math.round(a[ax] * 500)}`, lo = [Math.min(a[i], b[i], c[i]), Math.min(a[j], b[j], c[j])], hi = [Math.max(a[i], b[i], c[i]), Math.max(a[j], b[j], c[j])];
    if (!planes.has(key)) planes.set(key, new Map()); planes.get(key).set(`${m.uuid}|${lo.map((q) => q.toFixed(3))}|${hi.map((q) => q.toFixed(3))}`, { m, lo, hi, at: a[ax] });
  }
  const bad = [];
  for (const [key, set] of planes) { const l = [...set.values()]; for (let i = 0; i < l.length; i += 1) for (let j = i + 1; j < l.length; j += 1) { const A = l[i], B = l[j], w = Math.min(A.hi[0], B.hi[0]) - Math.max(A.lo[0], B.lo[0]), h = Math.min(A.hi[1], B.hi[1]) - Math.max(A.lo[1], B.lo[1]); if (w > 0.02 && h > 0.02 && A.m !== B.m) bad.push({ key, area: +(w * h).toFixed(3), at: [Math.max(A.lo[0], B.lo[0]), Math.max(A.lo[1], B.lo[1])].map((q) => +q.toFixed(2)).join(",") }); } }
  bad.sort((a, b) => b.area - a.area); assert.ok(bad.reduce((s, q) => s + q.area, 0) < 0.35, `${bad.length} places: ${bad.slice(0, 14).map((q) => `${q.key} ${q.at} ${q.area}`).join("; ")}`);
});

test("a body gets from the corridor to your chair, and into every room that is not the cell", () => {
  const C = 0.04, X0 = -13, Z0 = -1, NX = Math.ceil(41 / C), NZ = Math.ceil(43 / C), wide = new Uint8Array(NX * NZ), R = 6;
  const put = (x, z) => { const i = Math.floor((x - X0) / C), k = Math.floor((z - Z0) / C); for (let a = -R; a <= R; a += 1) for (let b = -R; b <= R; b += 1) if (a * a + b * b <= R * R && i + a >= 0 && i + a < NX && k + b >= 0 && k + b < NZ) wide[(k + b) * NX + i + a] = 1; };
  for (const [v] of TRIS) { const ys = v.map((q) => q[1]); if (Math.max(...ys) < 0.45 || Math.min(...ys) > 1.7) continue; const L = Math.max(...[0, 1, 2].map((k) => Math.hypot(...v[k].map((q, i) => q - v[(k + 1) % 3][i])))), n = Math.ceil(L / 0.09); for (let a = 0; a <= n; a += 1) for (let b = 0; b <= n - a; b += 1) { const q = [0, 1, 2].map((k) => v[0][k] + (v[1][k] - v[0][k]) * a / n + (v[2][k] - v[0][k]) * b / n); if (q[1] >= 0.45 && q[1] <= 1.7) put(q[0], q[2]); } }
  const at = (x, z) => Math.floor((z - Z0) / C) * NX + Math.floor((x - X0) / C), seen = new Uint8Array(NX * NZ), q = [at(0, 30.5)]; seen[q[0]] = 1; while (q.length) { const c = q.pop(); for (const d of [1, -1, NX, -NX]) { const n = c + d; if (n >= 0 && n < NX * NZ && !seen[n] && !wide[n]) { seen[n] = 1; q.push(n); } } }
  const near = (x, z, r = 0.3) => { for (let a = -r; a <= r; a += C) for (let b = -r; b <= r; b += C) if (seen[at(x + a, z + b)]) return true; return false; }, chair = seatsOf().defence[0];
  assert.ok(near(chair.x - 0.45, chair.z), "your chair"); for (const [what, x, z] of [["the street doors", 0, 1], ["the courtroom", 6, 25], ["the jury room", 19.2, 12.5], ["the assembly room", -3.2, 15.5], ["room 1", -3, 23.5], ["room 2", -3, 27.5], ["the clerk", -3, 34]]) assert.ok(near(x, z), what);
  assert.ok(!near(21.5, 33), "not into the cell");
});

test("every doorway has its leaf, and every room its lamps", () => {
  const D = courtDoors(), by = (x, z) => D.find((d) => Math.abs(d.x - x) < 0.01 && Math.abs(d.z - z) < 0.01);
  for (const d of COURT_PLAN.doors) assert.ok(d.open || d.bars || by((d.x0 + d.x1) / 2, (d.z0 + d.z1) / 2), d.id);
  assert.equal(by(2.2, 33.7).leaves, 2, "the courtroom's are double"); assert.ok(D.some((d) => d.gate && d.x === 10 && d.z === 25)); for (const d of D) assert.ok(d.wide >= 0.9 && d.high > 0.8, d.id);
  const L = courtLamps(); for (const r of COURT_PLAN.rooms) assert.ok(L.some((q) => q.x > r.x0 && q.x < r.x1 && q.z > r.z0 && q.z < r.z1 && q.y < r.h), r.id); assert.ok(L.length < 40, `${L.length} lamps`);
});

test("the courtroom has a soft light of its own: no wall, no front and no floor of it is left to the lamps alone", () => {
  const F = courtFills(), room = COURT_PLAN.rooms.find((r) => r.id === "court"); assert.ok(F.length <= 3); for (const f of F) assert.ok(f.x > room.x0 && f.x < room.x1 && f.z > room.z0 && f.z < room.z1 && f.y < room.h);
  // (As the engine has it: by the angle, and 1 - (distance / reach) squared.)
  const lux = (p, n) => F.reduce((s, f) => { const v = [f.x - p[0], f.y - p[1], f.z - p[2]], d = Math.hypot(...v); return s + f.lux * Math.max(0, (v[0] * n[0] + v[1] * n[1] + v[2] * n[2]) / d) * Math.max(0, 1 - (d / f.r) ** 2); }, 0);
  const at = { panelling: [[14, 2.4, 14], [0, 0, 1]], "jury box": [[14.5, 0.6, 18.5], [0, 0, 1]], "behind the bench": [[20.2, 2.2, 20], [-1, 0, 0]], "the back wall": [[2.2, 2, 25], [1, 0, 0]], "under the windows": [[14, 0.8, 36], [0, 0, -1]], bench: [[18.2, 0.6, 25], [-1, 0, 0]], carpet: [[14, 0, 20], [0, 1, 0]], pews: [[6, 0, 30], [0, 1, 0]] };
  for (const [k, [p, n]] of Object.entries(at)) { const q = lux(p, n); assert.ok(q > 14 && q < 60, `${k}: ${q.toFixed(1)} lux`); console.log(k, q.toFixed(1)); }
  const told = courtInUnreal({ x: 0, y: 0, z: 0, chair: null, fills: F }).fills; assert.deepEqual(told.slice(0, 5), [1460, 2500, 480, 1700, 30]); assert.equal(told.length, 5 * F.length);
});
