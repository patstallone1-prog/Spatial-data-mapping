// The page's models as Unreal can read them: meshopt unpacked, positions and uvs as plain
// floats, WebP pictures as PNG. (The page's own GLBs are compressed for the web --
// EXT_meshopt_compression, KHR_mesh_quantization, EXT_texture_webp -- and Unreal's glTF importer
// reads none of the three: every vehicle came in with no meshes.)
//
// What is black in a car's `metal` part is taken out of it as a part of its own (blackOutOfMetal), and
// so is what a one-part model does not paint: its tyres, trim and lamps (unpaintedOut).
//
//   node tools/unreal/unpack_models.mjs <out dir> <model.glb> [<model.glb> ...]
//
// The clear covers over a car's headlamps are its lamps (car_lenses.mjs), a car with none is given the
// page's (car_lamps.mjs), and the road does not show through its wheel arches (car_wells.mjs).
//
// A car's wheels are parts of their own too, to turn (car_wheels.mjs), and beside each car is a
// <its name>.json: {plates: [[x, y, z, 1 at the front], ...], wheels: {part: [hub x, y, z, radius]}},
// where its number plates go and what its wheels turn about, metres.
//
// The rest of it is cut into triangles small enough to be bent by a crash (car_fine.mjs; KERBSIDE_UNCUT=1 leaves it as it came).
//
// A bicycle's six parts are put together (bike_parts.mjs): the page places each about its own pivot.
//
// Each is written to <out dir>/<its file name>, skipped when that is newer than its source and
// than these scripts and the page's vehicles.mjs, which finds the wheels.
// Prints one JSON line: {written, kept}.

import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize } from "@gltf-transform/functions";
import { MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";
import { readCar, wheelsOut } from "./car_wheels.mjs";
import { bikeTogether, colourAll } from "./bike_parts.mjs";
import { lensesOut } from "./car_lenses.mjs";
import { wellsIn } from "./car_wells.mjs";
import { lampsIn } from "./car_lamps.mjs";
import { finer } from "./car_fine.mjs";
import { bitsRight } from "./car_bits.mjs";
import { facesOut } from "./car_sides.mjs";
import { RIMS, rimOf, rimsIn } from "./car_rims.mjs";

const [out, ...files] = process.argv.slice(2);
if (!out || !files.length) {
  console.error("usage: node tools/unreal/unpack_models.mjs <out dir> <model.glb> ...");
  process.exit(2);
}
mkdirSync(out, { recursive: true });
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const done = { written: 0, kept: 0 };
const here = fileURLToPath(import.meta.url);
const mine = Math.max(...[here, resolve(here, "../car_wheels.mjs"), resolve(here, "../car_lenses.mjs"), resolve(here, "../car_wells.mjs"), resolve(here, "../car_lamps.mjs"), resolve(here, "../car_fine.mjs"), resolve(here, "../car_sides.mjs"), resolve(here, "../car_rims.mjs"), resolve(here, "../car_bits.mjs"), resolve(here, "../../../docs/city/car-splits.mjs"), resolve(here, "../bike_parts.mjs"), resolve(here, "../../../docs/city/vehicles.mjs")].map((f) => statSync(f).mtimeMs));
//: Which model each file is, and its size (live_models.json).
const known = new Map(Object.entries(JSON.parse(readFileSync(resolve(here, "../live_models.json"), "utf8")).models).map(([id, m]) => [basename(m.file), { id, dims: m.dims }]));

//: A triangle of `metal` darker than this is not metal.
const BLACK = 0.2;
//: The black triangles of each `metal` part, as a part of their own: the pickup's tyres came in the
//: same part as its rims, told apart by their colour alone, and drawn as polished metal black
//: rubber shows the sky -- white tyres. They are its tyres where the car has no `tyre` part, else
//: black trim. The corners are shared; only the lists of triangles are split.
function blackOutOfMetal(doc) {
  const root = doc.getRoot(), named = (name) => root.listMaterials().some((m) => m.getName() === name);
  const kind = named("tyre") ? "trim-black" : "tyre-black";
  let material = null;
  for (const mesh of root.listMeshes()) for (const part of mesh.listPrimitives()) {
    const colour = part.getAttribute("COLOR_0"), index = part.getIndices();
    if (part.getMaterial()?.getName() !== "metal" || !colour || !index) continue;
    const black = [], rest = [], v = [];
    for (let k = 0; k + 2 < index.getCount(); k += 3) {
      const ids = [0, 1, 2].map((j) => index.getScalar(k + j));
      let sum = 0;
      for (const id of ids) { colour.getElement(id, v); sum += v[0] + v[1] + v[2]; }
      (sum / 9 < BLACK ? black : rest).push(...ids);
    }
    if (!black.length || !rest.length) continue;
    material ||= part.getMaterial().clone().setName(kind);
    const list = (ids) => doc.createAccessor().setType("SCALAR").setBuffer(index.getBuffer()).setArray(new Uint32Array(ids));
    mesh.addPrimitive(part.clone().setIndices(list(black)).setMaterial(material));
    part.setIndices(list(rest));
  }
}
//: A model in one part says which corners take the car's paint (`_PAINT` 1), which the page's shader
//: reads and Unreal cannot: a white delivery truck had white tyres under a clear coat, a red one red
//: ones. What takes none is taken out by its colour: rubber and black trim (the model's flat grey is
//: brought down to rubber's own), a lamp's red or amber, the rest plain trim.
const RUBBER = 0.35;
function unpaintedOut(doc) {
  const root = doc.getRoot(), made = new Map();
  const kindOf = (name, r, g, b) => ((r + g + b) / 3 < BLACK && Math.max(r, g, b) - Math.min(r, g, b) < 0.1 ? "tyre-black" : name === "body" && r > 0.45 && b < r * 0.4 && g < r * 0.65 ? "lamp" : "trim");
  for (const mesh of root.listMeshes()) for (const part of mesh.listPrimitives()) {
    const paint = part.getAttribute("_PAINT"), colour = part.getAttribute("COLOR_0"), index = part.getIndices();
    if (!paint || !colour || !index) continue;
    const lists = new Map([["paint", []]]), v = [];
    for (let k = 0; k + 2 < index.getCount(); k += 3) {
      const ids = [0, 1, 2].map((j) => index.getScalar(k + j));
      const c = [0, 0, 0];
      let on = 0;
      for (const id of ids) { colour.getElement(id, v); for (let j = 0; j < 3; j += 1) c[j] += v[j] / 3; on += paint.getScalar(id) / 3; }
      const kind = on > 0.5 ? "paint" : kindOf(part.getMaterial().getName(), ...c);
      if (!lists.has(kind)) lists.set(kind, []);
      lists.get(kind).push(...ids);
    }
    if (lists.size === 1) continue;
    for (const id of new Set(lists.get("tyre-black") || [])) { colour.getElement(id, v); colour.setElement(id, v.map((q, j) => (j < 3 ? Math.min(q, Math.max(0.02, q * RUBBER)) : q))); }
    const list = (ids) => doc.createAccessor().setType("SCALAR").setBuffer(index.getBuffer()).setArray(new Uint32Array(ids));
    const base = part.getMaterial();
    for (const [kind, ids] of lists) {
      if (kind === "paint" || !ids.length) continue;
      const key = `${base.getName()}|${kind}`;
      if (!made.has(key)) made.set(key, base.clone().setName(kind));
      mesh.addPrimitive(part.clone().setIndices(list(ids)).setMaterial(made.get(key)));
    }
    if (lists.get("paint").length) part.setIndices(list(lists.get("paint"))); else part.dispose();
  }
}
//: What a car's own picture shows at a place of its nose, for a lamp that is only painted on (the Jeep's): null without a picture.
async function pictured(doc) {
  const T = [], v = [];
  for (const node of doc.getRoot().listNodes()) for (const part of node.getMesh()?.listPrimitives() || []) {
    const map = part.getMaterial()?.getBaseColorTexture(), U = part.getAttribute("TEXCOORD_0"), P = part.getAttribute("POSITION"), ix = part.getIndices(); if (!map || !U || !ix) continue;
    const { data, info } = await sharp(Buffer.from(map.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), m = node.getWorldMatrix();
    for (let k = 0; k + 2 < ix.getCount(); k += 3) { const ids = [0, 1, 2].map((j) => ix.getScalar(k + j)); T.push({ p: ids.map((i) => { P.getElement(i, v); return [0, 1, 2].map((c) => m[c] * v[0] + m[4 + c] * v[1] + m[8 + c] * v[2] + m[12 + c]); }), uv: ids.map((i) => { U.getElement(i, v); return [v[0], v[1]]; }), data, info }); }
  }
  if (!T.length) return null;
  return (x, y, end) => {
    let best = null;
    for (const t of T) { const [a, b, c] = t.p, d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(d) < 1e-12) continue; const u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / d, w = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / d; if (u < 0 || w < 0 || u + w > 1) continue; const z = a[2] + u * (b[2] - a[2]) + w * (c[2] - a[2]); if (!best || z * end > best.z * end) best = { z, t, u, w }; }
    if (!best) return null; const { t, u, w } = best, at = [0, 1].map((i) => t.uv[0][i] * (1 - u - w) + t.uv[1][i] * u + t.uv[2][i] * w), px = Math.floor((at[0] - Math.floor(at[0])) * t.info.width), py = Math.floor((at[1] - Math.floor(at[1])) * t.info.height), o = (py * t.info.width + px) * 4;
    const c = [0, 1, 2].map((i) => (t.data[o + i] / 255) ** 2.2), g = (c[0] + c[1] + c[2]) / 3; return [...c.map((q) => Math.min(1, 0.03 + 0.5 * (q + g))), 1];
  };
}
//: The wheel another of our cars lends (car_rims.mjs).
const lent = new Map();
async function donor(id) {
  if (!lent.has(id)) { const m = JSON.parse(readFileSync(resolve(here, "../live_models.json"), "utf8")).models[id], doc = await io.read(resolve(here, "../../..", m.file)); await doc.transform(dequantize()); const w = wheelsOut(doc, readCar(doc, id, m.dims)); lent.set(id, await rimOf(doc, w.at.wheel_front_left)); }
  return lent.get(id);
}
for (const file of files) {
  const target = resolve(out, basename(file));
  try { if (statSync(target).mtimeMs >= Math.max(mine, statSync(file).mtimeMs)) { done.kept += 1; continue; } } catch { /* not yet */ }
  const doc = await io.read(file);
  await doc.transform(dequantize());
  const model = known.get(basename(file)), car = model && model.id !== "bike" ? readCar(doc, model.id, model.dims) : null;
  blackOutOfMetal(doc);
  unpaintedOut(doc);
  if (model?.id === "bike") writeFileSync(target.replace(/\.glb$/, ".json"), JSON.stringify({ plates: [], wheels: bikeTogether(doc) }));
  if (car) {
    (done.lenses ||= {})[model.id] = lensesOut(doc);
    (done.lamps ||= {})[model.id] = lampsIn(doc, model.id, await pictured(doc));
    const wheels = wheelsOut(doc, car);
    if (RIMS[model.id]) (done.rims ||= {})[model.id] = rimsIn(doc, wheels.at, await donor(RIMS[model.id].of));
    (done.bits ||= {})[model.id] = bitsRight(doc, model.id);
    (done.faces ||= {})[model.id] = facesOut(doc, Object.values(wheels.at));
    (done.wells ||= {})[model.id] = wellsIn(doc, Object.values(wheels.at));
    (done.wheels ||= {})[model.id] = wheels.triangles;
    if (!process.env.KERBSIDE_UNCUT) (done.finer ||= {})[model.id] = finer(doc, Object.keys(wheels.at), Math.max(...model.dims));
    writeFileSync(target.replace(/\.glb$/, ".json"), JSON.stringify({ plates: car.plates, wheels: wheels.at }));
  }
  colourAll(doc);
  for (const texture of doc.getRoot().listTextures()) {
    if (texture.getMimeType() !== "image/webp") continue;
    // (Not through a canvas: that has every color times its see-through, and the Jeep's picture keeps its paint in there. What is not painted, glass and
    // rubber and lamps, came back in steps of 32: ragged windows, blotched mirrors.)
    texture.setImage(new Uint8Array(await sharp(Buffer.from(texture.getImage())).png().toBuffer())).setMimeType("image/png");
    if (texture.getURI()) texture.setURI(texture.getURI().replace(/\.webp$/i, ".png"));
  }
  for (const ext of doc.getRoot().listExtensionsUsed()) {
    if (["EXT_meshopt_compression", "KHR_mesh_quantization", "EXT_texture_webp"].includes(ext.extensionName)) ext.dispose();
  }
  await io.write(target, doc);
  done.written += 1;
}
console.log(JSON.stringify(done));
