// What is seen past the edge of the city Unreal has built: the web's simple city, landscape and
// bridges (far_city_page.js), less what is built, as .glb pieces for far_city_setup.py. Seen, never
// walked on.
//
//   node tools/unreal/far_city.mjs receive <raw folder> <port>
//   node tools/unreal/far_city.mjs pack <raw folder> <out folder> "<ix:iz;...>" [water.json ...]
//        (the built city's own water: the landscape's rough shore gives way to it)

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const TILE_M = 250;
//: How far out each sort is kept (m from anything built), and the piece it goes in (m on a side).
export const KEEP_M = { paint: 250, yellow: 250, tactile: 0, lawn: 5000, walk: 2000, road: 12000, building: 1e9, massing: 1e9, land: 1e9, bridge: 1e9 };
export const pieceM = (away) => (away < 1500 ? 500 : away < 6000 ? 2000 : 8000);

export const awayFrom = (x, z, built) => {
  let d = Infinity;
  for (const [i, j] of built) d = Math.min(d, Math.hypot(Math.max(0, i * TILE_M - x, x - (i + 1) * TILE_M), Math.max(0, j * TILE_M - z, z - (j + 1) * TILE_M)));
  return d;
};

//: A convex polygon of [x, y, z, ...more] cut on axis `a` at `at`: [the part below, the part above].
export function split(poly, a, at) {
  const low = [], high = [];
  for (let i = 0; i < poly.length; i += 1) {
    const p = poly[i], q = poly[(i + 1) % poly.length], dp = p[a] - at, dq = q[a] - at;
    if (dp <= 0) low.push(p);
    if (dp >= 0) high.push(p);
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) { const t = dp / (dp - dq), m = p.map((v, k) => v + (q[k] - v) * t); m[a] = at; low.push(m); high.push(m); }
  }
  return [low.length > 2 ? low : null, high.length > 2 ? high : null];
}

//: The parts of a triangle that lie on no built tile (`built`: a Set of "ix:iz"). One that touches
//: none comes back as it was.
export function outsideBuilt(tri, built) {
  const lo = (a) => Math.floor(Math.min(tri[0][a], tri[1][a], tri[2][a]) / TILE_M), hi = (a) => Math.floor(Math.max(tri[0][a], tri[1][a], tri[2][a]) / TILE_M);
  const x0 = lo(0), x1 = hi(0), z0 = lo(2), z1 = hi(2);
  let touches = false;
  for (let i = x0; i <= x1 && !touches; i += 1) for (let j = z0; j <= z1; j += 1) if (built.has(`${i}:${j}`)) { touches = true; break; }
  if (!touches) return [tri];
  const kept = [];
  let rest = tri;
  for (let i = x0; i <= x1 && rest; i += 1) {
    let [column, more] = i < x1 ? split(rest, 0, (i + 1) * TILE_M) : [rest, null];
    rest = more;
    for (let j = z0; j <= z1 && column; j += 1) {
      const [cell, below] = j < z1 ? split(column, 2, (j + 1) * TILE_M) : [column, null];
      column = below;
      if (cell && !built.has(`${i}:${j}`)) kept.push(cell);
    }
  }
  return kept.flatMap((p) => p.slice(2).map((_, k) => [p[0], p[k + 1], p[k + 2]]));
}

//: Vertices the same to a centimetre, a colour step and a texture step are one.
export class Piece {
  constructor() { this.seen = new Map(); this.P = []; this.C = []; this.U = []; this.I = []; }
  add(tri) {
    const at = tri.map((v) => {
      const key = `${Math.round(v[0] * 100)},${Math.round(v[1] * 100)},${Math.round(v[2] * 100)},${Math.round(v[3] * 255)},${Math.round(v[4] * 255)},${Math.round(v[5] * 255)},${Math.round((v[6] || 0) * 50)},${Math.round((v[7] || 0) * 50)}`;
      let k = this.seen.get(key);
      if (k === undefined) { k = this.P.length / 3; this.seen.set(key, k); this.P.push(v[0], v[1], v[2]); this.C.push(v[3], v[4], v[5]); this.U.push(v[6] || 0, v[7] || 0); }
      return k;
    });
    if (at[0] !== at[1] && at[1] !== at[2] && at[0] !== at[2]) this.I.push(...at);
  }
}

//: A piece as a .glb: positions from its own origin, colour and texture place a vertex.
export function glb(piece, origin, name, material) {
  const n = piece.P.length / 3, P = new Float32Array(piece.P.length), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 1) { const v = Math.fround(piece.P[i] - origin[i % 3]); P[i] = v; min[i % 3] = Math.min(min[i % 3], v); max[i % 3] = Math.max(max[i % 3], v); }
  const C = new Uint8Array(n * 4).fill(255), U = Float32Array.from(piece.U), I = Uint32Array.from(piece.I);
  for (let i = 0; i < n; i += 1) for (let k = 0; k < 3; k += 1) C[i * 4 + k] = Math.round(Math.max(0, Math.min(1, piece.C[i * 3 + k])) * 255);
  const parts = [P, C, U, I].map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength));
  let at = 0;
  const views = parts.map((b, k) => { const v = { buffer: 0, byteOffset: at, byteLength: b.length, target: k === 3 ? 34963 : 34962 }; at += b.length; return v; });
  const json = { asset: { version: "2.0", generator: "kerbside far city" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name, translation: origin }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, COLOR_0: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ name: material, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.92 } }],
    accessors: [{ bufferView: 0, componentType: 5126, count: n, type: "VEC3", min, max }, { bufferView: 1, componentType: 5121, normalized: true, count: n, type: "VEC4" },
      { bufferView: 2, componentType: 5126, count: n, type: "VEC2" }, { bufferView: 3, componentType: 5125, count: I.length, type: "SCALAR" }],
    bufferViews: views, buffers: [{ byteLength: at }] };
  let head = Buffer.from(JSON.stringify(json)); head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 0x20)]);
  const out = Buffer.alloc(12 + 8 + head.length + 8), total = out.length + at;
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8); out.writeUInt32LE(head.length, 12); out.writeUInt32LE(0x4e4f534a, 16); head.copy(out, 20);
  out.writeUInt32LE(at, 20 + head.length); out.writeUInt32LE(0x004e4942, 24 + head.length);
  return Buffer.concat([out, ...parts]);
}

//: The land's own blue is where the map has water: a triangle all of it is left out (the sea is its
//: own sheet, `sea`), and at a shore the wet corner goes under, so the land runs into the water.
export const isWater = (v) => v[5] > v[3] * 1.25 && v[5] >= v[4] * 0.98;
export const SEA = { y: -0.6, under_m: 3, reach_m: 60000, step_m: 4000 };
export function shore(tri) {
  const wet = tri.map(isWater);
  if (wet.every(Boolean) && tri.every((v) => v[1] < 0.6)) return null;
  const dry = tri.find((_, i) => !wet[i]);
  return tri.map((v, i) => (wet[i] && dry && v[1] < 0.6 ? [v[0], v[1] - SEA.under_m, v[2], dry[3], dry[4], dry[5], v[6], v[7]] : v));
}
//: Whether (x, z) is in a ring of [x, z].
export function within(x, z, ring) {
  let is = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) { const a = ring[i], b = ring[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) is = !is; }
  return is;
}
//: The landscape's ground is laid 160 m at a step, and by the Marina it ran 150 m out over the bay: where the
//: built city knows the water, a triangle is cut small (`step` m) and what lies on the water left out.
export function offWater(tri, waters, step = 10) {
  const box = [0, 2].flatMap((a) => [Math.min(tri[0][a], tri[1][a], tri[2][a]), Math.max(tri[0][a], tri[1][a], tri[2][a])]);
  const near = waters.filter((w) => box[0] < w.box[1] && box[1] > w.box[0] && box[2] < w.box[3] && box[3] > w.box[2]);
  if (!near.length) return [tri];
  const n = Math.max(1, Math.ceil(Math.max(box[1] - box[0], box[3] - box[2]) / step)), at = (i, j) => tri[0].map((v, k) => v + ((tri[1][k] - v) * i + (tri[2][k] - v) * j) / n), small = [];
  let wet = 0;
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n - i; j += 1) for (const t of j < n - i - 1 ? [[at(i, j), at(i + 1, j), at(i, j + 1)], [at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]] : [[at(i, j), at(i + 1, j), at(i, j + 1)]]) {
    const x = (t[0][0] + t[1][0] + t[2][0]) / 3, z = (t[0][2] + t[1][2] + t[2][2]) / 3;
    if (near.some((w) => x > w.box[0] && x < w.box[1] && z > w.box[2] && z < w.box[3] && within(x, z, w.ring))) wet += 1; else small.push(t);
  }
  return wet ? small : [tri];
}
export const watersOf = (files) => files.flatMap((f) => JSON.parse(fs.readFileSync(f, "utf8")).bodies.map((b) => ({ ring: b.outline, box: [0, 1].flatMap((a) => [Math.min(...b.outline.map((p) => p[a])), Math.max(...b.outline.map((p) => p[a]))]) })));

//: The sea past what is built, a flat sheet out to the horizon, a little under the bay's own waves.
export function sea() {
  const out = [], at = (x, z) => [x, SEA.y, z, 1, 1, 1, x / 100, z / 100], s = SEA.step_m;
  for (let x = -SEA.reach_m; x < SEA.reach_m; x += s) for (let z = -SEA.reach_m; z < SEA.reach_m; z += s) out.push([at(x, z), at(x, z + s), at(x + s, z)], [at(x + s, z), at(x, z + s), at(x + s, z + s)]);
  return out;
}

//: Where the bay itself is drawn, with waves (water_setup.BAY, fifty metres more on every side): the sheet has a hole there.
export const BAY_TILES = { x: [-14, 1], z: [-13, -4] };
export function bayTiles() {
  const out = [];
  for (let i = BAY_TILES.x[0]; i <= BAY_TILES.x[1]; i += 1) for (let j = BAY_TILES.z[0]; j <= BAY_TILES.z[1]; j += 1) out.push(`${i}:${j}`);
  return out;
}

//: One mesh as the page sent it.
export function readMesh(b) {
  const headLen = b.readUInt32LE(0), pad = b.readUInt32LE(4), head = JSON.parse(b.subarray(8, 8 + headLen).toString());
  const a = Buffer.from(b.subarray(8 + headLen + pad)), n = head.vertices, floats = (from, count) => new Float32Array(a.buffer, a.byteOffset + from, count);
  // (a fresh buffer, so its floats start where floats may)
  return { ...head, P: floats(0, n * 3), C: floats(n * 12, n * 3), U: head.uv ? floats(n * 24, n * 2) : null, I: new Uint32Array(a.buffer, a.byteOffset + n * (head.uv ? 32 : 24), head.indices) };
}

function receive(folder, port) {
  fs.mkdirSync(folder, { recursive: true });
  let k = 0;
  http.createServer((q, r) => {
    const got = [];
    q.on("data", (d) => got.push(d)); q.on("end", () => {
      if (q.url === "/mesh") { fs.writeFileSync(path.join(folder, `${String(k).padStart(5, "0")}.mesh`), Buffer.concat(got)); k += 1; }
      if (q.url === "/log") fs.appendFileSync(path.join(folder, "progress.txt"), `${Buffer.concat(got)}\n`);
      if (q.url === "/facade") fs.writeFileSync(path.join(folder, "facade.png"), Buffer.from(Buffer.concat(got).toString().split(",")[1], "base64"));
      if (q.url === "/done") { fs.writeFileSync(path.join(folder, "done.json"), Buffer.concat(got)); setTimeout(() => process.exit(0), 200); }
      r.end();
    });
  }).listen(port, "127.0.0.1");
}

function pack(raw, out, tiles, waterFiles = []) {
  const waters = watersOf(waterFiles);
  fs.rmSync(out, { recursive: true, force: true });
  const list = tiles.split(";").filter(Boolean).map((t) => t.split(":").map(Number)), built = new Set(list.map((t) => t.join(":"))), pieces = new Map(), counts = {};
  fs.mkdirSync(out, { recursive: true });
  for (const f of fs.readdirSync(raw).filter((n) => n.endsWith(".mesh")).sort()) {
    const m = readMesh(fs.readFileSync(path.join(raw, f)));
    // (The road's paint and the footway's pads lie on the street's own colour: one material carries all but the houses, whose windows are a picture.)
    const material = m.kind === "building" ? "far_house" : m.kind === "land" ? "far_land" : "far_plain";
    for (let i = 0; i < m.I.length; i += 3) {
      let tri = [0, 1, 2].map((q) => { const v = m.I[i + q]; return [m.P[v * 3], m.P[v * 3 + 1], m.P[v * 3 + 2], m.C[v * 3], m.C[v * 3 + 1], m.C[v * 3 + 2], m.U ? m.U[v * 2] : 0, m.U ? m.U[v * 2 + 1] : 0]; });
      if (m.kind === "land" && !(tri = shore(tri))) continue;
      const x = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, z = (tri[0][2] + tri[1][2] + tri[2][2]) / 3, away = awayFrom(x, z, list);
      if (away > KEEP_M[m.kind]) continue;
      const size = m.kind === "land" ? 8000 : m.kind === "bridge" ? 16000 : pieceM(away), key = `${material}_${size}_${Math.floor(x / size)}_${Math.floor(z / size)}`;
      for (const t of outsideBuilt(tri, built).flatMap((p) => (m.kind === "land" ? offWater(p, waters) : [p]))) { if (!pieces.has(key)) pieces.set(key, { piece: new Piece(), size, material }); pieces.get(key).piece.add(t); counts[m.kind] = (counts[m.kind] || 0) + 1; }
    }
  }
  const water = { piece: new Piece(), size: 8000, material: "far_sea" };
  const wet = new Set([...built, ...bayTiles()]);
  for (const tri of sea()) for (const t of outsideBuilt(tri, wet)) water.piece.add(t);
  pieces.set("far_sea_8000_0_0", water);
  if (fs.existsSync(path.join(raw, "facade.png"))) fs.copyFileSync(path.join(raw, "facade.png"), path.join(out, "facade.png"));
  const rows = [];
  for (const [key, { piece, size, material }] of [...pieces].sort()) {
    if (!piece.I.length) continue;
    const [i, j] = key.split("_").slice(-2).map(Number), origin = [(i + 0.5) * size, 0, (j + 0.5) * size], file = `${key.replaceAll("-", "m")}.glb`, bytes = glb(piece, origin, key.replaceAll("-", "m"), material);
    fs.writeFileSync(path.join(out, file), bytes); rows.push({ file, material, size, origin, triangles: piece.I.length / 3, bytes: bytes.length });
  }
  const manifest = { schema: "kerbside.far_city/1", units: "glTF metres: x east, z south, y up", tiles: [...built], tile_m: TILE_M, counts, pieces: rows, triangles: rows.reduce((n, r) => n + r.triangles, 0), bytes: rows.reduce((n, r) => n + r.bytes, 0) };
  fs.writeFileSync(path.join(out, "far_city.json"), JSON.stringify(manifest, null, 1));
  console.log(JSON.stringify({ pieces: rows.length, triangles: manifest.triangles, MB: Math.round(manifest.bytes / 1e5) / 10, counts }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what, a, b, c, ...waters] = process.argv.slice(2);
  if (what === "receive") receive(a, Number(b)); else if (what === "pack") pack(a, b, c, waters); else { console.error("receive <raw> <port> | pack <raw> <out> <tiles>"); process.exit(2); }
}
