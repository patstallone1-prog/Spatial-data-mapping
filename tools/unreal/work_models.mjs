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
import { MeshoptSimplifier, MeshoptDecoder } from "meshoptimizer";
import { dequantize, flatten, getBounds, join, prune, simplify, textureCompress, transformMesh, weld } from "@gltf-transform/functions";
import sharp from "sharp";

const PIXELS = 512;
//: name: the file (``own``: the project's), which of its nodes (null: all), how long its longest side is to be (m; null: as it
//: is); ``lie``: on its side, as things thrown away do; ``lean``: turned back upright by so much (radians); ``share``: of its triangles kept.
export const THINGS = {
  watering_can: { file: "ph/watering_can_metal_01/watering_can_metal_01.gltf", nodes: null, long: null },
  hose_coil: { file: "ph/garden_hose_wall_mounted_01/garden_hose_wall_mounted_01.gltf", nodes: ["garden_hose"], long: null },
  litter_can: { file: "ph/can_rusted/can_rusted.gltf", nodes: null, long: null, lie: true },
  litter_bottle: { file: "ph/plastic_bottle_gallon/plastic_bottle_gallon.gltf", nodes: null, long: null, lie: true, share: 0.25 },
  litter_pack: { file: "ph/cigarette_pack/cigarette_pack.gltf", nodes: null, long: null, lie: true, share: 0.3 },
  // (The broom the shops sell, its handle stood upright: it was modelled leaning, 22.8 degrees.)
  push_broom: { own: "docs/city/models/objects/ph-plastic_broom.glb", nodes: null, long: null, lean: 0.398 },
  fishing_rod: { file: "rods/c15761f7-4aef-4bf4-9565-50a68a981f34.glb", nodes: null, long: 2.1 },
};
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [from, out = fileURLToPath(new URL("../../unreal/assets/work/", import.meta.url))] = process.argv.slice(2), io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
  if (!from) { console.error("work_models.mjs <downloads> [out]"); process.exit(2); }
  mkdirSync(out, { recursive: true });
  for (const [name, { file, own, nodes, long, lie, lean, share }] of Object.entries(THINGS)) {
    const doc = await io.read(own ? fileURLToPath(new URL(`../../${own}`, import.meta.url)) : path.join(from, file)), root = doc.getRoot(), scene = root.listScenes()[0];
    for (const n of root.listNodes()) if (nodes && n.getMesh() && !nodes.includes(n.getName())) n.setMesh(null);
    for (const a of root.listAnimations()) a.dispose();
    // (A model with levels of detail in it: the first, the nearest.)
    if (own) for (const n of scene.listChildren().slice(1)) n.traverse((q) => q.setMesh(null));
    for (const e of root.listExtensionsUsed()) if (/meshopt|webp/i.test(e.extensionName)) e.dispose();
    await doc.transform(dequantize(), prune(), flatten(), join({ keepNamed: false }), prune());
    if (share) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: share, error: 0.01 }));
    if (lie || lean) { const a = lie ? Math.PI / 2 : lean, c = Math.cos(a), t = Math.sin(a); for (const n of root.listNodes()) if (n.getMesh()) { transformMesh(n.getMesh(), n.getWorldMatrix()); transformMesh(n.getMesh(), [1, 0, 0, 0, 0, c, t, 0, 0, -t, c, 0, 0, 0, 0, 1]); n.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); } }
    const b = getBounds(scene), size = b.max.map((v, i) => v - b.min[i]), k = long ? long / Math.max(...size) : 1, mid = [(b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2];
    for (const n of root.listNodes()) if (n.getMesh()) { transformMesh(n.getMesh(), n.getWorldMatrix()); transformMesh(n.getMesh(), [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, -mid[0] * k, -mid[1] * k, -mid[2] * k, 1]); n.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); n.setName(name); n.getMesh().setName(name); }
    await doc.transform(textureCompress({ encoder: sharp, targetFormat: "jpeg", resize: [PIXELS, PIXELS], quality: 88 }), prune());
    // (A picture that is see-through in places is left WebP by the compressor, which Unreal does not read: as PNG.)
    for (const t of root.listTextures()) if (t.getMimeType() === "image/webp") t.setImage(new Uint8Array(await sharp(t.getImage()).resize(PIXELS, PIXELS, { fit: "inside", withoutEnlargement: true }).png().toBuffer())).setMimeType("image/png");
    for (const e of root.listExtensionsUsed()) if (/webp/i.test(e.extensionName)) e.dispose();
    await io.write(path.join(out, `${name}.glb`), doc);
    console.log(name, size.map((v) => (v * k).toFixed(3)).join(" x "), root.listMeshes().length, "mesh", root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((t, p) => t + p.getIndices().getCount() / 3, 0), "triangles");
  }
}
