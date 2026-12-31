#!/usr/bin/env node
// The sidewalk squares of a finished export cut again, without the page and without the hour and a half an export takes
// (docs/190-triangles-and-gutter-strip.md): for when only the rule has changed (docs/walk-turns.mjs), or holes are to be closed.
//
//   node tools/unreal/recut_squares.mjs <export or patch> <out dir> <walks.json> [--fills fills.json] [--name walks1228s]
//
// walks.json: { lines, grid_ways } as the page holds them (NEAR_SURFACE.walkGrid.lines and .grid_ways, realm left out of lines
// that stand where they were laid). The grid is built from them by the page's own code (module 02).
// --fills: pavement_holes.py's triangles, laid in the walk's own mesh. --name: the patch's name from here on; the importer keeps
// the models it has under an old one.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { cutByFrames, CUT, gridOf, ownersOf, placeIn } from "./pavement_squares.mjs";
import * as walkTurns from "../../docs/walk-turns.mjs";

const MODULE_02 = new URL("../../src/smc/renderer/page/module/02-reconstructed-world-objects.js", import.meta.url);
const ARRAYS = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }, WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const BLOCK = 32, WRAP = 1024;       // export_tiles.mjs SQUARES_BLOCK, SQUARES_WRAP
export const HAIR_M = 1e-4;          // thinner than this Unreal's mesh build throws a triangle away

//: The page's grid of squares for these walks: { grid, owner }.
export function gridFor({ lines, grid_ways }) {
  const source = readFileSync(MODULE_02, "utf8"), from = source.indexOf("NEAR_SURFACE.walkGrid ||= (() => {"), to = source.indexOf("\n})();", from) + 6;
  const lip_m = Number(/\blip_m:\s*([\d.]+)/.exec(source)?.[1] || 0.1524), near = { walkSquares: { lip_m } };
  class DataTexture { constructor(data, width, height) { this.image = { data, width, height }; } dispose() {} }
  class Vector4 { constructor(...v) { this.set(...v); } set(x, y, z, w) { return Object.assign(this, { x, y, z, w }); } }
  new Function("NEAR_SURFACE", "THREE", "sharedAsset", "performance", source.slice(from, to))(near, { DataTexture, Vector4 }, () => "", performance);
  const walks = near.walkGrid;
  walks.lib = walkTurns; walks.lines = lines.map((l) => ({ ...l, realm: null, paved: null }));
  if (grid_ways) walks.grids = () => grid_ways;
  walks.build();
  const grid = gridOf(walks);
  return { grid, owner: ownersOf(walks, grid) };
}

//: A tile's file: { doc, data: [an array an accessor], view(i): a buffer view's bytes }.
export function readTile(file) {
  const raw = readFileSync(file), size = raw.readUInt32LE(12), doc = JSON.parse(raw.subarray(20, 20 + size)), start = 28 + size;
  const data = doc.accessors.map((a) => {
    const at = raw.byteOffset + start + (doc.bufferViews[a.bufferView].byteOffset || 0) + (a.byteOffset || 0), Kind = ARRAYS[a.componentType];
    return new Kind(raw.buffer.slice(at, at + a.count * WIDTH[a.type] * Kind.BYTES_PER_ELEMENT));
  });
  return { doc, data, view: (i) => { const v = doc.bufferViews[i], at = start + (v.byteOffset || 0); return raw.subarray(at, at + v.byteLength); } };
}
//: ... and written, a view an accessor.
export function writeTile({ doc, data, view }, file) {
  const views = [], parts = [];
  let at = 0;
  const put = (bytes, more) => {
    const pad = (4 - (at % 4)) % 4;
    if (pad) { parts.push(Buffer.alloc(pad)); at += pad; }
    views.push({ ...more, buffer: 0, byteOffset: at, byteLength: bytes.length }); parts.push(bytes); at += bytes.length;
    return views.length - 1;
  };
  const old = doc.bufferViews;
  for (const image of doc.images || []) if (image.bufferView !== undefined) image.bufferView = put(view(image.bufferView), {});
  doc.accessors.forEach((a, i) => {
    const d = data[i], { target } = old[a.bufferView];
    a.bufferView = put(Buffer.from(d.buffer, d.byteOffset, d.byteLength), target ? { target } : {}); delete a.byteOffset;
  });
  const pad = (4 - (at % 4)) % 4;
  if (pad) { parts.push(Buffer.alloc(pad)); at += pad; }
  doc.bufferViews = views; doc.buffers = [{ byteLength: at }];
  let json = Buffer.from(JSON.stringify(doc)); json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
  const head = Buffer.alloc(20), body = Buffer.alloc(8);
  head.write("glTF", 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + at, 8); head.writeUInt32LE(json.length, 12); head.write("JSON", 16);
  body.writeUInt32LE(at, 0); body.write("BIN\0", 4);
  const all = Buffer.concat([head, json, body, ...parts]);
  writeFileSync(file, all);
  return { bytes: all.length, sha256: createHash("sha256").update(all).digest("hex") };
}

//: Triangle ``t`` of a list of places is as good as a line.
function hair(P, t) {
  const v = [0, 1, 2].map((i) => [P[t * 9 + i * 3], P[t * 9 + i * 3 + 1], P[t * 9 + i * 3 + 2]]), e = [[0, 1], [1, 2], [2, 0]].map(([a, b]) => v[b].map((q, k) => q - v[a][k]));
  const long = e.map((q) => Math.hypot(...q)), [a, b] = e, face = Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
  return Math.min(...long) <= HAIR_M || face / Math.max(...long) <= HAIR_M;
}

/** One mesh's triangles ({ name: { array, itemSize } }, one place a corner) cut and given their squares: { attributes, count }. */
export function recut(kept, { grid, owner }, slab) {
  const got = cutByFrames(kept, grid, slab, CUT, owner);
  if (got.cut) {
    const stay = got.frames.map((_, t) => t).filter((t) => !hair(got.attributes.position, t));
    for (const [name, list] of Object.entries(got.attributes)) { const n = kept[name].itemSize * 3; got.attributes[name] = stay.flatMap((t) => list.slice(t * n, t * n + n)); }
    got.frames = stay.map((t) => got.frames[t]); got.count = stay.length * 3;
  }
  // (As export_tiles.mjs squaresUv writes them.)
  const P = got.attributes.position, uv = [], block = [], blocks = WRAP / BLOCK, wrapped = (k) => ((k % blocks) + blocks) % blocks;
  let bx = 0, bz = 0;
  for (let i = 0; i < got.count; i += 1) {
    const [x, z] = placeIn(got.frames[(i / 3) | 0], P[i * 3], P[i * 3 + 2], slab);
    if (i % 3 === 0) { bx = Math.floor(x / BLOCK); bz = Math.floor(z / BLOCK); }
    uv.push(x - bx * BLOCK, z - bz * BLOCK); block.push(wrapped(bx), wrapped(bz));
  }
  got.attributes.TEXCOORD_0 = uv; got.attributes.TEXCOORD_1 = block;
  return got;
}

function recutTile(tile, file, squares, skins, fills) {
  const { doc, data } = file, more = {};
  const meshes = doc.nodes.filter((n) => n.mesh !== undefined && /\|squares\b/.test(n.extras?.material_key || "")).flatMap((n) => doc.meshes[n.mesh].primitives.map((part) => ({ part, ...n.extras })));
  // A hole's triangles go to the walk whose middle is nearest.
  const middles = meshes.map(({ part }) => { const a = doc.accessors[part.attributes.POSITION]; return [(a.min[0] + a.max[0]) / 2, (a.min[2] + a.max[2]) / 2]; });
  for (const { at, triangles } of fills) {
    let best = -1, least = Infinity;
    middles.forEach(([x, z], i) => { const d = Math.hypot(x - at[0], z - at[1]); if (meshes[i].surface === "walk" && d < least) { least = d; best = i; } });
    if (best < 0) throw new Error(`no walk to close the hole at ${at} in`);
    (meshes[best].fills ||= []).push(...triangles.flat());
  }
  for (const { part, surface, material_key, fills: own = [] } of meshes) {
    const index = data[part.indices], kept = {};
    for (const [name, i] of Object.entries(part.attributes)) {
      const n = WIDTH[doc.accessors[i].type], from = data[i], out = new Float32Array((index.length + own.length) * n);
      for (let v = 0; v < index.length; v += 1) for (let k = 0; k < n; k += 1) out[v * n + k] = from[index[v] * n + k];
      const plain = { POSITION: null, NORMAL: [0, 1, 0], COLOR_0: Array(n).fill(from instanceof Float32Array ? 1 : from instanceof Uint16Array ? 65535 : 255) }[name] ?? Array(n).fill(0);
      own.forEach((p, v) => out.set(name === "POSITION" ? p : plain, (index.length + v) * n));
      kept[name === "POSITION" ? "position" : name] = { array: out, itemSize: n };
    }
    const got = recut(kept, squares, skins?.[material_key.split("skin:")[1]]?.near?.slab_m || 0.9144);
    more[surface] = (more[surface] || 0) + (got.count - index.length) / 3;
    // Corners alike are one again.
    const names = Object.keys(part.attributes), lists = names.map((n) => got.attributes[n === "POSITION" ? "position" : n]), sizes = names.map((n) => WIDTH[doc.accessors[part.attributes[n]].type]);
    const whole = names.map((n) => doc.accessors[part.attributes[n]].componentType !== 5126), seen = new Map(), out = names.map(() => []), next = new Uint32Array(got.count);
    for (let v = 0; v < got.count; v += 1) {
      const row = lists.map((list, q) => Array.from({ length: sizes[q] }, (_, k) => { const value = list[v * sizes[q] + k]; return whole[q] ? Math.round(value) : Math.fround(value); })), key = row.join("|");
      if (!seen.has(key)) { seen.set(key, seen.size); row.forEach((r, q) => out[q].push(...r)); }
      next[v] = seen.get(key);
    }
    names.forEach((name, q) => {
      const a = doc.accessors[part.attributes[name]], d = data[part.attributes[name]] = ARRAYS[a.componentType].from(out[q]);
      a.count = seen.size;
      if (a.min) for (let k = 0; k < sizes[q]; k += 1) { let lo = Infinity, hi = -Infinity; for (let i = k; i < d.length; i += sizes[q]) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); } a.min[k] = lo; a.max[k] = hi; }
    });
    const a = doc.accessors[part.indices];
    a.count = next.length; a.componentType = 5125; delete a.min; delete a.max; data[part.indices] = next;
  }
  for (const [surface, n] of Object.entries(more)) { if (!(surface in tile.surfaces)) throw new Error(`${surface} is not counted in the manifest`); tile.surfaces[surface] += n; tile.triangles += n; }
  return more;
}

function main() {
  const [from, to, walks, ...rest] = process.argv.slice(2), option = (name) => { const i = rest.indexOf(name); return i < 0 ? null : rest[i + 1]; };
  const manifest = JSON.parse(readFileSync(`${from}/manifest.json`)), squares = gridFor(JSON.parse(readFileSync(walks))), fills = option("--fills") ? JSON.parse(readFileSync(option("--fills"))) : {}, name = option("--name");
  if (!squares.owner) throw new Error("the walks' turns are not the ones on the grid");
  mkdirSync(`${to}/tiles`, { recursive: true });
  if (existsSync(`${from}/grass`)) cpSync(`${from}/grass`, `${to}/grass`, { recursive: true });
  if (manifest.frame?.street_grades) throw new Error("this export has its streets shaped (--street-grades): its squares lie along their own kerbs, not on the city's directions, and are not cut anew here");
  for (const tile of manifest.tiles) {
    const key = `${tile.ix}:${tile.iz}`, file = readTile(`${from}/${tile.file}`), more = recutTile(tile, file, squares, manifest.skins, fills[key] || []);
    Object.assign(tile, writeTile(file, `${to}/${tile.file}`));
    if (name) tile.patch = name;
    console.log(key, more, fills[key] ? `${fills[key].length} holes closed` : "");
  }
  writeFileSync(`${to}/manifest.json`, JSON.stringify(manifest));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
