#!/usr/bin/env node
// The names off the fronts of houses that hold no such business (src/smc/buildings/tenants.py), without a new export:
//
//   node tools/unreal/blank_fronts.mjs <export that holds the square> <out> --name biz1231 <ix:iz> ...
//
// A house the reviewed list leaves without a shop loses all its front's signs; one that keeps a shop loses the wrong name's alone, found where the
// front's plan put it (docs/storefront-exteriors.json). Only the surface "storefront_sign" is in the file: letters, boards and the awnings drawn with
// them. It stops nobody (docs/object-catalogue.json building.sign blocks a shot alone), so no collision changes.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { frameOf } from "../../server/live/district.mjs";
import { soupOf, storeSoup } from "./ground_mend.mjs";
import { only, patternOf } from "./open_ways.mjs";
import { readTile, writeTile } from "./recut_squares.mjs";

export const SIGN = "storefront_sign";
//: How far from the house's wall a sign of its own may hang, and how near a sign's middle lies to where its plan put it (m).
export const REACH_M = 1.6, NEAR_M = 0.35;
export const digest = (name) => createHash("sha256").update(String(name || "").trim().toLowerCase().replace(/\s+/g, " ")).digest("hex").slice(0, 12);

function off(ring, x, z) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i += 1) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = (bx - ax) ** 2 + (bz - az) ** 2, t = L ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L)) : 0; best = Math.min(best, Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az))); }
  return best;
}
//: The signs a mesh's faces make: faces that share a corner are one, and so are those lying in one another's box. [{faces, x, y, z}]
export function pieces(soup) {
  const root = soup.T.map((_, i) => i), top = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; }, at = new Map(), o = soup.at;
  soup.T.forEach((t, i) => { for (const v of t) { const k = soup.V[v].slice(o, o + 3).map((q) => Math.round(q * 1000)).join(); if (at.has(k)) root[top(i)] = top(at.get(k)); else at.set(k, i); } });
  const out = new Map(); soup.T.forEach((_, i) => { const k = top(i); if (!out.has(k)) out.set(k, []); out.get(k).push(i); });
  return [...out.values()].map((faces) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const f of faces) for (const v of soup.T[f]) for (let k = 0; k < 3; k += 1) { const q = soup.V[v][o + k]; lo[k] = Math.min(lo[k], q); hi[k] = Math.max(hi[k], q); } return { faces, x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, z: (lo[2] + hi[2]) / 2 }; });
}
//: Whose sign it is: the nearest house's, if it is within reach. ``rings``: [[id, ring]].
export function ownerOf(rings, { x, z }) {
  let best = null; for (const [id, ring] of rings) { const d = off(ring, x, z); if (d <= REACH_M && (!best || d < best.d)) best = { id, d }; }
  return best?.id ?? null;
}
//: How high the front's plan starts (its v = 0), told by most of the signs that hang where it put them. ``plan``: [{x, z, v}].
export function baseOf(plan, found) {
  const votes = []; for (const s of plan) for (const p of found) if (Math.hypot(p.x - s.x, p.z - s.z) < NEAR_M) votes.push(p.y - s.v);
  let best = null; for (const y of votes) { const n = votes.filter((q) => Math.abs(q - y) < 0.12).length; if (!best || n > best.n) best = { y, n }; } return best?.y;
}
//: A square whose every sign goes still needs one for the import to lay: a splinter of 5 mm, well under the ground.
function splinter(file) { const node = file.doc.nodes.find((n) => n.extras?.surface === SIGN && n.mesh !== undefined), mesh = file.doc.meshes[node.mesh], part = mesh.primitives[0], soup = soupOf(file, part), o = soup.at, t = soup.T[0], [x, y, z] = soup.V[t[0]].slice(o, o + 3); soup.T = [t];
  t.forEach((v, i) => { soup.V[v][o] = x + (i === 1 ? 0.005 : 0); soup.V[v][o + 1] = y - 5; soup.V[v][o + 2] = z + (i === 2 ? 0.005 : 0); }); storeSoup(file, part, soup); mesh.primitives = [part]; for (const n of file.doc.nodes) if (n !== node && n.extras?.surface === SIGN) delete n.mesh; }
//: What goes of one square's signs. ``bare``: Set of houses without a shop; ``wrong``: {house: [{x, z}]}, where a wrong name hangs on a house that keeps one.
export function blankTile(file, { rings, bare, wrong = {} }) {
  const gone = {}, { doc } = file;
  for (const node of doc.nodes) { if (node.extras?.surface !== SIGN || node.mesh === undefined) continue; const mesh = doc.meshes[node.mesh];
    for (const part of mesh.primitives) { if (part.indices === undefined) throw new Error("a sign without indices");
      const soup = soupOf(file, part), drop = new Set();
      for (const p of pieces(soup)) { const id = ownerOf(rings, p); if (!id) continue;
        if (bare.has(id) || (wrong[id] || []).some((w) => Math.hypot(p.x - w.x, p.z - w.z) < NEAR_M + w.w / 2 - 0.05 && Math.abs(p.y - w.y) < NEAR_M + w.h / 2)) { for (const f of p.faces) drop.add(f); gone[id] = (gone[id] || 0) + p.faces.length; } }
      if (!drop.size) continue; soup.T = soup.T.filter((_, i) => !drop.has(i)); if (soup.T.length) storeSoup(file, part, soup); else part.gone = true; }
    mesh.primitives = mesh.primitives.filter((p) => !p.gone); if (!mesh.primitives.length) delete node.mesh; }
  return gone;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), option = (n) => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; }, name = option("--name"), [from, to, ...squares] = args;
  const read = (p) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), "utf8")), F = frameOf(read("server/city/canon/marina.json").projection);
  const houses = read("tools/city/tenants-reviewed.json").houses, plans = read("docs/storefront-exteriors.json").buildings, ways = read("docs/city/area-ways.json").ways.filter((w) => w.kind === "building");
  const rings = ways.map((w) => [String(w.osm_id), w.points.map((p) => F.fromLonLat(...p))]), without = new Set(ways.filter((w) => !w.shops?.length).map((w) => String(w.osm_id)));
  // (A museum or a school without a till keeps the name over its door: only what is "out" for another reason goes.)
  const real = (row) => Object.values(row.out || {}).some((why) => /^no shop:/.test(why)), bare = new Set(Object.entries(houses).filter(([id, row]) => row.out && without.has(id) && !real(row)).map(([id]) => id)), wrong = {};
  for (const [id, row] of Object.entries(houses)) for (const f of bare.has(id) ? [] : plans[id]?.facades || []) for (const s of f.signs || []) { const why = row.out?.[digest(s.text)]; if (!why || /^no shop:/.test(why)) continue;
    const P = plans[id].canonical_points.map((p) => F.fromLonLat(...p)), a = P[f.edge], b = P[(f.edge + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = (s.u + s.w / 2) / L; (wrong[id] ||= []).push({ x: a[0] + u * (b[0] - a[0]), z: a[1] + u * (b[1] - a[1]), v: s.v + s.h / 2, w: s.w, h: s.h, u: s.u }); }
  const spots = (id) => plans[id].facades.flatMap((f) => { const P = plans[id].canonical_points.map((p) => F.fromLonLat(...p)), a = P[f.edge], b = P[(f.edge + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return (f.signs || []).map((s) => { const u = (s.u + s.w / 2) / L; return { x: a[0] + u * (b[0] - a[0]), z: a[1] + u * (b[1] - a[1]), v: s.v + s.h / 2 }; }); });
  const signsOf = (path) => { const g = readTile(path); return g.doc.nodes.filter((n) => n.extras?.surface === SIGN && n.mesh !== undefined).flatMap((n) => g.doc.meshes[n.mesh].primitives.flatMap((p) => pieces(soupOf(g, p)))); };
  const manifest = JSON.parse(readFileSync(`${from}/manifest.json`)), tiles = [];
  for (const t of manifest.tiles) { const key = `${t.ix}:${t.iz}`; if (!squares.includes(key)) continue; const file = readTile(`${from}/${t.file}`), near = rings.filter(([, r]) => r.some(([x, z]) => x > t.x0 - 5 && x < t.x1 + 5 && z > t.z0 - 5 && z < t.z1 + 5));
    const doors = JSON.parse(readFileSync(`${from}/doors/tile_${t.ix}_${t.iz}.json`)).doors, floor = (id) => doors.find((d) => d.building === id && d.kind === "shop")?.at[1], here = {}, unsure = []; let marks = null;
    for (const [id, L] of Object.entries(wrong)) { if (!near.some(([i]) => i === id)) continue; const y = floor(id) ?? baseOf(spots(id), marks ||= signsOf(`${from}/${t.file}`)); if (y === undefined) unsure.push(id); else here[id] = L.map((w) => ({ ...w, y: y + w.v })); }
    const was = only(readTile(`${from}/${t.file}`), new Set([SIGN])), gone = blankTile(file, { rings: near, bare, wrong: here }); if (!Object.keys(gone).length) { console.log(key, "nothing to take off", unsure.join(" ")); continue; }
    let r = only(file, new Set([SIGN])); if (!r.file.doc.nodes.length) { const g = readTile(`${from}/${t.file}`); splinter(g); r = only(g, new Set([SIGN])); } mkdirSync(dirname(`${to}/${t.file}`), { recursive: true });
    const { x0, z0, x1, z1, ix, iz, file: f, corners_lonlat } = t; tiles.push({ file: f, ix, iz, x0, z0, x1, z1, corners_lonlat, ...writeTile(r.file, `${to}/${f}`), surfaces: r.held, triangles: Object.values(r.held).reduce((a, b) => a + b, 0), extras: null, lines: null, rooms: null, doors: null, patch: name, patch_surfaces: patternOf([SIGN]) });
    console.log([key, SIGN, was.file.doc.nodes.length, was.held[SIGN], r.file.doc.nodes.length, r.held[SIGN], Object.entries(gone).map(([i, n]) => `${i}:${n}`).join(" "), unsure.length ? `no floor: ${unsure.join(" ")}` : ""].join("\t")); }
  let old = []; try { old = JSON.parse(readFileSync(`${to}/manifest.json`)).tiles.filter((t) => !tiles.some((q) => q.ix === t.ix && q.iz === t.iz)); } catch { /* the first */ }
  if (tiles.length) writeFileSync(`${to}/manifest.json`, `${JSON.stringify({ ...manifest, tiles: [...old, ...tiles] }, null, 1)}\n`);
}
