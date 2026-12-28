// The page's own corner code (module 19) run on ground written by `export_tiles.mjs --ground-shapes`, without the page:
//
//   node tools/dev/corner_trial.mjs <shapes folder> <out folder> "-7:-3;..."
//
// It answers whether the code runs on real corners and what it makes of them, in a minute where the page takes an hour.
// Not the page's answer to a hair: heights are the flat model's by the kind of surface, the walk's depth and the roadway
// are read off the ground as drawn, and there are no buildings. The tiles it writes go to corner_audit.py like any others.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import * as THREE from "../../docs/vendor/three-0.160.0/three.module.min.js";
import * as STREET_CORNERS from "../../docs/street-corners.mjs";
import * as CROSSING_RAMPS from "../../docs/crossing-ramps.mjs";
import * as STREET_OUTLINE from "../../docs/street-outline.mjs";
import * as STREET_PLANS from "../../docs/street-plans.mjs";
import POLYGON_CLIPPING from "../../docs/vendor/polygon-clipping-0.15.7/index.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../.."), [from, into, list] = process.argv.slice(2), keys = list.split(";");
const D = JSON.parse(gunzipSync(readFileSync(resolve(from, "corners.json.gz")))), ROAD = 0.06, WALK = 0.186;
// ---- the ground, flat ----
const flat = (s, y) => (/^tactile/.test(s) ? WALK + 0.004 : /^(walk|walk_narrow|front_walk|plaza)$/.test(s) ? WALK : /underlay$/.test(s) ? 0.01 : s === "kerb" ? WALK : s === "terrain" ? -0.1 : ROAD + (s === "road" ? 0 : 0.004));
//: The walk let down as the page lets it down before the corners are laid: by its driveways and its ramps.
const lows = new Map(), lk = (x, z) => `${Math.floor(x / 6)}:${Math.floor(z / 6)}`, lay = (d, x0, x1, z0, z1) => { for (let i = Math.floor(x0 / 6); i <= Math.floor(x1 / 6); i += 1) for (let j = Math.floor(z0 / 6); j <= Math.floor(z1 / 6); j += 1) { const k = `${i}:${j}`; if (!lows.has(k)) lows.set(k, []); lows.get(k).push(d); } };
const RAMPS = D.ramps.map((r) => { const xs = r.shape.map((p) => p[0]), zs = r.shape.map((p) => p[1]), rise = []; r.shape.forEach((p, i) => { const q = r.shape[(i + 1) % r.shape.length], inn = (w) => (w[0] - r.kerb[0]) * r.out[0] + (w[1] - r.kerb[1]) * r.out[1]; if (r.corner || !(inn(p) < 0.05 && inn(q) < 0.05)) rise.push([p, q]); });
  return { ...r, rise, pads: Array(r.pads).fill(0), ramp: true, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) }; });
for (const r of RAMPS) lay({ r }, r.minX, r.maxX, r.minZ, r.maxZ);
for (const [x, z, ox, oz, half, depth] of D.drops) lay({ x, z, ox, oz, half, depth }, x - half - depth - 1, x + half + depth + 1, z - half - depth - 1, z + half + depth + 1);
const letDown = (x, z, y) => { let low = y; for (const d of lows.get(lk(x, z)) || []) { if (d.r) { const h = CROSSING_RAMPS.rampHeight(d.r, x, z, y, ROAD + 0.002); if (h !== null) low = Math.min(low, h); continue; }
  const a = x - d.x, b = z - d.z, inward = a * d.ox + b * d.oz, across = Math.abs(-a * d.oz + b * d.ox); if (inward < -0.35 || inward > d.depth || across > d.half + 0.6) continue;
  const flare = across <= d.half ? 1 : 1 - (across - d.half) / 0.6; low = Math.min(low, y - (y - (ROAD + 0.002 + (y - ROAD - 0.002) * Math.max(0, Math.min(1, inward / d.depth)))) * flare); } return low; };
//: Where a surface is, by 5 cm: a bit a cell, a sheet a tile.
const C = 0.05, SHEET = 5000, sheet = () => { const m = new Map(), at = (i, j) => `${Math.floor(i / SHEET)}:${Math.floor(j / SHEET)}`, bit = (i, j) => (i - Math.floor(i / SHEET) * SHEET) * SHEET + j - Math.floor(j / SHEET) * SHEET;
  return { add: (i, j) => { const k = at(i, j); let b = m.get(k); if (!b) m.set(k, b = new Uint8Array(SHEET * SHEET / 8)); const n = bit(i, j); b[n >> 3] |= 1 << (n & 7); }, has: (x, z) => { const i = Math.floor(x / C), j = Math.floor(z / C), b = m.get(at(i, j)); if (!b) return false; const n = bit(i, j); return Boolean(b[n >> 3] & (1 << (n & 7))); } }; };
const raster = { walk: sheet(), road: sheet(), lot: sheet(), island: sheet() };
const fill = (set, p) => {
  const [ax, , az, bx, , bz, cx, , cz] = p, den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(den) < 1e-9) return;
  for (let i = Math.floor(Math.min(ax, bx, cx) / C); i <= Math.floor(Math.max(ax, bx, cx) / C); i += 1) for (let j = Math.floor(Math.min(az, bz, cz) / C); j <= Math.floor(Math.max(az, bz, cz) / C); j += 1) {
    const x = (i + 0.5) * C, z = (j + 0.5) * C, u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den;
    if (u >= 0 && v >= 0 && u + v <= 1) set.add(i, j);
  }
};
const groups = { streets: new THREE.Group() }, others = new Map();
const meshOf = (surface, position, userData = {}) => {
  const g = new THREE.BufferGeometry(), n = position.length / 3;
  g.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(position), 3)); g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(n * 2), 2)); g.setIndex([...Array(n).keys()]);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial()); m.userData = { surface, ...userData }; groups.streets.add(m); return m;
};
// (Round the tiles asked for, 30 m of those beside them: a corner by an edge needs both sides of it.)
const own = new Set(keys), round = new Set(keys.flatMap((k) => { const [x, z] = k.split(":").map(Number); return [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => `${x + i}:${z + j}`)); }));
const wanted = [...round].filter((k) => existsSync(resolve(from, `ground_${k.replace(":", "_")}.bin.gz`)));
const nearOwn = (x, z) => [-30, 0, 30].some((a) => [-30, 0, 30].some((b) => own.has(`${Math.floor((x + a) / 250)}:${Math.floor((z + b) / 250)}`)));
for (const key of wanted) {
  const [ix, iz] = key.split(":").map(Number), raw = gunzipSync(readFileSync(resolve(from, `ground_${ix}_${iz}.bin.gz`))), end = raw.indexOf(10), head = JSON.parse(raw.subarray(0, end)), body = raw.subarray(end + 1), all = new Int32Array(body.buffer.slice(body.byteOffset, body.byteOffset + body.length));
  let at = 0; const rest = []; others.set(key, rest);
  for (const { surface, triangles } of head.parts) {
    const p = [];
    for (let i = at; i < at + triangles * 9; i += 9) { if (!own.has(key) && !nearOwn(all[i] / 1000 + ix * 250, all[i + 2] / 1000 + iz * 250)) continue; for (let k = 0; k < 9; k += 3) p.push(all[i + k] / 1000 + ix * 250, all[i + k + 1] / 1000, all[i + k + 2] / 1000 + iz * 250); }
    at += triangles * 9; const n = p.length; if (!n) continue;
    // (A kerb keeps its section: each triangle's own rise over its lowest point.)
    for (let t = 0; t < n; t += 9) {
      const low = Math.min(p[t + 1], p[t + 4], p[t + 7]);
      for (const k of [1, 4, 7]) p[t + k] = surface === "kerb" && Math.max(p[t + 1], p[t + 4], p[t + 7]) - low > 0.02 ? ROAD + Math.min(0.126, p[t + k] - low) : flat(surface, p[t + k]);
      if (/^(walk|walk_narrow|kerb|tactile_warning)$/.test(surface)) for (const k of [0, 3, 6]) if (p[t + k + 1] > ROAD + 0.03) p[t + k + 1] = letDown(p[t + k], p[t + k + 2], p[t + k + 1]);
      const q = p.slice(t, t + 9);
      if (/^walk(_narrow)?$/.test(surface)) fill(raster.walk, q); else if (surface === "median") fill(raster.island, q); else if (surface === "road") fill(raster.road, q); else if (/^(plaza|parking_lot|yard|lawn|backyard|front_walk|service_yard|neutral_ground|inferred:)/.test(surface)) fill(raster.lot, q);
    }
    if (["walk", "walk_narrow", "kerb", "road", "tactile_warning", "crossing", "crossing_edges", "marking"].includes(surface)) meshOf(surface, p); else rest.push([surface, p]);
  }
}
// ---- what the page gives module 19 ----
const kerbs = new Map(), kc = (x, z) => `${Math.floor(x / 4)}:${Math.floor(z / 4)}`;
for (const c of D.corners) for (const [k, l] of [["kerbA", c.a], ["kerbB", c.b]]) for (const p of c[k]) if (p) { const q = { x: p[0], z: p[1], nx: p[2], nz: p[3], dx: l.dx, dz: l.dz }; if (!kerbs.has(kc(q.x, q.z))) kerbs.set(kc(q.x, q.z), []); kerbs.get(kc(q.x, q.z)).push(q); }
const ISLANDS = D.corners.filter((c) => c.island);
// (The page's lanes and its junctions' boxes, where roads.json has them; else the road as drawn.)
const WAYS = JSON.parse(readFileSync(resolve(from, "roads.json"))), laneCells = new Map(), put8 = (x0, x1, z0, z1, v) => { for (let i = Math.floor(x0 / 8); i <= Math.floor(x1 / 8); i += 1) for (let j = Math.floor(z0 / 8); j <= Math.floor(z1 / 8); j += 1) { const k = `${i}:${j}`; if (!laneCells.has(k)) laneCells.set(k, []); laneCells.get(k).push(v); } };
for (const s of WAYS.lanes || []) { const h = Math.max(s[4], s[5], s[6]); put8(Math.min(s[0], s[2]) - h, Math.max(s[0], s[2]) + h, Math.min(s[1], s[3]) - h, Math.max(s[1], s[3]) + h, { s }); }
for (const box of WAYS.boxes || []) put8(Math.min(...box.map((p) => p[0])), Math.max(...box.map((p) => p[0])), Math.min(...box.map((p) => p[1])), Math.max(...box.map((p) => p[1])), { box });
const at8 = (x, z) => laneCells.get(`${Math.floor(x / 8)}:${Math.floor(z / 8)}`) || [];
const onLane = (x, z) => at8(x, z).some(({ s }) => { if (!s) return false; const dx = s[2] - s[0], dz = s[3] - s[1], L = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / L)); return Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t) < s[5] + (s[6] - s[5]) * t; });
// (The mapped footways, from the map itself.)
const MAP = JSON.parse(readFileSync(resolve(ROOT, "docs/sf-corridor-3d.json"))), midLat = (MAP.bbox.south + MAP.bbox.north) / 2, midLon = (MAP.bbox.west + MAP.bbox.east) / 2;
const page = {
  DATA: { ways: MAP.ways.filter((w) => /^(sidewalk|path)$/.test(w.kind)) }, xy: (lon, lat) => [(lon - midLon) * 111320 * Math.cos(midLat * Math.PI / 180), (lat - midLat) * 111320],
  THREE, STREET_CORNERS, STREET_OUTLINE, STREET_PLANS, POLYGON_CLIPPING, CROSSING_RAMPS, CROSSING_PAD_ABOVE_M: 0.004,
  // (The streets as tools/dev/trial_roads.mjs wrote them: their lines and widths, or the road as drawn.)
  streetRoads: () => WAYS, groups, HEADSET: false, ROAD_TOP_M: ROAD, APRON_FLARE_M: 0.6, MERGE_TILE_M: 400, WALK_UV_M: 1.8288,
  KERB_PROFILE: { nose: 0.025, noseSteps: 4, batter: 0.25, face: 0.15 }, window: {}, performance,
  KERB_RULES: { ramps: RAMPS,
    drops: D.drops.map(([x, z, ox, oz, half, depth]) => { const w = half + depth + 0.6; return { x, z, ox, oz, half, depth, minX: x - w, maxX: x + w, minZ: z - w, maxZ: z + w }; }) },
  tactilePadFrames: D.pads, pavementCornerLaid: new Map(), BRIDGE_LIFTS: new Map(),
  legInner: () => 0, streetLawnAt: (x, z) => raster.lot.has(x, z), surveyedIslandAt: (x, z) => raster.island.has(x, z) || ISLANDS.some((c) => Math.hypot(c.x - x, c.z - z) < 0.01),
  isUnmarkedService: () => false, isUndergroundWay: () => false, isRoadTunnel: () => false, buildingAt: () => false,
  pavementSurfaceAt: (x, z) => (raster.walk.has(x, z) ? WALK : null), stampPavedRing: () => {},
  insideCarriageway: WAYS.lanes ? onLane : (x, z) => raster.road.has(x, z) && !raster.walk.has(x, z),
  insideJunctionBox: (x, z) => at8(x, z).some(({ box }) => box && STREET_OUTLINE.inRing(x, z, box)),
  nearestKerbAt: (x, z, reach, dx, dz) => { let best = null, gap = reach; for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const q of kerbs.get(kc(x + i * 4, z + j * 4)) || []) { const d = Math.hypot(q.x - x, q.z - z); if (d < gap && Math.abs(q.dx * dx + q.dz * dz) > 0.8) { gap = d; best = q; } } return best; },
};
const here = new Set(keys), cornerLegs = [], other = new Map();
for (const c of D.corners) {
  if (!here.has(`${Math.floor(c.x / 250)}:${Math.floor(c.z / 250)}`)) continue;
  const leg = (l) => ({ id: l.id, way: { name: l.name }, length: l.length, dx: l.dx, dy: -l.dz, nx: c.x, ny: -c.z, c, l }), A = leg(c.a), B = leg(c.b);
  A.id += `#${cornerLegs.length}`; B.id += `#${cornerLegs.length}b`; cornerLegs.push(A); other.set(A, B);
  for (const [w, s, l] of [[A, 1, c.a], [B, -1, c.b]]) if (l.laid) page.pavementCornerLaid.set(`${w.id}:${s}`, l.laid);
}
Object.assign(page, { cornerLegs, cornerNeighbourAny: (leg, side) => (side === 1 ? other.get(leg) : null),
  cornerFrame: (A, B) => { const c = A.c, along = (l) => (t) => [c.x + l.dx * (t - l.at), -(c.z + l.dz * (t - l.at))], n = (k) => { const g = c[k].slice(6).find(Boolean) || c[k].find(Boolean) || [0, 0, 1, 0]; return [g[2], -g[3]]; }; return { meet: () => [A.l.at, B.l.at], alongA: along(A.l), alongB: along(B.l), na: n("kerbA"), nb: n("kerbB") }; } });
// ---- the page's own functions, as they stand in the module ----
const source = readFileSync(resolve(ROOT, "src/smc/renderer/page/module/19-the-dropped-kerb-at-every.js"), "utf8");
const cut = (a, b) => { const i = source.indexOf(a), j = source.indexOf(b, i); if (i < 0 || j < 0) throw new Error(`module 19 has no ${a}`); return source.slice(i, j); };
const code = `const crossingRampStats = { cut: 0 };\n${cut("function* crossingRampCutSteps", "//: A ramp's walk in its own mesh")}\n${cut("const rampMaterials = new Map();", "//: How far under a drop")}\n${cut("function trianglesOutOfRamps", "//: A ramp is its own surface")}\n`
  + `const known = new Map(knownRows.map((r) => [r.at.map((v) => v.toFixed(1)).join(":"), r]));\n${cut("function streetFootways() {", "function streetRoads() {")}\n${cut("const STREET_CORNER_PLANS = [];", "// (globalThis.__kerbsideStreetCorners")}\nconst steps = layStreetCornersSteps(undefined, known); let r = steps.next(); while (!r.done) r = steps.next();\nreturn { stats: streetCornerStats, plans: STREET_CORNER_PLANS };`;
if (process.env.BEFORE) cornerLegs.length = 0;      // (as laid before, in the same flat world)
if (!process.env.BEFORE) for (const [a, b, c, d] of STREET_OUTLINE.lotStrips(page.streetRoads().roads.filter((r) => r.some(([x, z]) => nearOwn(x, z))), { paved: (x, z) => raster.walk.has(x, z), lot: (x, z) => raster.lot.has(x, z) && !raster.walk.has(x, z), refused: (x, z) => raster.road.has(x, z) })) { const up = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0; meshOf("walk", (up ? [a, c, b, a, d, c] : [a, b, c, a, c, d]).flatMap(([x, z]) => [x, WALK, z])); }
// (PLANS=<file>: the plans as rows of docs/street-plans, written; or read, where the file is there.)
const planFile = process.env.PLANS, rowsMade = [];
page.knownRows = planFile && existsSync(planFile) ? JSON.parse(readFileSync(planFile)) : [];
if (planFile && !page.knownRows.length) globalThis.__kerbsideStreetPlans = (at, row) => { if (at) rowsMade.push(row); else writeFileSync(planFile, JSON.stringify(rowsMade)); };
const { stats, plans } = new Function(...Object.keys(page), code)(...Object.values(page));
console.log(JSON.stringify({ ...stats, at: undefined })); for (const [x, z, why] of stats.at.slice(0, 40)) console.log(" left as laid", x, z, why);
// ---- and out again, as ground-shapes tiles ----
mkdirSync(into, { recursive: true });
const tiles = new Map(keys.map((k) => [k, new Map()])), put = (surface, P, at) => { for (let t = 0; t < at.length; t += 3) { const v = [0, 1, 2].map((k) => at[t + k] * 3), cx = v.reduce((s, i) => s + P[i], 0) / 3, cz = v.reduce((s, i) => s + P[i + 2], 0) / 3, key = `${Math.floor(cx / 250)}:${Math.floor(cz / 250)}`, tile = tiles.get(key); if (!tile) continue; if (!tile.has(surface)) tile.set(surface, []); const [ix, iz] = key.split(":").map(Number), l = tile.get(surface); for (const i of v) l.push(Math.round((P[i] - ix * 250) * 1000), Math.round(P[i + 1] * 1000), Math.round((P[i + 2] - iz * 250) * 1000)); } };
groups.streets.traverse((o) => { if (o.isMesh) put(o.userData.surface, o.geometry.getAttribute("position").array, o.geometry.getIndex().array); });
for (const rest of others.values()) for (const [surface, p] of rest) put(surface, p, [...Array(p.length / 3).keys()]);
for (const [key, parts] of tiles) { const rows = [...parts]; writeFileSync(resolve(into, `ground_${key.replace(":", "_")}.bin.gz`), gzipSync(Buffer.concat([Buffer.from(`${JSON.stringify({ tile: key.split(":").map(Number), tile_m: 250, parts: rows.map(([surface, l]) => ({ surface, triangles: l.length / 9 })) })}\n`), ...rows.map(([, l]) => Buffer.from(Int32Array.from(l).buffer))]))); }
// (With the ramps as they are now. ACC: the file as a run over other tiles left it, to go on from.)
const keyOf = (r) => r.kerb.map((v) => v.toFixed(2)).join(":") + ":" + r.shape.length, now = new Set(page.KERB_RULES.ramps.map(keyOf)), gone = new Set(D.ramps.map(keyOf).filter((k) => !now.has(k))), was = new Set(D.ramps.map(keyOf));
const so = process.env.ACC && existsSync(process.env.ACC) ? JSON.parse(gunzipSync(readFileSync(process.env.ACC))) : D;
const ramps = [...so.ramps.filter((r) => !gone.has(keyOf(r))), ...page.KERB_RULES.ramps.filter((r) => !was.has(keyOf(r))).map((r) => ({ shape: r.shape, level: r.level, kerb: r.kerb, out: r.out, pads: r.pads.length, corner: Boolean(r.corner) }))];
writeFileSync(resolve(into, "corners.json.gz"), gzipSync(JSON.stringify({ ...so, ramps })));
writeFileSync(resolve(into, "plans.json"), JSON.stringify(plans.map((p) => ({ K: p.K, radius: p.radius, length: p.length, turns: p.turns, path: p.path.map((q) => q.p.map((v) => Math.round(v * 1000) / 1000)) }))));
