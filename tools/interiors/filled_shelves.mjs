#!/usr/bin/env node
// The store's bookcases with things in them (docs/230-homes.md): they come empty, and an empty bookcase in every room looks like a
// shop. Books are single volumes of Poly Haven's scanned set (CC0), each of its own height and cloth; between them vases, boxes,
// bowls and plants of the same library. By chance, and the same each time. Which things stand on which board is found from the
// model: a board is a wide level face with air over it.
//   node tools/interiors/filled_shelves.mjs --pieces DIR --list src/smc/interiors/homes/pieces.json
// Writes DIR/full_<id>_<books|mixed|store>.glb and their lines in the list.
import fs from "node:fs";
import path from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, join as joined, prune, simplify, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const arg = (k) => process.argv[process.argv.indexOf(`--${k}`) + 1], DIR = arg("pieces"), LIST = arg("list");
await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder }), list = JSON.parse(fs.readFileSync(LIST, "utf8"));
const SHELVES = ["B07HSGCNVB", "B07B7J2VCD", "B075Z7SQND", "B074KKXLK1", "B07HSLTLGP", "B07B7J8GGS", "B07PMK78R8", "B082JGV1YM"];
const BOOKS = "book_encyclopedia_set_01", CLOTHS = ["#7c2f2b", "#2f4a3c", "#26364f", "#8a6a3f", "#c9bda6", "#5b3a2a", "#3b3a3a", "#9c8f7a", "#6b2f45", "#4f6470", "#b08a4a", "#d8d2c4"];
const PALE = ["#eeeae1", "#d9d3c5", "#b9c4c8", "#c9c0ae", "#e4ded2"];
const THINGS = { books: ["B07HSJVP5C", "ceramic_vase_02", "wooden_bowl_01"], mixed: ["B078JGYJTG", "ceramic_vase_01", "ceramic_vase_03", "brass_vase_01", "wooden_bowl_01", "objaverse:16b1d3a8d213461ca69838d1fa2189be", "objaverse:ace6b94bb4ac4b03ad488411ae123e01", "B07QC8C7Y4", "objaverse:df04a7c17b374a50b5290e64d8a12022"],
  store: ["objaverse:ace6b94bb4ac4b03ad488411ae123e01", "cardboard_box_01"] };
const chance = (seed) => { let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return () => { h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0; h ^= h >>> 16; return (h >>> 0) / 2 ** 32; }; };
const linear = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

//: A model as plain triangles in its own meters, by material: [{material, pos, nor, uv}].
async function plain(file, ratio = 1) {
  const doc = await io.read(file); if (ratio < 1) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.02 }));
  const out = [];
  for (const node of doc.getRoot().listNodes()) { const m = node.getMesh(); if (!m) continue; const W = node.getWorldMatrix(), flip = W[0] * (W[5] * W[10] - W[6] * W[9]) - W[4] * (W[1] * W[10] - W[2] * W[9]) + W[8] * (W[1] * W[6] - W[2] * W[5]) < 0;
    for (const p of m.listPrimitives()) { const P = p.getAttribute("POSITION"), N = p.getAttribute("NORMAL"), T = p.getAttribute("TEXCOORD_0"), I = p.getIndices(), n = I ? I.getCount() : P.getCount(), o = { material: p.getMaterial(), pos: [], nor: [], uv: [] };
      for (let i = 0; i < n; i++) { const t = flip ? [0, 2, 1][i % 3] - (i % 3) + i : i, k = I ? I.getScalar(t) : t, v = P.getElement(k, []), q = N ? N.getElement(k, []) : [0, 1, 0], d = [0, 1, 2].map((r) => W[r] * q[0] + W[4 + r] * q[1] + W[8 + r] * q[2]), L = Math.hypot(...d) || 1;
        o.pos.push(...[0, 1, 2].map((r) => W[r] * v[0] + W[4 + r] * v[1] + W[8 + r] * v[2] + W[12 + r])); o.nor.push(...d.map((x) => x / L)); o.uv.push(...(T ? T.getElement(k, []) : [0, 0])); }
      out.push(o); } }
  return out;
}
const boundsOf = (parts) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of parts) for (let i = 0; i < p.pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p.pos[i]); hi[i % 3] = Math.max(hi[i % 3], p.pos[i]); } return { lo, hi }; };
//: The boards of a bookcase: [{y, high, x0, x1, z0, z1}], lowest first.
export function boardsOf(parts) {
  const { lo, hi } = boundsOf(parts), foot = (hi[0] - lo[0]) * (hi[2] - lo[2]), by = new Map();
  for (const { pos } of parts) for (let i = 0; i < pos.length; i += 9) {
    const a = pos.slice(i, i + 3), u = [0, 1, 2].map((k) => pos[i + 3 + k] - a[k]), w = [0, 1, 2].map((k) => pos[i + 6 + k] - a[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...n); if (!L || n[1] / L < 0.95) continue;
    const y = (a[1] + pos[i + 4] + pos[i + 7]) / 3, key = [...by.keys()].find((k) => Math.abs(k - y) < 0.045) ?? y, e = by.get(key) || { y: -1, area: 0, x0: 9, x1: -9, z0: 9, z1: -9 }; e.area += L / 2; e.y = Math.max(e.y, y);
    for (let k = 0; k < 3; k++) { e.x0 = Math.min(e.x0, pos[i + k * 3]); e.x1 = Math.max(e.x1, pos[i + k * 3]); e.z0 = Math.min(e.z0, pos[i + k * 3 + 2]); e.z1 = Math.max(e.z1, pos[i + k * 3 + 2]); } by.set(key, e);
  }
  const all = [...by.values()].filter((e) => e.area > foot * 0.25).sort((a, b) => a.y - b.y);
  return all.map((e, i) => ({ ...e, high: (all.slice(i + 1).find((q) => q.x0 < e.x1 - 0.05 && q.x1 > e.x0 + 0.05)?.y ?? 9) - e.y - 0.035 }));
}
//: The single volumes of the set: pieces that hang together, by where they stand along it, each from (0, 0, 0) with its back at the front.
function volumes(parts) {
  const key = (p, i) => [0, 1, 2].map((k) => Math.round(p[i * 3 + k] * 2e4)).join(), tris = [];
  for (const [m, p] of parts.entries()) for (let i = 0; i < p.pos.length / 3; i += 3) tris.push({ m, i });
  const root = new Map(), find = (k) => { while (root.get(k) !== k) { root.set(k, root.get(root.get(k))); k = root.get(k); } return k; };
  for (const t of tris) { const ks = [0, 1, 2].map((j) => key(parts[t.m].pos, t.i + j)); for (const k of ks) if (!root.has(k)) root.set(k, k); for (const k of ks.slice(1)) root.set(find(k), find(ks[0])); t.k = ks[0]; }
  const groups = new Map(); for (const t of tris) { const r = find(t.k); if (!groups.has(r)) groups.set(r, { t: [], x0: 9, x1: -9 }); const g = groups.get(r); g.t.push(t); for (let j = 0; j < 3; j++) { const x = parts[t.m].pos[(t.i + j) * 3]; g.x0 = Math.min(g.x0, x); g.x1 = Math.max(g.x1, x); } }
  const books = []; for (const g of [...groups.values()].sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0))) { const mid = (g.x0 + g.x1) / 2, home = books.find((b) => mid > b.x0 - 0.001 && mid < b.x1 + 0.001); if (home) home.t.push(...g.t); else if (g.x1 - g.x0 > 0.012) books.push(g); }
  return books.map((b) => { const own = parts.map((p) => ({ material: p.material, pos: [], nor: [], uv: [] })); for (const { m, i } of b.t) { own[m].pos.push(...parts[m].pos.slice(i * 3, i * 3 + 9)); own[m].nor.push(...parts[m].nor.slice(i * 3, i * 3 + 9)); own[m].uv.push(...parts[m].uv.slice(i * 2, i * 2 + 6)); } const q = own.filter((p) => p.pos.length), { lo, hi } = boundsOf(q); for (const p of q) for (let i = 0; i < p.pos.length; i++) p.pos[i] -= i % 3 === 2 ? hi[2] : lo[i % 3]; return { parts: q, w: hi[0] - lo[0], h: hi[1] - lo[1], d: hi[2] - lo[2] }; });
}

const set = volumes(await plain(path.join(DIR, `${BOOKS}.glb`), 0.45)); console.log(set.length, "volumes", set.map((b) => `${(b.w * 100).toFixed(1)}x${(b.h * 100).toFixed(1)}x${(b.d * 100).toFixed(1)}`).join(" "));
const things = {}; for (const id of new Set(Object.values(THINGS).flat())) { const parts = await plain(path.join(DIR, list[id].file), 0.5), b = boundsOf(parts); for (const p of parts) for (let i = 0; i < p.pos.length; i++) p.pos[i] -= i % 3 === 1 ? b.lo[1] : (b.lo[i % 3] + b.hi[i % 3]) / 2; things[id] = { parts, w: b.hi[0] - b.lo[0], h: b.hi[1] - b.lo[1], d: b.hi[2] - b.lo[2] }; }
for (const k of Object.keys(list)) if (k.startsWith("full_")) delete list[k];

for (const id of SHELVES) {
  const body = await plain(path.join(DIR, list[id].file)), boards = boardsOf(body), all = boundsOf(body), tall = all.hi[1] > 1.3;
  for (const kind of ["books", "mixed", "store"]) {
    const rand = chance(`${id}:${kind}`), doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(), mats = new Map(), pics = new Map(), parts = new Map();
    // (A cloth's picture is the scan in gray, brought up to a middling light: the set is near black leather, and no dye shows on that.)
    const picture = async (t, size, gray = false) => { if (!t) return null; const key = `${gray}`, had = [...pics].find(([k]) => k[0] === t && k[1] === key); if (had) return had[1];
      let im = sharp(t.getImage()).resize(size, size, { fit: "inside", withoutEnlargement: true }); if (gray) { const { data, info } = await im.greyscale().raw().toBuffer({ resolveWithObject: true }); let m = 0; for (let i = 0; i < data.length; i += info.channels) m += data[i]; m /= data.length / info.channels; for (let i = 0; i < data.length; i += 1) data[i] = Math.max(70, Math.min(255, 205 + (data[i] - m) * 0.9)); im = sharp(data, { raw: info }); }
      const made = doc.createTexture(`${t.getName() || "t"}${pics.size}`).setImage(new Uint8Array(await im.webp({ quality: 84 }).toBuffer())).setMimeType("image/webp"); pics.set([t, key], made); return made; };
    const material = async (m, tint = null, size = 256) => { const had = [...mats].find(([k]) => k[0] === m && k[1] === tint); if (had) return had[1];
      const f = m.getBaseColorFactor(), n = doc.createMaterial(`${m.getName() || "m"}${tint || ""}`).setBaseColorFactor(tint ? [...linear(tint).map((v) => Math.min(1, v * 1.35)), f[3]] : f).setRoughnessFactor(tint ? 0.75 : m.getRoughnessFactor()).setMetallicFactor(tint ? 0 : m.getMetallicFactor()).setDoubleSided(m.getDoubleSided()).setAlphaMode(m.getAlphaMode()).setAlphaCutoff(m.getAlphaCutoff());
      n.setBaseColorTexture(await picture(m.getBaseColorTexture(), size, Boolean(tint))); if (!tint) { n.setNormalTexture(await picture(m.getNormalTexture(), size)); n.setMetallicRoughnessTexture(await picture(m.getMetallicRoughnessTexture(), size)); } mats.set([m, tint], n); return n; };
    //: Puts a model's triangles at a place: (x, y, z), turned about the vertical, each side drawn by its own scale; ``lay``: on its side.
    const put = async (model, [x, y, z], { k = [1, 1, 1], turn = 0, tint = null, size = 256, lay = false, lean = 0 } = {}) => { const c = Math.cos(turn), s = Math.sin(turn), lc = Math.cos(lean), ls = Math.sin(lean);
      for (const p of model.parts) { const isPages = tint && /page|paper/i.test(p.material.getName() || ""), m = await material(p.material, isPages ? null : tint, size); if (!parts.has(m)) parts.set(m, { pos: [], nor: [], uv: [] }); const o = parts.get(m);
        for (let i = 0; i < p.pos.length; i += 3) { let v = [p.pos[i] * k[0], p.pos[i + 1] * k[1], p.pos[i + 2] * k[2]], n = [p.nor[i], p.nor[i + 1], p.nor[i + 2]]; if (lay) { v = [v[1], v[0], v[2]]; n = [-n[1], -n[0], -n[2]].map((q) => -q); }
          if (lean) { v = [v[0] * lc - v[1] * ls, v[0] * ls + v[1] * lc, v[2]]; n = [n[0] * lc - n[1] * ls, n[0] * ls + n[1] * lc, n[2]]; }
          o.pos.push(x + v[0] * c + v[2] * s, y + v[1], z - v[0] * s + v[2] * c); o.nor.push(n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c); }
        // (Laid down, a book's sides change places: its faces are wound the other way.)
        if (lay) { const from = o.pos.length - p.pos.length; for (let i = from; i < o.pos.length; i += 9) for (let q = 0; q < 3; q++) { [o.pos[i + 3 + q], o.pos[i + 6 + q]] = [o.pos[i + 6 + q], o.pos[i + 3 + q]]; [o.nor[i + 3 + q], o.nor[i + 6 + q]] = [o.nor[i + 6 + q], o.nor[i + 3 + q]]; } for (let i = 0; i < p.uv.length; i += 6) o.uv.push(p.uv[i], p.uv[i + 1], p.uv[i + 4], p.uv[i + 5], p.uv[i + 2], p.uv[i + 3]); } else for (const v of p.uv) o.uv.push(v); } };
    await put({ parts: body }, [0, 0, 0], { size: 1024 });
    // (Three or four cloths to a bookcase: a home's books are not a paint chart.)
    const cloths = Array.from({ length: 5 }, () => CLOTHS[Math.floor(rand() * CLOTHS.length)]), used = [];
    for (const [n, b] of boards.entries()) {
      const open = b.high > 5; if (open && tall) continue; if (!open && b.high < 0.13) continue;
      const front = b.z1 - 0.03, deep = b.z1 - b.z0 - 0.05, high = Math.min(b.high, 0.42), from = b.x0 + 0.03, to = b.x1 - 0.03; let x = from; const wide = to - from;
      const thing = async (ids, at, room) => { const ok = ids.filter((q) => things[q].h < high - 0.02 && things[q].w < room && things[q].d < deep + 0.06 && used.at(-1) !== q); if (!ok.length) return 0; const q = ok[Math.floor(rand() * ok.length)], t = things[q]; used.push(q); await put(t, [at + t.w / 2, b.y, b.z0 + 0.02 + Math.max(t.d / 2, deep / 2)], { turn: (rand() - 0.5) * 0.3 }); return t.w; };
      // A run of books, perhaps a stack or a thing beside it, perhaps another run.
      const share = kind === "books" ? 0.72 + rand() * 0.28 : rand() < 0.25 ? 0 : 0.3 + rand() * 0.4, first = rand() < 0.5;
      const run = async (until) => { let tone = cloths[Math.floor(rand() * cloths.length)], hgt = 0.17 + rand() * 0.07; while (x < until) { const v = set[Math.floor(rand() * set.length)]; if (rand() < 0.45) tone = cloths[Math.floor(rand() * cloths.length)]; if (rand() < 0.3) hgt = 0.15 + rand() * 0.11; const h = Math.min(high - 0.02, hgt * (0.97 + rand() * 0.06)), kx = 0.6 + rand() * 0.7, kz = Math.min(deep * 0.95 / v.d, h / v.h * (0.9 + rand() * 0.15)); if (x + v.w * kx > until) break; await put(v, [x, b.y, front - rand() * 0.012], { k: [kx, h / v.h, kz], tint: tone }); x += v.w * kx + 0.0008; } };
      const stack = async (pale = false) => { const count = (pale ? 3 : 2) + Math.floor(rand() * 3); let y = b.y, w = 0; for (let i = 0; i < count; i++) { const v = set[Math.floor(rand() * set.length)], kx = 0.6 + rand() * 0.6, ky = 0.95 + rand() * 0.15; if (y + v.w * kx > b.y + high - 0.02 || x + v.h * ky > to) break; await put(v, [x + rand() * 0.012, y, front - 0.01 - rand() * 0.02], { k: [kx, ky, Math.min(1, deep * 0.9 / v.d)], tint: pale ? PALE[Math.floor(rand() * PALE.length)] : cloths[Math.floor(rand() * cloths.length)], lay: true }); y += v.w * kx; w = Math.max(w, v.h * ky + 0.012); } x += w; };
      // (Boxes, and linen folded in piles.)
      if (kind === "store") { while (x < to - 0.24) { const was = x; if (rand() < 0.45) x += await thing(THINGS.store, x, to - x); else await stack(true); x += (x === was ? 0.2 : 0) + 0.03 + rand() * 0.07; } continue; }
      if (!first) { x += await thing(THINGS[kind], x + 0.02, wide * 0.5) + 0.05; }
      if (share) await run(Math.min(to, x + wide * share));
      if (x < to - 0.27 && rand() < (kind === "mixed" ? 0.5 : 0.35)) { x += 0.04; await stack(); }
      if (x < to - 0.16) { x += 0.05; x += await thing(THINGS[kind], x, to - x); }
      if (kind === "books" && x < to - 0.2) { x += 0.04; await run(to); }
      void n;
    }
    for (const [m, o] of parts) { const acc = (v, t) => doc.createAccessor().setType(t).setArray(new Float32Array(v)).setBuffer(buf), mesh = doc.createMesh(m.getName()).addPrimitive(doc.createPrimitive().setMaterial(m).setAttribute("POSITION", acc(o.pos, "VEC3")).setAttribute("NORMAL", acc(o.nor, "VEC3")).setAttribute("TEXCOORD_0", acc(o.uv, "VEC2"))); scene.addChild(doc.createNode(m.getName()).setMesh(mesh)); }
    await doc.transform(weld(), dedup(), joined(), prune());
    const name = `full_${id.toLowerCase()}_${kind}`, bytes = await io.writeBinary(doc); fs.writeFileSync(path.join(DIR, `${name}.glb`), bytes);
    const tris = [...parts.values()].reduce((s, o) => s + o.pos.length / 9, 0), round = (v) => Math.round(v * 1000) / 1000;
    list[name] = { ...list[id], file: `${name}.glb`, tris, source: "full", of: id, filled: kind, low: all.lo.map(round), size: all.hi.map((v, i) => round(v - all.lo[i])) };
    console.log(name, tris, "triangles", Math.round(bytes.length / 1024), "KB", boards.length, "boards");
  }
}
fs.writeFileSync(LIST, `{\n${Object.entries(list).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(",\n")}\n}\n`);
