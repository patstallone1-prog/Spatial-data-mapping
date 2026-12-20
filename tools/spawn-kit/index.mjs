// Writes the library's two indexes from the files built (library.mjs): docs/city/models/spawn/
// models.json and docs/interior-assets/spawn/library.json -- each model's piece, size, triangles
// near and far, and where it came from.
//
//   SPAWN_KIT_MODULES=<node_modules dir> node index.mjs <repo docs dir>
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { LIBRARY } from "./library.mjs";

const docs = process.argv[2];
const require = createRequire(path.join(process.env.SPAWN_KIT_MODULES, "x.js"));
const { NodeIO } = require("@gltf-transform/core");
const { ALL_EXTENSIONS } = require("@gltf-transform/extensions");
const { MeshoptDecoder } = require("meshoptimizer");
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
async function triangles(file) {
  if (!fs.existsSync(file)) return null;
  const doc = await io.read(file);
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) n += (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3;
  return n;
}
const SOURCE = { url: "https://www.spawn.co/", note: "Made in the owner's own Spawn world; Spawn's terms assign what is made there to its owner. Translated to glTF by tools/spawn-kit (Kerbside's own builder; none of Spawn's library)." };
const out = { street: {}, interior: {} };
for (const [name, piece, thing, size, where] of LIBRARY) {
  const dir = path.join(docs, where === "street" ? "city/models/spawn" : "interior-assets/spawn");
  const near = await triangles(path.join(dir, `${name}.glb`));
  if (near === null) continue;
  const far = await triangles(path.join(dir, `${name}-far.glb`));
  out[where][name] = { file: `${name}.glb`, far_file: far === null ? null : `${name}-far.glb`, piece, thing, size_m: size,
    triangles: near, far_triangles: far, license: "owner's content", source: SOURCE.url, source_note: SOURCE.note };
}
const write = (file, models) => fs.writeFileSync(file, JSON.stringify({ schema: "kerbside.spawn_models/1", models }, null, 1) + "\n");
write(path.join(docs, "city/models/spawn/models.json"), out.street);
write(path.join(docs, "interior-assets/spawn/library.json"), out.interior);
console.log(Object.keys(out.street).length, "street,", Object.keys(out.interior).length, "interior");
