// What lay at a corner before, taken away, and the corner's meshes put together (docs/street-corners.mjs, docs/184).
import test from "node:test";
import assert from "node:assert/strict";
import { CutGrid, coveredStripes, cutAwaySteps, inGrid, joinBlocks, joinConvex, meshBlock } from "../docs/street-corners.mjs";
import * as C from "../docs/street-corners.mjs";

const run = (steps) => { let r; while (!(r = steps.next()).done); return r.value; };
const grid = (...rings) => { const g = new CutGrid(); rings.forEach((r) => g.add(r)); return g; };
const box = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
//: A sheet of 1 m squares, n x n, at height y, its normals up.
function sheet(n, y = 0.1) {
  const p = [], up = [], I = [];
  for (let i = 0; i <= n; i += 1) for (let j = 0; j <= n; j += 1) { p.push(i, y, j); up.push(0, 1, 0); }
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) { const a = i * (n + 1) + j; I.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1); }
  return { attrs: [{ array: Float32Array.from(p), itemSize: 3 }, { array: Float32Array.from(up), itemSize: 3 }], I: Uint16Array.from(I), count: p.length / 3 };
}
const area = (P, I) => { let s = 0; for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => P.slice(I[t + k] * 3, I[t + k] * 3 + 3)), u = b.map((v, k) => v - a[k]), v = c.map((w, k) => w - a[k]); s += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; } return s; };
const after = (m, cut, k = 0) => [...m.attrs[k].array, ...cut.extra[k]];

test("what lies in a ring goes, to the ring's edge and no further", () => {
  const m = sheet(12), cut = run(cutAwaySteps(m.attrs, 0, m.I, m.count, grid(box(2.5, 3.25, 7.5, 6.75)))), P = after(m, cut);
  assert.ok(Math.abs(area(P, cut.index) - (144 - 5 * 3.5)) < 1e-3, `${area(P, cut.index)}`);
  assert.equal(after(m, cut, 1).length, P.length);
  for (const i of cut.index) assert.ok(Math.abs(after(m, cut, 1)[i * 3 + 1] - 1) < 1e-6);
});

test("rings that overlap or touch take nothing twice, and a ring beside the sheet takes nothing", () => {
  const m = sheet(8), cut = run(cutAwaySteps(m.attrs, 0, m.I, m.count, grid(box(1, 1, 4, 4), box(3, 3, 6.5, 6.5), box(4, 1, 5, 3))));
  assert.ok(Math.abs(area(after(m, cut), cut.index) - (64 - 9 - 12.25 + 1 - 2)) < 1e-3);
  assert.equal(run(cutAwaySteps(m.attrs, 0, m.I, m.count, grid(box(8, 0, 12, 8), box(20, 20, 30, 30)))), null);
});

test("a kerb's upright face is cut where the ring ends, not thrown away whole", () => {
  // (5 m long, 0.15 m high, along x at z = 1.)
  const attrs = [{ array: Float32Array.from([0, 0, 1, 5, 0, 1, 5, 0.15, 1, 0, 0.15, 1]), itemSize: 3 }], I = Uint32Array.from([0, 1, 2, 0, 2, 3]);
  const cut = run(cutAwaySteps(attrs, 0, I, 4, grid(box(3, 0, 9, 2)))), P = [...attrs[0].array, ...cut.extra[0]];
  assert.ok(Math.abs(area(P, cut.index) - 3 * 0.15) < 1e-4, `${area(P, cut.index)}`);
  assert.ok([...cut.index].every((i) => P[i * 3] < 3.001));
});

test("rings with a side in common become one where that is convex", () => {
  const steps = Array.from({ length: 10 }, (_, i) => box(i / 2, 0, i / 2 + 0.5, 3));
  assert.deepEqual(joinConvex(steps).map((r) => r.length), [4]);
  assert.equal(joinConvex([box(0, 0, 2, 2), box(2, 0, 4, 3)]).length, 2, "an L stays two");
  assert.equal(joinConvex([box(0, 0, 2, 2), box(1, 0, 3, 2)]).length, 2, "nor what only overlaps");
});

test("blocks joined are one mesh with their own normals", () => {
  const flat = meshBlock([0, 1, 0, 0, 1, 1, 1, 1, 0]), wall = meshBlock([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], { uv: [0, 0, 1, 0, 1, 1, 0, 1], index: [0, 1, 2, 0, 2, 3] }), all = joinBlocks([flat, wall]);
  assert.deepEqual([...all.index], [0, 1, 2, 3, 4, 5, 3, 5, 6]);
  assert.deepEqual([...all.normal.slice(0, 3)].map(Math.abs), [0, 1, 0]); assert.ok(all.normal[1] > 0, "the ground faces up");
  assert.deepEqual([...all.normal.slice(9, 12)].map(Math.abs), [0, 0, 1]);
  assert.equal(all.uv.length, 14);
});

test("a corner's walk is cut fine only where it bends", async () => {
  const { cornerWalk } = await import("../docs/street-corners.mjs"), plan = { pieces: [box(0, 0, 8, 4)] }, count = (top) => cornerWalk(plan, { top, fine: () => true }).walk.length / 9;
  assert.equal(count(() => 0.186), 64, "a level walk in its 1 m cells, whatever lies near");
  assert.equal(count((x) => 0.1 + x * 0.05), 64, "nor on one slope");
  assert.ok(count((x) => (x < 3.3 ? 0.186 : 0.1)) > 64);
});

test("corners are kept once: a walk's squares share theirs, and a cut leaves none behind", async () => {
  const { cornerWalk, tidySteps } = await import("../docs/street-corners.mjs"), b = meshBlock(cornerWalk({ pieces: [box(0, 0, 8, 4)] }, { top: () => 0.186 }).walk);
  assert.equal(b.index.length / 3, 64); assert.equal(b.position.length / 3, 45); assert.equal(b.uv.length, 90);
  for (let i = 1; i < b.normal.length; i += 3) assert.ok(Math.abs(b.normal[i] - 1) < 1e-6);
  // (A fold keeps its two slopes apart.)
  assert.equal(meshBlock([0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1]).position.length / 3, 6);
  const m = sheet(12), cut = run(cutAwaySteps(m.attrs, 0, m.I, m.count, grid(box(2.5, 3.25, 7.5, 6.75)))), want = area(after(m, cut), cut.index), arrays = run(tidySteps(m.attrs, cut.extra, m.count, cut.index));
  assert.ok(Math.abs(area([...arrays[0]], cut.index) - want) < 1e-4);
  assert.equal(new Set(cut.index).size, arrays[0].length / 3); assert.equal(arrays[1].length, arrays[0].length);
});

test("a point is in a ring of the grid whichever way round the ring runs, and in none beside it", () => {
  const g = grid(box(0, 0, 10, 4), box(20, 0, 24, 4).reverse());
  for (const [x, z, is] of [[5, 2, true], [9.9, 3.9, true], [22, 2, true], [15, 2, false], [5, 4.1, false], [-0.1, 2, false], [500, 500, false]]) assert.equal(inGrid(g, x, z), is, `${x}, ${z}`);
});

test("a crosswalk's stripe that a corner covers a good part of goes whole, one it only touches is cut", () => {
  // A crosswalk 3 m wide, 10 m long to the north-east; its stripes 0.86 m apart. The corner lies over most of the first, half of the second and a tip of the third.
  const c = Math.SQRT1_2, at = (s, w) => [c * s - c * w, c * s + c * w], P = [], U = [], I = [];
  for (let i = 0; i <= 10; i += 1) for (const w of [0, 3]) { const [x, z] = at(i, w); P.push(x, 0, z); U.push(i / 0.86 + 4, w / 3); }
  for (let i = 0; i < 10; i += 1) { const a = i * 2; I.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  for (const turned of [false, true]) {
    const ring = [at(-1, -0.5), at(2.0, -0.5), at(1.2, 1.6), at(0.2, 2.8), at(-1, 2.8)];
    const got = run(coveredStripes(P, U, I, P.length / 3, grid(turned ? ring.reverse() : ring))), whole = (k) => got.some((r) => [0.2, 1.5, 2.8].every((w) => inGrid(grid(r), ...at((k + 0.25) * 0.86, w))));
    assert.deepEqual([0, 1, 2, 3].map(whole), [true, true, false, false]);
    for (const r of got) assert.ok(![2, 3, 4].some((k) => [0.05, 0.45].some((f) => inGrid(grid(r), ...at((k + f) * 0.86, 1.5)))), "no other stripe is touched");
  }
});

test("a piece round an island's end is closed straight across where the walk stops, and left open where it goes on", () => {
  // An island 4 m wide, its round nose to the north; the walk runs to z = 6 on the one side and 7 on the other.
  const make = () => { const path = [{ p: [0, 7], n: [1, 0] }, { p: [0, 5], n: [1, 0] }, { p: [0, 2], n: [1, 0] }]; for (let k = 1; k < 12; k += 1) { const t = k * Math.PI / 12; path.push({ p: [2 - 2 * Math.cos(t), 2 - 2 * Math.sin(t)], n: [Math.cos(t), Math.sin(t)] }); } path.push({ p: [4, 2], n: [-1, 0] }, { p: [4, 4], n: [-1, 0] }, { p: [4, 6], n: [-1, 0] });
    const pieces = [[[0.15, 1], [3.85, 1], [3.85, 6], [0.15, 7]]]; return { path, pieces, clear: [...pieces, [[-1, 2], [0, 2], [0, 7], [-1, 7]]] }; };
  const stops = (x, z) => x > 0 && x < 4 && z > 0 && z < 6.2, open = make();
  assert.equal(C.closeNose(open, (x, z) => x > 0 && x < 4 && z > 0), false, "the walk goes on");
  assert.ok(!open.closed && open.path.length === make().path.length);
  const plan = make();
  assert.ok(C.closeNose(plan, stops) && plan.closed);
  assert.ok(!C.closeNose(plan, stops), "once");
  const [a, b, last] = [plan.path[0], plan.path.at(-2), plan.path.at(-1)], near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
  assert.ok(near(a.p, [0, 6]) && near(b.p, [4, 6]) && near(last.p, a.p), `square across, where the shorter side stops: ${a.p} ${b.p}`);
  // The walk behind the kerb's lip is whole to the hand, and nothing of it lies past the kerb.
  const grid = new C.CutGrid(); for (const r of plan.pieces) grid.add(r);
  for (let x = 0.2; x < 3.85; x += 0.1) for (let z = 1.05; z < 5.84; z += 0.1) assert.ok(C.inGrid(grid, x, z), `walk at ${x}, ${z}`);
  assert.ok(plan.pieces.every((r) => r.every((p) => p[1] < 5.86)));
  const gone = new C.CutGrid(); for (const r of plan.clear) gone.add(r);
  assert.ok(C.inGrid(gone, 3.5, 7.8) && !C.inGrid(gone, 3.5, 8.8), "scraps in front of it go");
  // The kerb runs all round: every step of the way across has its face, at the walk's height.
  const kerb = C.cornerKerb(plan, { top: () => 0.186, road: 0.06, profile: { nose: 0.025, noseSteps: 4, batter: 0.25, face: 0.15 } }), at = [];
  for (let i = 0; i < kerb.position.length; i += 3) if (Math.abs(kerb.position[i + 2] - 6) < 0.05 && kerb.position[i + 1] > 0.15) at.push(kerb.position[i]);
  assert.ok(Math.min(...at) < 0.05 && Math.max(...at) > 3.95);
});
