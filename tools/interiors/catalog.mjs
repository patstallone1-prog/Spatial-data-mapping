#!/usr/bin/env node
// Every piece a home is furnished with, measured: its size, the height one sets things down at, its color, its triangles.
//   node tools/interiors/catalog.mjs --abo DIR --kit DIR --old DIR --out DIR --list FILE      (docs/230-homes.md)
// --old: the older store's pieces (home-pieces.json, tools/unreal/home_pieces.mjs). The models are put together in --out.
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { dequantize, simplify, weld, prune } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
const arg = (k) => process.argv[process.argv.indexOf(`--${k}`) + 1], HERE = path.dirname(new URL(import.meta.url).pathname), read = (f) => JSON.parse(fs.readFileSync(f));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
await MeshoptDecoder.ready; await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
//: Looked at and not fit: broken when made small, a brand on it, or an empty back (docs/230-homes.md).
const UNFIT = new Set("B0857JW1B9 B0853QJ6VS B0857JWWVP B07QK35B7K B07B4VXZZC B075QMHYVD B07HSL4TS1 B07B4Y45GY B07JFGPVZD B0722L1N3X B073WHYS32 B071V8DQTL B07B4ZZGKK B07B4YXR45 B07B4YR6KF B07B4YZWKD B07MF1RNW1 B07B8RYY41 B07B7DL32H B0857JZJPR B07PQS58XN B07B4YXRQ6 B07B51N75G B07B78G1BW B07B79WSKT B07B7GYMQ9 B07B4SBZJJ B07B7DFR8X B07B7DMLPL".split(" "));
//: How far a throw hangs down a bed's sides.
const HANGS_M = 0.13;
async function measure(file, frame = false) {
  const doc = await io.read(file), C = 0.02, tris = [], colors = [];
  let n = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute("POSITION"), idx = prim.getIndices(), count = idx ? idx.getCount() : pos.getCount(), v = [], p = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i += 1) { pos.getElement(i, p); v.push([m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]); }
      for (let i = 0; i < count; i += 3) tris.push([0, 1, 2].map((k) => v[idx ? idx.getScalar(i + k) : i + k]));
      n += count / 3; colors.push([prim.getMaterial(), count / 3]);
    }
  }
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const t of tris) for (const q of t) for (let i = 0; i < 3; i += 1) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
  const W = Math.max(1, Math.ceil((hi[0] - lo[0]) / C)), D = Math.max(1, Math.ceil((hi[2] - lo[2]) / C)), map = new Float32Array(W * D).fill(-1);
  for (const [a, b, c] of tris) {
    const den = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(den) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor((Math.min(a[0], b[0], c[0]) - lo[0]) / C)), x1 = Math.min(W - 1, Math.floor((Math.max(a[0], b[0], c[0]) - lo[0]) / C)), z0 = Math.max(0, Math.floor((Math.min(a[2], b[2], c[2]) - lo[2]) / C)), z1 = Math.min(D - 1, Math.floor((Math.max(a[2], b[2], c[2]) - lo[2]) / C));
    for (let z = z0; z <= z1; z += 1) for (let x = x0; x <= x1; x += 1) { const px = lo[0] + (x + 0.5) * C, pz = lo[2] + (z + 0.5) * C, u = ((b[2] - c[2]) * (px - c[0]) + (c[0] - b[0]) * (pz - c[2])) / den, v = ((c[2] - a[2]) * (px - c[0]) + (a[0] - c[0]) * (pz - c[2])) / den; if (u < -0.01 || v < -0.01 || u + v > 1.01) continue; const y = u * a[1] + v * b[1] + (1 - u - v) * c[1] - lo[1]; if (y > map[z * W + x]) map[z * W + x] = y; }
  }
  // the highest level a quarter of the outline shares
  const bins = new Map(); for (const y of map) if (y >= 0) { const k = Math.round(y / 0.01); bins.set(k, (bins.get(k) || 0) + 1); }
  let top = null; for (const k of [...bins.keys()].sort((a, b) => b - a)) { const s = (bins.get(k) || 0) + (bins.get(k - 1) || 0) + (bins.get(k + 1) || 0); if (s > W * D * 0.25) { top = k; break; } }
  let flat = null; if (top !== null) { let best = -1, b = top; for (const k of [top - 1, top, top + 1]) if ((bins.get(k) || 0) > best) { best = bins.get(k) || 0; b = k; } const X = [W, 0], Z = [D, 0], all = []; map.forEach((y, i) => { if (Math.abs(y - b * 0.01) < 0.012) { all.push(y); const x = i % W, z = Math.floor(i / W); X[0] = Math.min(X[0], x); X[1] = Math.max(X[1], x + 1); Z[0] = Math.min(Z[0], z); Z[1] = Math.max(Z[1], z + 1); } }); all.sort((a, b2) => a - b2); flat = [+all[all.length >> 1].toFixed(3), +((X[1] - X[0]) * C).toFixed(2), +((Z[1] - Z[0]) * C).toFixed(2)]; }
  let r = [0, 0, 0], w = 0; for (const [mat, k] of colors) { if (!mat) continue; const f = mat.getBaseColorFactor(), t = mat.getBaseColorTexture(); let c = [1, 1, 1]; if (t) { const s = await sharp(Buffer.from(t.getImage())).resize(32, 32, { fit: "fill" }).removeAlpha().raw().toBuffer(); let q = 0; c = [0, 0, 0]; for (let i = 0; i < s.length; i += 3) { const sum = s[i] + s[i + 1] + s[i + 2]; if (sum < 12 || sum > (frame ? 480 : 756)) continue; /* a bed is the color of its frame, not of its sheets */ for (let j = 0; j < 3; j += 1) c[j] += (s[i + j] / 255) ** 2.2; q += 1; } c = c.map((v) => (q ? v / q : 0.8)); } for (let j = 0; j < 3; j += 1) r[j] += c[j] * f[j] * k; w += k; }
  r = r.map((v) => Math.round(255 * (v / (w || 1)) ** (1 / 2.2)));
  // how high the foot of a bed bulges: a throw lies on that
  let foot = 0, span = 0; if (frame) for (let z = Math.floor(D * 0.54); z < D * 0.9; z += 1) for (let x = Math.floor(W * 0.06); x < W * 0.94; x += 1) foot = Math.max(foot, map[z * W + x]);
  // (and how wide the bed is there where its ends hang: bedding and rails from a hand's breadth under the top)
  if (frame) for (let z = Math.floor(D * 0.54); z < D * 0.9; z += 1) { let a = W, b = 0; for (let x = 0; x < W; x += 1) if (map[z * W + x] > foot - HANGS_M) { a = Math.min(a, x); b = Math.max(b, x + 1); } span = Math.max(span, 2 * Math.max(W / 2 - a, b - W / 2) * C); }
  return { ...(frame ? { foot: +foot.toFixed(3), span: +span.toFixed(3) } : {}), low: lo.map((v) => +v.toFixed(3)), size: lo.map((v, i) => +(hi[i] - v).toFixed(3)), top: flat, color: `#${r.map((v) => Math.min(255, v).toString(16).padStart(2, "0")).join("")}`, tris: n };
}
if (process.argv.includes("--beds")) {  // (the beds alone measured again: --beds --out DIR --list FILE)
  const had = read(arg("list")); for (const p of Object.values(had)) if (p.role === "bed" || p.role === "single_bed") { const m = await measure(path.join(arg("out"), p.file), true); p.foot = m.foot; p.span = m.span; }
  fs.writeFileSync(arg("list"), `{\n${Object.entries(had).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(",\n")}\n}\n`); process.exit(0);
}
const out = arg("out"), list = {}; fs.mkdirSync(out, { recursive: true });
const add = async (id, role, file, more) => { const m = await measure(file, role === "bed" || role === "single_bed"), name = `${id.replace(/[^a-zA-Z0-9_]/g, "_")}.glb`; fs.copyFileSync(file, path.join(out, name)); list[id] = { role, file: name, ...m, ...more }; };
if (process.argv.includes("--add")) {  // (a few more, into the list there is: --add DIR --out DIR --list FILE)
  const had = read(arg("list")); for (const [id, p] of Object.entries(read(path.join(arg("add"), "pieces.json")))) { if (had[id]) continue; await add(id, p.kind, path.join(arg("add"), `${id}.glb`), { finish: p.finish, source: "kit", ...(p.top ? { rim: p.top } : {}), ...(p.credit ? { credit: p.credit, page: p.page } : {}) }); had[id] = list[id]; }
  fs.writeFileSync(arg("list"), `{\n${Object.entries(had).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(",\n")}\n}\n`); console.log(Object.keys(list).length, "added"); process.exit(0);
}
const abo = read(path.join(arg("abo"), "pieces.json")), index = read(path.join(arg("abo"), "../abo/models.json"));
//: Three wardrobes come all but black: stained as oak and walnut instead, their grain kept.
const STAIN = { B07GFS1WDY: "#b3936c", B07GFWW3S8: "#9c7856", B07GFS1R5B: "#c3ad8c", B07DB9638P: "#7a5840" };
async function stained(id, tone) { const doc = await io.read(path.join(arg("abo"), `${id}.glb`)), c = [1, 3, 5].map((i) => parseInt(tone.slice(i, i + 2), 16)); for (const t of new Set(doc.getRoot().listMaterials().map((m) => m.getBaseColorTexture()).filter(Boolean))) { const { data, info } = await sharp(Buffer.from(t.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true }); let m = 0; for (const v of data) m += v; m /= data.length; for (let i = 0; i < data.length; i += 3) { const l = (data[i] + data[i + 1] + data[i + 2]) / 3, k = Math.min(1.35, 0.72 + 0.28 * (l / m)); for (let j = 0; j < 3; j += 1) data[i + j] = Math.min(255, c[j] * k); } t.setImage(await sharp(data, { raw: info }).jpeg({ quality: 86 }).toBuffer()).setMimeType("image/jpeg"); } const to = path.join(out, "stain.glb"); await io.write(to, doc); return to; }
for (const [id, p] of Object.entries(abo)) if (!UNFIT.has(id)) await add(id, p.kind, STAIN[id] ? await stained(id, STAIN[id]) : path.join(arg("abo"), `${id}.glb`), { tint: index[id]?.color || "", source: "abo" });
for (const [id, p] of Object.entries(read(path.join(arg("kit"), "pieces.json")))) await add(id, p.kind, path.join(arg("kit"), `${id}.glb`), { finish: p.finish, source: "kit", ...(p.top ? { rim: p.top } : {}), ...(p.drop ? { drop: p.drop } : {}), ...(p.credit ? { credit: p.credit, page: p.page } : {}) });
//: Turned to face +z, brought evenly to its real size, and no heavier than it need be.
async function fitted(file, turn, scale, most, to, role_error = 0.006) {
  const doc = await io.read(file), scene = doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0], t = (turn * Math.PI) / 360, hub = doc.createNode("fit").setRotation([0, Math.sin(t), 0, Math.cos(t)]).setScale([scale, scale, scale]);
  for (const n of scene.listChildren()) { scene.removeChild(n); hub.addChild(n); } scene.addChild(hub);
  let n = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) n += (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3;
  if (n > most * 1.2) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: most / n, error: role_error }), prune());
  await io.write(to, doc);
}
const MOST = { armchair: 5000, sofa: 6000, bathtub: 4000, toilet: 3500, cooker: 6000, laptop: 1500, plant_small: 3000, shoe_rack: 2500, plant: 4500, chess: 5000, book_row: 2400, globe: 2500 };
//: Poly Haven's (CC0), at their own size (polyhaven_pieces.mjs); these scales bring a toy to a toy's.
const HAVEN = { alarm_clock_01: 1, wooden_bowl_01: 1, cardboard_box_01: 1, wooden_candlestick: 1, chess_set: 0.75, rubber_duck_toy: 0.45, boombox: 0.75, vintage_grandfather_clock_01: 0.95, ceramic_vase_01: 0.8, ceramic_vase_02: 0.9, ceramic_vase_03: 0.8, brass_vase_01: 0.6, wicker_basket_02: 1, potted_plant_01: 1, potted_plant_02: 1, book_encyclopedia_set_01: 0.9 };
const haven = read(path.join(arg("ph"), "pieces.json")), fit = path.join(out, "fit.glb");
for (const [id, scale] of Object.entries(HAVEN)) { await fitted(path.join(arg("ph"), `${id}.glb`), 0, scale, MOST[haven[id].kind] || 2600, fit, 0.02); await add(id, haven[id].kind, fit, { source: "haven" }); fs.rmSync(fit); }
//: From the game's own objects (docs/city/objects.json has each one's license): only the nearest of the three shapes in a file.
const goods = read(path.join(HERE, "../../docs/city/objects.json")).assets;
for (const [id, role, turn, scale] of [["imp-bicycle", "bicycle", 90, 1], ["ph-metal_toolbox", "toolbox", 0, 1], ["ph-old_tyre", "tire", 0, 1], ["ph-wooden_ladder", "ladder", 0, 1], ["ph-cardboard_box_01", "box_floor", 0, 1.2]]) {
  const doc = await io.read(path.join(HERE, "../../docs/city/models/objects", `${id}.glb`)); for (const n of doc.getRoot().listNodes()) if (/^(far|low)/.test(n.getName())) { n.traverse((c) => c !== n && c.dispose()); n.dispose(); } await doc.transform(prune(), dequantize()); const raw = path.join(out, "raw.glb"); await io.write(raw, doc);
  const tall = (await measure(raw)).size[1]; await fitted(raw, turn, (scale * goods[id].dims[1]) / tall, 4000, fit); await add(id, role, fit, { source: goods[id].license.startsWith("CC0") ? "haven" : "goods", credit: `${goods[id].title || id}, ${goods[id].author || goods[id].provider} (${goods[id].license})`, page: goods[id].source }); fs.rmSync(fit); fs.rmSync(raw);
}
const old = read(path.join(HERE, "../unreal/home-pieces.json")).pieces;
for (const line of fs.readFileSync(path.join(HERE, "home-picks.txt"), "utf8").split("\n")) {
  if (!line || line.startsWith("#")) continue;
  const [role, ...ids] = line.split(/\s+/);
  for (const word of ids) {
    const [, want, turn = "0", scale = "1"] = word.match(/^([^@*]+)(?:@(-?[\d.]+))?(?:\*([\d.]+))?$/), hits = Object.keys(old).filter((k) => k === want || k.startsWith(`objaverse:${want}`) || (want.startsWith("spawn") && k.startsWith(want)));
    if (!hits.length) console.log("no such piece", want);
    for (const id of hits) {
      const file = path.join(arg("old"), `${old[id].mesh}.glb`), made = path.join(out, "fit.glb"); if (!fs.existsSync(file)) { console.log("no file", id); continue; }
      await fitted(file, +turn, +scale, MOST[role] || 4500, made); await add(id, role, made, { source: "store" }); fs.rmSync(made);
    }
  }
}
fs.writeFileSync(arg("list"), `{\n${Object.entries(list).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(",\n")}\n}\n`);
const roles = {}; for (const p of Object.values(list)) roles[p.role] = (roles[p.role] || 0) + 1; console.log(Object.keys(list).length, "pieces", JSON.stringify(roles));
