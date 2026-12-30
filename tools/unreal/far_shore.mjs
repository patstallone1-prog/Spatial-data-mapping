// The far city's shore drawn anew from the page's own two-metre grid of land and water: piers, quays and
// breakwaters. The far landscape is laid 160 m at a step; it lost the piers, and their sheds stood in the bay.
//
//   node tools/unreal/far_shore.mjs <far city folder> <out folder>
//        reads far_city.json and its far_land pieces; writes the land by the shore cut back to dry ground,
//        and far_shore pieces, with a far_city.json of just these for KERBSIDE_FAR_ONLY=far_land, far_shore

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Piece, TILE_M, glb } from "./far_city.mjs";

export const WET = 1, BAND_M = 110, FINGER_M = 45, FOOT = -3.2, LEAST_TOP = 0.9, SEA_BED_Y = -0.142, SEA_CELLS = 10000, QUAY_M = 30;
//: Concrete of a pier or quay, as bright as the footways beside it (far_plain draws a colour as it stands: 0.56 was
//: white in the sun, seen 2026-12-30). Where the grid has land, the landscape's own colour is taken.
export const DECK = [0.22, 0.19, 0.15];
//: How far past a far house's walls the ground under it reaches where the grid has water (m).
export const PAD_M = 4;

export function loadGrid(root) {
  const read = (n) => fs.readFileSync(path.join(root, "docs", n)), f = JSON.parse(read("app-sf-corridor-landwater.json")).frame;
  const h = read("sf-corridor-terrain.bin"), H = new Int16Array(h.buffer.slice(h.byteOffset, h.byteOffset + h.length)), C = new Uint8Array(read("app-sf-corridor-landwater.bin"));
  if (C.length !== f.cols * f.rows || H.length !== C.length) throw new Error("the grids are not of one size");
  // (Heights are over the lidar's own datum: the page's sea is the median over water.)
  const w = []; for (let i = 0; i < C.length; i += 7) if (C[i] === WET && H[i] !== f.nodata) w.push(H[i]);
  w.sort((a, b) => a - b); const sea = w[w.length >> 1] / 100;
  const y = (i) => (H[i] === f.nodata ? LEAST_TOP : H[i] / 100 - sea + SEA_BED_Y);
  seaOnly(C, f.cols, f.rows);
  return { cols: f.cols, rows: f.rows, step: f.step_m, x0: f.x0, y0: f.y0, cls: C, y };
}
//: Water that is no sea (a pond, a reservoir: less than SEA_CELLS together) is as the landscape has it: land here.
export function seaOnly(cells, cols, rows, least = SEA_CELLS) {
  const seen = new Uint8Array(cells.length);
  for (let s = 0; s < cells.length; s += 1) {
    if (cells[s] !== WET || seen[s]) continue;
    const body = [s]; seen[s] = 1;
    for (let k = 0; k < body.length; k += 1) { const i = body[k], c = i % cols; for (const j of [c ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i - cols, i + cols]) if (j >= 0 && j < cells.length && cells[j] === WET && !seen[j]) { seen[j] = 1; body.push(j); } }
    if (body.length < least) for (const i of body) cells[i] = 0;
  }
  return cells;
}
//: The cell under (x, z), or -1.
export const cellAt = (g, x, z) => { const c = Math.floor((x - g.x0) / g.step), r = Math.floor((-z - g.y0) / g.step); return c >= 0 && r >= 0 && c < g.cols && r < g.rows ? r * g.cols + c : -1; };

//: How far each cell is from the nearest where `is` (m; two sweeps, within a few per cent).
export function distance(g, is) {
  const { cols: n, rows: m, step } = g, D = new Float32Array(n * m).fill(1e9), a = step, b = step * Math.SQRT2;
  for (let i = 0; i < D.length; i += 1) if (is(i)) D[i] = 0;
  const near = (i, k, d) => { if (D[k] + d < D[i]) D[i] = D[k] + d; };
  for (let r = 0; r < m; r += 1) for (let c = 0; c < n; c += 1) { const i = r * n + c; if (c) near(i, i - 1, a); if (r) { near(i, i - n, a); if (c) near(i, i - n - 1, b); if (c < n - 1) near(i, i - n + 1, b); } }
  for (let r = m - 1; r >= 0; r -= 1) for (let c = n - 1; c >= 0; c -= 1) { const i = r * n + c; if (c < n - 1) near(i, i + 1, a); if (r < m - 1) { near(i, i + n, a); if (c) near(i, i + n - 1, b); if (c < n - 1) near(i, i + n + 1, b); } }
  return D;
}

//: What is drawn: dry cells within BAND_M of water, and every narrow piece of land (a pier, a breakwater:
//: less than twice FINGER_M across), on no built tile. `finger` cells are concrete.
export function shoreCells(g, built, houses = []) {
  const toWater = distance(g, (i) => g.cls[i] === WET), core = distance(g, (i) => g.cls[i] !== WET && toWater[i] > FINGER_M);
  const draw = new Uint8Array(g.cls.length);
  for (let r = 0; r < g.rows; r += 1) for (let c = 0; c < g.cols; c += 1) {
    const i = r * g.cols + c, x = g.x0 + (c + 0.5) * g.step, z = -(g.y0 + (r + 0.5) * g.step);
    if (g.cls[i] === WET || built.has(`${Math.floor(x / TILE_M)}:${Math.floor(z / TILE_M)}`)) continue;
    if (toWater[i] <= BAND_M) draw[i] = core[i] > FINGER_M * 1.15 ? 2 : 1;
  }
  // A house by the water stands on a quay: the wet cells under it and PAD_M about it are drawn too, at the height of
  // the ground it stands on (one stood with its front in the bay, off the Yacht Harbor: seen 2026-12-30).
  const pads = new Set(), reach = Math.ceil(PAD_M / g.step), mine = (i) => { const x = g.x0 + ((i % g.cols) + 0.5) * g.step, z = -(g.y0 + (Math.floor(i / g.cols) + 0.5) * g.step); return !built.has(`${Math.floor(x / TILE_M)}:${Math.floor(z / TILE_M)}`); };
  for (const i of under(g, houses)) for (let a = -reach; a <= reach; a += 1) for (let b = -reach; b <= reach; b += 1) {
    const c = (i % g.cols) + a, r = Math.floor(i / g.cols) + b, k = r * g.cols + c;
    if (c >= 0 && r >= 0 && c < g.cols && r < g.rows && g.cls[k] === WET && mine(k)) pads.add(k);
  }
  const heights = new Map(), seen = 6;
  for (const k of pads) {
    let y = LEAST_TOP; const c = k % g.cols, r = Math.floor(k / g.cols);
    for (let a = -seen; a <= seen; a += 1) for (let b = -seen; b <= seen; b += 1) if (c + a >= 0 && r + b >= 0 && c + a < g.cols && r + b < g.rows) { const q = (r + b) * g.cols + c + a; if (g.cls[q] !== WET) y = Math.max(y, Math.min(4, g.y(q))); }
    heights.set(k, y);
  }
  for (const k of pads) draw[k] = 2;
  return { draw, toWater, heights };
}

//: The cells under a set of far houses' triangles (their roofs; walls stand on their edge).
export function under(g, triangles) {
  const cells = new Set();
  for (const [p, q, s] of triangles) {
    const long = Math.max(Math.hypot(q[0] - p[0], q[2] - p[2]), Math.hypot(s[0] - p[0], s[2] - p[2]), Math.hypot(s[0] - q[0], s[2] - q[2])), n = Math.max(1, Math.ceil(long / g.step));
    for (let a = 0; a <= n; a += 1) for (let b = 0; b <= n - a; b += 1) { const i = cellAt(g, p[0] + ((q[0] - p[0]) * a + (s[0] - p[0]) * b) / n, p[2] + ((q[2] - p[2]) * a + (s[2] - p[2]) * b) / n); if (i >= 0) cells.add(i); }
  }
  return cells;
}

//: Triangles of the drawn cells: a flat-topped sheet at the ground's height (never under LEAST_TOP), its edge
//: over water cut on the slant (marching squares, so a pier's side is no stair), a wall down to the bed.
export function sheet(g, draw, colour) {
  const out = [], n = g.cols, on = (c, r) => (c >= 0 && r >= 0 && c < n && r < g.rows ? draw[r * n + c] : 0);
  const X = (c) => g.x0 + (c + 0.5) * g.step, Z = (r) => -(g.y0 + (r + 0.5) * g.step);
  const top = new Map(), height = (c, r) => {
    const k = r * n + c; let y = top.get(k);
    if (y === undefined) { let s = 0, q = 0; for (let a = -1; a <= 1; a += 1) for (let b = -1; b <= 1; b += 1) if (on(c + a, r + b)) { s += Math.max(LEAST_TOP, g.y((r + b) * n + c + a)); q += 1; } y = q ? s / q : LEAST_TOP; top.set(k, y); }
    return y;
  };
  const point = (c, r) => [X(c), height(c, r), Z(r), ...colour(c, r, draw[r * n + c])];
  const half = (p, q, x, z) => [x, p[1], z, p[3], p[4], p[5]];
  const face = (p) => { for (let k = 1; k + 1 < p.length; k += 1) { const t = [p[0], p[k], p[k + 1]].map((v) => [...v, 0, 0]); const up = (t[1][2] - t[0][2]) * (t[2][0] - t[0][0]) - (t[1][0] - t[0][0]) * (t[2][2] - t[0][2]); out.push(up >= 0 ? t : [t[0], t[2], t[1]]); } };
  const wall = (a, b) => { const down = (v) => [v[0], FOOT, v[2], v[3] * 0.6, v[4] * 0.6, v[5] * 0.55, 0, 0], A = [...a, 0, 0], B = [...b, 0, 0]; out.push([A, B, down(b)], [A, down(b), down(a)], [A, down(b), B], [A, down(a), down(b)]); };
  const full = (c, r, s) => { for (let a = 0; a <= s; a += 1) for (let b = 0; b <= s; b += 1) if (!on(c + a, r + b)) return false; return true; };
  const done = new Uint8Array(draw.length), S = 4;
  for (let r = 0; r + S < g.rows; r += S) for (let c = 0; c + S < n; c += S) if (full(c, r, S)) {
    // (Flat enough: one square of eight metres; its middles are within a hand of it.)
    const y = [height(c, r), height(c + S, r), height(c + S, r + S), height(c, r + S)], mean = (y[0] + y[1] + y[2] + y[3]) / 4;
    if (Math.abs(height(c + 2, r + 2) - mean) > 0.15) continue;
    for (let a = 0; a < S; a += 1) for (let b = 0; b < S; b += 1) done[(r + b) * n + c + a] = 1;
    face([point(c, r), point(c + S, r), point(c + S, r + S), point(c, r + S)]);
  }
  for (let r = -1; r < g.rows; r += 1) for (let c = -1; c < n; c += 1) {
    if (c >= 0 && r >= 0 && done[r * n + c]) continue;
    const k = [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]], is = k.map(([a, b]) => on(a, b));
    const many = is.filter(Boolean).length; if (!many) continue;
    if (many === 4) { face(k.map(([a, b]) => point(a, b))); continue; }
    const p = [], cut = [];
    for (let q = 0; q < 4; q += 1) {
      const a = k[q], b = k[(q + 1) % 4], A = is[q], B = is[(q + 1) % 4];
      if (A) p.push(point(...a));
      if (Boolean(A) !== Boolean(B)) { const dry = point(...(A ? a : b)), m = half(dry, null, (X(a[0]) + X(b[0])) / 2, (Z(a[1]) + Z(b[1])) / 2); p.push(m); cut.push(m); }
    }
    face(p);
    for (let q = 0; q + 1 < cut.length; q += 2) wall(cut[q], cut[q + 1]);
  }
  return out;
}

//: The parts of a landscape triangle that stay: none over water, none where the shore's sheet lies.
export function cutBack(tri, g, takes, step = 8) {
  const xs = tri.map((v) => v[0]), zs = tri.map((v) => v[2]), wide = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
  if (Math.max(...xs) < g.x0 || Math.min(...xs) > g.x0 + g.cols * g.step || Math.min(...zs) > -g.y0 || Math.max(...zs) < -(g.y0 + g.rows * g.step)) return [tri];
  const n = Math.max(1, Math.ceil(wide / step)), at = (i, j) => tri[0].map((v, k) => v + ((tri[1][k] - v) * i + (tri[2][k] - v) * j) / n), kept = [];
  let gone = 0;
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n - i; j += 1) for (const t of j < n - i - 1 ? [[at(i, j), at(i + 1, j), at(i, j + 1)], [at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]] : [[at(i, j), at(i + 1, j), at(i, j + 1)]]) {
    const cell = cellAt(g, (t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3);
    if (cell >= 0 && takes(cell)) gone += 1; else kept.push(t);
  }
  return gone ? kept : [tri];
}

export function readGlb(b) {
  const n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), base = 28 + n, o = j.nodes[0].translation || [0, 0, 0];
  const take = (i, T, k) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], from = b.byteOffset + base + v.byteOffset; return new T(b.buffer.slice(from, from + a.count * k * T.BYTES_PER_ELEMENT)); };
  const at = j.meshes[0].primitives[0], P = take(at.attributes.POSITION, Float32Array, 3), C = take(at.attributes.COLOR_0, Uint8Array, 4), U = take(at.attributes.TEXCOORD_0, Float32Array, 2), I = take(at.indices, Uint32Array, 1);
  const corner = (i) => [P[i * 3] + o[0], P[i * 3 + 1] + o[1], P[i * 3 + 2] + o[2], C[i * 4] / 255, C[i * 4 + 1] / 255, C[i * 4 + 2] / 255, U[i * 2], U[i * 2 + 1]];
  return { origin: o, name: j.nodes[0].name, triangles: Array.from({ length: I.length / 3 }, (_, k) => [corner(I[k * 3]), corner(I[k * 3 + 1]), corner(I[k * 3 + 2])]) };
}

function main(from, out) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), g = loadGrid(root), was = JSON.parse(fs.readFileSync(path.join(from, "far_city.json")));
  const houses = was.pieces.filter((p) => p.material === "far_house").flatMap((p) => readGlb(fs.readFileSync(path.join(from, p.file))).triangles);
  const { draw, toWater, heights } = shoreCells(g, new Set(was.tiles), houses), plain = g.y, rows = [], greens = [];
  g.y = (i) => heights.get(i) ?? plain(i);
  fs.mkdirSync(out, { recursive: true });
  const write = (key, piece, material, size, origin) => { const file = `${key}.glb`, bytes = glb(piece, origin, key, material); fs.writeFileSync(path.join(out, file), bytes); rows.push({ file, material, size, origin, triangles: piece.I.length / 3, bytes: bytes.length }); };
  // (The sheet lies a little under the landscape's own edge there, so nothing shows between.)
  const takes = (i) => g.cls[i] === WET || (draw[i] && toWater[i] <= BAND_M - 12);
  let cut = 0;
  for (const row of was.pieces.filter((p) => p.material === "far_land")) {
    const m = readGlb(fs.readFileSync(path.join(from, row.file))), piece = new Piece(); let changed = 0;
    for (const t of m.triangles) {
      for (const v of t) if (v[0] > g.x0 - 200 && v[0] < g.x0 + g.cols * g.step + 200 && v[2] < -g.y0 + 200 && v[2] > -(g.y0 + g.rows * g.step) - 200 && v[1] > 0.5) greens.push(v);
      const kept = cutBack(t, g, takes); if (kept[0] !== t) changed += 1; for (const k of kept) piece.add(k);
    }
    cut += changed;
    { write(row.file.replace(/\.glb$/, ""), piece, row.material, row.size, row.origin); }   // (all of them: they are taken up together)
  }
  const near = new Map(), green = (x, z) => {
    const key = `${Math.round(x / 80)}:${Math.round(z / 80)}`; if (near.has(key)) return near.get(key);
    let best = DECK, d = Infinity; for (const v of greens) { const q = (v[0] - x) ** 2 + (v[2] - z) ** 2; if (q < d) { d = q; best = [v[3], v[4], v[5]]; } } near.set(key, best); return best;
  };
  const built = distance(g, (i) => g.cls[i] === 2);       // (the strip along a quay's edge is the quay's)
  const colour = (c, r, kind) => (kind === 2 || built[r * g.cols + c] < QUAY_M ? DECK : green(g.x0 + c * g.step, -(g.y0 + r * g.step)));
  const pieces = new Map(), size = 500;
  for (const t of sheet(g, draw, colour)) { const key = `far_shore_${size}_${Math.floor(t[0][0] / size)}_${Math.floor(t[0][2] / size)}`; if (!pieces.has(key)) pieces.set(key, new Piece()); pieces.get(key).add(t); }
  for (const [key, piece] of [...pieces].sort()) { const [i, j] = key.split("_").slice(-2).map(Number); if (piece.I.length) write(key.replaceAll("-", "m"), piece, "far_plain", size, [(i + 0.5) * size, 0, (j + 0.5) * size]); }
  const manifest = { ...was, counts: {}, pieces: rows, triangles: rows.reduce((n, r) => n + r.triangles, 0), bytes: rows.reduce((n, r) => n + r.bytes, 0) };
  fs.writeFileSync(path.join(out, "far_city.json"), JSON.stringify(manifest, null, 1));
  console.log(JSON.stringify({ land_pieces: rows.filter((r) => r.material === "far_land").length, land_triangles_cut: cut, quay_cells_under_houses: heights.size, shore_pieces: rows.filter((r) => r.file.startsWith("far_shore")).length, triangles: manifest.triangles, MB: Math.round(manifest.bytes / 1e5) / 10 }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { const [from, out] = process.argv.slice(2); if (!out) { console.error("far_shore.mjs <far city folder> <out folder>"); process.exit(2); } main(from, out); }
