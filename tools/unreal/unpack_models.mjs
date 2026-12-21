// The page's models as Unreal can read them: meshopt unpacked, positions and uvs as plain
// floats, WebP pictures as PNG. (The page's own GLBs are compressed for the web --
// EXT_meshopt_compression, KHR_mesh_quantization, EXT_texture_webp -- and Unreal's glTF importer
// reads none of the three: every vehicle came in with no meshes.)
//
//   node tools/unreal/unpack_models.mjs <out dir> <model.glb> [<model.glb> ...]
//
// Each is written to <out dir>/<its file name>, skipped when that is newer than its source.
// Prints one JSON line: {written, kept}.

import { mkdirSync, statSync } from "node:fs";
import { basename, resolve } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize } from "@gltf-transform/functions";
import { MeshoptDecoder } from "meshoptimizer";
import { loadImage, createCanvas } from "@napi-rs/canvas";

const [out, ...files] = process.argv.slice(2);
if (!out || !files.length) {
  console.error("usage: node tools/unreal/unpack_models.mjs <out dir> <model.glb> ...");
  process.exit(2);
}
mkdirSync(out, { recursive: true });
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const done = { written: 0, kept: 0 };
for (const file of files) {
  const target = resolve(out, basename(file));
  try { if (statSync(target).mtimeMs >= statSync(file).mtimeMs) { done.kept += 1; continue; } } catch { /* not yet */ }
  const doc = await io.read(file);
  await doc.transform(dequantize());
  for (const texture of doc.getRoot().listTextures()) {
    if (texture.getMimeType() !== "image/webp") continue;
    const image = await loadImage(Buffer.from(texture.getImage()));
    const canvas = createCanvas(image.width, image.height);
    canvas.getContext("2d").drawImage(image, 0, 0);
    texture.setImage(new Uint8Array(canvas.toBuffer("image/png"))).setMimeType("image/png");
    if (texture.getURI()) texture.setURI(texture.getURI().replace(/\.webp$/i, ".png"));
  }
  for (const ext of doc.getRoot().listExtensionsUsed()) {
    if (["EXT_meshopt_compression", "KHR_mesh_quantization", "EXT_texture_webp"].includes(ext.extensionName)) ext.dispose();
  }
  await io.write(target, doc);
  done.written += 1;
}
console.log(JSON.stringify(done));
