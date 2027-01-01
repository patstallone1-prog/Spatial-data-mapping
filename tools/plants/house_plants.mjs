// The potted plants of shops and homes, put together from scans and models that are in the repository already: one
// file with one picture, so a room's plants are one material (docs/inferred-interiors/house-plants.mjs says which
// one stands where, and how large).
//
//   NODE_PATH=<a tree's tools/unreal/node_modules> node tools/plants/house_plants.mjs <repository> <out.glb>
//
// The owner, 1 January 2027: "make sure none of the decorative bushes in stores are those single shape green blobs
// but are all actual bushes". Nothing is shaped here: leaves are taken over as they are, the pot is thinned.

import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

//: node in the file: where its faces come from, which of that file's nodes, and the picture it wears (none: its own vertex colours).
const PLANTS = [
  ["fern-0", "city/models/plants/fern.glb", "v0", "fern"], ["fern-1", "city/models/plants/fern.glb", "v1", "fern"],
  ["fern-2", "city/models/plants/fern.glb", "v2", "fern"], ["fern-3", "city/models/plants/fern.glb", "v3", "fern"],
  ["gazania-0", "city/models/plants/gazania.glb", "v3", "gazania"], ["ursinia-0", "city/models/plants/ursinia.glb", "v1", "ursinia"],
  ["ursinia-1", "city/models/plants/ursinia.glb", "v3", "ursinia"], ["empodium-0", "city/models/plants/empodium.glb", "v3", "empodium"],
  ["lavender-0", "city/models/plants/lavender.glb", "v0"], ["lavender-1", "city/models/plants/lavender.glb", "v1"],
  ["hydrangea-0", "city/models/plants/hydrangea-pink.glb", "v0"], ["hydrangea-1", "city/models/plants/hydrangea-blue.glb", "v1"],
  ["dracaena-0", "interior-assets/spawn/trades/plant-0.glb", 1], ["dracaena-1", "interior-assets/spawn/trades/plant-1.glb", 1], ["dracaena-2", "interior-assets/spawn/trades/plant-2.glb", 1],
];
const SHRUB = ["nature/models/shrub_04.glb", "shrub"], POT = "interior-assets/potted_plant_04/potted_plant_04.gltf";
//: The picture: 1024 px, its tiles (x, y, size). ``white`` is for what wears its vertex colours only.
const SHEET = 1024, TILES = { fern: [0, 0, 512], shrub: [512, 0, 512], pot: [0, 512, 512], gazania: [512, 512, 256], ursinia: [768, 512, 256], empodium: [512, 768, 256], white: [768, 768, 256] };
//: How many faces the pot keeps, its stones and its earth.
const POT_FACES = { potted_plant_04_pot: 420, potted_plant_04_ground: 260, potted_plant_04_dirt: 90 };

const times = (m, p) => [0, 1, 2].map((i) => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]);
const turn = (m, p) => { const q = [0, 1, 2].map((i) => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2]), l = Math.hypot(...q) || 1; return q.map((v) => v / l); };

//: A node's faces as plain lists, in metres; ``paint(u, v)`` moves its picture's places on to the sheet.
function read(node, tile, prim = null) {
  const out = { p: [], n: [], uv: [], c: [], i: [] }, m = node.getWorldMatrix(), [x, y, s] = TILES[tile || "white"];
  for (const q of node.getMesh().listPrimitives()) {
    if (prim !== null && node.getMesh().listPrimitives().indexOf(q) !== prim) continue;
    const P = q.getAttribute("POSITION"), N = q.getAttribute("NORMAL"), U = tile && q.getAttribute("TEXCOORD_0"), C = q.getAttribute("COLOR_0"), base = out.p.length, I = q.getIndices(), f = q.getMaterial()?.getBaseColorFactor() || [1, 1, 1, 1];
    for (let k = 0; k < P.getCount(); k += 1) {
      out.p.push(times(m, P.getElement(k, []))); out.n.push(turn(m, N.getElement(k, [])));
      // (Half a pixel in from the tile's edge, or a neighbour's colour shows along a leaf.)
      const [u, v] = U ? U.getElement(k, []).map((t) => Math.min(1, Math.max(0, t))) : [0.5, 0.5];
      out.uv.push([(x + 1 + u * (s - 2)) / SHEET, (y + 1 + v * (s - 2)) / SHEET]);
      const c = C ? C.getElement(k, []) : [1, 1, 1]; out.c.push([0, 1, 2].map((j) => Math.max(0, c[j]) * (tile ? 1 : f[j])));
    }
    for (let k = 0; k < (I ? I.getCount() : P.getCount()); k += 1) out.i.push(base + (I ? I.getScalar(k) : k));
  }
  return out;
}
//: Stood on its foot, its stem (the middle of its lowest twentieth) over the origin.
export function stood(g, foot = null) {
  const low = Math.min(...g.p.map((p) => p[1])), high = Math.max(...g.p.map((p) => p[1])), near = g.p.filter((p) => p[1] < low + (high - low) * 0.05);
  const at = foot || [near.reduce((a, p) => a + p[0], 0) / near.length, low, near.reduce((a, p) => a + p[2], 0) / near.length];
  for (const p of g.p) for (let k = 0; k < 3; k += 1) p[k] -= at[k];
  return g;
}
//: Without what lies flat at its foot: a potted model's own earth and the band round its pot.
export function bare(g, high = 0.13) {
  const parent = g.p.map((_, k) => k), find = (k) => { while (parent[k] !== k) k = parent[k] = parent[parent[k]]; return k; }, at = new Map(), low = Math.min(...g.p.map((p) => p[1])), top = new Map();
  g.p.forEach((p, k) => { const q = p.map((v) => v.toFixed(4)).join(); if (at.has(q)) parent[find(k)] = find(at.get(q)); else at.set(q, k); });
  for (let t = 0; t < g.i.length; t += 3) { parent[find(g.i[t])] = find(g.i[t + 1]); parent[find(g.i[t + 1])] = find(g.i[t + 2]); }
  g.p.forEach((p, k) => top.set(find(k), Math.max(top.get(find(k)) ?? -1, p[1] - low)));
  const i = []; for (let t = 0; t < g.i.length; t += 3) if (top.get(find(g.i[t])) > high) i.push(g.i[t], g.i[t + 1], g.i[t + 2]);
  const used = [...new Set(i)], to = new Map(used.map((v, k) => [v, k]));
  return { ...Object.fromEntries(["p", "n", "uv", "c"].map((a) => [a, used.map((v) => g[a][v])])), i: i.map((v) => to.get(v)) };
}
const joined = (list) => { const out = { p: [], n: [], uv: [], c: [], i: [] }; for (const g of list) { const b = out.p.length; for (const k of ["p", "n", "uv", "c"]) out[k].push(...g[k]); out.i.push(...g.i.map((v) => v + b)); } return out; };
//: The separate sprigs of a scan laid out in a row (shrub_04 has four), each leaf with the sprig it is nearest.
export function sprigs(g, n) {
  const x = g.p.map((p) => p[0]), stems = [], order = [...new Set(g.p.filter((p) => p[1] < 0.03).map((p) => p[0]))].sort((a, b) => a - b);
  for (const v of order) { const last = stems.at(-1); if (last && v - last.at(-1) < 0.05) last.push(v); else stems.push([v]); }
  if (stems.length !== n) throw new Error(`${stems.length} stems, ${n} expected`);
  const mid = stems.map((s) => (s[0] + s.at(-1)) / 2), parent = g.p.map((_, k) => k), find = (k) => { while (parent[k] !== k) k = parent[k] = parent[parent[k]]; return k; };
  for (let t = 0; t < g.i.length; t += 3) { parent[find(g.i[t])] = find(g.i[t + 1]); parent[find(g.i[t + 1])] = find(g.i[t + 2]); }
  const sum = new Map(); g.p.forEach((p, k) => { const r = find(k), s = sum.get(r) || [0, 0]; s[0] += x[k]; s[1] += 1; sum.set(r, s); });
  const whose = (k) => { const [s, c] = sum.get(find(k)), at = s / c; return mid.reduce((b, m, q) => (Math.abs(m - at) < Math.abs(mid[b] - at) ? q : b), 0); };
  return mid.map((_, q) => { const to = new Map(), out = { p: [], n: [], uv: [], c: [], i: [] }; for (let t = 0; t < g.i.length; t += 3) if (whose(g.i[t]) === q) for (let k = t; k < t + 3; k += 1) { const v = g.i[k]; if (!to.has(v)) { to.set(v, out.p.length); for (const a of ["p", "n", "uv", "c"]) out[a].push([...g[a][v]]); } out.i.push(to.get(v)); } return out; });
}
//: A sprig leaned out of the pot's middle: ``lean`` from upright towards ``way``, its foot ``off`` from the middle, ``k`` as large.
function leaned(g, way, lean, off, k, spin) {
  const c = Math.cos(lean), s = Math.sin(lean), cw = Math.cos(way), sw = Math.sin(way), cs = Math.cos(spin), ss = Math.sin(spin);
  const go = ([x, y, z]) => { const a = x * cs - z * ss, b = x * ss + z * cs, u = a * c + y * s, v = y * c - a * s; return [u * cw - b * sw, v, u * sw + b * cw]; };
  return { ...g, p: g.p.map((p) => { const q = go(p).map((v) => v * k); return [q[0] + off * cw, q[1], q[2] + off * sw]; }), n: g.n.map(go) };
}

async function main([root, out]) {
  const need = createRequire(resolve(process.env.NODE_PATH || ".", "x.js"));
  const { NodeIO, Document } = need("@gltf-transform/core"), { ALL_EXTENSIONS } = need("@gltf-transform/extensions"), { dequantize, quantize, weld } = need("@gltf-transform/functions");
  const { MeshoptDecoder, MeshoptSimplifier } = need("meshoptimizer"), { loadImage, createCanvas } = need("@napi-rs/canvas");
  await Promise.all([MeshoptDecoder.ready, MeshoptSimplifier.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const docs = new Map(), open = async (file) => { if (!docs.has(file)) { const d = await io.read(resolve(root, "docs", file)); await d.transform(dequantize()); docs.set(file, d); } return docs.get(file); };
  const meshNodes = (d) => d.getRoot().listNodes().filter((n) => n.getMesh());
  const canvas = createCanvas(SHEET, SHEET), g2 = canvas.getContext("2d");
  const paint = async (tile, d) => { const [x, y, s] = TILES[tile], t = d.getRoot().listMaterials()[0].getBaseColorTexture(); g2.clearRect(x, y, s, s); g2.drawImage(await loadImage(Buffer.from(t.getImage())), x, y, s, s); };
  const made = {};
  for (const [name, file, which, tile] of PLANTS) {
    const d = await open(file), node = typeof which === "number" ? meshNodes(d)[which] : meshNodes(d).find((n) => n.getName() === which);
    if (!node) throw new Error(`${file} has no ${which}`);
    made[name] = stood(name.startsWith("dracaena") ? bare(read(node, tile)) : read(node, tile)); if (tile) await paint(tile, d);
  }
  // A bush: three of the scan's four sprigs in one pot, as a grower pots them up.
  const shrub = await open(SHRUB[0]), four = sprigs(read(meshNodes(shrub)[0], SHRUB[1]), 4).map((g) => stood(g)); await paint(SHRUB[1], shrub);
  const bush = (k) => stood(joined(four.filter((_, q) => q !== k).map((g, q) => leaned(g, (q + k * 0.5) * Math.PI / 1.5, 0.2 + 0.08 * ((q + k) % 3), 0.01, 0.92 + 0.08 * ((q * 2 + k) % 3), q * 2.1 + k))), [0, 0.004, 0]);
  made["bush-0"] = bush(0); made["bush-1"] = bush(1);
  const pot = await open(POT), parts = [];
  for (const node of meshNodes(pot)) {
    const faces = POT_FACES[node.getName()]; if (!faces) continue;
    const g = read(node, "pot"), at = Float32Array.from(g.p.flat());
    let [index] = MeshoptSimplifier.simplify(Uint32Array.from(g.i), at, 3, faces * 3, 0.05); if (index.length > faces * 4.5) [index] = MeshoptSimplifier.simplifySloppy(Uint32Array.from(g.i), at, 3, null, faces * 3, 0.1);
    parts.push({ ...g, i: [...index], name: node.getName() });
  }
  if (parts.length !== 3) throw new Error("the pot's parts are not all there");
  // (Its stones by themselves too, for a pot that stands already.)
  const named = (n) => parts.filter((q) => n.includes(q.name));
  made.pot = joined(named(["potted_plant_04_pot"])); made.soil = joined(named(["potted_plant_04_ground", "potted_plant_04_dirt"])); await paint("pot", pot);
  g2.fillStyle = "#ffffff"; g2.fillRect(...TILES.white, TILES.white[2]);
  const doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene("house-plants"), sizes = {};
  doc.getRoot().setDefaultScene(scene);
  const picture = doc.createTexture("house-plants").setImage(canvas.encodeSync("webp", 90)).setMimeType("image/webp");
  const look = doc.createMaterial("house_plants").setBaseColorTexture(picture).setAlphaMode("MASK").setAlphaCutoff(0.5).setDoubleSided(true).setMetallicFactor(0).setRoughnessFactor(0.75);
  doc.createExtension(ALL_EXTENSIONS.find((e) => e.EXTENSION_NAME === "EXT_texture_webp")).setRequired(true);
  for (const [name, g] of Object.entries(made)) {
    const acc = (type, list, Kind = Float32Array) => doc.createAccessor().setType(type).setArray(Kind.from(list.flat())).setBuffer(buffer);
    const prim = doc.createPrimitive().setMaterial(look).setAttribute("POSITION", acc("VEC3", g.p)).setAttribute("NORMAL", acc("VEC3", g.n)).setAttribute("TEXCOORD_0", acc("VEC2", g.uv)).setAttribute("COLOR_0", acc("VEC3", g.c)).setIndices(acc("SCALAR", g.i, Uint32Array));
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
    const wide = Math.max(...g.p.map((p) => Math.hypot(p[0], p[2])));
    sizes[name] = [+Math.max(...g.p.map((p) => p[1])).toFixed(3), +wide.toFixed(3), g.i.length / 3];
  }
  // (Whole numbers for places, as three.js reads them by itself: the labs' loaders unpack no meshopt.)
  await doc.transform(weld(), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12, quantizeColor: 8 }));
  await io.write(resolve(out), doc);
  console.log(JSON.stringify(sizes));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
