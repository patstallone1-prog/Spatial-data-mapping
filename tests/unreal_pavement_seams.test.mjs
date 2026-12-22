// The pavement's seams closed in the Unreal export (tools/unreal/pavement_seams.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";

import { SEAMS, closeSeams, seamAttributes } from "../tools/unreal/pavement_seams.mjs";

const rect = (x0, z0, x1, z1, y = 0.15) => [x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0];
const part = (...r) => ({ position: new Float32Array(r.flat()) });
const box = [0, 0, 6, 6];
const covers = (pieces, x, z) => pieces.some(({ corners: c, up }) => up && x >= c[0][0] && x <= c[2][0] && z >= c[0][2] && z <= c[2][2]);

test("a slit between two strips and the notch at its end are laid, level with them, faced to the road", () => {
  // Two strips 2 cm short of meeting, the second with a 30 x 20 cm bite out of it at the kerb (z = 1).
  const walks = [part(rect(0, 1, 3, 4)), part(rect(3.1, 1.2, 6, 4), rect(3.4, 1, 6, 1.2))];
  const got = closeSeams({ walks, box });
  assert.equal(got.gaps, 1);
  assert.ok(covers(got.pieces, 3.05, 3) && covers(got.pieces, 3.2, 1.1), "both");
  assert.ok(!covers(got.pieces, 3.2, 0.9), "nothing out over the road");
  for (const q of got.pieces) if (q.up) for (const c of q.corners) assert.ok(Math.abs(c[1] - (0.15 - SEAMS.under_m)) < 1e-5);
  assert.ok(got.pieces.some((q) => !q.up && q.corners.every((c) => Math.abs(c[2] - 1) < 0.051)), "its open side has a kerb's face");
});

test("a street's mouth, a corner's own angle, a kerb up and a planted square are left", () => {
  assert.equal(closeSeams({ walks: [part(rect(0, 0, 2, 6)), part(rect(4, 0, 6, 6))], box }).gaps, 0, "two metres");
  const t = 9 * Math.PI / 180, turn = (p) => { const q = [...p]; for (let i = 0; i < q.length; i += 3) { const x = q[i] - 3, z = q[i + 2] - 3; q[i] = 3 + x * Math.cos(t) - z * Math.sin(t); q[i + 2] = 3 + x * Math.sin(t) + z * Math.cos(t); } return q; };
  const corner = closeSeams({ walks: [part(turn(rect(1, 1, 5, 2)), turn(rect(1, 1, 2, 5)))], box });
  assert.ok(corner.m2 < 0.02, `an L turned nine degrees: ${corner.m2} m2`);
  assert.equal(closeSeams({ walks: [part(rect(0, 0, 3, 6)), part(rect(3.2, 0, 6, 6, 0.35))], box }).gaps, 0, "twenty centimetres up");
  const pit = [part(rect(0, 0, 3, 6)), part(rect(3.3, 0, 6, 6))];
  assert.equal(closeSeams({ walks: pit, laid: [new Float32Array(rect(3, 0, 3.3, 6, 0.1))], box }).gaps, 0, "earth laid there");
  assert.equal(closeSeams({ walks: pit, box }).gaps, 1, "and bare, it is a seam");
});

test("a piece carries on its slab's own squares and colour", () => {
  const p = part(rect(0, 0, 3, 6), rect(3.1, 0, 6, 6)).position, uv = new Float32Array((p.length / 3) * 2), color = new Float32Array(p.length).fill(0.5);
  for (let i = 0; i < p.length / 3; i += 1) { uv[i * 2] = p[i * 3] / 0.9; uv[i * 2 + 1] = p[i * 3 + 2] / 0.9; }
  const { pieces } = closeSeams({ walks: [{ position: p }], box });
  const got = seamAttributes(pieces, { position: { array: p, itemSize: 3 }, normal: { array: p, itemSize: 3 }, uv: { array: uv, itemSize: 2 }, color: { array: color, itemSize: 3 } });
  const n = got.position.length / 3;
  assert.ok(n > 0 && got.uv.length === n * 2 && got.color.length === n * 3 && got.normal.length === n * 3);
  for (let i = 0; i < n; i += 1) {
    assert.ok(Math.abs(got.uv[i * 2] - got.position[i * 3] / 0.9) < 1e-3 && Math.abs(got.color[i * 3] - 0.5) < 1e-6);
  }
  assert.ok(pieces.every((q, k) => !q.up || got.normal[k * 18 + 1] > 0.99), "laid face up");
});
