#!/usr/bin/env node
// Open wardrobe rails with clothes on them (docs/230-homes.md): the rail of kitchen_kit.mjs, the garments of the store's own clothes
// rack, in the curtains' cloths (Poly Haven, CC0), and the shoes of its shoe rack on the board below. By chance, the same each time.
//   node tools/interiors/filled_rails.mjs --pieces DIR --list src/smc/interiors/homes/pieces.json
import fs from "node:fs";
import path from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, join as joined, prune, weld } from "@gltf-transform/functions";
import sharp from "sharp";

const HERE = path.dirname(new URL(import.meta.url).pathname), arg = (k) => process.argv[process.argv.indexOf(`--${k}`) + 1], DIR = arg("pieces"), LIST = arg("list");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), list = JSON.parse(fs.readFileSync(LIST, "utf8"));
const WEAVE = ["linen_sand", "herringbone_grey", "weave_ochre"], DYES = ["#3f4d63", "#e9e5dc", "#96504a", "#3a3b3f", "#8b9a82", "#c9a06a", "#a5b6c5", "#f2efe8", "#5d7088", "#b98478", "#d8c7a6", "#72777e", "#8a6f5a", "#c3c5c1", "#dfd9e2"];
const linear = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
const chance = (seed) => { let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return () => { h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0; h ^= h >>> 16; return (h >>> 0) / 2 ** 32; }; };
//: A model's parts as plain triangles in meters: [{ name, material, pos, nor, uv }].
async function plain(file) {
  const doc = await io.read(file), out = [];
  for (const node of doc.getRoot().listNodes()) { const m = node.getMesh(), W = node.getWorldMatrix(); if (!m) continue;
    for (const p of m.listPrimitives()) { const P = p.getAttribute("POSITION"), N = p.getAttribute("NORMAL"), T = p.getAttribute("TEXCOORD_0"), I = p.getIndices(), o = { name: p.getMaterial().getName(), material: p.getMaterial(), pos: [], nor: [], uv: [] };
      for (let i = 0; i < I.getCount(); i += 1) { const k = I.getScalar(i), v = P.getElement(k, []), n = N.getElement(k, []); for (let r = 0; r < 3; r += 1) { o.pos.push(W[r] * v[0] + W[4 + r] * v[1] + W[8 + r] * v[2] + W[12 + r]); o.nor.push(W[r] * n[0] + W[4 + r] * n[1] + W[8 + r] * n[2]); } o.uv.push(...(T ? T.getElement(k, []) : [0, 0])); }
      out.push(o); } }
  return out;
}
const bounds = (pos) => { const lo = [9, 9, 9], hi = [-9, -9, -9]; pos.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); }); return { lo, hi }; };
const rack = (await plain(path.join(DIR, "kiln_clothes_rack.glb"))).filter((p) => /^Cloth\d/.test(p.name)), shoes = (await plain(path.join(DIR, "kiln_shoe_rack.glb"))).filter((p) => /^Shoe\d/.test(p.name)), rail = await plain(path.join(DIR, "kit_rail100.glb"));
// (Every pair of shoes by itself: a color is two or more, those on one board of the rack side by side.)
const pairs = shoes.flatMap((p) => { const by = new Map(); for (let i = 0; i < p.pos.length; i += 9) { const k = `${Math.round(p.pos[i + 1] / 0.3)}`; if (!by.has(k)) by.set(k, { ...p, pos: [], nor: [], uv: [] }); const o = by.get(k); o.pos.push(...p.pos.slice(i, i + 9)); o.nor.push(...p.nor.slice(i, i + 9)); } return [...by.values()]; }).filter((p) => { const { lo, hi } = bounds(p.pos); return hi[0] - lo[0] < 0.32 && hi[2] - lo[2] < 0.38; });
console.log(rack.length, "garments", pairs.length, "pairs of shoes");
for (const k of Object.keys(list)) if (k.startsWith("full_rail")) delete list[k];
for (const n of [1, 2, 3, 4]) {
  const rand = chance(`rail${n}`), doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(); let tris = 0;
  const put = (pos, nor, uv, m, name) => { const A = (v, t) => doc.createAccessor().setType(t).setArray(new Float32Array(v)).setBuffer(buf); tris += pos.length / 9; scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(doc.createPrimitive().setMaterial(m).setAttribute("POSITION", A(pos, "VEC3")).setAttribute("NORMAL", A(nor, "VEC3")).setAttribute("TEXCOORD_0", A(uv, "VEC2"))))); };
  const mats = new Map(), copy = async (m) => { if (mats.has(m)) return mats.get(m); const c = doc.createMaterial(m.getName()).setBaseColorFactor(m.getBaseColorFactor()).setRoughnessFactor(m.getRoughnessFactor()).setMetallicFactor(m.getMetallicFactor()), t = m.getBaseColorTexture(); if (t) c.setBaseColorTexture(doc.createTexture("wood").setImage(t.getImage()).setMimeType(t.getMimeType())); mats.set(m, c); return c; };
  for (const p of rail) put(p.pos, p.nor, p.uv, await copy(p.material), "rail");
  const weave = WEAVE[n % WEAVE.length], gray = await sharp(path.join(HERE, `../../docs/interior-assets/curtains/${weave}.jpg`)).resize(256, 256).greyscale().normalise({ lower: 2, upper: 98 }).linear(0.28, 178).jpeg({ quality: 84 }).toBuffer(), pic = doc.createTexture("weave").setImage(gray).setMimeType("image/jpeg");
  const dye = new Map(), cloth = (hex) => { if (!dye.has(hex)) dye.set(hex, doc.createMaterial(`cloth${hex}`).setBaseColorFactor([...linear(hex).map((v) => Math.min(1, v * 1.45)), 1]).setRoughnessFactor(0.95).setMetallicFactor(0).setDoubleSided(true).setBaseColorTexture(pic)); return dye.get(hex); };
  // (Close together and then a gap, as on a rail that is used; the long ones at one end.)
  const own = DYES.slice().sort(() => rand() - 0.5).slice(0, 6), kinds = rack.map((g) => ({ g, long: bounds(g.pos).hi[1] - bounds(g.pos).lo[1] })).sort((a, b) => a.long - b.long); if (n % 2) kinds.reverse();
  for (let x = -0.44 + rand() * 0.06; x < 0.43; x += 0.044 + rand() * 0.026 + (rand() < 0.14 ? 0.12 : 0)) {
    const g = kinds[Math.min(kinds.length - 1, Math.max(0, Math.floor(((x + 0.46) / 0.92) * kinds.length + (rand() - 0.5) * 3)))].g, { lo, hi } = bounds(g.pos), c = (lo[0] + hi[0]) / 2, turn = (rand() - 0.5) * 0.22, k = [0.8, 0.92 + rand() * 0.1, 0.84 + rand() * 0.08], cs = Math.cos(turn), sn = Math.sin(turn), pos = [], nor = [], uv = [];
    for (let i = 0; i < g.pos.length; i += 3) { const a = (g.pos[i] - c) * k[0], y = (g.pos[i + 1] - hi[1]) * k[1] + 1.672, b = g.pos[i + 2] * k[2]; pos.push(x + a * cs + b * sn, y, 0.01 - a * sn + b * cs); nor.push(g.nor[i] * cs + g.nor[i + 2] * sn, g.nor[i + 1], -g.nor[i] * sn + g.nor[i + 2] * cs); uv.push((b + a) * 2.4, y * 2.4); }
    put(pos, nor, uv, cloth(own[Math.floor(rand() * own.length)]), "garment");
  }
  let x = -0.44; for (const q of pairs.slice().sort(() => rand() - 0.5)) { const { lo, hi } = bounds(q.pos), w = hi[0] - lo[0]; if (x + w > 0.45) break; const pos = q.pos.map((v, i) => v - (i % 3 === 0 ? lo[0] - x : i % 3 === 1 ? lo[1] - 0.323 : (lo[2] + hi[2]) / 2)); put(pos, q.nor, new Array((pos.length / 3) * 2).fill(0), await copy(q.material), "shoes"); x += w + 0.03 + rand() * 0.12; }
  await doc.transform(weld(), dedup(), joined(), prune()); const name = `full_rail100_${n}`; fs.writeFileSync(path.join(DIR, `${name}.glb`), await io.writeBinary(doc));
  list[name] = { ...list.kit_rail100, file: `${name}.glb`, tris: Math.round(tris), source: "full", of: "kit_rail100", filled: "clothes" }; console.log(name, tris, "triangles");
}
fs.writeFileSync(LIST, `{\n${Object.entries(list).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(",\n")}\n}\n`);
