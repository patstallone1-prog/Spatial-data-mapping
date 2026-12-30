import test from "node:test";
import assert from "node:assert/strict";
import { LEAST_TOP, FOOT, cutBack, seaOnly, sheet, shoreCells, under } from "../tools/unreal/far_shore.mjs";

// 200 x 200 cells of two metres: land in the south (rows 0-79), a pier 20 m wide going out to row 150, sea elsewhere, a pond ashore.
const cols = 200, rows = 200, cls = new Uint8Array(cols * rows).fill(1);
for (let r = 0; r < 80; r += 1) for (let c = 0; c < cols; c += 1) cls[r * cols + c] = 0;
for (let r = 80; r < 150; r += 1) for (let c = 100; c < 110; c += 1) cls[r * cols + c] = 2;
for (let r = 20; r < 26; r += 1) for (let c = 20; c < 26; c += 1) cls[r * cols + c] = 1;
const g = { cols, rows, step: 2, x0: 0, y0: 0, cls: seaOnly(cls.slice(), cols, rows), y: (i) => (Math.floor(i / cols) > 100 ? 0.2 : 3) };
const area = (ts) => ts.reduce((s, [a, b, c]) => s + Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2, 0);

test("a pond ashore is no sea", () => { assert.equal(g.cls[22 * cols + 22], 0); assert.equal(g.cls[150 * cols + 5], 1); });

test("a pier is drawn whole, as concrete, over the waves and down to the bed", () => {
  const { draw } = shoreCells(g, new Set());
  for (let r = 80; r < 150; r += 1) assert.ok(draw[r * cols + 105] >= (r > 85 ? 2 : 1));   // (its root, by the land, is a quay's edge)
  assert.equal(draw[40 * cols + 50], 1);
  assert.equal(draw[1 * cols + 50], 0);              // (far inland is the landscape's)
  const t = sheet(g, draw, () => [0.5, 0.5, 0.5]), pier = t.filter((q) => q.every((v) => v[2] < -170));
  const tops = pier.filter((q) => q.every((v) => v[1] >= LEAST_TOP - 1e-6)), a = area(tops);
  assert.ok(a > 20 * 130 - 200 && a < 20 * 130 + 20, `the pier's top is ${a} m2`);
  assert.ok(pier.some((q) => q.some((v) => v[1] === FOOT)));
  for (const q of tops) assert.ok((q[1][2] - q[0][2]) * (q[2][0] - q[0][0]) - (q[1][0] - q[0][0]) * (q[2][2] - q[0][2]) > 0, "it faces up");
});

test("nothing is drawn on a built tile", () => { const { draw } = shoreCells(g, new Set(["0:-1"])); assert.equal(draw[100 * cols + 105], 0); assert.equal(draw[140 * cols + 105], 2); });

test("the landscape gives way over water and stays on land", () => {
  const v = (x, z) => [x, 1, z, 0, 0.5, 0, 0, 0], tri = [v(0, 0), v(390, 0), v(0, -390)], left = cutBack(tri, g, (i) => g.cls[i] === 1);
  assert.ok(area(left) < area([tri]) * 0.72); for (const q of left) { const z = (q[0][2] + q[1][2] + q[2][2]) / 3, x = (q[0][0] + q[1][0] + q[2][0]) / 3; assert.ok(z > -161 || (x > 199 && x < 221)); }
  const far = [v(5000, 5000), v(5100, 5000), v(5000, 5100)]; assert.equal(cutBack(far, g, () => true)[0], far);
});

test("a house at the water's edge stands on a quay of its own, as high as the ground beside it", () => {
  // (Its south half on the pier's root, its north-east corner over the sea.)
  const v = (x, z) => [x, 9, z, 0.5, 0.5, 0.5, 0, 0], house = [[v(210, -260), v(240, -260), v(240, -280)], [v(210, -260), v(240, -280), v(210, -280)]];
  assert.ok(under(g, house).size > 140);
  const bare = shoreCells(g, new Set()), { draw, heights } = shoreCells(g, new Set(), house), at = (x, z) => Math.floor(-z / 2) * cols + Math.floor(x / 2);
  assert.equal(bare.draw[at(235, -270)], 0); assert.equal(draw[at(235, -270)], 2); assert.equal(draw[at(243, -270)], 2); assert.equal(draw[at(251, -270)], 0);
  assert.ok(heights.get(at(223, -270)) >= LEAST_TOP); assert.ok(![...heights.keys()].some((k) => g.cls[k] !== 1));
  assert.equal(shoreCells(g, new Set(["0:-2"]), house).draw[at(235, -270)], 0);
});
