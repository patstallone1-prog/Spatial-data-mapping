#!/usr/bin/env node
// Chipped and cracked corners for the exported city (docs/169-edge-wear.md).
//
//     node tools/unreal/edge_wear.mjs <export dir> [tile_-8_-3 ...]
//
// Reads a finished export's tiles and writes ``edges/<tile>.glb`` beside them: thin strips along
// the corners where two faces of a building meet in the open -- wall and wall, wall and roof --
// a hair off each face. The pictures (docs/textures/edges, tools/edges/chips.py) say what is gone;
// each point of a strip says how worn it is there (its colour's red).
//
// A corner is worn only where it is bare: nothing within ``COVER_M`` of it (a corner board, a
// moulding, a gutter, a cornice), and out of doors (the sky seen from it). A house's wear is its own.
import { openSync, readSync, closeSync, fstatSync, mkdirSync, writeFileSync, readdirSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const STRIPS = ["render", "concrete", "brick", "paint"], ALONG_M = 3.2, ACROSS_M = 0.2;
export const COVER_M = 0.045, STEP_M = 0.2, LEAST_M = 0.4, OFF_M = 0.002;
//: What a wall is of, by the pattern it is built in (the export's skins). Shingles and boards have
//: their own edges: only painted boards' corners flake.
export const stripOf = (skin) => {
  const p = skin?.relief?.pattern || "", n = skin?.near?.kind || "";
  if (/stucco/.test(p)) return "render"; if (/concrete|stone|^tile/.test(p)) return "concrete"; if (/brick/.test(p)) return "brick";
  if (/siding|lap|board/.test(p)) return "paint"; if (/shingle|roof/.test(p)) return null;
  return n === "stucco" ? "render" : n === "concrete" || n === "stone" ? "concrete" : n === "brick" ? "brick" : null;
};
//: The faces that wear, and what may cover or shade them. (The ground, plants and furniture are neither.)
export const HOST = /^(house_shell|building|wall|garage_surround|hero:(stucco|concrete|stone|brick|ashlar))$/;
const SOLID = /^(house_shell|building|wall|roof|window_frame|window|detail|garage|door|inferred|storefront|awning|fence:wall|hero:)/;

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, t = 1) => [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

//: Triangles found by place: ``near(p, r, visit)`` and ``open(p, d, most)`` (true when nothing is met).
export class Solid {
  constructor(cell = 0.6) { this.cell = cell; this.P = []; this.N = []; this.D = []; this.tag = []; this.grid = new Map(); }
  key(x, y, z) { return (x + 4096) * 67108864 + (y + 256) * 8192 + z + 4096; }
  add(a, b, c, tag) {
    const n = unit(cross(sub(b, a), sub(c, a))); if (!(Math.hypot(...n) > 0.5)) return -1;
    const id = this.tag.length, k = this.cell, lo = [0, 1, 2].map((q) => Math.floor(Math.min(a[q], b[q], c[q]) / k)), hi = [0, 1, 2].map((q) => Math.floor(Math.max(a[q], b[q], c[q]) / k));
    this.P.push(...a, ...b, ...c); this.N.push(...n); this.D.push(dot(n, a)); this.tag.push(tag);
    for (let x = lo[0]; x <= hi[0]; x += 1) for (let z = lo[2]; z <= hi[2]; z += 1) for (let y = lo[1]; y <= hi[1]; y += 1) {
      // (Only the cells its plane goes through: a big wall is not in every cell of its box.)
      const m = [(x + 0.5) * k, (y + 0.5) * k, (z + 0.5) * k]; if (Math.abs(dot(n, m) - this.D[id]) > k * 0.87) continue;
      const q = this.key(x, y, z), l = this.grid.get(q); if (l) l.push(id); else this.grid.set(q, [id]);
    }
    return id;
  }
  n(i) { return [this.N[i * 3], this.N[i * 3 + 1], this.N[i * 3 + 2]]; }
  at(p) { return this.grid.get(this.key(Math.floor(p[0] / this.cell), Math.floor(p[1] / this.cell), Math.floor(p[2] / this.cell))) || []; }
  //: The nearest point of a triangle to ``p``, as a distance.
  far(i, p) {
    const o = i * 9, P = this.P, a = [P[o], P[o + 1], P[o + 2]], b = [P[o + 3], P[o + 4], P[o + 5]], c = [P[o + 6], P[o + 7], P[o + 8]], ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
    const d1 = dot(ab, ap), d2 = dot(ac, ap); if (d1 <= 0 && d2 <= 0) return Math.hypot(...ap);
    const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return Math.hypot(...bp);
    const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) return Math.hypot(...sub(p, add(a, ab, d1 / (d1 - d3))));
    const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return Math.hypot(...cp);
    const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) return Math.hypot(...sub(p, add(a, ac, d2 / (d2 - d6))));
    const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return Math.hypot(...sub(p, add(b, sub(c, b), (d4 - d3) / (d4 - d3 + d5 - d6))));
    return Math.abs(dot(this.n(i), p) - this.D[i]);
  }
  //: Every triangle within ``r`` of ``p`` (r under a cell).
  near(p, r) {
    const out = [], seen = new Set(), k = this.cell;
    for (let x = Math.floor((p[0] - r) / k); x <= Math.floor((p[0] + r) / k); x += 1) for (let y = Math.floor((p[1] - r) / k); y <= Math.floor((p[1] + r) / k); y += 1) for (let z = Math.floor((p[2] - r) / k); z <= Math.floor((p[2] + r) / k); z += 1)
      for (const i of this.grid.get(this.key(x, y, z)) || []) if (!seen.has(i)) { seen.add(i); if (this.far(i, p) <= r) out.push(i); }
    return out;
  }
  open(o, d, most) {
    const k = this.cell, c = [0, 1, 2].map((q) => Math.floor(o[q] / k)), s = d.map((v) => (v > 0 ? 1 : -1)), t = [0, 1, 2].map((q) => (Math.abs(d[q]) < 1e-9 ? Infinity : ((c[q] + (d[q] > 0 ? 1 : 0)) * k - o[q]) / d[q])), dt = d.map((v) => (Math.abs(v) < 1e-9 ? Infinity : k / Math.abs(v)));
    for (let go = 0; go <= most;) {
      for (const i of this.grid.get(this.key(c[0], c[1], c[2])) || []) {
        const n = this.n(i), nd = dot(n, d); if (Math.abs(nd) < 1e-7) continue; const h = (this.D[i] - dot(n, o)) / nd; if (h < 1e-3 || h > most) continue;
        if (this.far(i, add(o, d, h)) < 1e-4) return false;
      }
      const q = t[0] < t[1] ? (t[0] < t[2] ? 0 : 2) : t[1] < t[2] ? 1 : 2; go = t[q]; t[q] += dt[q]; c[q] += s[q];
    }
    return true;
  }
}
const SKY = [[0, 1, 0], ...Array.from({ length: 7 }, (_, i) => { const a = i * 0.8976; return unit([Math.cos(a), 0.75, Math.sin(a)]); })];

//: The bare corners of the faces tagged with a strip: [{ a, b, out, into, strip, wide, from }] -- from a to b
//: along the corner, ``out`` the way the face looks, ``into`` the way across it from the corner.
export function bareEdges(solid) {
  const edges = new Map(), round = (v) => Math.round(v * 500), name = (i, k) => { const o = i * 9 + k * 3, P = solid.P; return `${round(P[o])},${round(P[o + 1])},${round(P[o + 2])}`; };
  const plane = (i) => { const n = solid.n(i), s = Math.sign(Math.abs(n[0]) > 0.3 ? n[0] : Math.abs(n[2]) > 0.3 ? n[2] : n[1]) || 1; return `${n.map((v) => Math.round(v * s * 60)).join()}|${Math.round(solid.D[i] * s * 80)}`; };
  for (let i = 0; i < solid.tag.length; i += 1) { if (!solid.tag[i]?.strip) continue; const q = plane(i);
    for (let k = 0; k < 3; k += 1) { const a = name(i, k), b = name(i, (k + 1) % 3); if (a === b) continue; const key = `${a < b ? `${a}|${b}` : `${b}|${a}`}|${q}`; const e = edges.get(key); if (e) e.count += 1; else edges.set(key, { i, k, count: 1 }); } }
  const out = [];
  for (const { i, k, count } of edges.values()) {
    if (count > 1) continue;
    const o = i * 9, at = (q) => [solid.P[o + q * 3], solid.P[o + q * 3 + 1], solid.P[o + q * 3 + 2]], a = at(k), b = at((k + 1) % 3), c = at((k + 2) % 3), long = Math.hypot(...sub(b, a)); if (long < 0.12) continue;
    const way = unit(sub(b, a)), n = solid.n(i); let into = unit(cross(n, way)); if (dot(into, sub(c, a)) < 0) into = into.map((v) => -v);
    const same = (j) => Math.abs(dot(solid.n(j), n)) > 0.985, steps = Math.max(1, Math.round(long / STEP_M)), good = [];
    for (let q = 0; q < steps; q += 1) {
      const p = add(a, way, (q + 0.5) / steps * long), by = solid.near(p, COVER_M); let partner = null, bare = true, side = null;
      // (The face goes on past the edge: no corner here.)
      const past = add(p, into, -0.012); for (const j of by) if (same(j) && solid.far(j, past) < 0.004) { bare = false; break; }
      if (!bare) { good.push(null); continue; }
      for (const j of by) if (!same(j) && solid.far(j, p) < 0.006 && Math.abs(dot(solid.n(j), way)) < 0.12) {
        let r = unit(cross(solid.n(j), way)); const f = solid.far(j, add(p, r, 0.03)), g = solid.far(j, add(p, r, -0.03)); if (Math.min(f, g) > 0.006) continue; if (g < f) r = r.map((v) => -v);
        if (Math.max(f, g) < 0.006) continue;                                  // (the other face runs through: this one stops against it)
        if (!partner || Math.abs(dot(solid.n(j), n)) < Math.abs(dot(solid.n(partner), n))) { partner = j; side = r; }
      }
      if (partner === null || Math.abs(dot(side, n)) < 0.35) { good.push(null); continue; }
      const face = n.map((v) => v * -Math.sign(dot(n, side))), m = solid.n(partner), other = m.map((v) => v * -Math.sign(dot(m, into))), lead = unit(add(face, other));
      for (const j of by) {
        const d = dot(solid.n(j), p) - solid.D[j];
        if (Math.abs(d) < 0.006 && (same(j) || Math.abs(dot(solid.n(j), m)) > 0.985)) continue;
        // Something else at the corner: on its open side it covers it.
        if (solid.far(j, add(p, lead, 0.03)) < 0.034) { bare = false; break; }
      }
      if (bare) { const eye = add(p, lead, 0.12); let sky = 0; for (const d of SKY) if (solid.open(eye, d, 30)) sky += 1; if (sky < 2) bare = false; }
      good.push(bare ? face : null);
    }
    let from = null;
    for (let q = 0; q <= steps; q += 1) {
      const f = good[q] || null, turned = f && from && dot(f, from.face) < 0;
      if (from && (!f || turned)) { const s = from.q / steps * long, e = q / steps * long; out.push({ a: add(a, way, s), b: add(a, way, e), out: from.face, into, tag: solid.tag[i], i }); from = null; }
      if (f && !from) from = { q, face: f };
    }
  }
  return out;
}

//: Runs end to end on one face are one, and the short ones alone are left.
export function joined(edges) {
  const by = new Map(), r = (v, k = 100) => Math.round(v * k);
  for (const e of edges) {
    let w = unit(sub(e.b, e.a)); if (w[Math.abs(w[1]) > 0.5 ? 1 : Math.abs(w[0]) > 0.5 ? 0 : 2] < 0) w = w.map((v) => -v);
    const foot = add(e.a, w, -dot(e.a, w)), key = `${w.map((v) => r(v, 50)).join()}|${foot.map((v) => r(v, 60)).join()}|${e.out.map((v) => r(v, 10)).join()}|${e.into.map((v) => r(v, 10)).join()}|${e.tag.strip}`;
    const s = [dot(e.a, w), dot(e.b, w)].sort((p, q) => p - q); (by.get(key) || by.set(key, { w, foot, e, runs: [] }).get(key)).runs.push(s);
  }
  const out = [];
  for (const { w, foot, e, runs } of by.values()) {
    runs.sort((p, q) => p[0] - q[0]); let now = null;
    const done = () => { if (now && now[1] - now[0] >= LEAST_M) out.push({ ...e, a: add(foot, w, now[0]), b: add(foot, w, now[1]) }); };
    for (const s of runs) { if (now && s[0] <= now[1] + 0.03) now[1] = Math.max(now[1], s[1]); else { done(); now = [...s]; } } done();
  }
  return out;
}

const hash = (...v) => { let h = 2166136261; for (const q of v.join("|")) h = Math.imul(h ^ q.charCodeAt(0), 16777619); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
//: How worn a corner is at a point, 0 to 1: a kept house a nick or two, one in eight a ragged one;
//: more at the foot, where bins and barrows knock it, and along a parapet's top, where the rain sits.
export function wearAt(p, house, { up, foot }) {
  const kept = hash("house", house), base = kept < 0.55 ? 0.14 + 0.18 * hash("a", house) : kept < 0.875 ? 0.36 + 0.18 * hash("b", house) : 0.58 + 0.27 * hash("c", house);
  const slow = Math.sin(p[0] * 0.9 + p[1] * 1.7 + house * 6.1) * Math.sin(p[2] * 1.1 - p[1] * 0.8 + house * 3.7);
  return Math.max(0.05, Math.min(0.95, base + slow * 0.2 + (up ? (p[1] - foot < 1.6 ? 0.14 * (1 - (p[1] - foot) / 1.6) : 0) : 0.05)));
}

//: The strips as triangles: { P, N, T, UV, C, I }.
export function strips(edges, solid, footOf) {
  const g = { P: [], N: [], UV: [], C: [], I: [] };
  for (const e of edges) {
    const long = Math.hypot(...sub(e.b, e.a)), way = unit(sub(e.b, e.a)), up = Math.abs(way[1]) > 0.7, row = STRIPS.indexOf(e.tag.strip), mid = add(e.a, way, long / 2), house = hash("h", e.tag.house, Math.floor(mid[0] / 9), Math.floor(mid[2] / 9)), foot = footOf(mid);
    // How far across the face goes before it ends or something stands on it.
    let wide = ACROSS_M; const n = e.out;
    for (const w of [ACROSS_M, 0.12, 0.07, 0.04]) { wide = w; let on = 0; for (const s of [0.15, 0.5, 0.85]) { const p = add(add(e.a, way, long * s), e.into, w - 0.006); if (solid.near(p, 0.004).some((j) => Math.abs(dot(solid.n(j), n)) > 0.985)) on += 1; } if (on >= 2) break; }
    const start = hash("s", e.a.map((v) => Math.round(v * 20)).join()) * 7, steps = Math.max(1, Math.ceil(long / 1.2)), flip = dot(cross(way, e.into), n) < 0, v0 = (row + 0.004) / STRIPS.length, v1 = (row + Math.min(0.996, wide / ACROSS_M)) / STRIPS.length;
    // (The way the picture's right runs on the wall, so its relief is lit from the right side.)
    const k0 = g.P.length / 3;
    for (let q = 0; q <= steps; q += 1) { const p = add(add(e.a, way, long * q / steps), n, OFF_M), worn = wearAt(p, house, { up, foot });
      for (const [t, v] of [[-OFF_M * 0.5, v0], [wide, v1]]) { g.P.push(...add(p, e.into, t)); g.N.push(...n); g.UV.push(start + (flip ? -1 : 1) * long * q / steps / ALONG_M, v); g.C.push(worn, house, 0, 1); } }
    for (let q = 0; q < steps; q += 1) { const a = k0 + q * 2; g.I.push(...(flip ? [a, a + 1, a + 2, a + 1, a + 3, a + 2] : [a, a + 2, a + 1, a + 1, a + 2, a + 3])); }
  }
  return g;
}

//: A glb's nodes, a mesh at a time: { surface, skin, key, clear (see-through), P, I }.
export function* meshesOf(file, wanted) {
  const fd = openSync(file), head = Buffer.alloc(20); readSync(fd, head, 0, 20, 0); const jl = head.readUInt32LE(12), jb = Buffer.alloc(jl); readSync(fd, jb, 0, jl, 20);
  const j = JSON.parse(jb), base = 28 + jl, size = { 5123: 2, 5125: 4, 5121: 1 };
  const slice = (n) => { const a = j.accessors[n], v = j.bufferViews[a.bufferView], len = a.count * (a.type === "VEC3" ? 12 : size[a.componentType]), b = Buffer.alloc(len); if (v.byteStride && v.byteStride !== 12) throw new Error("interleaved"); readSync(fd, b, 0, len, base + (v.byteOffset || 0) + (a.byteOffset || 0)); return [a, b]; };
  for (const node of j.nodes) {
    if (node.mesh === undefined) continue; const surface = String(node.extras?.surface || ""); if (!wanted.test(surface)) continue;
    if (node.matrix || node.translation || node.rotation || node.scale) throw new Error(`${surface} is moved by its node`);
    for (const p of j.meshes[node.mesh].primitives) {
      const [, pb] = slice(p.attributes.POSITION), P = new Float32Array(pb.buffer, pb.byteOffset, pb.length / 4), [ia, ib] = slice(p.indices), I = ia.componentType === 5125 ? new Uint32Array(ib.buffer, ib.byteOffset, ia.count) : ia.componentType === 5123 ? new Uint16Array(ib.buffer, ib.byteOffset, ia.count) : new Uint8Array(ib);
      yield { surface, skin: j.materials[p.material]?.name.match(/__kb([0-9a-f]{8})x/)?.[1] || null, key: String(node.extras?.material_key || ""), clear: j.materials[p.material]?.alphaMode === "BLEND", P, I };
    }
  }
  closeSync(fd);
}

//: One mesh to every ``CELL_M`` square of the world, so each is drawn only from near it.
export const CELL_M = 32;
export function writeGlb(file, cells) {
  const parts = [], views = [], accessors = [], meshes = [], nodes = []; let at = 0;
  for (const [name, g] of cells) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], n = g.P.length / 3, a0 = accessors.length;
    for (let i = 0; i < g.P.length; i += 1) { const a = i % 3; if (g.P[i] < min[a]) min[a] = g.P[i]; if (g.P[i] > max[a]) max[a] = g.P[i]; }
    for (const [k, a] of [Float32Array.from(g.P), Float32Array.from(g.N), Float32Array.from(g.UV), Uint8Array.from(g.C, (v) => Math.round(v * 255)), Uint32Array.from(g.I)].entries()) {
      const b = Buffer.from(a.buffer); accessors.push({ bufferView: views.length, componentType: k === 3 ? 5121 : k === 4 ? 5125 : 5126, ...(k === 3 ? { normalized: true } : {}), count: k === 4 ? g.I.length : n, type: ["VEC3", "VEC3", "VEC2", "VEC4", "SCALAR"][k], ...(k ? {} : { min, max }) });
      views.push({ buffer: 0, byteOffset: at, byteLength: b.length, target: k === 4 ? 34963 : 34962 }); parts.push(b); at += b.length;
    }
    nodes.push({ name: `edge_wear_${name}`, mesh: meshes.length }); meshes.push({ name: `edge_wear_${name}`, primitives: [{ attributes: { POSITION: a0, NORMAL: a0 + 1, TEXCOORD_0: a0 + 2, COLOR_0: a0 + 3 }, indices: a0 + 4, material: 0 }] });
  }
  const j = { asset: { version: "2.0", generator: "kerbside edge_wear.mjs" }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, materials: [{ name: "edge_wear", pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.95 } }], meshes, buffers: [{ byteLength: at }], bufferViews: views, accessors };
  let js = JSON.stringify(j); while (js.length % 4) js += " "; const head = Buffer.alloc(20), bin = Buffer.alloc(8); head.write("glTF"); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + js.length + at, 8); head.writeUInt32LE(js.length, 12); head.write("JSON", 16); bin.writeUInt32LE(at, 0); bin.write("BIN\0", 4);
  writeFileSync(file, Buffer.concat([head, Buffer.from(js), bin, ...parts]));
}

export function wearTile(file, skins) {
  const solid = new Solid(), foot = new Map(), cell = (p) => `${Math.floor(p[0] / 9)}:${Math.floor(p[2] / 9)}`;
  for (const m of meshesOf(file, SOLID)) {
    const strip = HOST.test(m.surface) ? stripOf(skins[m.skin]) : null, tag = strip ? { strip, house: m.key.split("|").slice(0, 2).join("|") } : null, { P, I } = m;
    for (let t = 0; t + 2 < I.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => { const o = I[t + k] * 3; return [P[o], P[o + 1], P[o + 2]]; }); solid.add(a, b, c, tag);
      if (tag) { const q = cell(a), y = Math.min(a[1], b[1], c[1]); if (!(foot.get(q) <= y)) foot.set(q, y); } }
  }
  const found = joined(bareEdges(solid));
  const by = new Map(); for (const e of found) { const k = `${Math.floor((e.a[0] + e.b[0]) / 2 / CELL_M)}_${Math.floor((e.a[2] + e.b[2]) / 2 / CELL_M)}`; (by.get(k) || by.set(k, []).get(k)).push(e); }
  const cells = [...by].map(([k, edges]) => [k, strips(edges, solid, (p) => foot.get(cell(p)) ?? p[1])]).filter(([, g]) => g.I.length);
  return { edges: found, cells, wear: cells.reduce((n, [, g]) => n + g.I.length / 3, 0), triangles: solid.tag.length };
}

async function main() {
  const [dir, ...only] = process.argv.slice(2); if (!dir || dir.startsWith("-")) { console.log("edge_wear.mjs <export dir> [tile ...]"); process.exit(dir ? 0 : 2); }
  const { skins } = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8")), out = path.join(dir, "edges"); mkdirSync(out, { recursive: true });
  for (const f of readdirSync(path.join(dir, "tiles")).filter((n) => n.endsWith(".glb") && (!only.length || only.includes(n.replace(".glb", ""))))) {
    const t0 = Date.now(), { edges, cells, wear, triangles } = wearTile(path.join(dir, "tiles", f), skins), by = {};
    for (const e of edges) by[e.tag.strip] = (by[e.tag.strip] || 0) + Math.hypot(...sub(e.b, e.a));
    if (cells.length) writeGlb(path.join(out, f), cells);
    console.log(f, `${triangles} triangles, ${edges.length} corners`, Object.entries(by).map(([k, v]) => `${k} ${Math.round(v)} m`).join(", "), `${wear} triangles of wear in ${cells.length} squares`, `${Math.round((Date.now() - t0) / 1000)} s`);
  }
}
if (process.argv[1] && existsSync(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
