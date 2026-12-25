// The work button's own things for Unreal (docs/177-work-button.md), from free models as they were
// downloaded: each one mesh of its own name, in metres, its pictures no wider than PIXELS.
//
//   node tools/unreal/work_models.mjs <folder of downloads> [<out dir>]
//
// The downloads: Poly Haven's glTF at 1k in ph/<id>/, Quaternius's rod from poly.pizza in rods/.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, flatten, getBounds, join, prune, textureCompress, transformMesh } from "@gltf-transform/functions";
import sharp from "sharp";

const PIXELS = 512;
//: name: the file, which of its nodes (null: all), how long its longest side is to be (m; null: as it is).
export const THINGS = {
  watering_can: { file: "ph/watering_can_metal_01/watering_can_metal_01.gltf", nodes: null, long: null },
  hose_coil: { file: "ph/garden_hose_wall_mounted_01/garden_hose_wall_mounted_01.gltf", nodes: ["garden_hose"], long: null },
  fishing_rod: { file: "rods/c15761f7-4aef-4bf4-9565-50a68a981f34.glb", nodes: null, long: 2.1 },
};
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [from, out = fileURLToPath(new URL("../../unreal/assets/work/", import.meta.url))] = process.argv.slice(2), io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  if (!from) { console.error("work_models.mjs <downloads> [out]"); process.exit(2); }
  mkdirSync(out, { recursive: true });
  for (const [name, { file, nodes, long }] of Object.entries(THINGS)) {
    const doc = await io.read(path.join(from, file)), root = doc.getRoot(), scene = root.listScenes()[0];
    for (const n of root.listNodes()) if (nodes && n.getMesh() && !nodes.includes(n.getName())) n.setMesh(null);
    for (const a of root.listAnimations()) a.dispose();
    await doc.transform(dequantize(), prune(), flatten(), join({ keepNamed: false }), prune());
    const b = getBounds(scene), size = b.max.map((v, i) => v - b.min[i]), k = long ? long / Math.max(...size) : 1, mid = [(b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2];
    for (const n of root.listNodes()) if (n.getMesh()) { transformMesh(n.getMesh(), n.getWorldMatrix()); transformMesh(n.getMesh(), [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, -mid[0] * k, -mid[1] * k, -mid[2] * k, 1]); n.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); n.setName(name); n.getMesh().setName(name); }
    await doc.transform(textureCompress({ encoder: sharp, targetFormat: "jpeg", resize: [PIXELS, PIXELS], quality: 88 }), prune());
    await io.write(path.join(out, `${name}.glb`), doc);
    console.log(name, size.map((v) => (v * k).toFixed(3)).join(" x "), root.listMeshes().length, "mesh", root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((t, p) => t + p.getIndices().getCount() / 3, 0), "triangles");
  }
}
