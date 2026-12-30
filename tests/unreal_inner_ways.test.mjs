// A room's wall across the way in from the street is cut to a doorway (tools/unreal/check_doors.mjs openWays); a stair is not.
import assert from "node:assert/strict";
import { test } from "node:test";
import { openWays } from "../tools/unreal/check_doors.mjs";

const box = (x0, y0, z0, x1, y1, z1) => {
  const p = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
  return [[0, 1, 2], [0, 2, 3], [4, 7, 6], [4, 6, 5], [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2], [2, 6, 7], [2, 7, 3], [3, 7, 4], [3, 4, 0]].flatMap((t) => t.flatMap((k) => p[k]));
};
const floor = box(-4, -0.1, -3, 4, 0, 5), door = { at: [0, 0, 0], into: [0, 1], width: 1.05, floor: 0 };
const walls = (tris, z) => { let m2 = 0; for (let t = 0; t < tris.length; t += 9) if ([2, 5, 8].every((k) => Math.abs(tris[t + k] - z) < 1e-6)) m2 += Math.abs((tris[t + 3] - tris[t]) * (tris[t + 7] - tris[t + 1]) - (tris[t + 6] - tris[t]) * (tris[t + 4] - tris[t + 1])) / 2; return m2; };

test("a wall across the way in gets a doorway, and only where it stands", () => {
  const got = openWays([...floor, ...box(-4, 0, 0.8, 4, 2.6, 0.9)], door);
  assert.equal(got.ways.length, 1);
  assert.ok(Math.abs(got.ways[0].at[2] - 0.85) < 0.01 && Math.abs(got.ways[0].deep - 0.1) < 0.01);
  assert.ok(Math.abs(8 * 2.6 - walls(got.tris, 0.8) - 0.84 * 2.045) < 0.01, "the wall but for the doorway is all there");
});
test("a way that is open, or a stair behind the door, stays as it is", () => {
  assert.deepEqual(openWays([...floor, ...box(0.7, 0, 0.8, 4, 2.6, 0.9)], door).ways, []);
  const stair = Array.from({ length: 12 }, (_, i) => box(-4, 0, 0.5 + i * 0.28, 4, (i + 1) * 0.21, 0.78 + i * 0.28)).flat();
  assert.deepEqual(openWays([...floor, ...stair], door).ways, []);
});
