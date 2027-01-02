// The road does not show through a car's wheel arches in Unreal (tools/unreal/car_wells.mjs).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { archOf, sheetsOf, WELL, wellsIn } from "../tools/unreal/car_wells.mjs";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test("a car open through an arch gets wells as wide as its arches, all round and behind the fender's edge; a car with wells gets none", async (t) => {
  const need = createRequire(path.join(ROOT, "tools/unreal/unpack_models.mjs"));
  let core, ext, fns, mesh;
  try { [core, ext, fns, mesh] = await Promise.all(["@gltf-transform/core", "@gltf-transform/extensions", "@gltf-transform/functions", "meshoptimizer"].map((n) => import(need.resolve(n)))); } catch { return t.skip("no glTF tools here"); }
  await mesh.MeshoptDecoder.ready;
  const io = new core.NodeIO().registerExtensions(ext.ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": mesh.MeshoptDecoder });
  const hubs = [[0.779, 0.321, -1.465, 0.268], [-0.809, 0.324, -1.495, 0.272], [0, 0.32, 1.338, 0.268]];
  for (const [name, axles] of [["sonata", 2], ["civic", 0]]) {
    const doc = await io.read(path.join(ROOT, `docs/city/models/cars/${name}-full.glb`));
    await doc.transform(fns.dequantize());
    const mine = name === "civic" ? hubs.map(([x, y, z, r]) => [x, y, z * 0.98, r]) : hubs, free = () => { const tris = sheetsOf(doc.getRoot()); return [-1, 1].map((side) => archOf(tris, [0, 0.32, mine[2][2], 0.32], side, 0.779).free); };
    const parts = () => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()), before = new Set(parts()); if (axles) assert.ok(Math.min(...free()) > 100, "one saw through it");
    assert.equal(wellsIn(doc, mine), axles, name);
    const made = parts().filter((p) => !before.has(p));
    assert.equal(made.length, axles ? 1 : 0);
    if (!axles) continue;
    assert.deepEqual(free(), [0, 0], "and now nowhere");
    const [well] = made, m = doc.getRoot().listNodes().find((n) => n.getMesh()?.listPrimitives().includes(well)).getWorldMatrix(), P = well.getAttribute("POSITION"); let wide = 0;
    for (let i = 0; i < P.getCount(); i += 1) {
      const v = P.getElement(i, []), x = Math.abs(m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12]), y = m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], z = m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14];
      assert.ok(x > 0.779 - WELL.in_m - 0.002 && x < 0.95 && y > 0.08 && y < 0.85, `${x} ${y}`); if (z > 0) wide = Math.max(wide, Math.abs(z - 1.338));
    }
    assert.ok(wide > 0.38, `as wide as the arch, not the wheel: ${wide}`);
  }
});
