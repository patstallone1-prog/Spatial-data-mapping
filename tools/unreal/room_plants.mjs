// Real plants for the rooms of a finished map, as a small folder of additions (rooms_only), in the places of the balls
// that stood there (round_plants.py lists them; docs/inferred-interiors/house-plants.mjs says which plant, and how large).
//
//   NODE_PATH=<tools/unreal/node_modules> node tools/unreal/room_plants.mjs --plants plants.json --manifest <an export's manifest.json>
//        --out <patch folder> [--name plants1] [--sheet <picture>.png] [<ix:iz> ...]
//
// One model a block of 62.5 m, in one material: its picture has every plant's leaves, cut out and seen from both sides
// as the front gardens' planters are. A pot that stands is kept and gets its stones; a plant that had lost its pot gets one.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { FILE, housePlant } from "../../docs/inferred-interiors/house-plants.mjs";
import { cellOf, patchTile, writeManifest } from "./stair_rails.mjs";

export const SURFACE = "furnishing:plant";
const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));

//: The models of the file: {name: {position, normal, uv, color, index}} as plain lists, and the sheet as a PNG.
export async function library(file = resolve(ROOT, "docs/interior-assets", FILE)) {
  const need = createRequire(resolve(process.env.NODE_PATH || ".", "x.js")), { NodeIO } = need("@gltf-transform/core"), { ALL_EXTENSIONS } = need("@gltf-transform/extensions"), { dequantize } = need("@gltf-transform/functions");
  const { MeshoptDecoder } = need("meshoptimizer"), { loadImage, createCanvas } = need("@napi-rs/canvas"); await MeshoptDecoder.ready;
  const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder }).read(file); await doc.transform(dequantize());
  const models = {};
  for (const node of doc.getRoot().listNodes()) {
    const q = node.getMesh()?.listPrimitives()[0]; if (!q) continue;
    const m = node.getWorldMatrix(), list = (name) => { const a = q.getAttribute(name); return Array.from({ length: a.getCount() }, (_, k) => a.getElement(k, [])); };
    models[node.getName()] = { uv: list("TEXCOORD_0"), color: list("COLOR_0").map((c) => c.slice(0, 3)), index: Array.from({ length: q.getIndices().getCount() }, (_, k) => q.getIndices().getScalar(k)),
      position: list("POSITION").map(([x, y, z]) => [0, 1, 2].map((i) => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i])), normal: list("NORMAL") };
  }
  const image = await loadImage(Buffer.from(doc.getRoot().listTextures()[0].getImage())), canvas = createCanvas(image.width, image.height); canvas.getContext("2d").drawImage(image, 0, 0);
  return { models, sheet: canvas.toBuffer("image/png"), pixels: createHash("sha256").update(canvas.data()).digest("hex").slice(0, 16) };
}
const empty = (key) => ({ key, position: [], normal: [], uv: [], color: [], index: [] });
//: A model stood at ``at``, turned and made ``scale`` as large, into the block's lists.
function stand(to, m, at, [sx, sy, sz], yaw = 0, tone = [1, 1, 1]) {
  const base = to.position.length / 3, c = Math.cos(yaw), s = Math.sin(yaw);
  for (let k = 0; k < m.position.length; k += 1) {
    const x = m.position[k][0] * sx, z = m.position[k][2] * sz, nx = m.normal[k][0] / sx, ny = m.normal[k][1] / sy, nz = m.normal[k][2] / sz, l = Math.hypot(nx, ny, nz) || 1;
    to.position.push(at[0] + x * c + z * s, at[1] + m.position[k][1] * sy, at[2] - x * s + z * c);
    to.normal.push((nx * c + nz * s) / l, ny / l, (-nx * s + nz * c) / l); to.uv.push(...m.uv[k]); to.color.push(...m.color[k].map((v, i) => v * tone[i]));
  }
  for (const i of m.index) to.index.push(base + i);
}
//: A square's plants: its blocks' lists, and what stands there by its kind.
export function laid(plants, models) {
  const cells = new Map(), kinds = {};
  for (const p of plants) {
    if (!p.keep) continue;
    const [x, y, z] = p.at, key = cellOf(x, z), got = housePlant(p.id, [p.wide, p.high, p.wide], p.reach); if (!cells.has(key)) cells.set(key, empty(key));
    const to = cells.get(key); if (!p.potted) stand(to, models.pot, p.at, got.pot.scale, 0, got.pot.colour);
    stand(to, models.soil, p.at, got.pot.scale, got.yaw); stand(to, models[got.node], [x, y + got.y, z], got.scale, got.yaw); kinds[got.node] = (kinds[got.node] || 0) + 1;
  }
  return { cells: [...cells.values()], kinds };
}
//: The blocks as a GLB Unreal reads: one material, leaves cut out, seen from both sides.
export function glbOf(cells, sheet, name) {
  const views = [], accessors = [], blobs = []; let size = 0;
  const view = (raw, target) => { const pad = Buffer.alloc((4 - raw.length % 4) % 4); views.push({ buffer: 0, byteOffset: size, byteLength: raw.length, ...(target ? { target } : {}) }); blobs.push(raw, pad); size += raw.length + pad.length; return views.length - 1; };
  const add = (list, Kind, type, width, target, extra = {}) => { const a = Kind.from(list); accessors.push({ bufferView: view(Buffer.from(a.buffer), target), componentType: Kind === Uint32Array ? 5125 : 5126, count: a.length / width, type, ...extra }); return accessors.length - 1; };
  const ends = (p, f, from) => [0, 1, 2].map((k) => Math.fround(p.reduce((n, v, i) => (i % 3 === k ? f(n, v) : n), from)));
  const meshes = cells.map((m, k) => ({ name: `house_plants_${k}`, primitives: [{ mode: 4, material: 0, indices: add(m.index, Uint32Array, "SCALAR", 1, 34963), attributes: {
    POSITION: add(m.position, Float32Array, "VEC3", 3, 34962, { min: ends(m.position, Math.min, Infinity), max: ends(m.position, Math.max, -Infinity) }), NORMAL: add(m.normal, Float32Array, "VEC3", 3, 34962), TEXCOORD_0: add(m.uv, Float32Array, "VEC2", 2, 34962), COLOR_0: add(m.color, Float32Array, "VEC3", 3, 34962) } }] }));
  const nodes = cells.map((m, k) => ({ name: `house_plants_${k}`, mesh: k, extras: { surface: SURFACE, material_key: `${SURFACE}|house_plants|o|inside|r0.75|m0.0|cell:${m.key}` } })), picture = view(sheet);
  const json = { asset: { version: "2.0", generator: "kerbside" }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, accessors, bufferViews: views, images: [{ bufferView: picture, mimeType: "image/png", name }], textures: [{ source: 0, name }],
    materials: [{ name: SURFACE, doubleSided: true, alphaMode: "MASK", alphaCutoff: 0.5, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.75 } }], buffers: [{ byteLength: size }] };
  let text = Buffer.from(JSON.stringify(json)); text = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 0x20)]);
  const head = Buffer.alloc(20), mid = Buffer.alloc(8); head.write("glTF", 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + size, 8); head.writeUInt32LE(text.length, 12); head.writeUInt32LE(0x4e4f534a, 16); mid.writeUInt32LE(size, 0); mid.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, text, mid, ...blobs]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2), take = (k, d = null) => { const i = args.indexOf(k); return i < 0 ? d : args.splice(i, 2)[1]; };
  const plants = JSON.parse(readFileSync(take("--plants"), "utf8")), from = JSON.parse(readFileSync(take("--manifest"), "utf8")), out = resolve(take("--out")), name = take("--name", "plants1"), { models, sheet, pixels } = await library(), tiles = [], all = {};
  mkdirSync(resolve(out, "rooms"), { recursive: true });
  for (const key of args.length ? args : Object.keys(plants)) {
    const [ix, iz] = key.split(":").map(Number), file = `rooms/tile_${ix}_${iz}.glb`, { cells, kinds } = laid(plants[key], models); if (!cells.length) continue;
    const glb = glbOf(cells, sheet, `kx_${pixels}`), triangles = cells.reduce((n, c) => n + c.index.length / 3, 0); writeFileSync(resolve(out, file), glb);
    tiles.push({ ...patchTile({ ix, iz, x0: ix * 250, z0: iz * 250, x1: ix * 250 + 250, z1: iz * 250 + 250, ...(from.tiles.find((t) => t.ix === ix && t.iz === iz) || { spawn_gltf_m: null }) }, glb, name, { file, surface: SURFACE, triangles, models: cells.length }), plants: plants[key].filter((p) => p.keep).length });
    for (const [k, n] of Object.entries(kinds)) all[k] = (all[k] || 0) + n;
    console.log(key, JSON.stringify({ plants: tiles.at(-1).plants, models: cells.length, triangles, kb: Math.round(glb.length / 1024) }));
  }
  writeManifest(out, from, tiles, SURFACE); console.log("kinds", JSON.stringify(all));
}
