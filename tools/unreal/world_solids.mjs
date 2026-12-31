#!/usr/bin/env node
// What stops a walker in one square as it STANDS in Unreal's map: the square's export with every patch laid over it since, in the
// order they were imported (patch_tiles.py take_up). A map is made of several exports, so neither the page nor one export shows it.
//
//   node tools/unreal/world_solids.mjs <out.solid> <tile.glb> [<patch.glb> '<its patch_surfaces>'] ...
//
// Kept: the faces of what the catalogue makes solid (setup_world.py blocks()), lifted as Unreal lifts them (ground_setup.py LIFTS_CM),
// up to a head's height over the ground there. check_ways.mjs walks through them.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { archetypeOf } from "./ground_layers.mjs";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
export const GROUND = /^(terrain|yard|park|plaza|walk|walk_underlay|walk_fill_underlay|walk_under|front_walk|service_yard|neutral_ground|parking_lot|road|road_edge_underlay|court|kerb|path|trail|inferred:(paving|service|asphalt|grass|stairs))$/;
export const LIFTS_M = { walk: 0.015, tactile_warning: 0.015, tree_pit: 0.015, tree_pit_soil: 0.015, parking_lot: 0.025, parking_bays: 0.025, parking_wheel_stop: 0.025 };
const bare = (s) => String(s).split("|")[0].replace(/:geometry$/, "");
export const OVER_HEAD_M = 2.6;

//: {surface: Float32Array of nine numbers a face} of the scene's nodes in a file, those ``want`` asks for.
export function soup(file, want) {
  const raw = readFileSync(file), size = raw.readUInt32LE(12), doc = JSON.parse(raw.subarray(20, 20 + size)), start = 28 + size, out = {};
  const Kinds = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array };
  const read = (i, wide) => { const a = doc.accessors[i], v = doc.bufferViews[a.bufferView], at = raw.byteOffset + start + (v.byteOffset || 0) + (a.byteOffset || 0), K = Kinds[a.componentType]; return new K(raw.buffer.slice(at, at + a.count * wide * K.BYTES_PER_ELEMENT)); };
  for (const i of doc.scenes[doc.scene || 0].nodes) {
    const n = doc.nodes[i], s = String(n.extras?.surface || ""); if (n.mesh === undefined || !want(s)) continue;
    if (n.matrix || n.translation || n.rotation || n.scale) throw new Error(`${s} is moved`);
    for (const p of doc.meshes[n.mesh].primitives) { const P = read(p.attributes.POSITION, 3), I = read(p.indices, 1), T = new Float32Array(I.length * 3); for (let k = 0; k < I.length; k += 1) for (let c = 0; c < 3; c += 1) T[k * 3 + c] = P[I[k] * 3 + c]; (out[s] ||= []).push(T); }
  }
  return Object.fromEntries(Object.entries(out).map(([s, l]) => { const all = new Float32Array(l.reduce((n, t) => n + t.length, 0)); let at = 0; for (const t of l) { all.set(t, at); at += t.length; } return [s, all]; }));
}

//: A square put together: ``files`` [{file, takes}] the export first, then its patches, each taking up what its pattern names.
export function together(files, catalogue) {
  const solid = (s) => { const a = catalogue.archetypes[archetypeOf(s, catalogue)]; return Boolean(a && a.collision.blocks.includes("character") && a.collision.source !== "host"); };
  const layers = [];
  for (const [k, { file, takes }] of files.entries()) {
    if (k) { const old = new RegExp(takes); for (const l of layers) if (old.test(bare(l.surface))) l.gone = true; }
    for (const [surface, T] of Object.entries(soup(file, solid))) layers.push({ surface, T, from: k });
  }
  return layers.filter((l) => !l.gone);
}

//: The highest ground of each 2 m, for what is out of reach.
function groundOf(layers) {
  const cell = 2, top = new Map(), low = new Map();
  for (const { surface, T } of layers) { if (!GROUND.test(bare(surface))) continue;
    for (let i = 0; i < T.length; i += 9) { const x0 = Math.min(T[i], T[i + 3], T[i + 6]), x1 = Math.max(T[i], T[i + 3], T[i + 6]), z0 = Math.min(T[i + 2], T[i + 5], T[i + 8]), z1 = Math.max(T[i + 2], T[i + 5], T[i + 8]), y = Math.max(T[i + 1], T[i + 4], T[i + 7]), b = Math.min(T[i + 1], T[i + 4], T[i + 7]);
      for (let a = Math.floor(x0 / cell); a <= Math.floor(x1 / cell); a += 1) for (let c = Math.floor(z0 / cell); c <= Math.floor(z1 / cell); c += 1) { const k = a * 65536 + c; if (!(top.get(k) >= y)) top.set(k, y); if (!(low.get(k) <= b)) low.set(k, b); } } }
  return { cell, top, low };
}
export function save(layers, out) {
  const g = groundOf(layers), kept = [];
  for (const { surface, T, from } of layers) {
    const lift = LIFTS_M[bare(surface)] || 0, keep = new Float32Array(T.length); let n = 0;
    for (let i = 0; i < T.length; i += 9) {
      const x = (T[i] + T[i + 3] + T[i + 6]) / 3, z = (T[i + 2] + T[i + 5] + T[i + 8]) / 3, y = Math.min(T[i + 1], T[i + 4], T[i + 7]);
      let top = -Infinity; const a = Math.floor(x / g.cell), c = Math.floor(z / g.cell);
      for (let da = -1; da <= 1; da += 1) for (let dc = -1; dc <= 1; dc += 1) { const t = g.top.get((a + da) * 65536 + c + dc); if (t > top) top = t; }
      if (top > -Infinity && y > top + OVER_HEAD_M) continue;
      for (let q = 0; q < 9; q += 1) keep[n + q] = T[i + q] + (q % 3 === 1 ? lift : 0);
      n += 9;
    }
    if (n) kept.push({ surface, from, T: keep.slice(0, n) });
  }
  const head = Buffer.from(JSON.stringify(kept.map(({ surface, from, T }) => ({ surface, from, n: T.length })))), size = Buffer.alloc(4); size.writeUInt32LE(head.length);
  writeFileSync(out, Buffer.concat([size, head, Buffer.alloc((4 - (head.length % 4)) % 4), ...kept.map(({ T }) => Buffer.from(T.buffer, T.byteOffset, T.byteLength))]));
  return kept;
}
//: [{surface, from, T}] of a file ``save`` wrote.
export function load(file) {
  const raw = readFileSync(file), n = raw.readUInt32LE(0), head = JSON.parse(raw.subarray(4, 4 + n)); let at = 4 + n + ((4 - (n % 4)) % 4);
  return head.map(({ surface, from, n: count }) => { const T = new Float32Array(raw.buffer.slice(raw.byteOffset + at, raw.byteOffset + at + count * 4)); at += count * 4; return { surface: bare(surface), whole: surface, from, T }; });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [out, base, ...rest] = process.argv.slice(2), files = [{ file: base }];
  for (let i = 0; i < rest.length; i += 2) files.push({ file: rest[i], takes: rest[i + 1] });
  const kept = save(together(files, JSON.parse(readFileSync(resolve(ROOT, "docs/object-catalogue.json"), "utf8"))), out), by = {};
  for (const { surface, T } of kept) by[surface] = (by[surface] || 0) + T.length / 9;
  console.log(out, JSON.stringify(by));
}
