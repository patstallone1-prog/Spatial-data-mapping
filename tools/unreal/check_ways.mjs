#!/usr/bin/env node
// Where you can walk in the finished squares, and what stops you: every door, gate, path, court and lawn asked for from the street.
//
//   node tools/unreal/check_ways.mjs <folder of .solid files (world_solids.mjs)> <folders.tsv: "ix:iz<tab>folder with doors/"> <out.json> [ix:iz ...]
//
// A walker of Unreal's size (AKerbsideWalker: a capsule 24 cm round and 1.75 m tall that steps up 20 cm and walks on slopes of up to 45
// degrees) goes from the streets' and walks' own ground wherever there is room for it, a tenth of a metre at a time. A door is reached where
// it can stand before its sill, a gate where it can stand on both sides. For one not reached the shortest way to it THROUGH things says what is in
// the way. ``stops``: the places where a walker on the ground is stopped by ground (a step too high, a bank too steep), or by something so low that it
// is not seen to be in the way.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { pointTriangle2, rampFor } from "./check_doors.mjs";
import { GROUND, load } from "./world_solids.mjs";

const { min, max, floor, abs, hypot, round } = Math;
export const D = 0.1, BODY = { r: 0.24, slack: 0.03, tall: 1.75, step: 0.2 }, BIN = 0.5, SQUARE = 250, EDGE_M = 14, FALL_M = 3;
//: Ground's smallest things: nothing to walk round, and a million faces.
const LEFT_OUT = /^(pebbles|furniture:tree_grate|tree_pit_soil)$/;
export const START = /^(walk|road|crossing|kerb)$/;
export const FENCED = /^(fence:|park:(garden|playground)_fence|gate_shut|planter|garden)/;
export const isGround = (s) => GROUND.test(s) || /^(tree_pit|public_stairs|beach|pier|median|island_underlay|parking_wheel_stop|park:|sign_footing)/.test(s);

//: The faces about a square, in bins, to ask for the ground and for room.
export class Solids {
  constructor([x0, z0, x1, z1]) { Object.assign(this, { x0, z0, x1, z1, nx: Math.ceil((x1 - x0) / BIN), nz: Math.ceil((z1 - z0) / BIN), names: [], parts: [], sizes: [] }); this.count = 0; }
  add(surface, T) {
    const pad = BODY.r + 0.02, keep = []; let id = this.names.indexOf(surface); if (id < 0) id = this.names.push(surface) - 1;
    for (let i = 0; i < T.length; i += 9) { const a = min(T[i], T[i + 3], T[i + 6]) - pad, b = max(T[i], T[i + 3], T[i + 6]) + pad, c = min(T[i + 2], T[i + 5], T[i + 8]) - pad, d = max(T[i + 2], T[i + 5], T[i + 8]) + pad; if (b > this.x0 && a < this.x1 && d > this.z0 && c < this.z1) keep.push(i); }
    const mine = new Float64Array(keep.length * 9); keep.forEach((i, k) => { for (let q = 0; q < 9; q += 1) mine[k * 9 + q] = T[i + q]; });
    this.parts.push({ id, T: mine }); this.count += keep.length;
  }
  settle() {
    const n = this.count, T = this.T = new Float64Array(n * 9), S = this.S = new Uint16Array(n), lo = this.lo = new Float32Array(n), hi = this.hi = new Float32Array(n), up = this.up = new Float32Array(n), box = this.box = new Float32Array(n * 4); let k = 0;
    for (const { id, T: P } of this.parts) for (let i = 0; i < P.length; i += 9, k += 1) { T.set(P.subarray(i, i + 9), k * 9); S[k] = id; lo[k] = min(P[i + 1], P[i + 4], P[i + 7]); hi[k] = max(P[i + 1], P[i + 4], P[i + 7]);
      box[k * 4] = min(P[i], P[i + 3], P[i + 6]); box[k * 4 + 1] = min(P[i + 2], P[i + 5], P[i + 8]); box[k * 4 + 2] = max(P[i], P[i + 3], P[i + 6]); box[k * 4 + 3] = max(P[i + 2], P[i + 5], P[i + 8]);
      const ux = P[i + 3] - P[i], uy = P[i + 4] - P[i + 1], uz = P[i + 5] - P[i + 2], vx = P[i + 6] - P[i], vy = P[i + 7] - P[i + 1], vz = P[i + 8] - P[i + 2], a = uy * vz - uz * vy, b = uz * vx - ux * vz, c = ux * vy - uy * vx; up[k] = abs(b) / (hypot(a, b, c) || 1); }
    this.parts = null;
    const pad = BODY.r + 0.02, each = (f) => { for (let t = 0; t < n; t += 1) { const i0 = max(0, floor((box[t * 4] - pad - this.x0) / BIN)), i1 = min(this.nx - 1, floor((box[t * 4 + 2] + pad - this.x0) / BIN)), j0 = max(0, floor((box[t * 4 + 1] - pad - this.z0) / BIN)), j1 = min(this.nz - 1, floor((box[t * 4 + 3] + pad - this.z0) / BIN)); for (let i = i0; i <= i1; i += 1) for (let j = j0; j <= j1; j += 1) f(i * this.nz + j, t); } };
    const at = this.at = new Uint32Array(this.nx * this.nz + 1); each((b) => { at[b + 1] += 1; }); for (let b = 0; b < this.nx * this.nz; b += 1) at[b + 1] += at[b];
    const list = this.list = new Uint32Array(at[this.nx * this.nz]), put = at.slice(); each((b, t) => { list[put[b]++] = t; });
    return this;
  }
  bin(x, z) { const i = floor((x - this.x0) / BIN), j = floor((z - this.z0) / BIN); return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? -1 : i * this.nz + j; }
  //: The highest face to stand on at (x, z), no higher than ``under``: sets this.y, this.t.
  floor(x, z, under, skip = null) {
    const b = this.bin(x, z); this.y = -Infinity; this.t = -1; if (b < 0) return this;
    const { T, box } = this;
    for (let q = this.at[b]; q < this.at[b + 1]; q += 1) { const t = this.list[q];
      if (this.lo[t] > under || this.hi[t] < this.y || x < box[t * 4] - 1e-6 || z < box[t * 4 + 1] - 1e-6 || x > box[t * 4 + 2] + 1e-6 || z > box[t * 4 + 3] + 1e-6 || this.up[t] < 0.02 || (skip && skip(this.S[t]))) continue;
      const i = t * 9, d = (T[i + 5] - T[i + 8]) * (T[i] - T[i + 6]) + (T[i + 6] - T[i + 3]) * (T[i + 2] - T[i + 8]); if (abs(d) < 1e-10) continue;
      const u = ((T[i + 5] - T[i + 8]) * (x - T[i + 6]) + (T[i + 6] - T[i + 3]) * (z - T[i + 8])) / d, v = ((T[i + 8] - T[i + 2]) * (x - T[i + 6]) + (T[i] - T[i + 6]) * (z - T[i + 8])) / d; if (u < -1e-5 || v < -1e-5 || u + v > 1 + 1e-5) continue;
      const y = u * T[i + 1] + v * T[i + 4] + (1 - u - v) * T[i + 7]; if (y <= under && y > this.y) { this.y = y; this.t = t; } }
    return this;
  }
  //: What stands in the way of a body with its feet at y: a face, or -1.
  body(x, z, y, skip = null) {
    const b = this.bin(x, z), r = BODY.r - BODY.slack, { T, box } = this; if (b < 0) return -1;
    for (let q = this.at[b]; q < this.at[b + 1]; q += 1) { const t = this.list[q];
      if (this.hi[t] < y + BODY.step + 0.02 || this.lo[t] > y + BODY.tall || x < box[t * 4] - r || z < box[t * 4 + 1] - r || x > box[t * 4 + 2] + r || z > box[t * 4 + 3] + r || (skip && skip(this.S[t]))) continue;
      const i = t * 9, A = [T[i], T[i + 1], T[i + 2]], B = [T[i + 3], T[i + 4], T[i + 5]], C = [T[i + 6], T[i + 7], T[i + 8]];
      for (let h = y + BODY.r + BODY.step; h <= y + BODY.tall - BODY.r + 1e-9; h += 0.12) { if (this.lo[t] > h + r || this.hi[t] < h - r) continue; if (pointTriangle2([x, h, z], A, B, C) < r * r) return t; } }
    return -1;
  }
  name(t) { return t < 0 ? null : this.names[this.S[t]]; }
}

//: The steepest that is walked on (45 degrees), and how a walker gets from one spot to the next.
const WALKABLE = Math.SQRT1_2 - 1e-3;
export class Walk {
  constructor(solids, skip = null, ground = 0, walkOn = isGround) { this.walkOn = walkOn; this.s = solids; this.skip = skip; this.ground = ground; this.nx = round((solids.x1 - solids.x0) / D); this.nz = round((solids.z1 - solids.z0) / D); this.feet = new Float32Array(this.nx * this.nz).fill(NaN); this.stops = []; this.jump = []; this.far = new Uint16Array(this.nx * this.nz); }
  x(i) { return this.s.x0 + (i + 0.5) * D; } z(j) { return this.s.z0 + (j + 0.5) * D; }
  //: Standing at (i, j) coming from feet at ``from``: the feet there, or null and this.why {kind, t, rise}.
  to(i, j, from, skip = this.skip) {
    const x = this.x(i), z = this.z(j), s = this.s; let { y, t } = s.floor(x, z, from + BODY.step + 0.01, skip);
    if (y < from - 0.3) for (const [dx, dz] of [[0.07, 0], [-0.07, 0], [0, 0.07], [0, -0.07]]) { const f = s.floor(x + dx, z + dz, from + BODY.step + 0.01, skip); if (f.y > y) { y = f.y; t = f.t; } }
    // (A step up onto the ground just over its own reach: the ground is what stops it.)
    const block = s.body(x, z, max(y, from - 0.5), skip);
    if (y < from - FALL_M) { this.why = block >= 0 ? { kind: "body", t: block } : { kind: "edge", t: -1 }; return null; }
    if (block >= 0) { this.why = { kind: "body", t: block, over: s.hi[block] - max(y, from - 0.5) }; return null; }
    const over = s.floor(x, z, from + 1.2, skip);                       // (a sheet of ground over the spot: its edge is a step too high)
    if (over.y > from + BODY.step + 0.01 && over.y > y + 0.05) { this.why = { kind: "step", t: over.t, over: over.y - from }; return null; }
    if (s.up[t] < WALKABLE && y > from + 0.005) { this.why = { kind: "steep", t, over: y - from }; return null; }
    return y;
  }
  //: Off a ledge: the edge one comes from is no wall behind one's back. How many spots on one stands clear of it again (this.at: the feet there), or 0.
  down(i, j, di, dj, from) {
    for (let n = 2; n <= 5; n += 1) { const a = i + di * n, b = j + dj * n; if (a < 0 || b < 0 || a >= this.nx || b >= this.nz) return 0; const x = this.x(a), z = this.z(b), f = this.s.floor(x, z, from + 0.02, this.skip), y = f.y;
      if (y < from - FALL_M || this.s.up[f.t] < WALKABLE) return 0; if (y > from - BODY.step) { if (n > 2) return 0; continue; }
      if (this.s.body(this.x(i + di), this.z(j + dj), from, this.skip) >= 0) return 0; if (this.s.body(x, z, y, this.skip) < 0) { this.at = y; return n; } }
    return 0;
  }
  //: Up a ledge of ground too high for a kerb's step (``ground``: how high, m; UKerbsideMovement::GroundStepCm): only ground, and only onto ground to stand on.
  ledge(i, j, di, dj, from) {
    if (!this.ground || this.why.t < 0 || !this.walkOn(this.s.name(this.why.t))) return false;
    for (let n = 1; n <= 5; n += 1) { const a = i + di * n, b = j + dj * n; if (a < 0 || b < 0 || a >= this.nx || b >= this.nz) return false; const x = this.x(a), z = this.z(b), f = this.s.floor(x, z, from + this.ground, this.skip), y = f.y;
      if (y <= from + 0.02 || !this.walkOn(this.s.name(f.t)) || this.s.up[f.t] < WALKABLE) continue; if (this.s.body(x, z, y, this.skip) >= 0) continue; const q = a * this.nz + b; if (Number.isNaN(this.feet[q])) this.jump.push([q, y]); return true; }
    return false;
  }
  //: A kerb's own slanting face, no higher than a step: up onto what lies behind it.
  over(i, j, di, dj, from) {
    if (this.why.kind !== "steep") return false;
    for (let n = 2; n <= 4; n += 1) { const a = i + di * n, b = j + dj * n; if (a < 0 || b < 0 || a >= this.nx || b >= this.nz) return false; const was = this.why, y = this.to(a, b, from); this.why = was; if (y !== null && this.s.up[this.s.floor(this.x(a), this.z(b), from + BODY.step + 0.01, this.skip).t] >= WALKABLE) { const q = a * this.nz + b; if (Number.isNaN(this.feet[q])) this.jump.push([q, y]); return true; } }
    return false;
  }
  //: Everywhere a walker gets to from the streets' ground.
  flood(starts, note = true) {
    const { nx, nz, feet } = this; let queue = [], way = 0;
    for (const [i, j, y] of starts) if (Number.isNaN(feet[i * nz + j])) { feet[i * nz + j] = y; queue.push(i * nz + j); }
    while (queue.length) { const next = []; way = min(65535, way + 1);
      for (const c of queue) { const i = floor(c / nz), j = c - i * nz, from = feet[c];
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj, k = a * nz + b; if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
          if (!Number.isNaN(feet[k])) continue;
          const y = this.to(a, b, from); if (y === null) { const n = this.down(i, j, di, dj, from); if (n) { const q = (i + di * n) * nz + j + dj * n; if (Number.isNaN(feet[q])) { feet[q] = this.at; this.far[q] = way; next.push(q); } continue; } if (this.over(i, j, di, dj, from) || this.ledge(i, j, di, dj, from)) { for (const [q, h] of this.jump.splice(0)) { feet[q] = h; this.far[q] = way; next.push(q); } continue; } if (note) this.stops.push(c, k, this.why.kind === "body" ? 0 : this.why.kind === "step" ? 1 : this.why.kind === "steep" ? 2 : 3, this.why.t, this.why.over || 0); continue; }
          feet[k] = y; this.far[k] = way; next.push(k); } }
      queue = next; }
  }
  starts(every = 10) { const out = []; for (let i = 5; i < this.nx; i += every) for (let j = 5; j < this.nz; j += every) { const f = this.s.floor(this.x(i), this.z(j), Infinity); if (f.t < 0 || !START.test(this.s.name(f.t))) continue; const y = f.y; if (this.s.up[f.t] >= WALKABLE && this.s.body(this.x(i), this.z(j), y) < 0) out.push([i, j, y]); } return out; }
  got(x, z, y, reach = 0.35, dy = 0.45) { const i = floor((x - this.s.x0) / D), j = floor((z - this.s.z0) / D), n = Math.ceil(reach / D); for (let a = i - n; a <= i + n; a += 1) for (let b = j - n; b <= j + n; b += 1) { if (a < 0 || b < 0 || a >= this.nx || b >= this.nz || hypot(a - i, b - j) * D > reach) continue; const f = this.feet[a * this.nz + b]; if (abs(f - y) < dy) return true; } return false; }
  //: How far a walker has come to stand by (x, z), in metres from the street.
  metres(x, z, y, reach = 0.4, dy = 0.45) { const i = floor((x - this.s.x0) / D), j = floor((z - this.s.z0) / D), n = Math.ceil(reach / D); let best = Infinity; for (let a = i - n; a <= i + n; a += 1) for (let b = j - n; b <= j + n; b += 1) { if (a < 0 || b < 0 || a >= this.nx || b >= this.nz || hypot(a - i, b - j) * D > reach) continue; const k = a * this.nz + b; if (abs(this.feet[k] - y) < dy) best = min(best, this.far[k]); } return best * D; }
  //: The shortest way from (x, z) to where a walker gets, through whatever is in the way, each step through something costing ten: what it is.
  through(x, z, y, most = 18) {
    const { nx, nz, feet } = this, i0 = floor((x - this.s.x0) / D), j0 = floor((z - this.s.z0) / D), best = new Map([[i0 * nz + j0, 0]]), from = new Map(), level = new Map([[i0 * nz + j0, y]]), buckets = [[i0 * nz + j0]], R = most / D;
    for (let c = 0; c < buckets.length && c < 1600; c += 1) for (const k of buckets[c] || []) { if (best.get(k) !== c) continue; const i = floor(k / nz), j = k - i * nz, at = level.get(k);
      if (abs(feet[k] - at) < 0.6) { const met = new Map(), spots = []; for (let q = k; from.has(q); q = from.get(q).k) { const w = from.get(q); if (w.why) { met.set(w.why, (met.get(w.why) || 0) + 1); spots.push([w.why, +this.x(floor(q / nz)).toFixed(2), +this.z(q % nz).toFixed(2), +level.get(q).toFixed(2)]); } } return { met: [...met].sort((a, b) => b[1] - a[1]), spots: spots.filter((s, n) => !n || s[0] !== spots[n - 1][0]).slice(0, 6), way: c, from: [+this.x(i).toFixed(1), +this.z(j).toFixed(1)] }; }
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj, q = a * nz + b; if (a < 0 || b < 0 || a >= nx || b >= nz || hypot(a - i0, b - j0) > R) continue;
        // (Backwards, from the door out: down a step here is up one for whoever comes.)
        let to = this.to(a, b, at), why = null, cost = 1;
        if (to !== null && at - to > BODY.step + 0.01) { why = `drop:${this.s.name(this.s.floor(this.x(i), this.z(j), at + 0.05).t)}`; cost = 10; }
        if (to === null) { const w = this.why; why = w.kind === "body" ? this.s.name(w.t) : `${w.kind}:${this.s.name(w.t)}`; cost = 10; const f = this.s.floor(this.x(a), this.z(b), at + 1.0); to = f.y > at - 3 ? f.y : at; }
        if (c + cost < (best.get(q) ?? Infinity)) { best.set(q, c + cost); level.set(q, to); from.set(q, { k, why }); (buckets[c + cost] ||= []).push(q); } } }
    return { met: [["nothing found within reach", 1]], spots: [], way: null };
  }
}

const name = (ix, iz) => `tile_${ix}_${iz}`;
//: A square with the rim of those beside it.
export function squareOf(folder, ix, iz) {
  const x0 = ix * SQUARE, z0 = iz * SQUARE, s = new Solids([x0 - EDGE_M, z0 - EDGE_M, x0 + SQUARE + EDGE_M, z0 + SQUARE + EDGE_M]);
  for (let a = -1; a <= 1; a += 1) for (let b = -1; b <= 1; b += 1) { const f = resolve(folder, `${name(ix + a, iz + b)}.solid`); if (!existsSync(f)) continue; for (const p of load(f)) if (!LEFT_OUT.test(p.surface)) s.add(p.surface, p.T); }
  return s;
}
//: A gate's leaf that stays shut (state no_way) is one box, as Unreal hangs it.
export function shutLeaf(door) { const [nx, nz] = door.into, [x, y, z] = door.at, h = door.width / 2, p = (u, v, q) => [x + nx * u - nz * v, q, z + nz * u + nx * v], T = []; for (const u of [-0.03, 0.03]) { const a = p(u, -h, y), b = p(u, h, y), c = p(u, h, y + 1.8), d = p(u, -h, y + 1.8); T.push(...a, ...b, ...c, ...a, ...c, ...d); } return Float64Array.from(T); }
const near = (s, d) => { const out = [], b0 = [d.at[0] - 1.6, d.at[2] - 1.6]; const seen = new Set(); for (let x = b0[0]; x <= b0[0] + 3.2; x += BIN) for (let z = b0[1]; z <= b0[1] + 3.2; z += BIN) { const b = s.bin(x, z); if (b < 0) continue; for (let q = s.at[b]; q < s.at[b + 1]; q += 1) { const t = s.list[q]; if (seen.has(t) || s.lo[t] > d.at[1] + 2.2 || s.hi[t] < d.at[1] - 1.4) continue; seen.add(t); const T = s.T, i = t * 9; out.push({ surface: s.name(t), a: [T[i], T[i + 1], T[i + 2]], b: [T[i + 3], T[i + 4], T[i + 5]], c: [T[i + 6], T[i + 7], T[i + 8]] }); } } return out; };

export function checkSquare(folder, ix, iz, doors) {
  let s = squareOf(folder, ix, iz); const mine = (doors || []).filter((d) => d.kind !== "gate" || true), X0 = ix * SQUARE, Z0 = iz * SQUARE;
  for (const d of mine) if (d.kind === "gate" && d.state === "no_way") s.add("gate_shut", shutLeaf(d));
  s.settle();
  // (The ramp Unreal lays unseen at a sill too high to step.)
  const ramps = new Map(); for (const d of mine) if (d.state === "opens") { const r = d.ramp || rampFor(d, near(s, d)); if (r) ramps.set(d, r); }
  const w = new Walk(s); w.flood(w.starts(4));
  // (And once more as if no fence stood: a door the fences send you round to, or keep you from.)
  const bare = s.names.map((n) => FENCED.test(n)), v = new Walk(s, (q) => bare[q]); v.flood(v.starts(4), false);
  const out = { square: `${ix}:${iz}`, faces: s.count, doors: [], gates: [], stops: [] };
  for (const d of mine) {
    const [nx, nz] = d.into, r = ramps.get(d), at = (u) => [d.at[0] + nx * u, d.at[2] + nz * u], y = r ? r.y : d.kind === "gate" ? null : max(d.at[1], d.floor ?? d.at[1]);
    if (d.kind === "gate") { const side = (u) => { const [x, z] = at(u), f = s.floor(x, z, d.at[1] + 0.8); return { ok: w.got(x, z, f.y, 0.35), x, z, y: f.y }; }, a = side(-0.7), b = side(0.7); out.gates.push({ id: d.id, state: d.state, why: d.why, x: d.at[0], z: d.at[2], outside: a.ok, inside: b.ok, ...(a.ok ? {} : { way: w.through(a.x, a.z, a.y) }) }); continue; }
    if (d.state !== "opens") continue;
    const u = r ? -(r.out + 0.1) : -0.55, [x, z] = at(u), ok = w.got(x, z, y, 0.4, 0.4);
    const real = w.metres(x, z, y), free = v.metres(x, z, y); out.doors.push({ id: d.id, kind: d.kind, x: d.at[0], z: d.at[2], ok, m: real === Infinity ? null : round(real), bare_m: free === Infinity ? null : round(free), ...(ok ? {} : { way: w.through(x, z, y) }) });
  }
  // The places where a walker is stopped, by what: metres of edge, gathered in cells of two metres.
  const cells = new Map(), kinds = ["body", "step", "steep", "edge"];
  for (let q = 0; q < w.stops.length; q += 5) { const [c, k, kind, t, over] = w.stops.slice(q, q + 5), i = floor(c / w.nz), j = c % w.nz, x = w.x(i), z = w.z(j); if (!Number.isNaN(w.feet[k]) || x < X0 || z < Z0 || x >= X0 + SQUARE || z >= Z0 + SQUARE) continue;
    const f = s.floor(x, z, w.feet[c] + 0.02), on = s.name(f.t), by = t < 0 ? "nothing" : s.name(t), key = `${kinds[kind]}|${by}|${on}|${floor(x / 2)}|${floor(z / 2)}`, e = cells.get(key); if (e) { e.n += 1; e.over += over; e.least = min(e.least, over); } else cells.set(key, { kind: kinds[kind], by, on, x: +x.toFixed(1), z: +z.toFixed(1), y: +w.feet[c].toFixed(2), n: 1, over, least: over }); }
  out.stops = [...cells.values()].map((e) => ({ ...e, m: +(e.n * D).toFixed(1), over: +(e.over / e.n).toFixed(2), least: +e.least.toFixed(2) }));
  return { out, w, s };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [folder, list, to, ...only] = process.argv.slice(2), root = resolve(list, ".."), all = existsSync(to) ? JSON.parse(readFileSync(to)) : {};
  for (const line of readFileSync(list, "utf8").trim().split("\n")) { const [key, dir] = line.split("\t"); if (only.length ? !only.includes(key) : all[key]) continue; const [ix, iz] = key.split(":").map(Number), file = resolve(root, dir, "doors", `${name(ix, iz)}.json`), t0 = Date.now();
    if (!existsSync(resolve(folder, `${name(ix, iz)}.solid`))) { console.log(key, "not there"); continue; }
    const doors = existsSync(file) ? JSON.parse(readFileSync(file)).doors : [], { out } = checkSquare(folder, ix, iz, doors); all[key] = out; writeFileSync(to, JSON.stringify(all));
    const no = out.doors.filter((d) => !d.ok), why = {}; for (const d of no) { const k = d.way.met.map((m) => m[0]).slice(0, 2).join("+"); why[k] = (why[k] || 0) + 1; }
    console.log(key, `${((Date.now() - t0) / 1000).toFixed(0)} s, ${round(process.memoryUsage().rss / 1e6)} MB`, `doors ${out.doors.length} not reached ${no.length}`, `gates ${out.gates.length} shut or not through ${out.gates.filter((g) => !g.inside || !g.outside).length}`, JSON.stringify(why)); }
}
