// Independently decode final GLBs, including indexed/welded output, before UE import.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { usableTriangle } from "./geometry.mjs";
import { coplanarOverlaps } from "./ground_layers.mjs";

//: Also, per tile: what still lies within 2 cm of another surface in Unreal's main pass (the
//: z-fighting that remains), and per surface its meshes, triangles and vertices, for
//: compare_exports.mjs. Paint the export sends into the ground RVT is not drawn in the main pass.
//: How a tile mesh is drawn in Unreal: ground reads the RVT only where it writes into it (vertex
//: alpha 1, and not a surface the tile lists as a non-writer); covered ground draws its own
//: colour and can still fight, so it is audited as an ordinary surface.
function asDrawn(mesh, surface, role, nonWriters) {
  const position = mesh.geometry.getAttribute("position").array, index = mesh.geometry.index?.array || null;
  if (role !== "ground") return [{ surface, role, position, index }];
  if (nonWriters.includes(surface)) return [{ surface, role: null, position, index }];
  const colour = mesh.geometry.getAttribute("color");
  if (!colour || colour.itemSize < 4) return [{ surface, role, position, index }];
  const writes = [], own = [], count = index ? index.length : position.length / 3;
  for (let i = 0; i < count; i += 3) (colour.getW(index ? index[i] : i) >= 0.5 ? writes : own).push(i);
  const take = (list) => {
    const out = new Float32Array(list.length * 9);
    list.forEach((i, k) => { for (let v = 0; v < 3; v += 1) { const at = (index ? index[i + v] : i + v) * 3; out.set(position.subarray(at, at + 3), k * 9 + v * 3); } });
    return out;
  };
  return [{ surface, role, position: take(writes), index: null }, { surface: `${surface} (covered)`, role: null, position: take(own), index: null }];
}

export async function auditManifest(path, { coplanar = true } = {}) {
  const root = dirname(resolve(path));
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  if (!manifest.tiles?.length) throw new Error("Empty export");
  const results = [];
  for (const tile of manifest.tiles) {
    const file = resolve(root, tile.file);
    if (!file.startsWith(root + "/")) throw new Error("Tile escapes export directory");
    const bytes = readFileSync(file);
    if (bytes.length !== tile.bytes || createHash("sha256").update(bytes).digest("hex") !== tile.sha256)
      throw new Error(`Hash/size mismatch: ${file}`);
    const model = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
    let triangles = 0, degenerate = 0, duplicate = 0, meshes = 0;
    const surfaces = {}, drawn = [];
    const roles = manifest.ground_layers?.surfaces || {};
    model.scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      meshes += 1;
      const surface = mesh.material?.name || mesh.name;
      const stat = surfaces[surface] || (surfaces[surface] = { meshes: 0, triangles: 0, vertices: 0 });
      stat.meshes += 1;
      stat.vertices += mesh.geometry.getAttribute("position").count;
      stat.triangles += (mesh.geometry.index ? mesh.geometry.index.count : mesh.geometry.getAttribute("position").count) / 3;
      if (coplanar) drawn.push(...asDrawn(mesh, surface, roles[surface]?.layer || null, tile.rvt_non_writers || []));
      const pos = mesh.geometry.getAttribute("position"), index = mesh.geometry.index;
      const count = index ? index.count : pos.count;
      if (count % 3) throw new Error("Partial triangle in GLB");
      const at = i => index ? index.getX(i) : i;
      const indexed = {getX:i=>pos.getX(at(i)), getY:i=>pos.getY(at(i)), getZ:i=>pos.getZ(at(i))};
      const faces = new Set();
      for (let i = 0; i < count; i += 3) {
        triangles += 1;
        if (!usableTriangle(indexed, i)) degenerate += 1;
        const a = at(i), b = at(i + 1), c = at(i + 2);
        const key = a <= b && a <= c ? `${a},${b},${c}` : b <= c ? `${b},${c},${a}` : `${c},${a},${b}`;
        if (faces.has(key)) duplicate += 1;
        faces.add(key);
      }
    });
    if (triangles !== tile.triangles) throw new Error(`Triangle count mismatch: ${tile.file}`);
    const overlap = coplanar ? coplanarOverlaps(drawn) : null;
    results.push({file: tile.file, meshes, triangles, degenerate, duplicate, bytes: tile.bytes, surfaces,
                  coplanar: overlap && { risk_m2: overlap.risk_m2, resolved_m2: overlap.resolved_m2, top: overlap.pairs.slice(0, 8) }});
    if (degenerate) throw new Error(`Final GLB has ${degenerate} zero-area triangles: ${tile.file}`);
    if (duplicate) throw new Error(`Final GLB has ${duplicate} identical indexed faces: ${tile.file}`);
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  auditManifest(process.argv[2]).then(results => console.log(JSON.stringify(results, null, 2)))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
