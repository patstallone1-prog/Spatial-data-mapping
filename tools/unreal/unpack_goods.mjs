// The things a shop has on its shelves, as Unreal can read them (docs/173-shopping-in-unreal.md): the
// product models of docs/city/objects.json, each at one level of detail -- the nearest of no more than
// MOST triangles, for a room holds a few hundred of them and only the room you are in has any -- meshopt
// and quantisation undone, WebP pictures as PNG no wider than PIXELS. goods_setup.py imports them.
//
//   node tools/unreal/unpack_goods.mjs <out dir> [<asset id> ...]
//
// Writes <out dir>/<asset>.glb and goods.json: {asset: {file, triangles, license, author, source}}.
// One newer than its model and this script is kept. Prints one JSON line.
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, prune, transformPrimitive } from "@gltf-transform/functions";
import { MeshoptDecoder } from "meshoptimizer";
import { createCanvas, loadImage } from "@napi-rs/canvas";

const MOST = 2200, PIXELS = 512, PACKED = ["EXT_meshopt_compression", "KHR_mesh_quantization", "EXT_texture_webp"];
const here = fileURLToPath(import.meta.url), city = resolve(here, "../../../docs/city");
const [out, ...asked] = process.argv.slice(2);
if (!out) { console.error("usage: node tools/unreal/unpack_goods.mjs <out dir> [<asset id> ...]"); process.exit(2); }

//: The assets a product of the rules is drawn as.
export function assetsSold(O, R) {
  return [...new Set(Object.entries(O.items).filter(([sku, b]) => R.items[sku] && b.asset && O.assets[b.asset]).map(([, b]) => b.asset))].sort();
}
//: The level of ``asset`` to draw: its first of no more than ``most`` triangles, or its last.
export function levelOf(asset, most = MOST) {
  const tiers = asset.tiers || [];
  return tiers.find((t) => t.triangles <= most) || tiers.at(-1) || null;
}

//: The level under ``top`` (null: the whole scene) as one mesh, each of its parts where it stood: a
//: product is one thing to draw in Unreal, and a level left in would be drawn inside the other.
function oneMesh(doc, id, top) {
  const root = doc.getRoot(), scene = root.getDefaultScene() || root.listScenes()[0], whole = doc.createMesh(id);
  const take = (node) => {
    for (const part of node.getMesh()?.listPrimitives() || []) {
      const copy = part.clone();
      for (const name of copy.listSemantics()) copy.setAttribute(name, copy.getAttribute(name).clone());
      if (copy.getIndices()) copy.setIndices(copy.getIndices().clone());
      transformPrimitive(copy, node.getWorldMatrix());
      whole.addPrimitive(copy);
    }
    node.listChildren().forEach(take);
  };
  if (top) take(top); else scene.listChildren().forEach(take);
  for (const node of root.listNodes()) node.dispose();
  scene.addChild(doc.createNode(id).setMesh(whole));
}

const O = JSON.parse(readFileSync(resolve(city, "objects.json"), "utf8")), R = JSON.parse(readFileSync(resolve(city, "rules.json"), "utf8"));
mkdirSync(out, { recursive: true });
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const done = { written: 0, kept: 0, missing: [] }, list = {}, mine = statSync(here).mtimeMs;
for (const id of asked.length ? asked : assetsSold(O, R)) {
  const a = O.assets[id], file = resolve(city, "models/objects", a.file), target = resolve(out, `${id}.glb`), level = levelOf(a);
  let made = 0;
  try { made = statSync(file).mtimeMs; } catch { done.missing.push(id); continue; }
  list[id] = { file: `${id}.glb`, triangles: level?.triangles ?? null, license: a.license, author: a.author ?? null, source: a.source ?? null };
  try { if (statSync(target).mtimeMs >= Math.max(mine, made)) { done.kept += 1; continue; } } catch { /* not yet */ }
  const doc = await io.read(file), root = doc.getRoot(), nodes = root.listNodes(), names = new Set((a.tiers || []).map((t) => t.node));
  await doc.transform(dequantize());
  oneMesh(doc, id, nodes.find((n) => level && n.getName() === level.node) || null);
  for (const t of root.listTextures()) {
    const image = await loadImage(Buffer.from(t.getImage())), k = Math.min(1, PIXELS / Math.max(image.width, image.height)), w = Math.max(1, Math.round(image.width * k)), h = Math.max(1, Math.round(image.height * k));
    const canvas = createCanvas(w, h);
    canvas.getContext("2d").drawImage(image, 0, 0, w, h);
    t.setImage(new Uint8Array(canvas.toBuffer("image/png"))).setMimeType("image/png");
    if (t.getURI()) t.setURI(t.getURI().replace(/\.webp$/i, ".png"));
  }
  await doc.transform(prune());
  for (const ext of root.listExtensionsUsed()) if (PACKED.includes(ext.extensionName)) ext.dispose();
  await io.write(target, doc);
  done.written += 1;
}
if (!asked.length) writeFileSync(resolve(out, "goods.json"), JSON.stringify(list, null, 1));
console.log(JSON.stringify(done));
