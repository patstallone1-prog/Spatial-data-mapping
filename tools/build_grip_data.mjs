// Builds docs/city/grips.json (docs/130-grip-engine.md): for every model of the object lab
// (docs/city/objects.json), its shape as the grip engine reads it -- slices across its longest
// side and across its height, each the half-widths and centre of the model's surface there (mm) and
// whether the section is round -- and, for every item that can be held, the hand wraps solved ahead
// (grip-solve.mjs) for the one or two grips the ladder (grip.mjs) ranks best at ordinary strength.
//
//   node tools/build_grip_data.mjs            # writes docs/city/grips.json
//   node tools/build_grip_data.mjs --check    # exits 1 if the file on disk is out of date
//
// Reads the .glb files directly (meshopt + quantised positions): no three.js, no browser.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MeshoptDecoder } from "../docs/vendor/three-0.160.0/examples/jsm/libs/meshopt_decoder.module.js";
import { SLICES, factsOf, gripPlan, PRECOMPUTE_STRENGTHS } from "../docs/city/grip.mjs";
import { solveWrap, solvedGrip, packWrap, wrapKey } from "../docs/city/grip-solve.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const O = JSON.parse(fs.readFileSync(path.join(root, "docs/city/objects.json"), "utf8"));
const R = JSON.parse(fs.readFileSync(path.join(root, "docs/city/rules.json"), "utf8"));

const COMPONENT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

function mat4(n) {
  if (n.matrix) return n.matrix.slice();
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1];
}
const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };

//: The triangles of a .glb's "near" tier (or the whole scene), as a flat array of world positions.
async function trianglesOf(file) {
  await MeshoptDecoder.ready;
  const buf = fs.readFileSync(file);
  const jsonLen = buf.readUInt32LE(12), J = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
  const binAt = 20 + jsonLen + 8, bin = buf.subarray(binAt);
  const views = new Map();
  const view = (i) => {
    if (views.has(i)) return views.get(i);
    const v = J.bufferViews[i], ext = v.extensions?.EXT_meshopt_compression;
    let out;
    if (ext) {
      out = new Uint8Array(ext.count * ext.byteStride);
      MeshoptDecoder.decodeGltfBuffer(out, ext.count, ext.byteStride, new Uint8Array(bin.buffer, bin.byteOffset + (ext.byteOffset || 0), ext.byteLength), ext.mode, ext.filter);
    } else out = new Uint8Array(bin.buffer, bin.byteOffset + (v.byteOffset || 0), v.byteLength);
    const rec = { data: out, stride: ext?.byteStride || v.byteStride || 0 };
    views.set(i, rec);
    return rec;
  };
  const read = (ai) => {
    const a = J.accessors[ai], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], T = COMPONENT[a.componentType], v = view(a.bufferView);
    const stride = v.stride || n * T.BYTES_PER_ELEMENT, out = new Float64Array(a.count * n);
    const dv = new DataView(v.data.buffer, v.data.byteOffset, v.data.byteLength), k = a.normalized ? 1 / NORM[a.componentType] : 1;
    const get = { 5120: "getInt8", 5121: "getUint8", 5122: "getInt16", 5123: "getUint16", 5125: "getUint32", 5126: "getFloat32" }[a.componentType];
    for (let i = 0; i < a.count; i += 1) for (let c = 0; c < n; c += 1) out[i * n + c] = dv[get]((a.byteOffset || 0) + i * stride + c * T.BYTES_PER_ELEMENT, true) * k;
    return out;
  };
  const tris = [];
  const walk = (ni, M) => {
    const n = J.nodes[ni], W = mul(M, mat4(n));
    if (n.mesh !== undefined) for (const p of J.meshes[n.mesh].primitives) {
      if ((p.mode ?? 4) !== 4 || p.attributes.POSITION === undefined) continue;
      const pos = read(p.attributes.POSITION), idx = p.indices !== undefined ? read(p.indices) : null, count = idx ? idx.length : pos.length / 3;
      for (let i = 0; i < count; i += 1) {
        const v = (idx ? idx[i] : i) * 3, x = pos[v], y = pos[v + 1], z = pos[v + 2];
        tris.push(W[0] * x + W[4] * y + W[8] * z + W[12], W[1] * x + W[5] * y + W[9] * z + W[13], W[2] * x + W[6] * y + W[10] * z + W[14]);
      }
    }
    for (const c of n.children || []) walk(c, W);
  };
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const parentOf = new Map();
  J.nodes.forEach((n, i) => (n.children || []).forEach((c) => parentOf.set(c, i)));
  const near = J.nodes.findIndex((n) => n.name === "near");
  if (near >= 0) {
    // (The tier's own place is taken off by the loader -- objects.mjs load -- so only what is under it counts.)
    for (const c of J.nodes[near].children || []) walk(c, I);
  } else for (const s of J.scenes[J.scene || 0].nodes) walk(s, I);
  return tris;
}

//: Points on the surface: every triangle sampled finely enough that no slice is stepped over.
function surfacePoints(tris, step) {
  const pts = [];
  for (let i = 0; i < tris.length; i += 9) {
    const a = [tris[i], tris[i + 1], tris[i + 2]], b = [tris[i + 3], tris[i + 4], tris[i + 5]], c = [tris[i + 6], tris[i + 7], tris[i + 8]];
    const e = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]), Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]));
    const n = Math.max(1, Math.min(24, Math.ceil(e / step)));
    for (let u = 0; u <= n; u += 1) for (let v = 0; v <= n - u; v += 1) {
      const s = u / n, t = v / n, r = 1 - s - t;
      pts.push(a[0] * r + b[0] * s + c[0] * t, a[1] * r + b[1] * s + c[1] * t, a[2] * r + b[2] * s + c[2] * t);
    }
  }
  return pts;
}

//: The slices of ``pts`` across ``axis`` (0 x, 1 y, 2 z): for each of ``n`` slabs from the low end,
//: [half-width on the first other axis, half-width on the second, centre on each (all mm), round].
function slicesOf(pts, box, axis, n) {
  const [u, v] = [0, 1, 2].filter((k) => k !== axis), lo = box.min[axis], len = box.max[axis] - lo || 1e-6;
  const S = Array.from({ length: n }, () => ({ u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity, pts: [] }));
  for (let i = 0; i < pts.length; i += 3) {
    const p = [pts[i], pts[i + 1], pts[i + 2]], k = Math.max(0, Math.min(n - 1, Math.floor(((p[axis] - lo) / len) * n)));
    const s = S[k];
    if (p[u] < s.u0) s.u0 = p[u]; if (p[u] > s.u1) s.u1 = p[u]; if (p[v] < s.v0) s.v0 = p[v]; if (p[v] > s.v1) s.v1 = p[v];
    if (s.pts.length < 6000) s.pts.push(p[u], p[v]);
  }
  return S.map((s) => {
    if (!s.pts.length) return [0, 0, 0, 0, 0];
    const hu = (s.u1 - s.u0) / 2, hv = (s.v1 - s.v0) / 2, cu = (s.u0 + s.u1) / 2, cv = (s.v0 + s.v1) / 2;
    // Round or square: how far the surface reaches into the corners of its own box.
    let corner = 0;
    for (let i = 0; i < s.pts.length; i += 2) { const a = (s.pts[i] - cu) / (hu || 1e-6), b = (s.pts[i + 1] - cv) / (hv || 1e-6); if (a * a + b * b > 1.32) corner += 1; }
    const round = corner / (s.pts.length / 2) < 0.02 ? 1 : 0;
    return [Math.round(hu * 1000), Math.round(hv * 1000), Math.round(cu * 1000), Math.round(cv * 1000), round];
  });
}

async function profileOf(id) {
  const a = O.assets[id];
  const tris = await trianglesOf(path.join(root, "docs/city/models/objects", a.file));
  const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k += 1) { box.min[k] = Math.min(box.min[k], tris[i + k]); box.max[k] = Math.max(box.max[k], tris[i + k]); }
  const size = [0, 1, 2].map((k) => box.max[k] - box.min[k]);
  const long = size.indexOf(Math.max(...size));
  const pts = surfacePoints(tris, Math.max(...size) / (SLICES.long * 3));
  const out = { size: size.map((s) => Math.round(s * 1000)), min: box.min.map((s) => Math.round(s * 1000)), long, l: slicesOf(pts, box, long, SLICES.long) };
  // Across its height too, where that is not its longest side: a handle over the top shows there.
  if (long !== 1) out.y = slicesOf(pts, box, 1, SLICES.up);
  return out;
}

const assets = {};
for (const id of Object.keys(O.assets).sort()) {
  try {
    const p = await profileOf(id), dims = O.assets[id].dims;
    // (A model read wrongly is worse than none: it must come out the size the lab recorded.)
    const off = Math.max(...p.size.map((mm, k) => Math.abs(mm / 1000 - dims[k]))) / Math.max(...dims);
    if (!(off < 0.03)) { console.warn(`shape not used (read ${p.size.map((mm) => mm / 1000)} m, recorded ${dims}): ${id}`); continue; }
    assets[id] = p;
  } catch (error) { console.warn("no shape:", id, error.message); }
}

// The wraps solved ahead: every item that can be held, the best one or two grips of its ladder at
// the strengths most people have, each hand; stored once per (shape, grip, hand).
const data = { assets }, H = R.handling.grip.hand;
const wraps = {}, stats = { items: 0, refused: 0, solves: 0, ms: 0, worst_ms: 0, poor: [], second: [] };
// (A cache that keeps everything and writes each solve down as it is made.)
const cache = { get(facts, shape, h) {
  const key = wrapKey(facts, h);
  if (cache.live.has(key)) return cache.live.get(key);
  const t0 = performance.now(), w = solveWrap(shape, h, H), ms = performance.now() - t0;
  stats.solves += 1; stats.ms += ms; stats.worst_ms = Math.max(stats.worst_ms, ms);
  cache.live.set(key, w); wraps[key] = packWrap(w);
  return w;
}, live: new Map() };
for (const sku of Object.keys(R.items)) {
  const it = R.items[sku];
  if (it.kg === undefined || it.service) continue;
  stats.items += 1;
  const facts = factsOf(R, O, data, sku);
  for (const strength of PRECOMPUTE_STRENGTHS) for (const action of facts.actions) {
    const first = gripPlan(R, facts, { strength, action });
    const got = solvedGrip(R, facts, cache, { strength, action });
    if (!got.plan.ok) { if (action === "carry" && strength === PRECOMPUTE_STRENGTHS[0]) stats.refused += 1; continue; }
    if (first.ok && got.plan.rung !== first.rung && action === "carry" && strength === PRECOMPUTE_STRENGTHS[0]) stats.second.push(`${sku}:${first.rung}>${got.plan.rung}`);
    if (got.poor && action === "carry" && strength === PRECOMPUTE_STRENGTHS[0]) stats.poor.push(`${sku}:${got.plan.rung}`);
  }
}

const out = {
  schema: "kerbside.city_grips/1",
  basis: "tools/build_grip_data.mjs: each object-lab model's shape in slices (mm: half-widths and centre of the surface across its longest side, and across its height), and the hand wraps solved ahead for the grips the ladder ranks best (docs/130-grip-engine.md). Rebuild after objects.json, the models, or rules.json handling.grip change.",
  slices: SLICES,
  assets, wraps,
};
const file = path.join(root, "docs/city/grips.json");
const text = JSON.stringify(out).replace(/"(assets|wraps)":\{/g, '\n"$1":{\n').replace(/\},"/g, '},\n"') + "\n";
if (process.argv.includes("--check")) {
  const same = fs.existsSync(file) && fs.readFileSync(file, "utf8") === text;
  console.log(same ? "grips.json is up to date" : "grips.json is OUT OF DATE: node tools/build_grip_data.mjs");
  process.exit(same ? 0 : 1);
}
fs.writeFileSync(file, text);
console.log(`grips.json: ${Object.keys(assets).length} shapes, ${Object.keys(wraps).length} wraps for ${stats.items} items (${stats.refused} refused at strength ${PRECOMPUTE_STRENGTHS[0]}), ${(text.length / 1024).toFixed(0)} KB`);
console.log(`solves ${stats.solves}, mean ${(stats.ms / Math.max(1, stats.solves)).toFixed(2)} ms, worst ${stats.worst_ms.toFixed(2)} ms; poor: ${stats.poor.length}`);
if (stats.poor.length) console.log(stats.poor.slice(0, 40).join("  "));
if (stats.second.length) console.log(`taken on the second rung (no hold on the first): ${stats.second.join("  ")}`);
