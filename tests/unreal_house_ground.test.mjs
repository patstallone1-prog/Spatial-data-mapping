import { readFileSync } from "node:fs";
// The ground taken out of houses with rooms (tools/unreal/house_ground.mjs).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

const skip = !existsSync(new URL("../tools/unreal/node_modules/three", import.meta.url));
const { cutGround, footprint, garageSlot, housesToClear, squaresOver, UNDER_WALL_M: M } = skip ? {} : await import("../tools/unreal/house_ground.mjs");
const area = (d, s) => { let a = 0; for (let t = 0; t < d.length; t += 3 * s) a += Math.abs((d[t + s] - d[t]) * (d[t + 2 * s + 2] - d[t + 2]) - (d[t + 2 * s] - d[t]) * (d[t + s + 2] - d[t + 2])) / 2; return a; };
const yard = (y) => [[-10, -10], [10, -10], [10, 10], [-10, -10], [10, 10], [-10, 10]].flatMap(([x, z]) => [x, y, z, x / 20, z / 20]);

test("a yard is cut to the house's walls, either way round its outline is drawn", { skip }, () => {
  const L = [[0, 0], [6, 0], [6, 3], [3, 3], [3, 8], [0, 8]];           // an L: 18 + 15 m2
  for (const ring of [L, [...L].reverse(), [...L, L[0]]]) {
    const out = cutGround(yard(1), 5, [{ floor: 0.8, ...footprint(ring) }]);
    const around = 28;                                                    // its walls' length
    assert.ok(Math.abs(area(out, 5) - (400 - 33 + around * M)) < 0.05, String(area(out, 5)));
    for (let i = 0; i < out.length; i += 5) assert.ok(Math.abs(out[i + 3] - out[i] / 20) < 1e-5 && Math.abs(out[i + 4] - out[i + 2] / 20) < 1e-5);
    for (let t = 0; t < out.length; t += 15) {
      const x = (out[t] + out[t + 5] + out[t + 10]) / 3, z = (out[t + 2] + out[t + 7] + out[t + 12]) / 3;
      assert.ok(!(x > 0.1 && z > 0.1 && ((x < 5.9 && z < 2.9) || (x < 2.9 && z < 7.9))), `${x},${z}`);
    }
  }
});

test("ground under the floor, and ground by the house, are left as they are", { skip }, () => {
  const house = { floor: 2, ...footprint([[0, 0], [6, 0], [6, 6], [0, 6]]) };
  assert.equal(cutGround(yard(1), 5, [house]), null);
  assert.equal(cutGround([20, 3, 20, 22, 3, 20, 20, 3, 22], 3, [house]), null);
});

test("the ground runs in to a garage's door, and stops there", { skip }, () => {
  // A door 3 m wide in the wall along z = 0; the page's frame has y north, its z south.
  for (const ux of [1, -1]) {
    const f = { cx: 3, cy: 0, ux, uy: 0, nx: 0, ny: 1, width: 3 };
    const house = { floor: 0.8, ...footprint([[0, 0], [6, 0], [6, 6], [0, 6]]), slots: [garageSlot(f, 0.28)] };
    const out = cutGround(yard(1), 5, [house]);
    assert.ok(Math.abs(area(out, 5) - (400 - (6 - 2 * M) ** 2 + 3 * (0.28 - M))) < 0.01, String(area(out, 5)));
  }
});

test("only houses whose rooms' floor is known lose their ground, and a floor at nought is a floor", { skip }, () => {
  const ring = [[0, 0], [6, 0], [6, 6], [0, 6]], frame = { cx: 3, cy: 0, ux: 1, uy: 0, nx: 0, ny: 1, width: 3, depth: 5 };
  const got = housesToClear([{ floor: 0, ring }, { floor: undefined, ring }, { floor: null, ring }, { floor: 1, ring: null }, { floor: 1.5, ring, garages: [frame, null, { ...frame, depth: 0 }] }], 0.28);
  assert.deepEqual(got.map((h) => [h.floor, h.slots.length]), [[0, 0], [1.5, 1]]);
  assert.ok(cutGround(yard(0.1), 5, got.slice(0, 1)), "a walk a hand over the floor is cut");
});

test("a house over the line between two squares is cleared in both", { skip }, () => {
  assert.deepEqual(squaresOver({ minX: -1766, maxX: -1742, minZ: -550, maxZ: -536 }, 250), ["-8:-3", "-7:-3"]);
  assert.deepEqual(squaresOver({ minX: 10, maxX: 250, minZ: 10, maxZ: 20 }, 250), ["0:0"]);
});

test("a ground-only export can find the floors it was not given", () => {
  const src = readFileSync(new URL("../tools/unreal/export_tiles.mjs", import.meta.url), "utf8"), here = src.slice(src.indexOf("async function floorsHere("), src.indexOf("function floorsByTile("));
  assert.match(here, /await roomsByTile\(R, plan, \(\) => \{\}\);/, "laid out as a whole export lays them, nothing cut into the tiles");
  assert.match(here, /if \(e\.homeShell\) R\.removeHomeShell\(e\);/, "the houses' own blocks back");
  assert.ok(src.indexOf("await floorsHere(k") < src.indexOf("const houseFloors = GROUND_ONLY"), "found before they are asked for");
  assert.match(src, /house-floors\.json[^\n]*\.\.\.FLOORS_HERE/);
});
