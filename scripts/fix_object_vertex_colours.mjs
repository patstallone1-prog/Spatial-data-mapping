// Object models whose vertex colours darken them (GLTFLoader multiplies COLOR_0 into the colour):
// imported with an ambient-occlusion bake in COLOR_0 (mean a quarter to a third of white), they
// read as near-black lumps on a shop's shelf (controls' inbox note, 2026-11-28). A model with a
// colour texture has COLOR_0 taken off (the texture is its colour); one without has it brought up
// so its brighter vertices are white (its shading kept, its darkness not).
//
//   node scripts/fix_object_vertex_colours.mjs --modules build/tools [docs/city/models/objects/<file>.glb ...]
//
// With no files: every object model with COLOR_0 under docs/city/models/objects.

import { createRequire } from "node:module";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const argv = process.argv.slice(2), mi = argv.indexOf("--modules");
if (mi < 0) throw new Error("--modules is needed");
const modules = argv[mi + 1], files = argv.filter((_, i) => i !== mi && i !== mi + 1);
const need = createRequire(join(resolve(modules), "package.json"));
const load = async (name) => import(pathToFileURL(need.resolve(name)).href);
const { NodeIO } = await load("@gltf-transform/core");
const { ALL_EXTENSIONS } = await load("@gltf-transform/extensions");
const { meshopt } = await load("@gltf-transform/functions");
const { MeshoptEncoder, MeshoptDecoder } = await load("meshoptimizer");
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });

//: The least a vertex-coloured model is brought up to on the whole (linear: about sRGB 0.77).
const LIFT_TO = 0.55;
const ROOT = resolve(new URL("..", import.meta.url).pathname), DIR = join(ROOT, "docs/city/models/objects");
const list = files.length ? files.map((f) => resolve(f)) : readdirSync(DIR).filter((f) => f.endsWith(".glb")).map((f) => join(DIR, f));
for (const file of list) {
  const doc = await io.read(file);
  let changed = 0, mean = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const C = prim.getAttribute("COLOR_0");
    if (!C) continue;
    const textured = Boolean(prim.getMaterial()?.getBaseColorTexture());
    const n = C.getCount(), size = C.getElementSize(), el = new Array(size).fill(0), lum = new Float32Array(n);
    for (let i = 0; i < n; i += 1) { C.getElement(i, el); lum[i] = Math.max(el[0], el[1], el[2]); mean += (el[0] + el[1] + el[2]) / 3 / n; }
    if (textured) { prim.setAttribute("COLOR_0", null); changed += 1; continue; }
    // Brought up so the brightest fiftieth are white, and the colour on the whole (its brightest
    // channel, linear) at least LIFT_TO -- never more than three times as bright.
    const top = Float32Array.from(lum).sort()[Math.floor(n * 0.98)] || 1, avg = lum.reduce((s, x) => s + x, 0) / n;
    const k = Math.min(3, Math.max(1, 1 / Math.max(0.05, top), LIFT_TO / Math.max(0.05, avg)));
    const out = new Float32Array(n * size);
    for (let i = 0; i < n; i += 1) { C.getElement(i, el); for (let c = 0; c < size; c += 1) out[i * size + c] = c < 3 ? Math.min(1, el[c] * k) : el[c]; }
    prim.setAttribute("COLOR_0", doc.createAccessor().setType(C.getType()).setArray(out).setBuffer(C.getBuffer()));
    changed += 1;
  }
  if (!changed) continue;
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  await io.write(file, doc);
  console.log(file.replace(`${ROOT}/`, ""), `${changed} primitive(s), mean colour was ${(mean / changed).toFixed(2)}`);
}
