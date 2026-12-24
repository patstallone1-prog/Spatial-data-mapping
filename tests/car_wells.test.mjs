// The road does not show through a car's wheel arches in Unreal (tools/unreal/car_wells.mjs).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { WELL, wellsIn } from "../tools/unreal/car_wells.mjs";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test("a car open through both arches gets a dark well an axle, inside the body and between its wheels; a car with wells gets none", async (t) => {
  const need = createRequire(path.join(ROOT, "tools/unreal/unpack_models.mjs"));
  let core, ext, fns, mesh;
  try { [core, ext, fns, mesh] = await Promise.all(["@gltf-transform/core", "@gltf-transform/extensions", "@gltf-transform/functions", "meshoptimizer"].map((n) => import(need.resolve(n)))); } catch { return t.skip("no glTF tools here"); }
  await mesh.MeshoptDecoder.ready;
  const io = new core.NodeIO().registerExtensions(ext.ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": mesh.MeshoptDecoder });
  const hubs = [[0.779, 0.321, -1.465, 0.268], [-0.809, 0.324, -1.495, 0.272], [0, 0.32, 1.338, 0.268]];
  for (const [name, axles] of [["sonata", 1], ["civic", 0]]) {
    const doc = await io.read(path.join(ROOT, `docs/city/models/cars/${name}-full.glb`));
    await doc.transform(fns.dequantize());
    const parts = () => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()), before = new Set(parts());
    assert.equal(wellsIn(doc, name === "civic" ? hubs.map(([x, y, z, r]) => [x, y, z * 0.98, r]) : hubs), axles, name);
    const made = parts().filter((p) => !before.has(p));
    assert.equal(made.length, axles ? 1 : 0);
    if (!axles) continue;
    const [well] = made, m = doc.getRoot().listNodes().find((n) => n.getMesh()?.listPrimitives().includes(well)).getWorldMatrix(), P = well.getAttribute("POSITION");
    assert.equal(P.getCount(), axles * 36);
    for (let i = 0; i < P.getCount(); i += 1) {
      const v = P.getElement(i, []), x = m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], y = m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13];
      assert.ok(Math.abs(Math.abs(x) - (0.779 - WELL.in_m)) < 0.002 && y > 0.15 && y < 0.7, `${x} ${y}`);
    }
  }
});
