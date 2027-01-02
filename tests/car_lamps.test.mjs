// A car with no lamps of its own has the page's in Unreal (tools/unreal/car_lamps.mjs).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { LAMPS, LAMP_SHELL } from "../docs/city/vehicles.mjs";
import { lampsIn, outermost, SHELL, shell } from "../tools/unreal/car_lamps.mjs";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
//: A flat nose at z -2 and a flat tail at z 2, 2 m wide and high, and a wall inside each.
const wall = (z) => [[[-1, 0, z], [1, 0, z], [1, 2, z]], [[-1, 0, z], [1, 2, z], [-1, 2, z]]];
const CAR = [...wall(-2), ...wall(-1.5), ...wall(1.5), ...wall(2)];

test("a lamp lies on the outside of the body, a hair off it, and faces out", () => {
  assert.equal(outermost(CAR, 0.5, 1, -1), -2);
  assert.equal(outermost(CAR, 0.5, 1, 1), 2);
  assert.equal(outermost(CAR, 1.5, 1, 1), null);
  for (const end of [-1, 1]) for (const side of [-1, 1]) {
    const { points, index } = shell(CAR, [0.6, 0.9, 0.2, 0.2], side, end);
    assert.equal(index.length / 3, SHELL.across * SHELL.up * 2);
    assert.ok(points.every((p) => Math.abs(p[2] - end * (2 + SHELL.lift_m)) < 1e-9 && p[0] * side > 0));
    for (let k = 0; k < index.length; k += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => points[index[k + j]]);
      assert.ok(((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) * end > 0, "wound to be seen from outside");
    }
  }
});

test("a fold of the body no wider than a finger does not come through the lamp on it", () => {
  // (A ridge 8 mm wide and 2 cm high across the middle of the lamp.)
  const ridge = [[[-1, 0.9, -2.02], [1, 0.9, -2.02], [1, 0.908, -2.02]], [[-1, 0.9, -2.02], [1, 0.908, -2.02], [-1, 0.908, -2.02]]], { points, index } = shell([...CAR, ...ridge], [0.6, 0.9, 0.2, 0.2], 1, -1), lamp = []; for (let k = 0; k < index.length; k += 3) lamp.push([0, 1, 2].map((j) => points[index[k + j]]));
  for (let x = 0.53; x < 0.67; x += 0.007) for (let y = 0.84; y < 0.96; y += 0.003) assert.ok(outermost(lamp, x, y, -1) < outermost([...CAR, ...ridge], x, y, -1), `${x} ${y}`);
});

test("off the edge of the body there is no lamp, and none hangs across a gap", () => {
  assert.equal(shell(CAR, [3, 0.9, 0.2, 0.2], 1, -1), null);
  const step = [[[-1, 0, -2], [0.6, 0, -2], [0.6, 2, -2]], [[-1, 0, -2], [0.6, 2, -2], [-1, 2, -2]], ...wall(-1.5)];
  const { points, index } = shell(step, [0.6, 0.9, 0.2, 0.2], 1, -1);
  for (let k = 0; k < index.length; k += 3) { const z = [0, 1, 2].map((j) => points[index[k + j]][2]); assert.ok(Math.max(...z) - Math.min(...z) <= LAMP_SHELL.gap_m); }
});

test("every car of the city has lamps before and behind once it is made for Unreal", async (t) => {
  const need = createRequire(path.join(ROOT, "tools/unreal/unpack_models.mjs"));
  let core, ext, fns, mesh;
  try { [core, ext, fns, mesh] = await Promise.all(["@gltf-transform/core", "@gltf-transform/extensions", "@gltf-transform/functions", "meshoptimizer"].map((n) => import(need.resolve(n)))); } catch { return t.skip("the exporter's packages are not installed"); }
  await mesh.MeshoptDecoder.ready;
  const io = new core.NodeIO().registerExtensions(ext.ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": mesh.MeshoptDecoder });
  for (const [name, file, head, tail] of [["jeep", "fleet/jeep", true, true], ["cuore", "fleet/cuore", true, null], ["porsche", "fleet/porsche", true, null], ["truck", "fleet/truck", true, true], ["sonata", "cars/sonata", null, false], ["civic", "cars/civic", null, false]]) {
    const doc = await io.read(path.join(ROOT, `docs/city/models/${file}-full.glb`));
    await doc.transform(fns.dequantize());
    const made = lampsIn(doc, name);
    if (head !== null) assert.equal(made.head > 0, head, `${name} head`);
    if (tail !== null) assert.equal(made.tail > 0, tail, `${name} tail`);
    assert.equal(lampsIn(doc, name).head, 0, `${name}: not twice`);
  }
  assert.deepEqual(lampsIn(null, "bike"), { head: 0, tail: 0 }, "a bicycle has none");
  assert.ok(LAMPS.jeep);
});
