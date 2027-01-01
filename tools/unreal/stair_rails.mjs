// The railings missing at the heads of the stairs in squares already in the map, as a small model of their own a square, so that
// no square's rooms have to come in again (play test, 31 December 2026: one stepped off the landing and fell a storey):
//   node --max-old-space-size=3000 tools/unreal/stair_rails.mjs --plans plans.json --rooms <folder of tile_x_z.glb> --manifest <an export's manifest.json> --out <patch folder> [--name rails1] [--open open.json] <ix:iz>...
// ``plans.json``: { building: { file, origin: [lon, lat] } }, the stored plan each was laid out from. Where a railing goes is the plan's
// (``--open``: check_rooms.py's --json with the first pass laid, for houses no plan is stored for, and for doorways that open on the stair's fall.)
// (stair-guards.mjs, the page's own rule, so a new export has the same ones); how high the floor is, and that there really is a fall
// with nothing before it, is read off the exported rooms. The pieces go in as rooms do (setup_world.py ``rooms_only``): the
// rooms' own streaming and distance, solid for a walker; a square whose rooms come in anew takes them up with the old rooms.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { applyLayoutRules } from "../../docs/inferred-interiors/layout-rules.mjs";
import { landingGuards, railingOf, RAILING } from "../../docs/inferred-interiors/stair-guards.mjs";
import { trianglesOf } from "./check_doors.mjs";

export const SURFACE = "stair_guard";
const ROOMS_CELL_M = 62.5, DROP_M = 0.6;
const EAST = 87962.73524906783, NORTH = 111320, MID = [-122.41975, 37.79775];

//: The level faces and what stands over them, by square metre, for asking what is at a place.
export function columns(parts) {
  const cells = new Map();
  for (const { surface, position: p, index } of parts) {
    if (surface !== "room_structure") continue;
    for (let t = 0; t + 2 < index.length; t += 3) {
      const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3], T = [p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]];
      const nx = (T[4] - T[1]) * (T[8] - T[2]) - (T[5] - T[2]) * (T[7] - T[1]), ny = (T[5] - T[2]) * (T[6] - T[0]) - (T[3] - T[0]) * (T[8] - T[2]), nz = (T[3] - T[0]) * (T[7] - T[1]) - (T[4] - T[1]) * (T[6] - T[0]);
      const size = Math.hypot(nx, ny, nz); if (size < 1e-9) continue; T.push(ny / size);
      for (let i = Math.floor(Math.min(T[0], T[3], T[6])); i <= Math.floor(Math.max(T[0], T[3], T[6])); i += 1) for (let j = Math.floor(Math.min(T[2], T[5], T[8])); j <= Math.floor(Math.max(T[2], T[5], T[8])); j += 1) {
        const k = `${i}:${j}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(T);
      }
    }
  }
  const near = (x, z) => cells.get(`${Math.floor(x)}:${Math.floor(z)}`) || [];
  return {
    //: The heights of what one could stand on at (x, z).
    floors(x, z) {
      const out = [];
      for (const T of near(x, z)) {
        if (Math.abs(T[9]) < 0.9) continue;     // (A planned house is drawn mirrored: its floors' faces may look down.)
        const d = (T[5] - T[8]) * (T[0] - T[6]) + (T[6] - T[3]) * (T[2] - T[8]); if (Math.abs(d) < 1e-10) continue;
        const u = ((T[5] - T[8]) * (x - T[6]) + (T[6] - T[3]) * (z - T[8])) / d, v = ((T[8] - T[2]) * (x - T[6]) + (T[0] - T[6]) * (z - T[8])) / d;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) out.push(u * T[1] + v * T[4] + (1 - u - v) * T[7]);
      }
      return out.sort((a, b) => a - b);
    },
    //: Whether an upright face crosses the way from p to q at height y.
    crossed(p, q, y) {
      for (const T of new Set([...near(...p), ...near(...q)])) {
        if (Math.abs(T[9]) > 0.3 || Math.min(T[1], T[4], T[7]) > y || Math.max(T[1], T[4], T[7]) < y) continue;
        const at = [];
        for (const [i, j] of [[0, 3], [3, 6], [6, 0]]) if ((T[i + 1] - y) * (T[j + 1] - y) < 0) { const t = (y - T[i + 1]) / (T[j + 1] - T[i + 1]); at.push([T[i] + (T[j] - T[i]) * t, T[i + 2] + (T[j + 2] - T[i + 2]) * t]); }
        if (at.length < 2) continue;
        const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (side(p, q, at[0]) * side(p, q, at[1]) <= 0 && side(at[0], at[1], p) * side(at[0], at[1], q) <= 0) return true;
      }
      return false;
    },
  };
}

//: The railings a house needs where it stands: [{a, b, y}] in the page's metres. ``why``: what was asked for and is not needed.
export function railsFor(house, origin, at, why = {}) {
  const east = (origin[0] - MID[0]) * EAST, north = (origin[1] - MID[1]) * NORTH, world = (p) => [east + p[0], -north - p[1]], out = [];
  // Rooms may have been lowered under their roof and a top storey left out (under-the-roof.mjs): each storey is tried as the top one.
  for (let top = 1; top < house.storeys.length; top += 1) {
    const cut = { ...house, storeys: house.storeys.filter((f) => f.level <= top), stairs: (house.stairs || []).filter((s) => s.to_level <= top), ramps: (house.ramps || []).filter((r) => r.from_level < top) };
    for (const g of landingGuards(cut)) {
      const a = world(g.a), b = world(g.b), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (out.some((o) => Math.hypot((o.a[0] + o.b[0]) / 2 - mid[0], (o.a[1] + o.b[1]) / 2 - mid[1]) < 0.1 && o.level === g.level)) continue;
      const n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L], spot = (s, t) => [a[0] + (b[0] - a[0]) * t + n[0] * s, a[1] + (b[1] - a[1]) * t + n[1] * s];
      // The floor on one side, the fall on the other; the plan does not say which is which once it is turned.
      let found = null, said = "no floor there";
      for (const side of [1, -1]) for (const h of at.floors(...spot(0.2 * side, 0.5)).reverse()) {
        const under = [0.25, 0.5, 0.75].map((t) => at.floors(...spot(-0.45 * side, t)).filter((v) => v < h + 0.25).at(-1) ?? -Infinity);
        if (!under.every((v) => v < h - DROP_M)) { if (said === "no floor there") said = "no fall"; continue; }
        if (under.every((v) => v === -Infinity)) { if (said === "no floor there") said = "nothing under it"; continue; }
        if ([0.25, 0.5, 0.75].every((t) => at.crossed(spot(0.2 * side, t), spot(-0.45 * side, t), h + 0.6))) { said = "a wall is there"; continue; }
        if (!found || h > found.y) found = { y: h, fall: h - Math.max(...under) };
      }
      if (found) { if (!out.some((o) => Math.abs(o.y - found.y) < 0.3 && Math.hypot(o.a[0] - a[0], o.a[1] - a[1]) < 0.3)) out.push({ a, b, y: +found.y.toFixed(4), fall: +found.fall.toFixed(2), level: g.level }); } else why[said] = (why[said] || 0) + 1;
    }
  }
  return out;
}

const linear = (hex) => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
//: One railing's triangles, added to ``to`` ({position, normal, color}): upright posts, and a rail of eight sides on them.
export function layRailing(to, { a, b, y }, { post, rail }) {
  const quad = (p, n, c) => { for (const i of [0, 1, 2, 0, 2, 3]) { to.position.push(...p[i]); to.normal.push(...n); to.color.push(...c); } };
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], v = [-u[1], u[0]], h = RAILING.post_m / 2, r = RAILING.rail_r_m, top = y + RAILING.high_m, dark = linear(post), wood = linear(rail);
  for (const [x, z] of railingOf({ a, b }).posts) for (const [d, e] of [[u, v], [v, [-u[0], -u[1]]], [[-u[0], -u[1]], [-v[0], -v[1]]], [[-v[0], -v[1]], u]]) {
    const at = (s, yy) => [x + d[0] * h + e[0] * h * s, yy, z + d[1] * h + e[1] * h * s];
    quad([at(1, y), at(-1, y), at(-1, top), at(1, top)], [d[0], 0, d[1]], dark);
  }
  const ring = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]), on = (e, [c, s]) => [e[0] + v[0] * c * r, top + s * r, e[1] + v[1] * c * r];
  for (let i = 0; i < 8; i += 1) { const p = ring[i], q = ring[(i + 1) % 8], m = [p[0] + q[0], p[1] + q[1]], k = Math.hypot(...m); quad([on(a, p), on(b, p), on(b, q), on(a, q)], [v[0] * m[0] / k, m[1] / k, v[1] * m[0] / k], wood); }
  for (const [e, s] of [[a, -1], [b, 1]]) for (let i = 1; i < 7; i += 1) { const f = s > 0 ? [0, i, i + 1] : [0, i + 1, i]; for (const k of f) { to.position.push(...on(e, ring[k])); to.normal.push(u[0] * s, 0, u[1] * s); to.color.push(...wood); } }
}

//: How high the doorway is that this line stands in: up to the wall over it, or null where there is none.
export function headOf(at, { a, b, y }) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / L * 0.3, (b[0] - a[0]) / L * 0.3], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  for (let h = 1.8; h < 3; h += 0.05) if (at.crossed([m[0] - n[0], m[1] - n[1]], [m[0] + n[0], m[1] + n[1]], y + h)) return +(h + 0.05).toFixed(2);
  return null;
}
//: The colour of the wall of the room nearest to it.
function wallOf(at, { a, b, level }) {
  const { house, plan } = planOf(at), p = plan([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  const near = (house.storeys.find((f) => f.level === level)?.rooms || []).map((r) => { const q = r.polygon.coordinates[0]; return [Math.min(...q.slice(1).map((v, i) => { const u = q[i], l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1e-9, t = Math.max(0, Math.min(1, ((p[0] - u[0]) * (v[0] - u[0]) + (p[1] - u[1]) * (v[1] - u[1])) / l / l)); return Math.hypot(p[0] - u[0] - (v[0] - u[0]) * t, p[1] - u[1] - (v[1] - u[1]) * t); })), r.kind === "stair" ? null : r.materials?.wall]; }).filter((r) => r[1]).sort((r, q) => r[0] - q[0]);
  return near[0]?.[1] || house.style?.walls?.[0] || "#d8d0c2";
}
//: A doorway walled up: a wall 8 cm thick between its posts, up to its head.
export function layWall(to, { a, b, y, wall_m, colour = "#d8d0c2" }) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L], c = linear(colour), at = (p, s, h) => [p[0] + n[0] * 0.04 * s, y + h, p[1] + n[1] * 0.04 * s];
  for (const s of [1, -1]) {
    const q = [at(a, s, 0), at(b, s, 0), at(b, s, wall_m), at(a, s, wall_m)];
    for (const i of s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { to.position.push(...q[i]); to.normal.push(n[0] * s, 0, n[1] * s); to.color.push(...c); }
  }
}

//: A GLB of these models: [{name, key, position, normal, color}] of one material.
export function glbOf(models, { surface = SURFACE, roughness = 0.7, doubleSided = true } = {}) {
  const views = [], accessors = [], blobs = [], add = (data, type, width, extra = {}, target = 34962) => {
    const at = blobs.reduce((n, b) => n + b.length, 0), raw = Buffer.from(data.buffer, data.byteOffset, data.byteLength); blobs.push(raw, Buffer.alloc((4 - raw.length % 4) % 4));
    views.push({ buffer: 0, byteOffset: at, byteLength: raw.length, target }); accessors.push({ bufferView: views.length - 1, componentType: data instanceof Uint32Array ? 5125 : 5126, count: data.length / width, type, ...extra }); return accessors.length - 1; };
  const nodes = [], meshes = [];
  for (const m of models) {
    // (Corners met more than once are one corner.)
    const seen = new Map(), P = [], N = [], C = [], I = [];
    for (let i = 0; i < m.position.length; i += 3) { const v = [m.position, m.normal, m.color].flatMap((l) => [l[i], l[i + 1], l[i + 2]]), k = v.map((q) => q.toFixed(4)).join(); if (!seen.has(k)) { seen.set(k, seen.size); P.push(v[0], v[1], v[2]); N.push(v[3], v[4], v[5]); C.push(v[6], v[7], v[8]); } I.push(seen.get(k)); }
    const lo = [0, 1, 2].map((q) => P.reduce((n, v, i) => (i % 3 === q ? Math.min(n, v) : n), Infinity)), hi = [0, 1, 2].map((q) => P.reduce((n, v, i) => (i % 3 === q ? Math.max(n, v) : n), -Infinity));
    const f = Math.fround; meshes.push({ name: m.name, primitives: [{ mode: 4, material: 0, attributes: { POSITION: add(Float32Array.from(P), "VEC3", 3, { min: lo.map(f), max: hi.map(f) }), NORMAL: add(Float32Array.from(N), "VEC3", 3), COLOR_0: add(Float32Array.from(C), "VEC3", 3) }, indices: add(Uint32Array.from(I), "SCALAR", 1, {}, 34963) }] });
    nodes.push({ name: m.name, mesh: meshes.length - 1, extras: { surface, material_key: `${surface}|ffffff|o|inside|r${roughness}|m0.0|cell:${m.key}` } });
  }
  const bin = Buffer.concat(blobs), doc = { asset: { version: "2.0", generator: "kerbside" }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, materials: [{ name: surface, doubleSided, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: roughness } }], accessors, bufferViews: views, buffers: [{ byteLength: bin.length }] };
  let json = Buffer.from(JSON.stringify(doc)); json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const head = Buffer.alloc(20), mid = Buffer.alloc(8); head.write("glTF", 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + bin.length, 8); head.writeUInt32LE(json.length, 12); head.writeUInt32LE(0x4e4f534a, 16); mid.writeUInt32LE(bin.length, 0); mid.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, json, mid, bin]);
}
export const cellOf = (x, z) => `${Math.floor(x / ROOMS_CELL_M)}_${Math.floor(z / ROOMS_CELL_M)}`;

//: A stored plan as the page lays it out: {house, plan(p)}, plan() taking a place in the page's metres into the plan's.
export function planOf({ file, origin }) {
  const raw = readFileSync(file), got = JSON.parse(file.endsWith(".gz") ? gunzipSync(raw) : raw), east = (origin[0] - MID[0]) * EAST, north = (origin[1] - MID[1]) * NORTH;
  return { house: applyLayoutRules(got.house || got), plan: ([x, z]) => [x - east, -north - z] };
}

//: A tile's line in the patch's manifest: added as rooms are, and taking up only an older one of its own.
export function patchTile(tile, glb, name, { file, surface, triangles, models }) {
  const part = { file, bytes: glb.length, sha256: createHash("sha256").update(glb).digest("hex") };
  const { ix, iz, x0, z0, x1, z1, corners_lonlat, spawn_gltf_m } = tile;
  return { ...part, ix, iz, x0, z0, x1, z1, corners_lonlat, spawn_gltf_m, triangles, models, surfaces: { [surface]: triangles }, rooms: { ...part, triangles }, rooms_only: true,
    extras: null, grass: null, lines: null, doors: null, edges: false, patch: name, patch_surfaces: `^${surface}` };
}
//: The patch's manifest, of an export's own (its frame), written or added to.
export function writeManifest(out, from, tiles, surface) {
  const file = resolve(out, "manifest.json"), had = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).tiles : [], keep = had.filter((t) => !tiles.some((n) => n.ix === t.ix && n.iz === t.iz)), all = [...keep, ...tiles];
  const { schema_version, geometry_contract, region, tile_m, frame, renderer_sha256, units, ground_layers } = from;
  writeFileSync(file, JSON.stringify({ schema_version, geometry_contract, region, tile_m, frame, renderer_sha256, units, degenerate_dropped: 0, duplicate_faces_dropped: 0, ground_layers: { ...ground_layers, surfaces: {} }, skins: {},
    surfaces: { [surface]: all.reduce((n, t) => n + t.triangles, 0), [`inside:${surface}`]: all.reduce((n, t) => n + t.triangles, 0) }, tiles: all }, null, 1));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2), take = (k, d = null) => { const i = args.indexOf(k); return i < 0 ? d : args.splice(i, 2)[1]; };
  const plans = JSON.parse(readFileSync(take("--plans"), "utf8")), roomsAt = take("--rooms"), from = JSON.parse(readFileSync(take("--manifest"), "utf8")), out = resolve(take("--out")), name = take("--name", "rails1"), open = take("--open"), left = open ? JSON.parse(readFileSync(open, "utf8")) : {}, tiles = [];
  for (const key of args) {
    const [ix, iz] = key.split(":").map(Number), file = `rooms/tile_${ix}_${iz}.glb`, buffer = readFileSync(resolve(roomsAt, `tile_${ix}_${iz}.glb`)), at = columns(trianglesOf(buffer)), cells = new Map(), why = {}, rows = [];
    for (const [id, { file: plan, origin }] of Object.entries(plans)) {
      const x = (origin[0] - MID[0]) * EAST, z = -(origin[1] - MID[1]) * NORTH; if (x < ix * 250 - 60 || x > ix * 250 + 310 || z < iz * 250 - 60 || z > iz * 250 + 310) continue;
      const { house } = planOf({ file: plan, origin }); if (!house.storeys || house.storeys.length < 2) continue;
      const base = at.floors(...middleOf(house, x, z)).at(0); if (base === undefined) { why["not in this square"] = (why["not in this square"] || 0) + 1; continue; }
      const rails = railsFor(house, origin, at, why);
      for (const r of rails) {
        const k = cellOf((r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2); if (!cells.has(k)) cells.set(k, { name: SURFACE, key: k, position: [], normal: [], color: [] });
        layRailing(cells.get(k), r, { post: house.style?.metal || "#3a3a3a", rail: house.style?.wood || "#8a6d4f" }); rows.push({ building: id, ...r });
      }
    }
    // A house with no stored plan (a stair put in its empty shell): the open edges themselves, as check_rooms.py found them.
    for (const [id, h] of Object.entries(left[key] || {})) for (const d of h.drops) for (const [a, b] of d.lines || []) {
      const y = Math.max(...at.floors((a[0] + b[0]) / 2, (a[1] + b[1]) / 2).filter((v) => Math.abs(v - d.at[1]) < 0.12), -Infinity), k = cellOf((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), rail = { a, b, y: Number.isFinite(y) ? y : d.at[1], fall: d.fall_m, level: d.storey, found: true };
      // (A short end of an edge that has its railing already.)
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], along = (r) => { const l = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]), t = Math.max(0, Math.min(1, ((mid[0] - r.a[0]) * (r.b[0] - r.a[0]) + (mid[1] - r.a[1]) * (r.b[1] - r.a[1])) / l / l)); return Math.hypot(mid[0] - r.a[0] - (r.b[0] - r.a[0]) * t, mid[1] - r.a[1] - (r.b[1] - r.a[1]) * t); };
      if (rows.some((r) => r.found && r.building === id && Math.abs(r.y - rail.y) < 0.2 && along(r) < 0.12)) continue;
      // In a planned house every open edge has had its railing: this is a doorway from a room behind the stair straight on to the fall. It is walled up.
      const head = plans[id] ? headOf(at, rail) : null; if (head) { rail.wall_m = head; rail.colour = wallOf(plans[id], rail); }
      if (!cells.has(k)) cells.set(k, { name: SURFACE, key: k, position: [], normal: [], color: [] });
      (head ? layWall(cells.get(k), rail) : layRailing(cells.get(k), rail, { post: "#3a3a3a", rail: "#8a6d4f" })); rows.push({ building: id, ...rail });
    }
    if (!cells.size) { console.log(key, "none", JSON.stringify(why)); continue; }
    const models = [...cells.values()], glb = glbOf(models), triangles = models.reduce((n, m) => n + m.position.length / 9, 0);
    mkdirSync(resolve(out, "rooms"), { recursive: true }); writeFileSync(resolve(out, file), glb);
    tiles.push(patchTile({ ix, iz, x0: ix * 250, z0: iz * 250, x1: ix * 250 + 250, z1: iz * 250 + 250, ...(from.tiles.find((t) => t.ix === ix && t.iz === iz) || { spawn_gltf_m: null }) }, glb, name, { file, surface: SURFACE, triangles, models: models.length }));
    tiles.at(-1).railings = rows.length; tiles.at(-1).houses = new Set(rows.map((r) => r.building)).size;
    writeFileSync(resolve(out, `railings_${ix}_${iz}.json`), JSON.stringify(rows));
    console.log(key, JSON.stringify({ houses: tiles.at(-1).houses, railings: rows.length, models: models.length, triangles, kb: Math.round(glb.length / 1024), not_needed: why }));
  }
  if (tiles.length) writeManifest(out, from, tiles, SURFACE);
}
//: The middle of a house's first broad room, in the page's metres: to see whether it stands in this square's file.
function middleOf(house, x, z) { const r = house.stairs?.[0]?.steps?.[0]?.footprint?.coordinates?.[0] || house.storeys[0].footprint.coordinates[0], n = r.length - 1; return [x + r.slice(0, n).reduce((s, p) => s + p[0], 0) / n, z - r.slice(0, n).reduce((s, p) => s + p[1], 0) / n]; }
