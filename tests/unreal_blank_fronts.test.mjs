// The names off the fronts of houses that hold no such business (tools/unreal/blank_fronts.mjs).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { baseOf, digest, ownerOf, pieces } from "../tools/unreal/blank_fronts.mjs";

const square = (x, z) => [[x - 4, z - 4], [x + 4, z - 4], [x + 4, z + 4], [x - 4, z + 4]];
const RINGS = [["a", square(0, 0)], ["b", square(8.2, 0)]];

test("a sign is the nearest house's, and nobody's when it hangs too far off", () => {
  assert.equal(ownerOf(RINGS, { x: 0, z: -4.1 }), "a");
  assert.equal(ownerOf(RINGS, { x: 8, z: -5 }), "b");
  assert.equal(ownerOf(RINGS, { x: 0, z: -7 }), null);
});
test("faces that share corners are one sign, others are their own", () => {
  const V = [[0, 2, 0], [1, 2, 0], [1, 3, 0], [0, 3, 0], [5, 2, 0], [6, 2, 0], [6, 3, 0]], got = pieces({ V, T: [[0, 1, 2], [0, 2, 3], [4, 5, 6]], at: 0 });
  assert.deepEqual(got.map((p) => p.faces.length), [2, 1]);
  assert.deepEqual([got[0].x, got[0].y], [0.5, 2.5]);
});
test("the height a front was planned from is told by most of its signs", () => {
  const plan = [{ x: 0, z: 0, v: 3 }, { x: 4, z: 0, v: 3 }, { x: 8, z: 0, v: 1.5 }];
  assert.ok(Math.abs(baseOf(plan, [{ x: 0, z: 0, y: 13 }, { x: 4, z: 0, y: 13.02 }, { x: 8, z: 0, y: 30 }]) - 10) < 0.05);
  assert.equal(baseOf(plan, [{ x: 50, z: 0, y: 1 }]), undefined);
});
test("a name has one digest in both languages", () => {
  const python = execFileSync("python3", ["-c", "import sys; sys.path.insert(0, 'src'); from smc.buildings.tenants import digest; print(digest('  Firenze  By NIGHT'))"], { cwd: new URL("..", import.meta.url), encoding: "utf8" }).trim();
  assert.equal(digest("firenze by night"), python);
});
