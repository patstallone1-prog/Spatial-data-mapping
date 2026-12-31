// A house whole or half there, and two squares that meet or not (tools/unreal/house_faces.mjs, line_heights.mjs, docs/202).
import assert from "node:assert/strict";
import { test } from "node:test";
import { Ground } from "../tools/unreal/ground_mend.mjs";
import { covered } from "../tools/unreal/house_faces.mjs";
import { downPart, kerbAlong } from "../tools/unreal/mouth_heights.mjs";
import { apart } from "../tools/unreal/line_heights.mjs";

const ring = [[0, 0], [20, 0], [20, 12], [0, 12]], wall = ([ax, az], [bx, bz]) => [[[ax, 0, az], [bx, 0, bz], [bx, 6, bz]], [[ax, 0, az], [bx, 6, bz], [ax, 6, az]]], roof = [[[0, 6, 0], [20, 6, 0], [20, 6, 12]], [[0, 6, 0], [20, 6, 12], [0, 6, 12]]];
test("a house with all its walls and a roof is whole; one that lost its front half is not", () => {
  const walls = ring.flatMap((p, i) => wall(p, ring[(i + 1) % 4])), whole = covered(ring, [...walls, ...roof]); assert.ok(whole.walls > 0.99 && whole.roof > 0.98, JSON.stringify(whole));
  const half = covered(ring, [...wall([0, 0], [20, 0]), ...wall([20, 0], [20, 5])]); assert.ok(half.walls < 0.6 && half.roof === 0, JSON.stringify(half));
});
test("a step at the line of two squares is found, and none where they meet", () => {
  const soup = (z0, z1, y) => ({ at: 0, V: [[0, y, z0], [10, y, z0], [10, y, z1], [0, y, z1]], T: [[0, 1, 2], [0, 2, 3]] }), g = (z0, z1, y) => { const q = new Ground(); q.add("parking_lot", soup(z0, z1, y)); return q; };
  assert.equal(apart([g(-10, 0, 1), -1], [g(0, 10, 1.02), 1], "z", 0, [0, 10]).length, 0); assert.equal(apart([g(-10, 0, 1), -1], [g(0, 10, 1.4), 1], "z", 0, [0, 10]).length, 20);
});
test("a lowered kerb is told from a high one, and an edge behind the walk is seen", () => {
  const top = (x, z) => [z < 0 ? 0 : z < 4 ? (Math.abs(x) <= 2.5 ? 0.025 + z * 0.045 : 0.15) : 0.08, z < 0 ? "road" : z < 0.15 ? "kerb" : z < 4 ? "walk" : "inferred:asphalt"], rows = kerbAlong({ x: 0, z: 0, ox: 0, oz: 1, w: 5, depth: 4 }, top), [from, to, wide] = downPart(rows);
  assert.deepEqual([from, to, wide], [-2.5, 2.5, 5.5]); const mid = rows.find((r) => r.u === 0); assert.ok(mid.step < -0.1 && Math.abs(mid.where - 4) < 0.15, JSON.stringify(mid));
});
