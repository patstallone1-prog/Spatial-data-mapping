// check_layers.mjs <pairs list> [--dump <folder>] [--only ix:iz,...] [--jobs n]: every layer of ground of a square together, on a grid of 10 cm and in Unreal's heights, before and after
// ground_mend.mjs (docs/202). A pairs list holds "<folder before>\t<folder after>" a line. Counted, in m2:
//   close     the two uppermost faces of two surfaces lie less than 1.5 cm apart: one flickers through the other
//   inside    something that is no walk, less than 0.7 m wide, with walk on both sides of it
//   step      two places 10 cm apart, both to walk on, no kerb: more than 3 cm between them
//   ramps     the same within a way out (told, not judged)
//   floors    ground over a room's floor
//   gone      ground before, none after, or the top 5 cm lower than before, away from a way out and not a car park's own asphalt come to light
//   through   soft ground (a park's, a yard's, bare) over what is laid on it: a path, a court, a play surface, a car park. shallow (told): less than 6 cm under it
//   climbs    a car park's sheet more than 10 cm over the plane of its stalls, near a wall
//   cabinets  how many cabinets are higher than 3.5 m (told)
//   edge_m    how long the walk's edge towards car parks is (a saw is longer than a line)
// --soft: only the last four, of the folders after.
// "WORSE" where a square has more of one than before, beyond a tolerance: then the end is 1. --dump writes the ten worst new places of each kind, for plans.
import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { crc32, deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { readTile } from "./recut_squares.mjs";
import { Ground, LAID, RULES, SOFT, climbOf, housesFrom, lowCabinets, soupOf, wallLines } from "./ground_mend.mjs";

const { abs, min, max, floor, ceil, round } = Math, N = 2500, STEP = 0.1, K = 4;
export const CLOSE_M = 0.015, GROUND = /^(walk|kerb$|plaza|front_walk|neutral_ground|yard$|service_yard$|park$|terrain|perimeter|road|crossing|marking|parking_|inferred[:_](paving|service|grass|asphalt)|tactile_warning|tree_pit|gutter|median|island|path|court$|park:play_surface$)/;
const WALKED = /^(walk|walk_underlay|walk_fill_underlay|plaza|front_walk|neutral_ground|inferred[:_](paving|service)|tactile_warning)$/, OPEN = /^(kerb|tree_pit|tactile_warning|walk)/;
//: What the import lifts each by (ground_setup.py LIFTS_CM; tests/ground_mend.test.mjs holds the two together).
export const LIFTS_M = { walk: 0.015, tactile_warning: 0.015, tree_pit: 0.015, tree_pit_soil: 0.015, parking_lot: 0.025, parking_bays: 0.025, parking_wheel_stop: 0.025 };
const plainOf = (s) => String(s || "").split(/[@|]/)[0];
//: Each grid point under each face: call(point, height).
function spread(P, I, x0, z0, n, call) {
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ax = (P[a] - x0) / STEP - 0.5, az = (P[a + 2] - z0) / STEP - 0.5, bx = (P[b] - x0) / STEP - 0.5, bz = (P[b + 2] - z0) / STEP - 0.5, cx = (P[c] - x0) / STEP - 0.5, cz = (P[c + 2] - z0) / STEP - 0.5, d = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (abs(d) < 1e-3) continue; const j0 = max(0, ceil(min(az, bz, cz))), j1 = min(n - 1, floor(max(az, bz, cz))), i0 = max(0, ceil(min(ax, bx, cx))), i1 = min(n - 1, floor(max(ax, bx, cx)));
    for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) { const u = ((i - ax) * (cz - az) - (j - az) * (cx - ax)) / d, w = ((bx - ax) * (j - az) - (bz - az) * (i - ax)) / d; if (u > -1e-6 && w > -1e-6 && u + w < 1 + 1e-6) call(j * n + i, P[a + 1] + (P[b + 1] - P[a + 1]) * u + (P[c + 1] - P[a + 1]) * w); }
  }
}
//: The top K faces of each grid point: { y: Float32Array, s: Uint8Array, names }. ``eachPart(call)`` calls with (surface, positions, indices).
export function layersOf(eachPart, x0, z0, n = N) {
  const y = new Float32Array(n * n * K).fill(-1e9), s = new Uint8Array(n * n * K), names = [""];
  eachPart((surface, P, I) => {
    const plain = plainOf(surface); if (!GROUND.test(plain)) return; let id = names.indexOf(plain); if (id < 0) id = names.push(plain) - 1; const up = LIFTS_M[plain] || 0;
    spread(P, I, x0, z0, n, (c, y0) => {
      let h = y0 + up, k = id; const at = c * K; let same = -1; for (let q = 0; q < K; q += 1) if (s[at + q] === k && abs(y[at + q] - h) < 0.05) { same = q; break; }
      if (same >= 0) { if (y[at + same] >= h) return; for (let q = same; q < K - 1; q += 1) { y[at + q] = y[at + q + 1]; s[at + q] = s[at + q + 1]; } y[at + K - 1] = -1e9; s[at + K - 1] = 0; }
      for (let q = 0; q < K; q += 1) if (h > y[at + q]) { const oy = y[at + q], os = s[at + q]; y[at + q] = h; s[at + q] = k; h = oy; k = os; }
    });
  });
  return { y, s, names, n };
}
//: Each kind of fault on the grid: { close, inside, step }: Uint8Array each, and the counts by pair of surfaces.
export function faultsOf({ y, s, names, n }) {
  const walkId = names.indexOf("walk"), walked = names.map((q) => WALKED.test(q)), open = names.map((q) => OPEN.test(q)), lot = names.map((q) => /^parking_/.test(q)), close = new Uint8Array(n * n), inside = new Uint8Array(n * n), step = new Uint8Array(n * n), pairs = {}; let edge = 0;
  const run = (at, by, len) => { for (let k = 0, last = -1; k < len; k += 1) { const t = s[(at + k * by) * K]; if (t === walkId) { if (last >= 0 && k - last > 1 && k - last <= 7) for (let q = last + 1; q < k; q += 1) { const c = at + q * by, m = s[c * K]; if (m && !open[m]) inside[c] = 1; } last = k; } } };
  if (walkId > 0) for (let i = 0; i < n; i += 1) { run(i * n, 1, n); run(i, n, n); }
  for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
    const c = j * n + i, a = c * K, top = s[a]; if (!top) continue;
    if (s[a + 1] && s[a + 1] !== top && y[a] - y[a + 1] < CLOSE_M) { close[c] = 1; const k = `${names[top]} over ${names[s[a + 1]]}`; pairs[k] = (pairs[k] || 0) + 0.01; }
    for (const [di, dj, dc] of [[1, 0, 1], [0, 1, n]]) if (i + di < n && j + dj < n) { const b = (c + dc) * K, o = s[b]; if (!o) continue; if (walked[top] && walked[o] && abs(y[a] - y[b]) > 0.03) step[c] = 1; if ((top === walkId && lot[o]) || (o === walkId && lot[top])) edge += STEP; }
  }
  return { close, inside, step, pairs, edge };
}
const eachOf = (path) => (call) => { const { doc, data } = readTile(path); for (const node of doc.nodes) if (node.mesh !== undefined) for (const p of doc.meshes[node.mesh].primitives) if (p.indices !== undefined) call(node.extras?.surface, data[p.attributes.POSITION], data[p.indices]); };
//: What grew through, or climbed: { through, shallow, climbs: m2, cabinets, places: { through | climbs: [[m2, x, z]...] } } of a tile's file.
export function softOf(file, x0, z0, doors = [], n = N) {
  const laid = new Float32Array(n * n).fill(-1e9), soft = new Float32Array(n * n).fill(-1e9), parts = [], walls = [], lots = []; let cabinets = 0;
  for (const node of file.doc.nodes) if (node.mesh !== undefined) for (const part of file.doc.meshes[node.mesh].primitives) { if (part.indices === undefined) continue; const plain = plainOf(node.extras?.surface), arrays = () => [plain, file.data[part.attributes.POSITION], file.data[part.indices]];
    if (LAID.test(plain) || SOFT.test(plain)) parts.push(arrays()); if (plain === "parking_lot") lots.push(soupOf(file, part)); if (/^(building|hero|house_shell|inferred_storefront)/.test(plain)) walls.push(soupOf(file, part)); if (plain === "structure:cabinet") cabinets += lowCabinets(soupOf(file, part)).length; }
  for (const [plain, P, I] of parts) if (LAID.test(plain)) spread(P, I, x0, z0, n, (c, h) => { h += LIFTS_M[plain] || 0; if (h > laid[c]) laid[c] = h; });
  // (Half a metre over it, it is another level's.)
  for (const [plain, P, I] of parts) if (SOFT.test(plain)) spread(P, I, x0, z0, n, (c, h) => { if (h > soft[c] && h < laid[c] + 0.5) soft[c] = h; });
  const out = { through: 0, shallow: 0, climbs: 0, cabinets, places: {} }, blocks = { through: new Map(), climbs: new Map() }, note = (k, i, j, m2) => { out[k] += m2; const b = `${floor(i * STEP / 10)},${floor(j * STEP / 10)}`; blocks[k].set(b, (blocks[k].get(b) || 0) + m2); };
  for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) { const c = j * n + i; if (laid[c] < -1e8 || soft[c] < -1e8) continue; if (soft[c] > laid[c]) note("through", i, j, 0.01); else if (soft[c] > laid[c] - RULES.under_m + 0.002) out.shallow += 0.01; }
  if (lots.length) { const lot = new Ground(); for (const l of lots) lot.add("lot", l); const down = climbOf(lot, wallLines(walls), doors), S = 0.5; for (let j = 0; j < n * STEP / S; j += 1) for (let i = 0; i < n * STEP / S; i += 1) { const x = x0 + (i + 0.5) * S, z = z0 + (j + 0.5) * S, y = lot.top(x, z, -1e3, 1e3)?.[0]; if (y !== undefined && down(x, z, y) < -0.1) note("climbs", i * S / STEP, j * S / STEP, S * S); } }
  for (const k in blocks) out.places[k] = [...blocks[k]].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([b, m]) => { const [i, j] = b.split(",").map(Number); return [+m.toFixed(1), x0 + i * 10 + 5, z0 + j * 10 + 5]; }); for (const k of ["through", "shallow", "climbs"]) out[k] = +out[k].toFixed(1); return out;
}
const doorsOf = (folder, tile) => { const f = `${folder}/${tile.file.replace("tiles/", "doors/").replace(".glb", ".json")}`; return existsSync(f) ? JSON.parse(readFileSync(f)).doors.map((d) => [d.at[0], d.at[2]]) : []; };
const HOUSES = fileURLToPath(new URL("../../docs/sf-corridor-3d.json", import.meta.url)), FAULTS = ["close", "inside", "step", "ramps", "floors", "gone"], MOST = { close: 0.5, inside: 0.5, step: 0.5, floors: 0.3, gone: 1, through: 0.5, climbs: 1, edge_m: 1 };

function square(before, after, file, tile, lists) {
  const name = `${tile.ix}:${tile.iz}`, W = {}; for (const [w, d] of [["before", before], ["after", after]]) { W[w] = layersOf(eachOf(`${d}/${file}`), tile.ix * 250, tile.iz * 250); Object.assign(W[w], { faults: faultsOf(W[w]) }); }
  // The floor of a room at each point, within 60 cm of the ground as it was: of this square's own rooms, and of houses over its line.
  const floors = new Float32Array(N * N).fill(-1e9), B = W.before, lay = (P, I) => spread(P, I, tile.ix * 250, tile.iz * 250, N, (c, h) => { if (B.s[c * K] && abs(h - B.y[c * K]) < 0.6 && h > floors[c]) floors[c] = h; });
  const rooms = `${before}/${file.replace("tiles/", "rooms/")}`; if (existsSync(rooms)) eachOf(rooms)((surface, P, I) => { if (plainOf(surface) !== "room_structure") return; const flat = []; for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [P[I[t] * 3 + 1], P[I[t + 1] * 3 + 1], P[I[t + 2] * 3 + 1]]; if (max(a, b, c) - min(a, b, c) < 0.01) flat.push(I[t], I[t + 1], I[t + 2]); } lay(P, flat); });
  if (lists.floors) { const P = [], I = []; for (const t of lists.floors) for (const p of t) { I.push(P.length / 3); P.push(...p); } lay(P, I); }
  for (const w of ["before", "after"]) { const { y, s, names, faults } = W[w], f = faults.floors = new Uint8Array(N * N); for (let c = 0; c < N * N; c += 1) if (floors[c] > -1e8) for (let q = 0; q < K; q += 1) if (s[c * K + q] && y[c * K + q] - (LIFTS_M[names[s[c * K + q]]] || 0) > floors[c] - 0.005 && y[c * K + q] < floors[c] + 0.3) f[c] = 1; faults.gone = new Uint8Array(N * N); }
  const out = new Uint8Array(N * N); for (const m of lists.mouths || []) { const r = m.w / 2 + 1.2 + m.depth, i0 = floor((m.x - r - tile.ix * 250) / STEP), j0 = floor((m.z - r - tile.iz * 250) / STEP), k = ceil(2 * r / STEP); if (i0 > N || j0 > N || i0 + k < 0 || j0 + k < 0) continue; for (let j = max(0, j0); j < min(N, j0 + k); j += 1) for (let i = max(0, i0); i < min(N, i0 + k); i += 1) out[j * N + i] = 1; }
  // (A way out's own ramps are steep, as a kerb is: counted apart. In a room one walks on its floor.)
  for (const w of ["before", "after"]) { const f = W[w].faults, r = f.ramps = new Uint8Array(N * N); for (let c = 0; c < N * N; c += 1) { if (floors[c] > -1e8) f.step[c] = 0; else if (out[c] && f.step[c]) { r[c] = 1; f.step[c] = 0; } } }
  for (let c = 0; c < N * N; c += 1) { const a = W.before.y[c * K], b = W.after.y[c * K]; if (W.before.s[c * K] && !out[c] && (!W.after.s[c * K] || (b < a - 0.05 && !/^parking_/.test(W.after.names[W.after.s[c * K]]))) && !(floors[c] > -1e8)) W.after.faults.gone[c] = 1; }
  // (Where soft ground lay over a path, a court or a car park and that is on top now, its own height counts as no loss, and its own steps were there before: told as ``bared``.)
  // (And under a house, a hand inside its walls, the ground was let down with the car park before it: nobody stands there, a room has its own floor.)
  let bared = 0; const x0 = tile.ix * 250, z0 = tile.iz * 250, inHouse = housesFrom(HOUSES, [x0 - 5, z0 - 5, x0 + 255, z0 + 255]); { const B = W.before, A = W.after, was = B.names.map((q) => SOFT.test(q)), is = A.names.map((q) => LAID.test(q)), open = (c) => c < N * N && was[B.s[c * K]] && is[A.s[c * K]]; for (let c = 0; c < N * N; c += 1) { if (open(c)) { bared += 0.01; A.faults.gone[c] = 0; } if (A.faults.step[c] && (open(c) || open(c + 1) || open(c + N))) A.faults.step[c] = 0; if ((A.faults.gone[c] || (A.faults.step[c] && !B.faults.step[c])) && A.s[c * K] && inHouse(x0 + (c % N + 0.5) * STEP, z0 + (floor(c / N) + 0.5) * STEP)) A.faults.gone[c] = A.faults.step[c] = 0; } }
  const sum = { square: name, before: {}, after: {}, worse: [], pairs: {} }; for (const w of ["before", "after"]) { for (const k of FAULTS) sum[w][k] = +(W[w].faults[k].reduce((m, v) => m + v, 0) * 0.01).toFixed(2); sum[w].edge_m = +W[w].faults.edge.toFixed(1); const { places, ...soft } = softOf(readTile(`${w === "before" ? before : after}/${file}`), tile.ix * 250, tile.iz * 250, doorsOf(before, { file })); Object.assign(sum[w], soft); } sum.after.bared = +bared.toFixed(1); sum.before.bared = 0;
  for (const k in MOST) if (sum.after[k] > sum.before[k] + MOST[k]) sum.worse.push(k);
  const P = W.before.faults.pairs, Q = W.after.faults.pairs; for (const k in Q) if (Q[k] > (P[k] || 0) + 0.3) sum.pairs[k] = [+(P[k] || 0).toFixed(1), +Q[k].toFixed(1)];
  // The places: blocks of 4 m by what is new there.
  sum.places = []; for (const k of FAULTS) { const f = W.after.faults[k], g = W.before.faults[k], block = new Map(); for (let j = 0; j < N; j += 1) for (let i = 0; i < N; i += 1) { const c = j * N + i; if (f[c] && !g[c]) { const b = floor(j / 40) * 63 + floor(i / 40); block.set(b, (block.get(b) || 0) + 1); } }
    for (const [b, n] of [...block].sort((p, q) => q[1] - p[1]).slice(0, 10)) { const i0 = max(0, min(N - 120, (b % 63) * 40 - 40)), j0 = max(0, min(N - 120, floor(b / 63) * 40 - 40)), cut = (L, key) => { const rows = []; for (let j = 0; j < 120; j += 1) { const r = []; for (let i = 0; i < 120; i += 1) { const c = (j0 + j) * N + i0 + i; r.push(L.s[c * K] ? [L.names[L.s[c * K]], round(L.y[c * K] * 1000), L.faults[key][c]] : 0); } rows.push(r); } return rows; }; sum.places.push({ kind: k, m2: +(n * 0.01).toFixed(2), square: name, x: +(tile.ix * 250 + (i0 + 60) * STEP).toFixed(1), z: +(tile.iz * 250 + (j0 + 60) * STEP).toFixed(1), before: cut(W.before, k), after: cut(W.after, k) }); } }
  return sum;
}
//: The places as one picture, three a row, each before | after, 12 x 12 m, light from the side, the fault red.
const TINT = { walk: [225, 215, 190], walk_fill_underlay: [240, 170, 90], walk_underlay: [240, 210, 90], kerb: [150, 150, 160], road: [70, 70, 80], terrain: [120, 160, 100], yard: [90, 180, 90], park: [90, 180, 90], "inferred:asphalt": [90, 90, 90], "inferred:paving": [200, 130, 200], "inferred:grass": [60, 200, 60], service_yard: [130, 120, 160], parking_lot: [110, 120, 150], parking_bays: [230, 230, 255], plaza: [215, 190, 140], front_walk: [200, 160, 160] };
function sheetOf(places) {
  const k = 3, side = 120 * k, W = (side * 2 + 20) * 3, H = (side + 12) * max(1, ceil(places.length / 3)), raw = Buffer.alloc((W * 3 + 1) * H, 255); for (let y = 0; y < H; y += 1) raw[y * (W * 3 + 1)] = 0;
  places.forEach((p, n) => [p.before, p.after].forEach((R, m) => R.forEach((r, j) => r.forEach((c, i) => { if (!c) return; const up = i && j ? R[j - 1][i - 1] : 0, s = up ? max(-60, min(60, (c[1] - up[1]) * 2)) : 0, q = c[2] && (i + j) % 2 ? [255, 0, 0] : (TINT[c[0]] || [0, 200, 255]).map((v) => max(0, min(255, v + s))); for (let b = 0; b < k; b += 1) for (let a = 0; a < k; a += 1) { const at = ((floor(n / 3) * (side + 12) + j * k + b) * (W * 3 + 1)) + 1 + ((n % 3) * (side * 2 + 20) + m * (side + 4) + i * k + a) * 3; raw[at] = q[0]; raw[at + 1] = q[1]; raw[at + 2] = q[2]; } }))));
  const part = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]); }, head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", head), part("IDAT", deflateSync(raw)), part("IEND", Buffer.alloc(0))]);
}

async function main(argv) {
  const quick = argv.includes("--soft"); argv = argv.filter((a) => a !== "--soft"); const opt = (n) => { const i = argv.indexOf(n); return i < 0 ? null : argv.splice(i, 2)[1]; }, dump = opt("--dump"), only = opt("--only")?.split(","), jobs = +(opt("--jobs") || 5), one = opt("--one"), floors = opt("--floors"), mouths = opt("--mouths");
  const todo = readFileSync(argv[0], "utf8").trim().split("\n").flatMap((l) => { const [b, a] = l.split("\t"); return JSON.parse(readFileSync(`${a}/manifest.json`)).tiles.map((t) => ({ b, a, file: t.file, ix: t.ix, iz: t.iz })); }).filter((t) => !only || only.includes(`${t.ix}:${t.iz}`));
  if (one) { const t = todo[+one], f = floors && JSON.parse(readFileSync(floors)).floors, r = square(t.b, t.a, t.file, t, { floors: f, mouths: mouths && JSON.parse(readFileSync(mouths)).mouths }); writeFileSync(opt("--out"), JSON.stringify(r)); return 0; }
  if (quick) { const all = { squares: 0, through: 0, shallow: 0, climbs: 0, cabinets: 0 }; for (const t of todo) { const { places, ...r } = softOf(readTile(`${t.a}/${t.file}`), t.ix * 250, t.iz * 250, doorsOf(t.b, t)); all.squares += 1; for (const k in r) all[k] = +(all[k] + r[k]).toFixed(1); console.log(JSON.stringify({ square: `${t.ix}:${t.iz}`, from: t.a, ...r, places })); } console.log(JSON.stringify(all)); return 0; }
  const all = []; let next = 0; const again = [argv[0], ...(floors ? ["--floors", floors] : []), ...(mouths ? ["--mouths", mouths] : []), ...(only ? ["--only", only.join(",")] : [])];
  await Promise.all(Array.from({ length: jobs }, async () => { while (next < todo.length) { const i = next++; const to = `${tmpdir()}/layers-${process.pid}-${i}.json`, text = await new Promise((ok, no) => { const p = spawn(process.execPath, ["--max-old-space-size=3000", fileURLToPath(import.meta.url), ...again, "--one", String(i), "--out", to], { stdio: ["ignore", "ignore", "inherit"] }); p.on("close", (c) => (c ? no(new Error(`${todo[i].file} ended with ${c}`)) : ok(readFileSync(to, "utf8")))); }); unlinkSync(to); all.push(JSON.parse(text)); } }));
  all.sort((a, b) => a.square.localeCompare(b.square)); const total = { before: {}, after: {} }; for (const r of all) { for (const w of ["before", "after"]) for (const k in r[w]) total[w][k] = +((total[w][k] || 0) + r[w][k]).toFixed(1); console.log(`${r.worse.length ? "WORSE" : "right"} ${r.square} ${Object.keys(r.after).map((k) => `${k} ${r.before[k]}>${r.after[k]}`).join("  ")}${r.worse.length ? `  [${r.worse}] ${JSON.stringify(r.pairs)}` : ""}`); }
  console.log(`all ${all.length} squares: ${JSON.stringify(total)}`); if (dump) { mkdirSync(dump, { recursive: true }); for (const k of FAULTS) { const ten = all.flatMap((r) => r.places).filter((p) => p.kind === k).sort((a, b) => b.m2 - a.m2).slice(0, 12); writeFileSync(`${dump}/${k}.png`, sheetOf(ten)); writeFileSync(`${dump}/${k}.txt`, ten.map((p, i) => `row ${floor(i / 3) + 1}, ${i % 3 + 1}: ${p.square} ${p.x},${p.z} ${p.m2} m2`).join("\n")); } }
  const bad = all.filter((r) => r.worse.length); console.log(bad.length ? `WORSE in ${bad.length} squares` : "NOTHING WORSE"); return bad.length ? 1 : 0;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(await main(process.argv.slice(2)));
