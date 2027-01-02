#!/usr/bin/env node
// The new homes (docs/230-homes.md) for Unreal. Each home's own walls, floors, stairs, trim and curtains as one model and what one
// walks on as another; the furniture of all of them once, a model a piece; and for each home a list of where its pieces stand.
// home_rooms_setup.py brings the folder in; UKerbsideHomes puts a home up when somebody comes near. No map is touched.
//
//   KB_LOOK_PIECES=<pieces> node tools/interiors/home_rooms.mjs --out DIR [--inputs inputs.json] plan.json[.gz] ...
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CLOTHS, hangsOf, ROD, unitName, unitOf } from "./home_curtains.mjs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

import { frameOf } from "../../server/live/district.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url)), r1 = (v) => Math.round(v * 10) / 10, cm = (v) => r1(v * 100);
//: Words and pictures read the right way round; everything else may stand mirrored, as the plans do in the city (x east, y north).
export const READ = new Set(["door_number", "wall_art", "wall_clock", "table_clock", "letterboxes", "book", "books", "book_stack", "globe"]);
export const meshName = (asset) => `SM_piece_${String(asset).toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 60)}`;
//: From how far a piece is drawn, cm: as long as it is four pixels wide on a screen 1,080 high, and never further than rooms are (130 m).
export const drawnTo = (size) => Math.round(Math.min(13000, Math.max(2500, Math.hypot(...size) * 21000)));

//: What a part of a home's walls looks like, named by it: the same paint, boards or tiles are one material and one picture in all homes.
export const lookName = (p) => `homelook_${createHash("sha1").update(JSON.stringify([p.colour.map((v) => +v.toFixed(3)), +p.rough.toFixed(2), +p.metal.toFixed(2), +(p.alpha ?? 1).toFixed(2), p.picture || ""])).digest("hex").slice(0, 10)}`;
//: One part with its own colors needs them on every part of the model: Unreal paints the ones without them red.
export function colored(parts) {
  if (parts.some((p) => p.col?.length)) for (const p of parts) if (!p.col?.length) p.col = new Float32Array(p.pos.length).fill(1);
  return parts;
}
//: A spot further in along the way one looks, as long as it stays ``inside``: who stands right in a door hole sees its casing.
export function furtherIn(at, to, inside, most = 0.8) {
  const L = Math.hypot(to[0] - at[0], to[1] - at[1]) || 1, u = [(to[0] - at[0]) / L, (to[1] - at[1]) / L]; let good = 0;
  for (let d = 0.1; d <= most + 1e-6; d += 0.1) { if (!inside(at[0] + u[0] * (d + 0.25), at[1] + u[1] * (d + 0.25))) break; good = d; }
  return [at[0] + u[0] * good, at[1] + u[1] * good];
}

//: Where to stand for a picture of a room: a free spot that sees the most of it, nothing within 1.5 m right ahead. ``ring``: its
//: outline, ``things``: [x, y, wide, deep, turn in degrees, high] of what stands in it. {at, to}, or null in a room too small for it.
export function bestView(ring, things, { free = 0.32, near = 1.5, half = 42 } = {}) {
  const inside = (x, y) => within(x, y, ring), xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]), box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const local = things.map(([x, y, w, d, t, h]) => { const a = (t * Math.PI) / 180; return { x, y, w: w / 2, d: d / 2, c: Math.cos(a), s: Math.sin(a), h }; });
  const hits = (x, y, more, tall) => local.some((o) => { if (tall && o.h < 1.25) return false; const dx = x - o.x, dy = y - o.y; return Math.abs(dx * o.c + dy * o.s) < o.w + more && Math.abs(-dx * o.s + dy * o.c) < o.d + more; });
  const wall = (x, y) => Math.min(...ring.map((p, i) => { const q = ring[(i + 1) % ring.length], L = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 || 1e-9, t = Math.max(0, Math.min(1, ((x - p[0]) * (q[0] - p[0]) + (y - p[1]) * (q[1] - p[1])) / L)); return Math.hypot(x - p[0] - t * (q[0] - p[0]), y - p[1] - t * (q[1] - p[1])); }));
  const ray = (x, y, a) => { let d = 0.1; while (d < 7 && inside(x + Math.cos(a) * d, y + Math.sin(a) * d) && !hits(x + Math.cos(a) * d, y + Math.sin(a) * d, 0, true)) d += 0.1; return d; };
  let best = null;
  for (let x = box[0] + 0.1; x < box[2]; x += 0.25) for (let y = box[1] + 0.1; y < box[3]; y += 0.25) {
    if (!inside(x, y) || wall(x, y) < free || hits(x, y, 0.28, false)) continue;
    for (let k = 0; k < 24; k += 1) { const a = (k * Math.PI) / 12, rays = [-half, -half / 2, -8, 0, 8, half / 2, half].map((g) => ray(x, y, a + (g * Math.PI) / 180)); if (Math.min(...rays.slice(1, 6)) < near || Math.min(...rays) < 0.6) continue;
      const sees = rays.reduce((t, d) => t + Math.min(d, 5) ** 1.5, 0); if (!best || sees > best.sees + 1e-9) best = { sees, at: [x, y], to: [x + Math.cos(a), y + Math.sin(a)] }; }
  }
  return best && { at: best.at, to: best.to };
}

//: Where a piece of the plan stands, from the home's origin: [x, y, z cm, yaw, mirrored]. The plan is drawn as in a mirror (y north), and
//: that mirror is in the models themselves (mirrored(), below; what is read has none): by a negative scale their fronts came out unlit.
export function placeOf(o) {
  const [x, y, z] = o.position_m, a = ((180 - (o.rotation_deg || 0)) % 360 + 540) % 360 - 180;
  return [cm(x), cm(-z), cm(y), r1(a), 0];
}
//: What stands in a walker's way as boxes by their turn: [[yaw, [x, y, z, wide, deep, high, ...]], ...].
export function boxesOf(house) {
  const by = new Map();
  for (const f of house.storeys) for (const o of f.objects) {
    const kind = o.support?.kind, [w, h, d] = o.size_m, foot = o.position_m[1] - f.elevation_m;
    if (o.soft || !["floor", "wall"].includes(kind) || foot > 1.75 || foot + h < 0.2) continue;
    const t = o.footprint.coordinates[0], yaw = r1(((-(o.rotation_deg || 0)) % 90 + 90) % 90), turned = Math.round((((-(o.rotation_deg || 0)) % 180) + 180) % 180 - yaw) === 90, n = t.length - 1, mx = t.slice(0, n).reduce((s, p) => s + p[0], 0) / n, my = t.slice(0, n).reduce((s, p) => s + p[1], 0) / n;
    if (!by.has(yaw)) by.set(yaw, []); by.get(yaw).push(cm(mx), cm(-my), cm(o.position_m[1] + h / 2), cm(turned ? d : w), cm(turned ? w : d), cm(h));
  }
  return [...by];
}
//: One light a lit room, where its ceiling lamps hang: [x, y, z, how far it reaches, how late it burns] in cm; the last from 0
//: (almost every evening) to 1 and more (never): KerbsideHomeLamps.cpp ShareLit.
const BURNS = { living: 1.5, kitchen: 1.4, dining: 1.2, family: 1.3, media: 1.3, hallway: 1.2, primary_bedroom: 1.1, bedroom: 1, office: 1, library: 0.9 };
export function lampsOf(house) {
  const out = [];
  for (const f of house.storeys) for (const r of f.rooms) {
    const own_ = (k) => f.objects.filter((o) => o.role === k && o.room_id === r.id), all = own_("ceiling_lamp").length ? own_("ceiling_lamp") : own_("vanity_light"); if (!all.length) continue;
    const mid = (k) => all.reduce((s, o) => s + o.position_m[k], 0) / all.length, ring = r.polygon.coordinates[0], wide = (k) => Math.max(...ring.map((p) => p[k])) - Math.min(...ring.map((p) => p[k]));
    const reach = Math.min(6.5, Math.max(2.6, Math.hypot(wide(0), wide(1)) / 2 + 0.9)), own = parseInt(createHash("sha256").update(`${r.id}:lamp`).digest("hex").slice(0, 8), 16) / 2 ** 32;
    out.push([cm(mid(0)), cm(-mid(2)), cm(Math.min(...all.map((o) => o.position_m[1])) - 0.06), cm(reach), Math.round(own / (BURNS[r.kind] || 0.6) * 1000) / 1000]);
  }
  return out;
}
//: The home as its light sees it: the walls with their windows, the walls inside with their ways through, the floors and ceilings with the
//: stairs' holes, each a plain box [x, y, z, along, thick, high, yaw, 1 for a floor] in cm. Unreal's indirect light knows nothing of a home's
//: own model (no distance field), so the sky's blue came through every wall; these are never drawn (KerbsideHomeLamps.cpp).
export function shadesOf(house) {
  const out = [], ring = house.envelope.footprint.coordinates[0], top = house.storeys.at(-1), high = top.elevation_m + (top.ceiling_m ?? top.height_m - 0.15) + 0.15, area = ring.slice(0, -1).reduce((t, p, i) => t + p[0] * ring[i + 1][1] - ring[i + 1][0] * p[1], 0);
  const put = (p, u, from, to, off, thick, lo, hi, floor = 0) => { if (to - from < 0.06 || hi - lo < 0.06) return; const m = (from + to) / 2, n = [-u[1], u[0]]; out.push([cm(p[0] + u[0] * m + n[0] * off), cm(-(p[1] + u[1] * m + n[1] * off)), cm((lo + hi) / 2), cm(to - from), cm(thick), cm(hi - lo), r1((Math.atan2(-u[1], u[0]) * 180) / Math.PI), floor]); };
  //: One wall with holes [from, to, low, high] in it.
  const wall = (a, b, holes, off, thick, lo, hi) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.06) return; const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], cuts = [...new Set([0, L, ...holes.flatMap((h) => [h[0], h[1]])].map((v) => Math.min(L, Math.max(0, v))))].sort((p, q) => p - q);
    for (let i = 0; i + 1 < cuts.length; i += 1) { const m = (cuts[i] + cuts[i + 1]) / 2, over = holes.filter((h) => h[0] < m && h[1] > m).sort((p, q) => p[2] - q[2]), spans = []; let y = lo; for (const h of over) { if (h[2] > y) spans.push([y, Math.min(h[2], hi)]); y = Math.max(y, h[3]); } if (y < hi) spans.push([y, hi]);
      for (const [p, q] of spans) put(a, u, cuts[i], cuts[i + 1], off, thick, p, q); }
  };
  for (let i = 0; i + 1 < ring.length; i += 1) { const a = ring[i], b = ring[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / (L || 1), (b[1] - a[1]) / (L || 1)];
    const holes = house.envelope.windows.filter((w) => w.edge === i).map((w) => { const d = (w.a[0] - a[0]) * u[0] + (w.a[1] - a[1]) * u[1], way = Math.sign((w.b[0] - w.a[0]) * u[0] + (w.b[1] - w.a[1]) * u[1]) || 1, p = d + way * w.u, q = d + way * (w.u + w.w); return [Math.min(p, q), Math.max(p, q), w.v, w.v + w.h]; });
    wall(a, b, holes, (area > 0 ? 1 : -1) * 0.15, 0.26, -0.2, high); }
  for (const f of house.storeys) {
    const lo = f.elevation_m, hi = lo + (f.ceiling_m ?? f.height_m - 0.15);
    for (const w of f.walls) { const [a, b] = w.segment.coordinates; wall(a, b, [], 0, 0.14, lo, hi); }
    // (Floor and ceiling in strips along the longest wall.)
    const P = f.inside.coordinates[0], e = P.slice(0, -1).map((p, i) => [Math.hypot(P[i + 1][0] - p[0], P[i + 1][1] - p[1]), p, P[i + 1]]).sort((p, q) => q[0] - p[0])[0], u = [(e[2][0] - e[1][0]) / e[0], (e[2][1] - e[1][1]) / e[0]], n = [-u[1], u[0]], flat = (r) => r.map((p) => [(p[0] - e[1][0]) * u[0] + (p[1] - e[1][1]) * u[1], (p[0] - e[1][0]) * n[0] + (p[1] - e[1][1]) * n[1]]);
    const strips = (rings) => { const R = rings.map(flat), ys = R[0].map((p) => p[1]), all = [], y0 = Math.min(...ys), y1 = Math.max(...ys), step = (y1 - y0) / Math.ceil((y1 - y0) / 0.5); for (let y = y0; y < y1 - 1e-6; y += step) { const m = y + step / 2, xs = []; for (const q of R) for (let i = 0; i + 1 < q.length; i += 1) if (q[i][1] > m !== q[i + 1][1] > m) xs.push(q[i][0] + ((m - q[i][1]) / (q[i + 1][1] - q[i][1])) * (q[i + 1][0] - q[i][0])); xs.sort((p, q) => p - q); for (let i = 0; i + 1 < xs.length; i += 2) all.push([xs[i], xs[i + 1], m, step]); } return all; };
    const holes = house.stairs.map((q) => [q, q.slab_opening?.coordinates[0]]).filter((q) => q[1]), through = (k) => holes.filter((q) => q[0].to_level === k).map((q) => q[1]);
    for (const [p, q, m, step] of strips([P, ...through(f.level)])) put(e[1], u, p, q, m, step + 0.02, lo - 0.1, lo - 0.02, 1);
    for (const [p, q, m, step] of strips([P, ...through(f.level + 1)])) put(e[1], u, p, q, m, step + 0.02, hi + 0.02, hi + 0.2);
  }
  return out;
}
//: What becomes of a see-through part of a piece: leaves and holes are cut out, a milky lamp is solid opal, and only clear glass stays so. What
//: Unreal blends it draws black in a room, and a model with a blended part is none of Nanite's. ``alpha``: the material's own; ``clear``, ``half``: how
//: much of its picture is (nearly) nothing and how much is between, or null without one.
export function seenThrough(alpha, clear = null) {
  if (alpha < 0.05) return "gone";
  if (clear === null) return alpha < 0.4 ? "glass" : "solid";
  return clear > 0.05 ? "cut" : "solid";
}
//: A model's left and right exchanged, its faces still turned outwards.
export function mirrored(doc) {
  const had = new Set();
  for (const p of doc.getRoot().listMeshes().flatMap((q) => q.listPrimitives())) {
    for (const k of ["POSITION", "NORMAL"]) { const a = p.getAttribute(k); if (!a || had.has(a)) continue; had.add(a); const v = a.getArray().slice(); for (let i = 0; i < v.length; i += 3) v[i] = -v[i]; a.setArray(v); }
    const n = p.getAttribute("POSITION").getCount(), idx = p.getIndices();
    if (!idx) { p.setIndices(doc.createAccessor().setType("SCALAR").setArray(Uint32Array.from({ length: n }, (_, i) => (i % 3 ? i - (i % 3) + (3 - (i % 3)) : i))).setBuffer(doc.getRoot().listBuffers()[0])); continue; }
    if (had.has(idx)) continue; had.add(idx); const v = idx.getArray().slice(); for (let i = 0; i + 2 < v.length; i += 3) [v[i + 1], v[i + 2]] = [v[i + 2], v[i + 1]]; idx.setArray(v);
  }
  return doc;
}
export function homeOf(house, { origin, floor, frame }) {
  const [x, z] = frame.fromLonLat(...origin), id = house.id.replace(/^osm-/, ""), models = [], at = new Map(), pieces = [], ring = house.storeys[0].footprint.coordinates[0];
  for (const f of house.storeys) for (const o of f.objects) {
    const key = meshName(o.asset.id); if (!at.has(key)) { at.set(key, models.length); models.push({ mesh: key, asset: o.asset.id, read: READ.has(o.role), model: o.asset.model, drawn_cm: drawnTo(o.size_m) }); }
    pieces.push([at.get(key), ...placeOf(o)]);
  }
  const lamps = lampsOf(house), top = Math.max(...house.storeys.map((f) => f.elevation_m + f.height_m));
  return { schema: "kerbside.home-rooms/1", id, at: [cm(x), cm(z), cm(floor)], foot: ring.slice(0, -1).map((p) => [cm(p[0]), cm(-p[1])]), high: cm(top), shell: `SM_home_${id}`, hold: `SM_home_${id}_hold`, models: models.map((m) => ({ mesh: m.mesh, drawn_cm: m.drawn_cm })), pieces, boxes: boxesOf(house), lamps, shades: shadesOf(house), curtains: hangsOf(house), _models: models };
}

//: The pictures of one home as the game's own tour has them: (AKerbsideWalker::LoadTour): from the street and up at it, in every room
//: from a corner, up each stair. ``homes`` 0: the same walk with the city as it was, to compare frames and memory. ``some``: only these kinds.
export function tourOf({ id, street: [x, y, yaw], looks, climbs, homes = 1, hour = 13, some = null }) {
  const stand = (q) => `!Kerbside.StandIn ${q.slice(1, 5).map(r1).join(" ")}`, out = ["!Kerbside.Tutorial done", `!Kerbside.Hour ${hour}`, `!Kerbside.Homes ${homes}`, `street,${x},${y},${yaw},6,1,14,0`, "!Kerbside.HomesTold", `street-up,${x},${y},${yaw},24,1,4,0`];
  const wanted = looks.filter((q) => !some || some.some((k) => q[0].includes(`-${k}-`))), nth = Math.ceil(wanted.length / 30); // (a house of flats: every other room will do)
  for (const [i, q] of wanted.entries()) if (i % nth === 0) out.push(stand(q), `${q[0]},-,0,0,0,1,3,0`);
  if (!some) for (const q of climbs) out.push(stand(q), `${q[0]}-foot,-,0,0,0,1,2.5,0`, `${q[0]}-up,-,0,0,0,1,3.5,3.2`);
  return [...out, "!Kerbside.HomesTold", `street-again,${x},${y},${yaw},6,1,8,0`, ""].join("\n").replaceAll("street", `${id}-street`).replaceAll(/^(f\d|stairs)/gm, `${id}-$1`);
}
//: The home changed by the code for any home (Kerbside.EditHome): before, from above, a room, something put in, and as one walks in on it.
export function editorTourOf({ id, looks, street, room = 1, words = "armchair" }) {
  const q = looks.find((l) => /-living-/.test(l[0])) || looks[0], stand = `!Kerbside.StandIn ${q.slice(1, 5).map(r1).join(" ")}`, stop = (name, s = 3) => `${id}-editor-${name},-,0,0,0,1,${s},0`, E = (w) => `!Kerbside.HomeEditor ${w}`;
  return ["!Kerbside.Tutorial done", "!Kerbside.Hour 13", "!Kerbside.Homes 1", ...(street ? [`${id}-editor-street,${street.map(r1).join(",")},6,1,14,0`] : []), stand, stop("before", 6), "!Kerbside.EditHome", stop("above", 12), E(`room ${room}`), stop("room", 5), E(`offer ${words}`), stop("offer", 5), E("add 0"), stop("added", 5), E("close"), stand, stop("after", 5), "!Kerbside.HomesTold", ""].join("\n");
}
//: What one home costs: the same place in the same run, without it, as it arrives, with it, from inside, and gone again. The engine's own
//: report each time (Saved/Profiling/MemReports), and what ran in every frame above 50 ms while it came.
export function memoryTourOf({ id, street, looks }) {
  const at = (name, s) => `${id}-memory-${name},${street.map(r1).join(",")},6,1,${s},0`, report = "!memreport -full", q = looks.find((l) => /-living-/.test(l[0])) || looks[0];
  return ["!Kerbside.Tutorial done", "!Kerbside.Hour 13", "!Kerbside.Homes 0", at("none", 40), report, at("none-2", 12), report, at("none-3", 8), "!t.HitchFrameTimeThreshold 50", "!stat dumphitches", "!Kerbside.Homes 1", at("comes", 20), "!stat dumphitches", at("there", 20), "!Kerbside.HomesTold", report, at("there-2", 8), `!Kerbside.StandIn ${q.slice(1, 5).map(r1).join(" ")}`, `${id}-memory-in,-,0,0,0,1,20,0`, report, `${id}-memory-in-2,-,0,0,0,1,6,0`, "!Kerbside.Homes 0", at("gone", 40), report, at("gone-2", 8), ""].join("\n");
}
const within = (x, y, ring) => { let yes = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) yes = !yes; } return yes; };
const numbers = (text, As = Float32Array) => { const b = Buffer.from(text, "base64"); return new As(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };

async function main() {
  const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args.splice(i, 2)[1]; }, out = opt("--out"), inputs = opt("--inputs"), library = process.env.KB_LOOK_PIECES;
  if (!out || !inputs || !library || !args.length) { console.error("home_rooms.mjs --out DIR --inputs inputs.json plan ... (KB_LOOK_PIECES: the pieces)"); process.exit(2); }
  const { Document, NodeIO } = await import("@gltf-transform/core"), { ALL_EXTENSIONS } = await import("@gltf-transform/extensions"), F = await import("@gltf-transform/functions"), { MeshoptDecoder } = await import("meshoptimizer"), { default: sharp } = await import("sharp"), { openPage } = await import("./page_run.mjs");
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder }), frame = frameOf(JSON.parse(fs.readFileSync(path.join(ROOT, "server/city/canon/marina.json"))).projection), floors = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/unreal/house-floors.json"))).floors, known = JSON.parse(fs.readFileSync(inputs));
  //: The outlines of the houses near ``d``, in its own meters: one does not stand in a neighbor's to look at it.
  const near = (d) => Object.values(known).filter((q) => q.footprint && Math.hypot((q.origin_lon_lat[0] - d.origin_lon_lat[0]) * 88000, (q.origin_lon_lat[1] - d.origin_lon_lat[1]) * 111320) < 60).map((q) => { const [x, z] = frame.fromLonLat(...q.origin_lon_lat), [ox, oz] = frame.fromLonLat(...d.origin_lon_lat), ring = q.footprint.coordinates ? q.footprint.coordinates[0] : q.footprint; return ring.map((p) => [p[0] + x - ox, p[1] - (z - oz)]); });
  for (const d of ["shells", "pieces", "homes", "pictures"]) fs.mkdirSync(path.join(out, d), { recursive: true });
  const write = async (file, name, parts, pictures = {}) => {
    const doc = new Document(), buffer = doc.createBuffer(), mesh = doc.createMesh(name), had = new Map(); let triangles = 0;
    for (const p of parts) {
      const m = doc.createMaterial(p.name).setBaseColorFactor([...p.colour, p.alpha ?? 1]).setRoughnessFactor(p.rough).setMetallicFactor(p.metal).setDoubleSided(true); if ((p.alpha ?? 1) < 1) m.setAlphaMode("BLEND");
      if (p.picture) { if (!had.has(p.picture)) had.set(p.picture, doc.createTexture(p.picture).setURI(`${p.picture}.jpg`).setMimeType("image/jpeg").setImage(new Uint8Array(Buffer.from(pictures[p.picture].split(",")[1], "base64")))); m.setBaseColorTexture(had.get(p.picture)); }
      const a = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer), prim = doc.createPrimitive().setMaterial(m).setAttribute("POSITION", a("VEC3", p.pos)).setIndices(a("SCALAR", p.idx));
      if (p.nor?.length) prim.setAttribute("NORMAL", a("VEC3", p.nor)); if (p.uv?.length) prim.setAttribute("TEXCOORD_0", a("VEC2", p.uv)); if (p.col?.length) prim.setAttribute("COLOR_0", a("VEC3", p.col));
      mesh.addPrimitive(prim); triangles += p.idx.length / 3;
    }
    doc.createScene(name).addChild(doc.createNode(name).setMesh(mesh)); await io.write(file, doc); return triangles;
  };
  const looksFile = path.join(out, "looks.json"), looksMade = fs.existsSync(looksFile) ? JSON.parse(fs.readFileSync(looksFile)) : {};
  for (const [k, l] of Object.entries(looksMade)) if ((l.alpha ?? 1) < 1) delete looksMade[k]; // (kept from a time when a home's one model still had glass in it)
  const page = await openPage("inferred-interiors/look.html"), homes = [], tours = [], wanted = new Map();
  try {
    for (const file of args) {
      const raw = fs.readFileSync(file), house = JSON.parse(raw[0] === 0x1f ? gunzipSync(raw) : raw), id = house.id.replace(/^osm-/, ""), floor = floors[id]; if (!Number.isFinite(floor)) { console.error(`${id}: no floor height known (house-floors.json); left out`); continue; }
      const made = await page.run(`look.load(${JSON.stringify(house)},{rules:false,swap:false})`); if (made.errors.length) throw new Error(`${id}: ${made.errors.length} models failed`);
      const M = "import('/inferred-interiors/home-shell.mjs')", has = await page.run(`${M}.then(m=>look.shell(m))`), shell = { materials: [], pictures: {} }; // (in parts: one answer may not be too long)
      for (let i = 0; i < has.materials; i += 1) shell.materials.push(await page.run(`${M}.then(m=>look.part(m,${i}))`)); for (const k of has.pictures) shell.pictures[k] = await page.run(`${M}.then(m=>look.part(m,${JSON.stringify(k)}))`);
      const solid = await page.run("import('/inferred-interiors/home-shell.mjs').then(m=>look.solid(m))");
      for (const m of [...shell.materials, solid]) { for (const k of ["pos", "nor", "uv", "col"]) if (m[k]) m[k] = numbers(m[k]); m.idx = numbers(m.idx, Uint32Array); }
      for (const m of shell.materials) { if ((m.alpha ?? 1) < 1) throw new Error(`${id}: a see-through part in the walls`); m.name = lookName(m); if (m.picture && !fs.existsSync(path.join(out, "pictures", `${m.picture}.jpg`))) fs.writeFileSync(path.join(out, "pictures", `${m.picture}.jpg`), Buffer.from(shell.pictures[m.picture].split(",")[1], "base64")); looksMade[m.name] = { colour: m.colour, rough: m.rough, metal: m.metal, alpha: m.alpha ?? 1, picture: m.picture || null }; }
      const h = homeOf(house, { origin: known[id].origin_lon_lat, floor, frame });
      h.triangles = await write(path.join(out, "shells", `${h.shell}.glb`), h.shell, colored(shell.materials.map((m) => ({ ...m, picture: null })))); h.solid = await write(path.join(out, "shells", `${h.hold}.glb`), h.hold, [{ name: "hold", colour: [1, 1, 1], rough: 1, metal: 0, ...solid }]);
      // For the pictures: standing in each room from its way in and from its far corner, and at the foot of each stair.
      const turn = (dx, dy) => r1((Math.atan2(-dy, dx) * 180) / Math.PI), looks = []; for (const r of made.rooms.filter((q) => !["stair", "closet"].includes(q.kind))) { const v = await page.run(`look.views(${r.level},${JSON.stringify(r.id)})`); const ring = house.storeys.find((f) => f.level === r.level).rooms.find((q) => q.id === r.id).polygon.coordinates[0]; const things = house.storeys.find((f) => f.level === r.level).objects.filter((o) => o.size_m && !["rug", "bath_mat", "door_mat", "wall_art", "ceiling_lamp", "pendant", "curtain"].includes(o.role) && o.position_m[1] - house.storeys.find((f) => f.level === r.level).elevation_m < 1.3).map((o) => [o.position_m[0], o.position_m[2], o.size_m[0], o.size_m[2], o.rotation_deg || 0, o.position_m[1] - house.storeys.find((f) => f.level === r.level).elevation_m + o.size_m[1]]), seen = bestView(ring, things); if (seen || !v.stuck) for (const l of [seen || v.corner || { ...v.looks[0], at: furtherIn(v.looks[0].at, v.looks[0].to, (x, y) => within(x, y, ring)) }]) { looks.push([`f${r.level}-${r.kind}-${r.id.split(":").pop()}`, h.at[0] + cm(l.at[0]), h.at[1] + cm(-l.at[1]), h.at[2] + cm(v.y), turn(l.to[0] - l.at[0], l.to[1] - l.at[1])]); } }
      const climbs = house.stairs.filter((q) => q.flights?.length).map((q) => { const f = q.flights[0], L = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]), ux = (f.b[0] - f.a[0]) / L, uy = (f.b[1] - f.a[1]) / L; return [`stairs-${q.from_level}`, h.at[0] + cm(f.a[0] - ux * 0.5), h.at[1] + cm(-(f.a[1] - uy * 0.5)), h.at[2] + cm(house.storeys[q.from_level].elevation_m), turn(ux, uy), cm(f.to_m - f.from_m)]; });
      // (Seen from before the wall with the most windows that has the most room in front of it.)
      const d = known[id], around = near(d), walls = new Map(); for (const w of d.envelope.windows) walls.set(w.edge, [...(walls.get(w.edge) || []), w]);
      const fronts = [...walls.values()].map((l) => { const { a, b, normal: n } = l[0], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], far = [2, 3, 4, 5, 6.5, 8, 10, 12].filter((k, i, all) => all.slice(0, i + 1).every((q) => !around.some((g) => within(m[0] + n[0] * (q + 0.4), m[1] + n[1] * (q + 0.4), g)))).at(-1) ?? 1; return { m, n, far, worth: far + Math.min(8, l.length) * 0.5 }; }).sort((a, b) => b.worth - a.worth);
      const q = fronts[0] || { m: d.door, n: d.door_out, far: 5 }, street = [h.at[0] + cm(q.m[0] + q.n[0] * q.far), h.at[1] + cm(-(q.m[1] + q.n[1] * q.far)), turn(-q.n[0], -q.n[1])]; tours.push({ id, street, looks, climbs });
      for (const m of h._models) wanted.set(m.mesh, m); delete h._models;
      const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const { pos: P } of shell.materials) for (let i = 0; i < P.length; i += 1) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
      h.box = [cm(lo[0]), cm(lo[2]), cm(lo[1]), cm(hi[0]), cm(hi[2]), cm(hi[1])]; fs.writeFileSync(path.join(out, "homes", `${id}.json`), JSON.stringify(h)); homes.push({ id, shell: h.shell, hold: h.hold, box: h.box });
      console.log(`${id}: ${h.triangles} triangles in ${shell.materials.length} materials, ${h.solid} to walk on, ${h.pieces.length} pieces of ${h.models.length} models, ${h.boxes.reduce((t, b) => t + b[1].length / 6, 0)} boxes`);
    }
  } finally { await page.close(); }
  let n = 0, tris = 0; const pieces = [];
  for (const m of wanted.values()) {
    const to = path.join(out, "pieces", `${m.mesh}.glb`), from = path.join(library, path.basename(m.model)), sha = createHash("sha1").update(fs.readFileSync(from)).digest("hex").slice(0, 10);
    const doc = await io.read(from), root = doc.getRoot(); await doc.transform(F.dequantize());
    for (const q of root.listMaterials()) { const mr = q.getMetallicRoughnessTexture(); if (mr) q.setMetallicRoughnessTexture(null).setMetallicFactor(0).setRoughnessFactor(0.65); q.setNormalTexture(null).setOcclusionTexture(null).setEmissiveTexture(null); }
    for (const p of root.listMeshes().flatMap((q) => q.listPrimitives())) for (const s of p.listSemantics()) if (!["POSITION", "NORMAL", "TEXCOORD_0", "COLOR_0"].includes(s)) p.setAttribute(s, null);
    // (What the game draws is the picture, its color, how rough and how metal: nothing else goes along. Large things 1,024 pixels, small ones 512.)
    for (const e of root.listExtensionsUsed()) if (/materials_(?!unlit)/i.test(e.extensionName) && !/transmission/i.test(e.extensionName)) e.dispose();
    await doc.transform(F.flatten(), F.join({ keepNamed: false }), F.prune()); const seen = F.getBounds(root.listScenes()[0]), wide = Math.hypot(...seen.max.map((v, i) => v - seen.min[i])) > 0.9 ? 1024 : 512;
    for (const q of root.listMaterials()) if (q.getAlphaMode() === "BLEND") {
      const t = q.getBaseColorTexture(), f = q.getBaseColorFactor(); let none = null; if (t) { const { data } = await sharp(t.getImage()).resize(128, 128, { fit: "fill" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); let k = 0; for (let i = 3; i < data.length; i += 4) k += data[i] < 25; none = k / (data.length / 4); }
      const kind = seenThrough(f[3], none); if (kind === "gone") for (const g of root.listMeshes()) for (const p of g.listPrimitives()) if (p.getMaterial() === q) { g.removePrimitive(p); p.dispose(); }
      if (kind === "cut") q.setAlphaMode("MASK").setAlphaCutoff(0.5); if (kind === "solid") q.setAlphaMode("OPAQUE").setBaseColorFactor([...f.slice(0, 3), 1]); if (kind === "glass") q.setName("glass");
    }
    for (const [i, t] of root.listTextures().entries()) {
      const clear = root.listMaterials().some((q) => q.getBaseColorTexture() === t && q.getAlphaMode() !== "OPAQUE"), small = sharp(t.getImage()).resize(wide, wide, { fit: "inside", withoutEnlargement: true });
      t.setImage(new Uint8Array(clear ? await small.png().toBuffer() : await small.flatten({ background: "#ddd8cd" }).jpeg({ quality: 88 }).toBuffer())).setMimeType(clear ? "image/png" : "image/jpeg").setURI("").setName(`${m.mesh.slice(3)}_${i}`);
    }
    for (const node of root.listNodes()) if (node.getMesh()) { F.transformMesh(node.getMesh(), node.getWorldMatrix()); node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); }
    const meshes = root.listMeshes(), first = meshes[0]; for (const q of meshes.slice(1)) { for (const p of q.listPrimitives()) { q.removePrimitive(p); first.addPrimitive(p); } for (const node of root.listNodes()) if (node.getMesh() === q) node.dispose(); q.dispose(); }
    if (!m.read) mirrored(doc); first.setName(m.mesh); for (const e of root.listExtensionsUsed()) if (/webp|meshopt|quantization|basisu/i.test(e.extensionName)) e.dispose();
    await io.write(to, doc); const b = F.getBounds(root.listScenes()[0]), t = first.listPrimitives().reduce((s, p) => s + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3, 0); tris += t; n += 1;
    pieces.push({ mesh: m.mesh, sha, triangles: Math.round(t), box: [cm(b.min[0]), cm(b.min[2]), cm(b.min[1]), cm(b.max[0]), cm(b.max[2]), cm(b.max[1])] });
  }
  // (A model with a speck of every material: with it the materials and their pictures come in once, for all homes.)
  fs.writeFileSync(looksFile, JSON.stringify(looksMade)); const all = Object.entries(looksMade).sort(([a], [b]) => (a < b ? -1 : 1)), shown = {};
  for (const [, l] of all) if (l.picture) shown[l.picture] ||= `data:image/jpeg;base64,${fs.readFileSync(path.join(out, "pictures", `${l.picture}.jpg`)).toString("base64")}`;
  await write(path.join(out, "shells", "SM_home_looks.glb"), "SM_home_looks", all.map(([name, l], i) => ({ name, ...l, pos: new Float32Array([i, 0, 0, i + 0.5, 0, 0, i, 0.5, 0]), nor: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), uv: new Float32Array([0, 0, 1, 0, 0, 1]), idx: new Uint32Array([0, 1, 2]) })), shown);
  // (The curtains: their few lengths, and their cloths as a speck of each.)
  const units = Array.from({ length: ROD + 1 }, (_, i) => unitName(i)), flat = (q) => ({ pos: new Float32Array(q.pos), nor: new Float32Array(q.nor), uv: new Float32Array(q.uv), col: new Float32Array(q.col), idx: new Uint32Array(q.idx) });
  for (const [i, name] of units.entries()) await write(path.join(out, "shells", `${name}.glb`), name, [{ name: "cloth", colour: [1, 1, 1], rough: 0.95, metal: 0, ...flat(unitOf(i)) }]);
  const cloths = path.join(ROOT, "docs/interior-assets/curtains"), shownCloths = Object.fromEntries(CLOTHS.map((c) => [`curtain_${c}`, `data:image/jpeg;base64,${fs.readFileSync(path.join(cloths, `${c}.jpg`)).toString("base64")}`]));
  await write(path.join(out, "shells", "SM_curtain_looks.glb"), "SM_curtain_looks", [...CLOTHS.map((c) => ({ name: `cloth_${c}`, colour: [1, 1, 1], rough: 0.95, metal: 0, picture: `curtain_${c}` })), { name: "cloth_rod", colour: [0.045, 0.037, 0.032], rough: 0.45, metal: 0.5 }].map((m, i) => ({ ...m, pos: new Float32Array([i, 0, 0, i + 0.5, 0, 0, i, 0.5, 0]), nor: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), uv: new Float32Array([0, 0, 1, 0, 0, 1]), idx: new Uint32Array([0, 1, 2]) })), shownCloths);
  fs.writeFileSync(path.join(out, "rooms.json"), JSON.stringify({ schema: "kerbside.home-rooms-list/1", homes, pieces, curtains: { units, cloths: [...CLOTHS.map((c) => `cloth_${c}`), "cloth_rod"] } }));
  // (The same walk without and with the new home, by day; then the lit rooms in the evening.)
  for (const t of tours) for (const [name, more] of [["without", { homes: 0 }], ["with", {}], ["evening", { hour: 21, some: ["living", "kitchen", "dining", "primary_bedroom", "full_bathroom", "hallway"] }]]) fs.writeFileSync(path.join(out, `home-${t.id}-${name}.tour`), tourOf({ ...t, ...more }));
  for (const t of tours) { fs.writeFileSync(path.join(out, `home-${t.id}-editor.tour`), editorTourOf(t)); fs.writeFileSync(path.join(out, `home-${t.id}-memory.tour`), memoryTourOf(t)); }
  console.log(`${homes.length} homes, ${n} models of ${Math.round(tris)} triangles`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
