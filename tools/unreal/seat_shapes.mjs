// How high and how deep what is sat on really is, by model (docs/213-body.md): server/live/seat-shapes.json.
//
//   node tools/unreal/seat_shapes.mjs <docs folder with interior-assets in it> [out.json]
//
// Each model is looked down on, on a net of 2 cm: its seat is the height most of its middle has between a third and two
// thirds of a man's leg, its back what stands a hand over that behind it. In shares of the model's own box, since a room
// stretches a model to the box its plan gives it (docs/inferred-interiors/renderer.mjs).
// The new homes' own pieces (docs/230-homes.md), put with the others that are in the file already:
//
//   node tools/unreal/seat_shapes.mjs --pieces <pieces.json> <folder of their .glb> [out.json]
//
//   {id: {h, back, front, tall?} or {none: true}: one cannot sit on it}   h of the height; back and front of the depth, from -.5 (behind) to .5
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { DINING_PIECES } from "../../docs/city/dining-kit.mjs";

const own = process.argv[2] === "--pieces", args = process.argv.slice(own ? 4 : 2);
const [docs, out = "server/live/seat-shapes.json"] = args, A = own ? resolve(docs) : resolve(docs, "interior-assets");
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const SIT = new Set(["dining_chair", "chair", "desk_chair", "office_chair", "armchair", "recliner", "sofa", "loveseat", "sectional", "bench", "stool", "bar_stool", "ottoman", "bed", "single_bed"]);
const list = [];
if (own) {
  const all = JSON.parse(readFileSync(process.argv[3], "utf8"));
  // (A bed's mattress is known, for what lies on it; from above its rails are as large. One sits on none that is breast high.)
  for (const [id, p] of Object.entries(all)) if (SIT.has(p.role)) list.push([id, p.file, p.size, { single_bed: "bed", sectional: "sofa" }[p.role] || p.role, /bed$/.test(p.role) ? p.foot ?? p.top?.[0] : null]);
} else {
  const { HOME_KIT } = await import(resolve(A, "spawn/home-kit.mjs"));
  //: Every model a room may sit you on: [id, file, the box it is drawn in (w, h, d), what it is, drawn at its own height].
  list.push(...HOME_KIT.filter((p) => SIT.has(p.role)).map((p) => [p.id, p.model, p.dimensions_m, p.role]));
  const manifest = JSON.parse(readFileSync(resolve(A, "manifest.json"), "utf8")), box = { dining_chair: [0.43, 0.85, 0.43], office_chair: [0.48, 0.9, 0.48], armchair: [0.75, 0.9, 0.8], sofa: [2.2, 0.85, 0.85], bed: [1.5, 0.85, 2], bar_stool: [0.42, 0.8, 0.42] };
  const all = [...(manifest.assets || []), ...Object.values(manifest).flatMap((v) => (v && !Array.isArray(v) && Array.isArray(v.assets) ? v.assets : []))];
  for (const a of all) { const role = [a.role, ...(a.roles || [])].find((r) => box[r]); if (role && a.model && !list.some((q) => q[0] === a.id)) list.push([a.id, a.model, box[role], role]); }
  for (const [id, p] of Object.entries(DINING_PIECES)) if (/^chair/.test(id)) list.push([id, p.file.replace(/^interior-assets\//, ""), p.size, "dining_chair"]);
  for (const [id, size] of [["clinic-chair-0", null], ["clinic-chair-1", null], ["bank-lounge-0", null], ["bank-lounge-1", null], ["bank-lounge-2", null]]) list.push([id, `spawn/trades/${id}.glb`, size, "chair"]);
  list.push(["bar-stool", "bar_chair_round_01/bar_chair_round_01.gltf", [0.48, 0.75, 0.49], "bar_stool"]);
}

async function triangles(file) {
  const doc = await io.read(file), tris = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const at = prim.getAttribute("POSITION"), ix = prim.getIndices(), n = ix ? ix.getCount() : at.getCount(), v = [0, 0, 0];
      for (let i = 0; i < n; i += 1) { at.getElement(ix ? ix.getScalar(i) : i, v); tris.push(m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]); }
    }
  }
  return tris;
}

export function shapeOf(tris, size, role) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k += 1) { lo[k] = Math.min(lo[k], tris[i + k]); hi[k] = Math.max(hi[k], tris[i + k]); }
  const own = hi.map((v, k) => v - lo[k]); size ||= own;
  // (The renderer turns one round whose upper quarter is in front: its back. At the vertices, as there.)
  let sum = 0, n = 0; const cut = lo[1] + own[1] * 0.75;
  for (let i = 0; i < tris.length; i += 3) if (tris[i + 1] >= cut) { sum += tris[i + 2] - (lo[2] + hi[2]) / 2; n += 1; }
  const turn = !["bench", "stool", "bar_stool"].includes(role) && n && sum / n > 0.02 * own[2] ? -1 : 1;
  const C = 0.02, W = Math.ceil(size[0] / C), D = Math.ceil(size[2] / C), top = new Float32Array(W * D).fill(-1);
  const P = (i) => [turn * ((tris[i] - lo[0]) / own[0] - 0.5) * size[0] + size[0] / 2, (tris[i + 1] - lo[1]) / own[1] * size[1], turn * ((tris[i + 2] - lo[2]) / own[2] - 0.5) * size[2] + size[2] / 2];
  for (let t = 0; t < tris.length; t += 9) {
    const a = P(t), b = P(t + 3), c = P(t + 6), area = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]); if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) / C)), x1 = Math.min(W - 1, Math.floor(Math.max(a[0], b[0], c[0]) / C)), z0 = Math.max(0, Math.floor(Math.min(a[2], b[2], c[2]) / C)), z1 = Math.min(D - 1, Math.floor(Math.max(a[2], b[2], c[2]) / C));
    for (let i = x0; i <= x1; i += 1) for (let k = z0; k <= z1; k += 1) {
      const x = (i + 0.5) * C, z = (k + 0.5) * C, u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / area, v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / area;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const y = a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v; if (y > top[k * W + i]) top[k * W + i] = y;
    }
  }
  // What most of the middle is, to the centimetre. (A bed: its foot half, where one sits.)
  const high = role === "bar_stool" ? [0.55, 0.95] : [0.2, 0.68], count = new Map(), bed = role === "bed";
  const mid = (i) => bed ? i * C < 0.35 || (W - i) * C < 0.35 : Math.abs((i + 0.5) * C - size[0] / 2) < Math.min(size[0] * 0.3, 0.3);
  for (let k = bed ? D >> 1 : 0; k < D; k += 1) for (let i = 0; i < W; i += 1) { const y = top[k * W + i]; if (mid(i) && y > high[0] && y < high[1]) { const q = Math.round(y * 50); for (const d of [-1, 0, 1]) count.set(q + d, (count.get(q + d) || 0) + (d ? 1 : 2)); } }
  if (!count.size) return null;
  const q = [...count].sort((a, b) => b[1] - a[1])[0][0] / 50; let s = 0, m = 0;
  for (let k = 0; k < D; k += 1) for (let i = 0; i < W; i += 1) { const y = top[k * W + i]; if (mid(i) && Math.abs(y - q) < 0.035) { s += y; m += 1; } }
  if (process.env.SEAT_ROWS) { const g = []; for (let k = 0; k < D; k += 2) { const row = []; for (let i = 0; i < W; i += 2) row.push(String(Math.round(top[k * W + i] * 100)).padStart(3)); g.push(row.join("")); } console.log(g.join("\n")); }
  const h = s / m, r2 = (v) => Math.round(v * 1000) / 1000;
  // Along the middle: where the seat begins in front, and where the back stands a hand over it.
  let front = -1, back = null;
  for (let k = 0; k < D; k += 1) {
    const row = []; for (let i = 0; i < W; i += 1) if (Math.abs((i + 0.5) * C - size[0] / 2) < Math.min(0.14, size[0] * 0.3)) row.push(top[k * W + i]);
    row.sort((a, b) => a - b); const y = row[row.length >> 1];
    if (Math.abs(y - h) < 0.06) front = (k + 1) * C;
    if (row[Math.floor(row.length * 0.75)] > h + 0.12 && (k + 0.5) * C < size[2] * 0.6) back = (k + 1) * C;
  }
  return { h: r2(h / size[1]), ...(bed ? {} : { front: r2(front / size[2] - 0.5), ...(back === null ? {} : { back: r2(back / size[2] - 0.5) }) }), cm: Math.round(h * 100) };
}

const said = own && existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
for (const [id, model, size, role, lie] of list) {
  if (lie) { said[id] = lie > 0.85 ? { none: true } : { h: Math.round(lie / size[1] * 1000) / 1000, cm: Math.round(lie * 100) }; console.log(id.padEnd(30), role.padEnd(13), JSON.stringify(said[id])); continue; }
  if (process.env.SEAT_ROWS && id !== process.env.SEAT_ROWS) continue;
  const file = resolve(A, model.replace(/^interior-assets\//, "")); if (!existsSync(file)) { console.log("no file", id, model); continue; }
  try { const s = shapeOf(await triangles(file), size, role); if (s) { said[id] = s; console.log(id.padEnd(30), role.padEnd(13), JSON.stringify(s)); } else console.log("no seat", id); } catch (e) { console.log(id, e.message); }
}
if (!own) {
  // (A bare frame: the room lays bedding on it, renderer.mjs.)
  if (said.old_bed_frame) said.old_bed_frame = { h: 0.655, cm: 56 };
  // What the engine draws itself (renderer.mjs fixture), in metres, whatever its box.
  Object.assign(said, { "procedural:bed": { at: 0.56 }, "procedural:sofa": { at: 0.56, back_m: 0.17 }, "procedural:booth": { at: 0.54, back_m: 0.14 }, "procedural:banquette": { at: 0.46, back_m: 0.17 }, "procedural:laminate": { at: 0.455, back_m: 0.06 }, "procedural:chair": { at: 0.49, back_m: 0.02 }, "procedural:bar_stool": { at: 0.75 } });
}
writeFileSync(out, `{\n${Object.keys(said).map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(said[k])}`).join(",\n")}\n}\n`);
