// One Objaverse object made ready for the interiors' library (objaverse_library.py fetch):
//   node normalize_glb.mjs in.glb out.glb --size w,h,d --rot RADIANS [--tris N] [--tex PX]
// (``--rot``: the turn about +y, counter-clockwise seen from above; objaverse_library.py passes minus
// Holodeck's pose_z_rot_angle, which measured right on every turned seat: its back at -z.)
// Its scene flattened; turned about the vertical by Holodeck's annotated angle (so its front faces
// +z, the furnisher's convention: a holder's front is its +z); scaled uniformly so its height is the
// annotated height (and its plan the annotated plan, as near as one scale allows); stood on y = 0
// and centred on x and z; simplified to at most N triangles; its meshes joined by material; its
// textures WebP, at most PX square; positions quantized. Prints one line of JSON: the result's
// size, triangles and bytes, and how its seat or bed's back lay (``back``: -1 at -z, as wanted).
import { readFileSync, statSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, flatten, getBounds, join, prune, quantize, simplify, textureCompress, weld } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const args = process.argv.slice(2), [inPath, outPath] = args;
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const [W, H, D] = opt("size", "1,1,1").split(",").map(Number), rot = Number(opt("rot", "0")), tris = Number(opt("tris", "20000")), tex = Number(opt("tex", "1024"));

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inPath);
const root = doc.getRoot(), scene = root.getDefaultScene() || root.listScenes()[0];
if (root.listExtensionsUsed().some((e) => e.extensionName === "KHR_draco_mesh_compression")) throw new Error("draco-compressed: skipped");
await doc.transform(flatten(), dedup(), weld());

// Bake every node's world transform into its mesh's vertices, then put one turn and one scale on all.
const count = () => root.listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + ((p.getIndices()?.getCount() ?? p.getAttribute("POSITION")?.getCount() ?? 0) / 3), 0), 0);
function bake(fn) {
  const seen = new Set();
  for (const node of scene.listChildren()) {
    const m = node.getWorldMatrix(), mesh = node.getMesh();
    if (!mesh) continue;
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute("POSITION"); if (!pos || seen.has(pos)) continue; seen.add(pos);
      const nrm = p.getAttribute("NORMAL"), v = [0, 0, 0], n = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i += 1) {
        pos.getElement(i, v);
        const x = m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], y = m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], z = m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14];
        pos.setElement(i, fn([x, y, z], false));
        if (nrm && !seen.has(nrm)) { nrm.getElement(i, n); const a = [m[0] * n[0] + m[4] * n[1] + m[8] * n[2], m[1] * n[0] + m[5] * n[1] + m[9] * n[2], m[2] * n[0] + m[6] * n[1] + m[10] * n[2]]; const r = fn(a, true), L = Math.hypot(...r) || 1; nrm.setElement(i, r.map((q) => q / L)); }
      }
      if (nrm) seen.add(nrm);
    }
  }
  for (const node of scene.listChildren()) { node.setTranslation([0, 0, 0]); node.setRotation([0, 0, 0, 1]); node.setScale([1, 1, 1]); }
}
const c = Math.cos(rot), s = Math.sin(rot);
bake(([x, y, z]) => [c * x + s * z, y, -s * x + c * z]);
let b = getBounds(scene);
const ext = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
// One scale: the height where it is a standing thing; for a flat one (a rug, a picture lying on
// its face) its longest plan side.
const flat = H < 0.06 || ext[1] < 0.02;
const k = flat ? Math.max(W, D) / Math.max(ext[0], ext[2], 1e-6) : H / Math.max(ext[1], 1e-6);
const cx = (b.max[0] + b.min[0]) / 2, cz = (b.max[2] + b.min[2]) / 2, y0 = b.min[1];
bake(([x, y, z], dir) => (dir ? [x, y, z] : [(x - cx) * k, (y - y0) * k, (z - cz) * k]));

// Where a seat's or a bed's back is: the mean z of its top quarter (the furnisher wants it at -z).
b = getBounds(scene);
let sum = 0, n = 0;
const cut = b.min[1] + (b.max[1] - b.min[1]) * 0.75;
for (const node of scene.listChildren()) for (const p of node.getMesh()?.listPrimitives() || []) {
  const pos = p.getAttribute("POSITION"), v = [0, 0, 0];
  for (let i = 0; i < pos.getCount(); i += Math.max(1, Math.floor(pos.getCount() / 3000))) { pos.getElement(i, v); if (v[1] >= cut) { sum += v[2]; n += 1; } }
}
const depth = b.max[2] - b.min[2], back = n && Math.abs(sum / n) > 0.04 * depth ? Math.sign(sum / n) : 0;

const before = count();
if (before > tris) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.max(0.01, tris / before), error: 0.01, lockBorder: false }));
await doc.transform(join(), textureCompress({ encoder: sharp, targetFormat: "webp", resize: [tex, tex], quality: 82 }), prune(), dedup(), quantize());
// (Simplifying stops at its error bound: a second, harder pass where it is still over.)
if (count() > tris * 1.15) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.max(0.01, tris / count()), error: 0.05 }));
await io.write(outPath, doc);
b = getBounds(doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0]);
const size = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]].map((x) => +x.toFixed(3));
console.log(JSON.stringify({ size_m: size, triangles: Math.round(count()), triangles_in: Math.round(before), bytes: statSync(outPath).size, back, in_bytes: readFileSync(inPath).length }));
