import test from "node:test";
import assert from "node:assert/strict";
import { split } from "../docs/city/car-splits.mjs";

const V = (r, i) => [0, 1, 2].map((k) => r.attrs.position.array[i * 3 + k]);
const area = (r) => { let s = 0; for (let i = 0; i < r.index.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => V(r, r.index[i + k])), u = b.map((q, k) => q - a[k]), v = c.map((q, k) => q - a[k]); s += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; } return s; };

test("a van's side cut smaller is the same side, no edge longer than asked and no gap along an edge two parts share", () => {
  // (Two triangles with an edge in common, in two parts that share no corner.)
  const one = { position: { size: 3, array: [0, 0, 0, 2.1, 0, 0, 0.3, 1.4, 0] }, normal: { size: 3, array: [0, 0, 1, 0, 0.6, 0.8, 0, 0, 1] } }, two = { position: { size: 3, array: [2.1, 0, 0, 0.3, 1.4, 0, 2.2, 1.9, 0.5] } };
  const a = split(one, [0, 1, 2], 0.14), b = split(two, [1, 0, 2], 0.14);
  for (const r of [a, b]) for (let i = 0; i < r.index.length; i += 3) for (let k = 0; k < 3; k += 1) { const p = V(r, r.index[i + k]), q = V(r, r.index[i + ((k + 1) % 3)]); assert.ok(Math.hypot(...p.map((w, j) => w - q[j])) <= 0.1401); }
  assert.ok(Math.abs(area(a) - 2.1 * 1.4 / 2) < 1e-5);
  const on = (r) => { const out = new Set(); for (let i = 0; i < r.attrs.position.array.length / 3; i += 1) { const [x, y, z] = V(r, i), t = y / 1.4; if (Math.abs(z) < 1e-6 && Math.abs(x - (2.1 - 1.8 * t)) < 1e-5) out.add(`${x.toFixed(4)},${y.toFixed(4)}`); } return [...out].sort(); };
  assert.deepEqual(on(a), on(b)); assert.ok(on(a).length > 15);
  for (let i = 0; i < a.attrs.normal.array.length; i += 3) assert.ok(Math.abs(Math.hypot(...a.attrs.normal.array.slice(i, i + 3)) - 1) < 1e-5);
  assert.equal(split(one, [0, 1, 2], 9), null);
});
