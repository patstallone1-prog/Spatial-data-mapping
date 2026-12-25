#!/usr/bin/env node
// Every pane of glass in the exported city, so that one of them can be broken (docs/174).
//
//     node tools/unreal/panes.mjs <export dir> <out.json.gz> [tile_-8_-3 ...]
//
// A tile's glass is one mesh. Here each flat piece of it is found again: triangles that share
// corners and lie in one plane are a pane, and its rectangle is measured. For each: which way is out
// of doors, how high its foot is over the ground outside, how far a body gets behind it before
// something solid (a wall 3 cm behind a window means nobody goes through it), and the floor there.
// The sidecar reads the file (server/live/panes.mjs); nothing in the export is changed.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { Solid, meshesOf } from "./edge_wear.mjs";

export const PANES_SCHEMA = "kerbside.panes/1";
//: The glass (interiors_setup.py GLASS, and the shop fronts' own see-through half).
const GLASS = /^(window|house_window|glass:window|canonical_window|storefront|hero:glass|inferred_storefront)(@|$)/;
const WALLS = /^(house_shell|building|wall|roof|garage|door|inferred_storefront|detail|hero:)/, GROUND = /^(walk|road|plaza|front_walk|kerb|median|island|driveway|path|grass|lawn|yard|parking|terrain|ground)/;
const SMALL_M = 0.18, CELL = 4;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], r2 = (v) => Math.round(v * 100) / 100 + 0;

//: Upright panes among triangles ([[a, b, c], ...]): [{x, y, z, nx, nz, w, h}], the middle of each,
//: its size, and one of its two ways (which is out of doors is found after).
export function panesOf(tris) {
  const by = new Map(), root = [], find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; }, N = [];
  tris.forEach((t, i) => {
    root.push(i); let n = cross(sub(t[1], t[0]), sub(t[2], t[0])); const l = Math.hypot(...n); if (l < 1e-6) { N.push(null); return; }
    n = n.map((v) => v / l); if (Math.abs(n[1]) > 0.3) { N.push(null); return; }
    if ((Math.abs(n[0]) > 1e-3 ? n[0] : n[2]) < 0) n = n.map((v) => -v); N.push(n);
    const face = `${Math.round(n[0] * 25)},${Math.round(n[2] * 25)},${Math.round(dot(n, t[0]) * 40)}`;
    for (const p of t) { const k = `${face}|${p.map((v) => Math.round(v * 200)).join()}`; if (by.has(k)) root[find(i)] = find(by.get(k)); else by.set(k, i); }
  });
  const groups = new Map(); tris.forEach((t, i) => { if (N[i]) { const k = find(i); (groups.get(k) || groups.set(k, { n: N[i], pts: [] }).get(k)).pts.push(...t); } });
  const out = [];
  for (const { n, pts } of groups.values()) {
    const L = Math.hypot(n[0], n[2]), nx = n[0] / L, nz = n[2] / L, ux = -nz, uz = nx; let u0 = Infinity, u1 = -Infinity, y0 = Infinity, y1 = -Infinity, d = 0;
    for (const p of pts) { const u = p[0] * ux + p[2] * uz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); d += (p[0] * nx + p[2] * nz) / pts.length; }
    if (u1 - u0 < SMALL_M || y1 - y0 < SMALL_M) continue;
    const u = (u0 + u1) / 2; out.push({ x: ux * u + nx * d, y: (y0 + y1) / 2, z: uz * u + nz * d, nx, nz, w: u1 - u0, h: y1 - y0 });
  }
  return out;
}

//: How far along ``d`` from ``o`` something solid is met, within ``most`` (null: nothing).
function reach(solid, o, d, most) { if (solid.open(o, d, most)) return null; let a = 0, b = most; for (let i = 0; i < 9; i += 1) { const m = (a + b) / 2; if (solid.open(o, d, m)) a = m; else b = m; } return b; }

//: ``inside(x, z)``: whether a building stands there by the city's own outlines (null: go by the sky).
export function tilePanes(tile, rooms = null, inside = null) {
  const tris = [], near = new Set(), each = function* (m) { for (let t = 0; t + 2 < m.I.length; t += 3) yield [0, 1, 2].map((k) => { const o = m.I[t + k] * 3; return [m.P[o], m.P[o + 1], m.P[o + 2]]; }); };
  const see = (m) => m.surface.replace(/@.*/, "") !== "inferred_storefront" || m.clear;
  for (const m of meshesOf(tile, GLASS)) if (see(m)) tris.push(...each(m));
  const panes = panesOf(tris);
  for (const p of panes) for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) near.add(`${Math.floor(p.x / CELL) + i},${Math.floor(p.z / CELL) + j}`);
  const solid = new Solid(0.8), ground = new Solid(1.5);
  const put = (file, want, into) => { for (const m of meshesOf(file, want)) { if (m.clear) continue; for (const t of each(m)) {
    let hit = false; const lo = [0, 2].map((k) => Math.floor(Math.min(t[0][k], t[1][k], t[2][k]) / CELL)), hi = [0, 2].map((k) => Math.floor(Math.max(t[0][k], t[1][k], t[2][k]) / CELL));
    for (let i = lo[0]; i <= hi[0] && !hit; i += 1) for (let j = lo[1]; j <= hi[1]; j += 1) if (near.has(`${i},${j}`)) { hit = true; break; }
    if (hit) into.add(...t, null); } } };
  put(tile, WALLS, solid); put(tile, GROUND, ground); if (rooms) put(rooms, /^room_structure/, solid);
  const sky = Array.from({ length: 6 }, (_, i) => i / 6 * Math.PI * 2);
  return panes.map((p) => {
    const seen = (s) => { const o = [p.x + p.nx * s * 0.35, p.y, p.z + p.nz * s * 0.35]; let n = 0; for (const a of sky) { const d = [Math.cos(a) * 0.7, 0.71, Math.sin(a) * 0.7]; if (solid.open(o, d, 14)) n += 1; } return n + (solid.open(o, [p.nx * s, 0, p.nz * s], 6) ? 1.5 : 0); };
    const a = inside?.(p.x + p.nx * 0.8, p.z + p.nz * 0.8), b = inside?.(p.x - p.nx * 0.8, p.z - p.nz * 0.8);
    const s = a !== b ? (a ? -1 : 1) : seen(1) >= seen(-1) ? 1 : -1, nx = p.nx * s, nz = p.nz * s;
    // Behind it, at the height a body goes through: the nearest of three lines in from the glass.
    const y = Math.max(p.y - p.h / 2 + 0.15, Math.min(p.y, p.y - p.h / 2 + 0.5)), gaps = [-0.3, 0, 0.3].map((k) => { const u = Math.max(-1, Math.min(1, k)) * Math.min(p.w * 0.4, 0.25) / 0.3; return reach(solid, [p.x - nz * u - nx * 0.03, y, p.z + nx * u - nz * 0.03], [-nx, 0, -nz], 1.4); });
    const gap = gaps.every((g) => g === null) ? null : Math.min(...gaps.filter((g) => g !== null));
    const down = reach(ground, [p.x + nx * 0.6, p.y, p.z + nz * 0.6], [0, -1, 0], 14), in0 = reach(solid, [p.x - nx * 0.7, y, p.z - nz * 0.7], [0, -1, 0], 4);
    return { x: r2(p.x), y: r2(p.y), z: r2(p.z), nx: Math.round(nx * 1000) / 1000 + 0, nz: Math.round(nz * 1000) / 1000 + 0, w: r2(p.w), h: r2(p.h), sill: down === null ? null : r2(down - p.h / 2), gap: gap === null ? null : r2(gap), floor: in0 === null ? null : r2(y - in0) };
  });
}

export function pack(panes) { return gzipSync(Buffer.from(JSON.stringify({ schema: PANES_SCHEMA, about: "The city's panes of glass, metres; written by tools/unreal/panes.mjs from the exported tiles, read by server/live/panes.mjs.", fields: ["x", "y", "z", "nx", "nz", "w", "h", "sill", "gap", "floor"], panes: panes.map((p) => [p.x, p.y, p.z, p.nx, p.nz, p.w, p.h, p.sill, p.gap, p.floor]) })), { level: 9, mtime: 0 }); }

if (process.argv[1] && existsSync(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, out, ...only] = process.argv.slice(2), all = [];
  const { loadCity } = await import("../../server/city/http.mjs"), { loadDistrict, frameOf } = await import("../../server/live/district.mjs"), { readGround, DEFAULT_GROUND } = await import("../../server/live/ground.mjs"), { LiveCity } = await import("../../server/live/sim.mjs");
  const { R, canon } = loadCity(), ground = readGround(DEFAULT_GROUND, frameOf(canon.projection)), city = new LiveCity({ R, ground, district: loadDistrict({ R, canon, ground, log() {} }), log() {} }).city, inside = (x, z) => Boolean(city.footprintAt(x, z));
  if (!dir || !out) { console.log("panes.mjs <export dir> <out.json.gz> [tile ...]"); process.exit(2); }
  for (const f of readdirSync(path.join(dir, "tiles")).filter((n) => n.endsWith(".glb") && (!only.length || only.includes(n.replace(".glb", ""))))) {
    const t0 = Date.now(), rooms = path.join(dir, "rooms", f), P = tilePanes(path.join(dir, "tiles", f), existsSync(rooms) ? rooms : null, inside); for (const p of P) all.push(p);
    const low = P.filter((p) => p.sill !== null && p.sill < 1.4); console.log(f, P.length, "panes,", low.length, "within a step of the ground,", low.filter((p) => p.gap === null && p.w >= 0.5 && p.h >= 0.9).length, "to go through", `${Math.round((Date.now() - t0) / 1000)} s`);
  }
  writeFileSync(out, pack(all));
}
