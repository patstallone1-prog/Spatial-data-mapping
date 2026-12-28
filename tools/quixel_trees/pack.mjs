// The Megascans street trees packed for the page (docs/189-megascans-trees.md):
//
//   node tools/quixel_trees/pack.mjs --kit <kit.py's folder> --out <folder> --modules <folder with node_modules>
//
// Out comes one folder: far.glb (every form's distant drawing, loaded before the ground is built),
// <kit>.glb (its near drawings, fetched the first time a tree of it is near), the kit's pictures
// (WebP) and trees.json, which says what each form is, how tall and wide it grew, and which Quixel
// tree it came from. The files hold Quixel scans: they go to the store, never into this repository.

import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

//: Pictures' sizes (px): a leaf atlas, its relief, the bark and its relief.
export const SIZES = { leaf: 1024, leafNormal: 512, bark: 512, barkNormal: 256 };
async function main() {
  const args = Object.fromEntries(process.argv.slice(2).reduce((o, a, i, all) => (a.startsWith("--") ? [...o, [a.slice(2), all[i + 1]]] : o), []));
  for (const k of ["kit", "out", "modules"]) if (!args[k]) throw new Error(`--${k} is needed`);
  const KIT = resolve(args.kit), OUT = resolve(args.out), need = createRequire(join(resolve(args.modules), "package.json"));
  const load = async (name) => import(pathToFileURL(need.resolve(name)).href);
  const { NodeIO, Document } = await load("@gltf-transform/core");
  const { ALL_EXTENSIONS } = await load("@gltf-transform/extensions");
  const { meshopt, weld } = await load("@gltf-transform/functions");
  const { MeshoptEncoder, MeshoptDecoder } = await load("meshoptimizer");
  const sharp = (await load("sharp")).default;
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
  const sources = JSON.parse(readFileSync(new URL("./sources.json", import.meta.url)));
  mkdirSync(OUT, { recursive: true });
  const write = async (doc, file) => { await doc.transform(weld(), meshopt({ encoder: MeshoptEncoder, level: "medium" })); await io.write(join(OUT, file), doc); return statSync(join(OUT, file)).size; };
  const add = (doc, buffer, scene, name, g) => {
    const acc = (array, type, norm = false) => doc.createAccessor().setType(type).setArray(array).setNormalized(norm).setBuffer(buffer);
    const prim = doc.createPrimitive().setAttribute("POSITION", acc(g.position, "VEC3")).setAttribute("NORMAL", acc(g.normal, "VEC3"))
      .setAttribute("TEXCOORD_0", acc(g.uv, "VEC2")).setAttribute("COLOR_0", acc(g.color, g.colorSize === 4 ? "VEC4" : "VEC3", !(g.color instanceof Float32Array))).setIndices(acc(g.index, "SCALAR"));
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  };
  const far = new Document(), farBuffer = far.createBuffer(), farScene = far.createScene();
  const index = { basis: "Quixel Megascans and Megaplants (Fab Standard License), cut into street trees by tools/quixel_trees (docs/189-megascans-trees.md)", kits: {} };
  for (const [id, source] of Object.entries(sources)) {
    if (!existsSync(join(KIT, `${id}.glb`))) { console.log(id, "not made yet"); continue; }
    const report = JSON.parse(readFileSync(join(KIT, `${id}.json`))), parts = new Map();
    for (const mesh of (await io.read(join(KIT, `${id}.glb`))).getRoot().listMeshes()) {
      const p = mesh.listPrimitives()[0], get = (n) => p.getAttribute(n);
      parts.set(mesh.getName(), { position: get("POSITION").getArray(), normal: get("NORMAL").getArray(), uv: get("TEXCOORD_0").getArray(),
        color: get("COLOR_0").getArray(), colorSize: get("COLOR_0").getElementSize(), index: Uint32Array.from(p.getIndices().getArray()) });
    }
    const near = new Document(), buffer = near.createBuffer(), scene = near.createScene(), forms = {};
    for (const [form, r] of Object.entries(report)) {
      const g = (tier, part) => parts.get(`${form}:${tier}:${part}`);
      for (const part of ["bark", "leaves"]) add(near, buffer, scene, `${form}__${part}`, g("near", part));
      for (const part of ["bark", "leaves"]) add(far, farBuffer, farScene, `${id}__${form}__${part}`, g("far", part));
      const T = r.tris;
      forms[form] = { height_m: r.height, width_m: r.width, clear_m: r.clear, near: T["near:leaves"] + T["near:bark"], far: T["far:leaves"] + T["far:bark"] };
    }
    const bytes = { near: await write(near, `${id}.glb`) };
    // No corner of the leaf atlas is wholly clear: a WebP drops the colour under a clear pixel, and
    // the leaves' edges would go dark with it.
    const { data, info } = await sharp(join(KIT, `${id}_leaf.png`)).resize(SIZES.leaf, SIZES.leaf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 3; i < data.length; i += 4) data[i] = Math.max(2, data[i]);
    const mean = [...(await sharp(join(KIT, `${id}_bark.jpg`)).resize(1, 1, { fit: "fill" }).removeAlpha().raw().toBuffer()).subarray(0, 3)];
    const save = async (image, name, q) => { await image.webp(q).toFile(join(OUT, name)); return statSync(join(OUT, name)).size; };
    bytes.leaf = await save(sharp(data, { raw: info }), `${id}-leaf.webp`, { quality: 90, alphaQuality: 95, smartSubsample: true });
    bytes.leafNormal = await save(sharp(join(KIT, `${id}_leaf_n.png`)).resize(SIZES.leafNormal, SIZES.leafNormal), `${id}-leaf-n.webp`, { quality: 82 });
    bytes.bark = await save(sharp(join(KIT, `${id}_bark.jpg`)).resize(SIZES.bark, SIZES.bark), `${id}-bark.webp`, { quality: 80 });
    bytes.barkNormal = await save(sharp(join(KIT, `${id}_bark_n.jpg`)).resize(SIZES.barkNormal, SIZES.barkNormal), `${id}-bark-n.webp`, { quality: 82 });
    index.kits[id] = { quixel: source.tree, quixel_species: source.species, ...(source.leaves ? { leaves: source.leaves } : {}), ...(source.built ? { built: source.built } : {}),
      source: source.id ? `https://www.fab.com/listings/${source.id}` : `Quixel Megascans ${source.scan}`, license: "Fab Standard License", bark_colour: mean, forms, bytes };
    console.log(id, Object.keys(forms).length, "forms", JSON.stringify(bytes));
  }
  index.far_bytes = await write(far, "far.glb");
  writeFileSync(join(OUT, "trees.json"), JSON.stringify(index));
  console.log("far.glb", index.far_bytes);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
