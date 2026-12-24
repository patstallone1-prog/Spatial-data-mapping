// The ground taken out of houses with rooms (tools/unreal/house_ground.mjs).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

const skip = !existsSync(new URL("../tools/unreal/node_modules/three", import.meta.url));
const { cutGround, footprint, garageSlot, UNDER_WALL_M: M } = skip ? {} : await import("../tools/unreal/house_ground.mjs");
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
