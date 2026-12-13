// The shops' shelf units (docs/city/models/store/, drawn by docs/city/shelf-kit.mjs), made from
// Poly Haven's CC0 shelves:
//
//   node tools/dev/build_store_shelves.mjs --modules ~/Documents/Kerbside-object-lab-2026-11-13 \
//        --src <folder with steel_frame_shelves_01/ and steel_frame_shelves_03/ as Poly Haven's
//               1k glTF downloads> [--preview <folder for PNG pictures>]
//
// ``--modules``: a folder with node_modules/@gltf-transform/*, meshoptimizer and sharp (as
// scripts/build_city_objects.mjs). The wooden bookshelf is the one already vendored under
// docs/interior-assets/. Each model: its colour picture only (no normal or roughness maps), one
// material, stood on y 0 and centred, at its own size in metres, simplified to a few hundred
// triangles (its normals left out: split along every hard edge they kept the simplifier from joining
// faces, and a model without them is drawn flat-shaded by three's loader, as boards and steel are), its picture a 512 px WebP, meshopt-compressed. Writes the GLBs and models.json (the
// sizes, the heights of the shelf boards -- measured from the model: where its upward faces are --
// the sources and the licence).
import { createRequire } from "node:module";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { homedir } from "node:os";

const args = Object.fromEntries(process.argv.slice(2).reduce((out, a, i, all) => (a.startsWith("--") ? [...out, [a.slice(2), all[i + 1]]] : out), []));
const tilde = (p) => (p?.startsWith("~") ? join(homedir(), p.slice(1)) : p);
for (const k of ["modules", "src"]) if (!args[k]) throw new Error(`--${k} is needed`);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../.."), OUT = join(ROOT, "docs/city/models/store"), SRC = resolve(tilde(args.src));
const need = createRequire(join(resolve(tilde(args.modules)), "package.json"));
const load = async (name) => import(pathToFileURL(need.resolve(name)).href);
const { NodeIO } = await load("@gltf-transform/core");
const { ALL_EXTENSIONS } = await load("@gltf-transform/extensions");
const { dedup, flatten, getBounds, join: joinMeshes, meshopt, prune, simplify, textureCompress, weld } = await load("@gltf-transform/functions");
const { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } = await load("meshoptimizer");
const sharp = (await load("sharp")).default;
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;

//: ``height``: the model's own height (m, Poly Haven's dimensions) -- one file is stored ten times
//: its size. ``clean``: its picture lightened and greyed (the rack is a rusted, dusty one from a
//: lighthouse store: a shop's is the same rack kept clean).
const MODELS = [
  { id: "wall-shelf", asset: "steel_frame_shelves_01", name: "Steel Frame Shelves 01", authors: { "James Ray Cock": "All" }, file: join(SRC, "steel_frame_shelves_01/steel_frame_shelves_01_1k.gltf"), height: 2.14, tris: 620, role: "the shelf units down a shop's walls, across its back and in its stock room" },
  { id: "gondola", asset: "worn_metal_rack", name: "Worn Metal Rack", authors: { "Luca B": "All" }, file: join(SRC, "worn_metal_rack/worn_metal_rack_1k.gltf"), height: 1.9, tris: 700, clean: true, role: "the aisle units, open to both sides" },
  { id: "bookcase", asset: "wooden_bookshelf_worn", name: "Wooden Bookshelf Worn", authors: { "Ulan Cabanilla": "All" }, file: join(ROOT, "docs/interior-assets/wooden_bookshelf_worn/wooden_bookshelf_worn.gltf"), height: 2.063, tris: 700, role: "a bookshop's, a gift shop's and a gallery's shelves" },
];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const triangles = (doc) => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + ((p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3), 0), 0);

//: Every vertex through ``fn`` (after each node's own transform), the nodes then left plain.
function bake(doc, fn) {
  const scene = doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0], seen = new Set();
  for (const node of scene.listChildren()) {
    const m = node.getWorldMatrix(), mesh = node.getMesh();
    if (!mesh) continue;
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute("POSITION"); if (!pos || seen.has(pos)) continue; seen.add(pos);
      const v = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i += 1) { pos.getElement(i, v); pos.setElement(i, fn([m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]])); }
    }
  }
  for (const node of scene.listChildren()) { node.setTranslation([0, 0, 0]); node.setRotation([0, 0, 0, 1]); node.setScale([1, 1, 1]); }
  return scene;
}

//: The model's loose small parts taken out (rivets, bolt heads, labels' corners: each a few
//: triangles the simplifier cannot join to anything): every connected part under ``least`` m across.
function dropSmallParts(doc, least) {
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    const pos = p.getAttribute("POSITION"), ix = p.getIndices();
    if (!ix) continue;
    const n = pos.getCount(), parent = Int32Array.from({ length: n }, (_, i) => i);
    const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    // (Joined by place, not only by index: a part's faces split along a seam of its picture are one part.)
    const at = new Map(), v = [0, 0, 0];
    for (let i = 0; i < n; i += 1) { pos.getElement(i, v); const key = `${Math.round(v[0] * 2000)},${Math.round(v[1] * 2000)},${Math.round(v[2] * 2000)}`; if (at.has(key)) parent[find(i)] = find(at.get(key)); else at.set(key, i); }
    const list = Array.from(ix.getArray());
    for (let k = 0; k < list.length; k += 3) { parent[find(list[k])] = find(list[k + 1]); parent[find(list[k + 1])] = find(list[k + 2]); }
    const box = new Map();
    for (let i = 0; i < n; i += 1) { const r = find(i); pos.getElement(i, v); const b = box.get(r) || box.set(r, [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]).get(r); for (let a = 0; a < 3; a += 1) { b[a] = Math.min(b[a], v[a]); b[a + 3] = Math.max(b[a + 3], v[a]); } }
    const small = (r) => { const b = box.get(r); return Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) < least; };
    const kept = [];
    for (let k = 0; k < list.length; k += 3) if (!small(find(list[k]))) kept.push(list[k], list[k + 1], list[k + 2]);
    if (kept.length < list.length) ix.setArray(new Uint32Array(kept));
  }
}

//: The model's triangles as [[x, y, z, u, v] x 3].
function soup(doc) {
  const out = [];
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    const pos = p.getAttribute("POSITION"), uv = p.getAttribute("TEXCOORD_0"), ix = p.getIndices(), n = ix ? ix.getCount() : pos.getCount();
    const at = (k) => { const i = ix ? ix.getScalar(k) : k; return [...pos.getElement(i, [0, 0, 0]), ...(uv ? uv.getElement(i, [0, 0]) : [0, 0])]; };
    for (let k = 0; k < n; k += 3) out.push([at(k), at(k + 1), at(k + 2)]);
  }
  return out;
}

//: The heights of the boards things stand on: where the model's upward faces are (by area, in
//: 1 cm bands), each band holding at least ``share`` of the footprint.
function boardLevels(tris, size, share = 0.3) {
  const bands = new Map();
  for (const [a, b, c] of tris) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, L = Math.hypot(nx, ny, nz);
    if (!(L > 0) || ny / L < 0.9) continue;
    const y = Math.round(((a[1] + b[1] + c[1]) / 3) * 100);
    bands.set(y, (bands.get(y) || 0) + L / 2);
  }
  const foot = size[0] * size[2], ys = [...bands.keys()].sort((p, q) => p - q), out = [];
  for (const y of ys) {
    const area = (bands.get(y) || 0) + (bands.get(y - 1) || 0) + (bands.get(y + 1) || 0);
    if (area < foot * share) continue;
    if (out.length && y / 100 - out.at(-1) < 0.06) { if ((bands.get(y) || 0) > (bands.get(Math.round(out.at(-1) * 100)) || 0)) out[out.length - 1] = y / 100; continue; }
    out.push(y / 100);
  }
  return out;
}

//: A picture of the model (its triangles and its colour picture), looked at from ``yaw`` round it
//: and a little above: for a person to check the simplifying by eye.
async function picture(tris, image, path, yaw, pitch = 0.25) {
  const W = 560, H = 640, { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const view = ([x, y, z, u, v]) => { const x1 = x * cy - z * sy, z1 = x * sy + z * cy; return [x1, y * cp - z1 * sp, y * sp + z1 * cp, u, v]; };
  const P = tris.map((t) => t.map(view));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const t of P) for (const p of t) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const k = Math.min((W - 20) / (x1 - x0), (H - 20) / (y1 - y0)), px = (p) => [10 + (p[0] - x0) * k, H - 10 - (p[1] - y0) * k];
  const out = Buffer.alloc(W * H * 3, 235), depth = new Float32Array(W * H).fill(-Infinity);
  for (const t of P) {
    const [a, b, c] = t.map(px), area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9) continue;
    const n = (() => { const [p, q, r] = t; const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2]; const nz = ux * vy - uy * vx, L = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, nz) || 1; return Math.abs(nz) / L; })();
    const shade = 0.45 + 0.55 * n;
    for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y <= Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1]))); y += 1) for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x <= Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0]))); x += 1) {
      const w0 = ((b[0] - x) * (c[1] - y) - (b[1] - y) * (c[0] - x)) / area, w1 = ((c[0] - x) * (a[1] - y) - (c[1] - y) * (a[0] - x)) / area, w2 = 1 - w0 - w1;
      if (w0 < -0.001 || w1 < -0.001 || w2 < -0.001) continue;
      const z = w0 * t[0][2] + w1 * t[1][2] + w2 * t[2][2];
      if (z <= depth[y * W + x]) continue;
      depth[y * W + x] = z;
      const u = w0 * t[0][3] + w1 * t[1][3] + w2 * t[2][3], v = w0 * t[0][4] + w1 * t[1][4] + w2 * t[2][4];
      const tx = Math.min(info.width - 1, Math.max(0, Math.floor((u - Math.floor(u)) * info.width))), ty = Math.min(info.height - 1, Math.max(0, Math.floor((v - Math.floor(v)) * info.height)));
      for (let ch = 0; ch < 3; ch += 1) out[(y * W + x) * 3 + ch] = Math.round(data[(ty * info.width + tx) * info.channels + ch] * shade);
    }
  }
  await sharp(out, { raw: { width: W, height: H, channels: 3 } }).png().toFile(path);
}

mkdirSync(OUT, { recursive: true });
if (args.preview) mkdirSync(resolve(tilde(args.preview)), { recursive: true });
const record = { schema: "kerbside.store_models/1", note: "Shop shelf units (docs/city/shelf-kit.mjs), from Poly Haven's CC0 models: tools/dev/build_store_shelves.mjs.", models: {} };
for (const M of MODELS) {
  const doc = await io.read(M.file), root = doc.getRoot();
  // One material, its colour picture only.
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
    for (const sem of p.listSemantics()) if (!["POSITION", "TEXCOORD_0"].includes(sem)) p.setAttribute(sem, null);
  }
  for (const mat of root.listMaterials()) { mat.setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null).setEmissiveTexture(null).setRoughnessFactor(0.62).setMetallicFactor(0).setDoubleSided(true); }
  await doc.transform(prune(), flatten(), dedup());
  let scene = bake(doc, (v) => v), b = getBounds(scene);
  const k = M.height / (b.max[1] - b.min[1]), cx = (b.max[0] + b.min[0]) / 2, cz = (b.max[2] + b.min[2]) / 2, y0 = b.min[1];
  bake(doc, ([x, y, z]) => [(x - cx) * k, (y - y0) * k, (z - cz) * k]);
  const before = triangles(doc);
  await doc.transform(weld());
  dropSmallParts(doc, 0.05);
  await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, Math.max(0.01, M.tris / triangles(doc))), error: 0.012, lockBorder: false }));
  // (Simplifying stops at its error bound: harder passes where it is still over.)
  for (const error of [0.03, 0.06, 0.15]) if (triangles(doc) > M.tris * 1.2) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: Math.max(0.01, M.tris / triangles(doc)), error, lockBorder: false }));
  await doc.transform(joinMeshes(), prune(), dedup());
  if (root.listMaterials().length !== 1 || root.listTextures().length !== 1) throw new Error(`${M.id}: ${root.listMaterials().length} materials, ${root.listTextures().length} pictures`);
  scene = root.getDefaultScene() || root.listScenes()[0];
  b = getBounds(scene);
  const size = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]], tris = soup(doc);
  if (M.clean) for (const t of root.listTextures()) t.setImage(new Uint8Array(await sharp(t.getImage()).modulate({ saturation: 0.35 }).linear(1.55, 38).jpeg({ quality: 92 }).toBuffer())).setMimeType("image/jpeg");
  if (args.preview) for (const [tag, yaw] of [["front", 0], ["side", 0.7]]) await picture(tris, root.listTextures()[0].getImage(), join(resolve(tilde(args.preview)), `${M.id}-${tag}.png`), yaw);
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: "webp", resize: [512, 512], quality: 80 }), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  for (const node of root.listNodes()) if (node.getMesh()) node.setName(M.id);
  const file = `${M.id}.glb`;
  await io.write(join(OUT, file), doc);
  record.models[M.id] = {
    file, asset: M.asset, name: M.name, page: `https://polyhaven.com/a/${M.asset}`, authors: M.authors, license: "CC0-1.0", replaces: `store-room.mjs shelving boxes: ${M.role}`,
    triangles: Math.round(triangles(doc)), triangles_source: Math.round(before), size_m: size.map((x) => +x.toFixed(3)), levels_m: boardLevels(tris, size), texture_px: 512, bytes: statSync(join(OUT, file)).size, tool: "tools/dev/build_store_shelves.mjs (gltf-transform, meshoptimizer)",
  };
  console.log(M.id, JSON.stringify(record.models[M.id]));
}
writeFileSync(join(OUT, "models.json"), `${JSON.stringify(record, null, 1)}\n`);
