#!/usr/bin/env node
// The ways in through the fences of finished squares opened (docs/206-ways-in.md), without a new export:
//
//   node tools/unreal/open_ways.mjs <export or patch that holds the square's fences> <out> --ways ways.json --name fw1231a <ix:iz> ...
//
// ways.json (fence_ways.mjs makes it): { "ix:iz": { holes: [closed holes to take out again: {a, b}], gates: [court gates no other fence may cross: {a, b}],
// drop: [kinds of fence taken away whole: a second one beside the first] } }. Only fences are left in the file, and only the kinds something was cut of, whole:
// the import takes up all of a kind in a square and lays these (patch_surfaces in the manifest).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { cutAtWay, gateWay } from "../../docs/fence-net.mjs";
import { soupOf, storeSoup } from "./ground_mend.mjs";
import { readTile, writeTile } from "./recut_squares.mjs";

const { hypot } = Math, FENCE = /^fence:/;
//: How near a closing panel's line its net, bars and posts lie, and how much of each end is left to the fence it was joined to (m).
export const CLOSED = { off: 0.09, end: 0.045 };
//: The kind a fence is taken up by: "fence:chainlink_post|property" goes with "fence:chainlink".
export const kindOf = (s) => String(s).split("|")[0].replace(/:geometry$/, "").replace(/^(fence:[a-z]+).*$/, "$1");
export const patternOf = (kinds) => `^(${[...kinds].sort().map((k) => k.replace(":", "[:_]")).join("|")})`;
//: A closed hole as a way: across its line, all of its length but the ends.
export function holeWay({ a, b }) { const w = gateWay(a, b, CLOSED.off); return { ...w, half: w.half - CLOSED.end }; }
//: What of a square's fences lies in the ways goes: {cut: {surface: faces before, after}}.
export function openTile(file, { holes = [], gates = [], drop = [] }) {
  const { doc } = file, cut = {}, shut = holes.map(holeWay), open = gates.map((g) => gateWay(g.a, g.b));
  for (const node of doc.nodes) {
    const surface = String(node.extras?.surface || ""); if (node.mesh === undefined || !FENCE.test(surface) || /^fence:gate/.test(surface)) continue;
    for (const part of doc.meshes[node.mesh].primitives) { if (part.indices === undefined) continue;
      const soup = soupOf(file, part), o = soup.at, before = soup.T.length, ways = [...shut, ...(/^fence:court/.test(surface) ? [] : open)]; let changed = false; if (drop.includes(kindOf(surface))) { soup.T = []; changed = true; }
      for (const w of ways) { const kept = [], R = w.half + 1; for (const t of soup.T) { const v = t.map((i) => soup.V[i]); if (v.every((q) => q[o] < w.x - R) || v.every((q) => q[o] > w.x + R) || v.every((q) => q[o + 2] < w.z - R) || v.every((q) => q[o + 2] > w.z + R)) { kept.push(t); continue; }
          const rows = v.map((q) => (o === 0 ? q : [...q.slice(o, o + 3), ...q])), left = cutAtWay(rows, w); if (!left) { kept.push(t); continue; } changed = true; for (const f of left) kept.push(f.map((q) => soup.V.push(o === 0 ? q : q.slice(3)) - 1)); } soup.T = kept; }
      if (changed) { const e = (cut[surface] ||= { before: 0, after: 0 }); e.before += before; e.after += soup.T.length; if (soup.T.length) storeSoup(file, part, soup); else part.gone = true; } }
    doc.meshes[node.mesh].primitives = doc.meshes[node.mesh].primitives.filter((p) => !p.gone); if (!doc.meshes[node.mesh].primitives.length) delete node.mesh;
  }
  return cut;
}
//: The file with only these kinds of fence in it, and only what they need.
export function only({ doc, data, view }, kinds) {
  const acc = [], arrays = [], mats = [], map = new Map(), add = (i) => { const { min, max, ...a } = doc.accessors[i], d = data[i]; acc.push(min ? { ...a, min, max } : a); arrays.push(d); return acc.length - 1; }, meshes = [], nodes = [], held = {};
  for (const n of doc.nodes) { const s = String(n.extras?.surface || ""); if (n.mesh === undefined || !kinds.has(kindOf(s))) continue; const prims = [];
    for (const p of doc.meshes[n.mesh].primitives) { const attributes = {}; for (const [k, i] of Object.entries(p.attributes)) attributes[k] = add(i); if (p.material !== undefined && !map.has(p.material)) { map.set(p.material, mats.length); mats.push(structuredClone(doc.materials[p.material])); } prims.push({ ...p, attributes, indices: add(p.indices), ...(p.material === undefined ? {} : { material: map.get(p.material) }) }); held[s] = (held[s] || 0) + doc.accessors[p.indices].count / 3; }
    meshes.push({ ...doc.meshes[n.mesh], primitives: prims }); nodes.push({ ...n, mesh: meshes.length - 1 }); }
  const tex = new Map(), textures = [], img = new Map(), images = [], walk = (o) => { for (const [k, v] of Object.entries(o || {})) if (v && typeof v === "object") { if (/Texture$/.test(k) && v.index !== undefined) { if (!tex.has(v.index)) { const t = structuredClone(doc.textures[v.index]); if (t.source !== undefined) { if (!img.has(t.source)) { img.set(t.source, images.length); images.push(structuredClone(doc.images[t.source])); } t.source = img.get(t.source); } tex.set(v.index, textures.length); textures.push(t); } v.index = tex.get(v.index); } walk(v); } }; mats.forEach(walk);
  const out = { ...doc, nodes, meshes, accessors: acc, materials: mats, scenes: [{ ...doc.scenes[doc.scene || 0], nodes: nodes.map((_, i) => i) }], scene: 0 }; for (const [k, l] of [["textures", textures], ["images", images]]) if (l.length) out[k] = l; else delete out[k];
  return { file: { doc: out, data: arrays, view }, held, models: nodes.length };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), option = (n) => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; }, waysFile = option("--ways"), name = option("--name"), [from, to, ...squares] = args, ways = JSON.parse(readFileSync(waysFile)), manifest = JSON.parse(readFileSync(`${from}/manifest.json`)), tiles = [];
  for (const t of manifest.tiles) { const key = `${t.ix}:${t.iz}`; if (!squares.includes(key)) continue; const file = readTile(`${from}/${t.file}`), all = new Set(file.doc.nodes.filter((n) => n.mesh !== undefined && FENCE.test(n.extras?.surface || "")).map((n) => kindOf(n.extras.surface))), was = only(file, all), had = Object.fromEntries([...all].map((k) => [k, [0, 0]]));
    for (const n of was.file.doc.nodes) { const e = had[kindOf(n.extras.surface)]; e[0] += 1; } for (const [s, n] of Object.entries(was.held)) had[kindOf(s)][1] += n;
    const cut = openTile(file, ways[key] || {}), kinds = new Set(Object.keys(cut).map(kindOf)); if (!kinds.size) { console.log(key, "nothing to cut"); continue; }
    const r = only(file, kinds); mkdirSync(dirname(`${to}/${t.file}`), { recursive: true }); const now = Object.fromEntries([...kinds].map((k) => [k, [0, 0]])); for (const n of r.file.doc.nodes) now[kindOf(n.extras.surface)][0] += 1; for (const [s, n] of Object.entries(r.held)) now[kindOf(s)][1] += n;
    const { x0, z0, x1, z1, ix, iz, file: f, corners_lonlat } = t; tiles.push({ file: f, ix, iz, x0, z0, x1, z1, corners_lonlat, ...writeTile(r.file, `${to}/${f}`), surfaces: r.held, triangles: Object.values(r.held).reduce((a, b) => a + b, 0), extras: null, lines: null, rooms: null, doors: null, grass: null, edges: false, patch: name, patch_surfaces: patternOf(kinds) });
    for (const k of kinds) console.log([key, k, ...had[k], ...now[k]].join("\t")); }
  let old = []; try { old = JSON.parse(readFileSync(`${to}/manifest.json`)).tiles.filter((t) => !tiles.some((q) => q.ix === t.ix && q.iz === t.iz)); } catch { /* the first */ }
  if (tiles.length) writeFileSync(`${to}/manifest.json`, `${JSON.stringify({ ...manifest, tiles: [...old, ...tiles] }, null, 1)}\n`);
}
