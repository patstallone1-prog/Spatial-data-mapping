// The Quixel street trees made into models for Unreal (docs/189-megascans-trees.md, "In Unreal"):
//
//   node tools/unreal/quixel_forms.mjs <kit folder> <trees.json> <out folder>
//
// In: tools/quixel_trees/kit.py's folder (a kit's forms in full detail, its pictures) and the index the page
// reads. Out: forms.glb, a model a form with two materials (bark, leaves), and forms.json, what quixel_trees.py
// needs beside it. Unreal's Nanite makes the distant drawings itself, so only the detailed ones go.
// The files hold Quixel scans: they go into the Unreal project, never into this repository.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, ARRAY = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
//: The meshes of a plain .glb: Map(name -> { POSITION, NORMAL, TEXCOORD_0, COLOR_0, index }).
export function readGlb(bytes) {
  const size = bytes.readUInt32LE(12), j = JSON.parse(bytes.toString("utf8", 20, 20 + size)), body = 28 + size;
  const get = (i) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], n = SIZE[a.type], A = ARRAY[a.componentType], from = body + (v.byteOffset || 0) + (a.byteOffset || 0), step = v.byteStride || n * A.BYTES_PER_ELEMENT, out = new Float32Array(a.count * n);
    const read = { 5121: (o) => bytes.readUInt8(o), 5123: (o) => bytes.readUInt16LE(o), 5125: (o) => bytes.readUInt32LE(o), 5126: (o) => bytes.readFloatLE(o) }[a.componentType], full = a.normalized ? { 5121: 255, 5123: 65535 }[a.componentType] : 1;
    if (a.type === "SCALAR") return Uint32Array.from({ length: a.count }, (_, k) => read(from + k * step));
    for (let k = 0; k < a.count; k += 1) for (let c = 0; c < n; c += 1) out[k * n + c] = read(from + k * step + c * A.BYTES_PER_ELEMENT) / full;
    return out;
  };
  return new Map(j.meshes.map((m) => { const p = m.primitives[0], c = j.accessors[p.attributes.COLOR_0]; return [m.name, { ...Object.fromEntries(Object.entries(p.attributes).map(([k, i]) => [k, get(i)])), colours: c ? SIZE[c.type] : 0, index: get(p.indices) }]; }));
}
//: The trunk to walk into: { x, z, r, top } (m): where the bark stands between ankle and chest, up to its crown or 2.5 m.
export function trunkOf(p, clear) {
  const at = [];
  for (let i = 0; i < p.length; i += 3) if (p[i + 1] > 0.15 && p[i + 1] < 1.4) at.push([p[i], p[i + 2]]);
  if (at.length < 6) return { x: 0, z: 0, r: 0.12, top: 2 };
  // (The middle one each way: a low limb or a second stem does not drag it aside.)
  const mid = (k) => { const v = at.map((q) => q[k]).sort((a, b) => a - b); return v[v.length >> 1]; }, x = mid(0), z = mid(1);
  const far = at.map((q) => Math.hypot(q[0] - x, q[1] - z)).sort((a, b) => a - b);
  return { x: +x.toFixed(3), z: +z.toFixed(3), r: +Math.max(0.05, Math.min(0.6, far[Math.floor(far.length * 0.6)])).toFixed(3), top: +Math.max(1.2, Math.min(2.5, clear || 2)).toFixed(2) };
}
//: The asset a form is (vegetation_setup.py asset_name of its kind).
export const assetOf = (kit, form) => `SM_Tree_quixel_${kit}_${form}`.replace(/[^A-Za-z0-9]+/g, "_");

/** One .glb of them all: ``models`` [{ name, parts: [{ material, POSITION, NORMAL, TEXCOORD_0, TEXCOORD_1, COLOR_0, index }] }]. */
export function writeGlb(models) {
  const views = [], accessors = [], blobs = []; let at = 0;
  const materials = [...new Set(models.flatMap((m) => m.parts.map((p) => p.material)))];
  const put = (array, type, extra = {}) => {
    const b = Buffer.from(array.buffer, array.byteOffset, array.byteLength), pad = -b.length & 3;
    views.push({ buffer: 0, byteOffset: at, byteLength: b.length }); blobs.push(b, Buffer.alloc(pad)); at += b.length + pad;
    accessors.push({ bufferView: views.length - 1, componentType: array instanceof Float32Array ? 5126 : 5125, count: array.length / SIZE[type], type, ...extra });
    return accessors.length - 1;
  };
  const meshes = models.map((m) => ({ name: m.name, primitives: m.parts.map((p) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.POSITION.length; i += 1) { lo[i % 3] = Math.min(lo[i % 3], p.POSITION[i]); hi[i % 3] = Math.max(hi[i % 3], p.POSITION[i]); }
    return { attributes: { POSITION: put(p.POSITION, "VEC3", { min: lo, max: hi }), NORMAL: put(p.NORMAL, "VEC3"), TEXCOORD_0: put(p.TEXCOORD_0, "VEC2"), TEXCOORD_1: put(p.TEXCOORD_1, "VEC2"), COLOR_0: put(p.COLOR_0, "VEC4") },
      indices: put(p.index, "SCALAR"), material: materials.indexOf(p.material) };
  }) }));
  const json = { asset: { version: "2.0", generator: "kerbside quixel_forms" }, scene: 0, scenes: [{ nodes: meshes.map((_, i) => i) }], nodes: meshes.map((m, i) => ({ name: m.name, mesh: i })), meshes,
    materials: materials.map((name) => ({ name, doubleSided: true })), buffers: [{ byteLength: at }], bufferViews: views, accessors };
  let text = Buffer.from(JSON.stringify(json)); text = Buffer.concat([text, Buffer.alloc(-text.length & 3, 32)]);
  const head = Buffer.alloc(20), mid = Buffer.alloc(8);
  head.write("glTF", 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + at, 8); head.writeUInt32LE(text.length, 12); head.write("JSON", 16);
  mid.writeUInt32LE(at, 0); mid.write("BIN\0", 4);
  return Buffer.concat([head, text, mid, ...blobs]);
}

export function formsOf(kitFolder, index) {
  const models = [], forms = {}, kits = {};
  for (const [kit, K] of Object.entries(index.kits)) {
    const got = readGlb(readFileSync(join(kitFolder, `${kit}.glb`))), picture = (n) => ["png", "jpg"].map((e) => `${kit}_${n}.${e}`).find((f) => existsSync(join(kitFolder, f)));
    kits[kit] = { quixel: K.quixel, quixel_species: K.quixel_species, source: K.source, license: K.license, pictures: { leaf: picture("leaf"), leafNormal: picture("leaf_n"), bark: picture("bark"), barkNormal: picture("bark_n") } };
    for (const [form, F] of Object.entries(K.forms)) {
      const parts = ["bark", "leaves"].map((part) => {
        const g = got.get(`${form}:near:${part}`);
        if (!g) throw new Error(`${kit}: no ${form}:near:${part}`);
        const n = g.POSITION.length / 3, sway = new Float32Array(n * 2), colour = new Float32Array(n * 4).fill(1);
        for (let i = 0; i < n; i += 1) { sway[i * 2] = Math.max(0, Math.min(1, g.POSITION[i * 3 + 1] / F.height_m)); sway[i * 2 + 1] = F.height_m; for (let c = 0; c < Math.min(4, g.colours); c += 1) colour[i * 4 + c] = g.COLOR_0[i * g.colours + c]; }
        return { material: part, POSITION: g.POSITION, NORMAL: g.NORMAL, TEXCOORD_0: g.TEXCOORD_0, TEXCOORD_1: sway, COLOR_0: colour, index: g.index };
      });
      const name = assetOf(kit, form);
      models.push({ name, parts });
      forms[`quixel:${kit}:${form}`] = { asset: name, kit, form, height_m: F.height_m, width_m: F.width_m, trunk: trunkOf(parts[0].POSITION, F.clear_m), triangles: parts.reduce((s, p) => s + p.index.length / 3, 0) };
    }
  }
  return { models, forms, kits };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [kitFolder, indexFile, out] = process.argv.slice(2).map((p) => resolve(p));
  const { models, forms, kits } = formsOf(kitFolder, JSON.parse(readFileSync(indexFile, "utf8")));
  mkdirSync(out, { recursive: true });
  const glb = writeGlb(models);
  writeFileSync(join(out, "forms.glb"), glb);
  writeFileSync(join(out, "forms.json"), JSON.stringify({ schema: "kerbside.quixel_forms/1", pictures: kitFolder, kits, forms }, null, 1));
  console.log(`${models.length} trees, ${Object.values(forms).reduce((s, f) => s + f.triangles, 0)} triangles, ${(glb.length / 1e6).toFixed(1)} MB`);
}
