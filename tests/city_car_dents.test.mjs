import { test } from "node:test";
import assert from "node:assert/strict";
import { addMarks, bentAt, cleanMark, deepest, DENTS, fieldOf, halfOf, marksOf, ROW, rowOf, WHEELS } from "../docs/city/car-dents.mjs";
import { CAR_MODELS } from "../docs/city/vehicles.mjs";

const D = CAR_MODELS.civic.dims, l = D[2], w = 2 * WHEELS.civic[3], wall = (d, x = 0) => ["d", x, 0.5, -l / 2, 0, 0, 1, d, 0, 0, 9];
test("pushed in where it was hit, and as hard, and nowhere else", () => {
  const F = fieldOf([wall(0.4)], D, "civic"), at = (x, y, z) => bentAt(F, D, x, y, z);
  assert.ok(Math.abs(at(0, 0.5, -l / 2)[2] - 0.4) < 0.05); assert.ok(at(0, 0.5, l / 2)[2] === 0);
  assert.ok(at(0, 0.5, -l / 2)[2] > at(0, 0.5, -l / 2 + 0.3)[2] && at(0, 0.5, -l / 2 + 0.3)[2] > at(0, 0.5, -l / 2 + 0.8)[2]);
  const soft = fieldOf([wall(0.1)], D, "civic"); assert.ok(bentAt(soft, D, 0, 0.5, -l / 2)[2] < 0.12);
  const side = fieldOf([["d", w / 2, 0.55, 0.2, -1, 0, 0, 0.2, 0.7, 0.3, 1]], D, "civic"); assert.ok(bentAt(side, D, w / 2, 0.55, 0.2)[0] < -0.15); assert.equal(bentAt(side, D, -w / 2, 0.55, 0.2)[0], 0);
});
test("a pole leaves a notch its own width, a wall the whole front", () => {
  const post = fieldOf([["d", 0, 0.5, -l / 2, 0, 0, 1, 0.4, 0.12, 0, 9]], D, "civic"), flat = fieldOf([wall(0.4)], D, "civic"), edge = w / 2 - 0.1;
  assert.ok(bentAt(post, D, 0, 0.9, -l / 2)[2] > 0.33); assert.ok(bentAt(post, D, edge, 0.9, -l / 2)[2] < 0.05); assert.ok(bentAt(flat, D, edge, 0.9, -l / 2)[2] > 0.35);
});
test("whatever hits it, as often as you like: never through a wheel, into the cabin, under the road or turned inside out", () => {
  let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [body, [zf, zr, rad, half]] of Object.entries(WHEELS)) {
    const dims = CAR_MODELS[body]?.dims || { bus: [2.59, 3.1, 12.2], cuore: [1.7, 1.5, 3.8], jeep: [1.9, 1.75, 4.4], porsche: [1.9, 1.3, 4.5], truck: [2.5, 3.2, 7.2] }[body], W = 2 * half, [, H, L] = dims; let marks = [];
    for (let i = 0; i < 40; i += 1) { const end = r() < 0.6, s = r() < 0.5 ? -1 : 1, d = r(), a = (r() - 0.5) * 0.8; marks = addMarks(marks, [end ? ["d", (r() - 0.5) * W, 0.5, s * L / 2, Math.sin(a), 0, -s * Math.cos(a), d, r() < 0.3 ? 0 : r(), 0, 9] : ["d", s * W / 2, 0.6, (r() - 0.5) * L, -s * Math.cos(a), 0, Math.sin(a), d, r(), 0.2, 1]], dims, body); }
    assert.ok(marks.length <= DENTS.most.d);
    const F = fieldOf(marks, dims, body);
    for (let z = -L / 2; z <= L / 2; z += 0.06) for (let y = 0.05; y <= H; y += 0.1) for (let x = -W / 2; x <= W / 2; x += 0.1) {
      const b = bentAt(F, dims, x, y, z), to = [x + b[0], y + b[1], z + b[2]];
      assert.ok(Math.hypot(b[0], b[1], b[2]) < 1.2, `${body} ${b}`); assert.ok(to[1] > -0.03);
      if (Math.abs(x) > W / 2 - 0.2 && y < 2 * rad) for (const at of [zf, zr]) if (Math.abs(z - at) > rad + 0.25) assert.ok(Math.abs(to[2] - at) > rad - 0.02, `${body}: bodywork in a wheel at ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)} -> ${to[2].toFixed(2)}`);
      if (Math.abs(x) < W / 2 - 0.5 && z > zf + rad + 0.5 && z < zr - 0.3 && y > 0.5 && y < H - 0.4) assert.ok(Math.hypot(b[0], b[1], b[2]) < 0.1, `${body}: into the cabin`);
    }
  }
});
test("crashes add up, and there is an end to it", () => {
  let m = [], last = 0; for (let i = 0; i < 12; i += 1) { m = addMarks(m, [wall(0.15)], D); const d = bentAt(fieldOf(m, D, "civic"), D, 0, 0.5, -l / 2)[2]; assert.ok(d >= last - 1e-6); last = d; }
  assert.ok(last > 0.3 && last <= deepest([0, 0, 1], D) + 0.01); assert.equal(m.length, 1);
  for (let i = 0; i < 60; i += 1) m = addMarks(m, [["h", w / 2, 0.8, -1 + i * 0.03, -1, 0, 0], ["s", w / 2, 0.5 + i / 200, -1, w / 2, 0.5, 1, 0.05, 0.4]], D);
  assert.equal(m.filter((q) => q[0] === "h").length, DENTS.most.h); assert.equal(m.filter((q) => q[0] === "s").length, DENTS.most.s);
});
test("nonsense from outside is no mark", () => {
  for (const q of [null, [], ["x"], ["d", NaN, 0, 0, 0, 0, 0, 1], ["d", 0, 0, 0, 0, 0, 1, 0], ["h", 0, 0, 0]]) assert.equal(cleanMark(q, D), null);
  const m = cleanMark(["d", 1e9, -4, 1e9, 9, 0, 0, 99, 99, -3, 99], D); assert.ok(m.slice(1).every(Number.isFinite) && m[7] <= DENTS.side_m);
});
test("the city's own crashes have marks too, and the row Unreal reads holds them all", () => {
  for (const zone of ["front", "rear", "left", "right"]) { const m = marksOf({ zone, level: 0.5 }, D); assert.deepEqual(m.map((q) => q[0]), ["d", "s"]); }
  const marks = addMarks([], [...marksOf({ zone: "front", level: 0.6 }, D), ["h", w / 2, 0.8, 0, -1, 0, 0]], D), row = rowOf({ marks, glass: [1, 0, 0, 1], scratch: 0.5 }, D, "civic"), line = DENTS.ny * ROW.wide * 4;
  assert.equal(row.length, ROW.wide * ROW.high * 4); assert.equal(row[line + 3], 2); assert.deepEqual([...row.slice(line + 4, line + 8)], [1, 0, 0, 1]);
  assert.ok(ROW.head + 2 * (DENTS.most.s + DENTS.most.h) < ROW.wide); assert.ok(row.every(Number.isFinite));
  const half = halfOf(new Float32Array([0, 1, -2, 0.5, 65504])); assert.deepEqual([...half], [0, 0x3c00, 0xc000, 0x3800, 0x7bff]);
  assert.deepEqual(rowOf({ marks }, D, "civic"), rowOf({ marks: JSON.parse(JSON.stringify(marks)) }, D, "civic"));
});
