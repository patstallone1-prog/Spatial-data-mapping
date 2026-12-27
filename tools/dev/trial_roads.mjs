// The roads for corner_trial.mjs: where the city's own ground file (server/live/ground) knows them, each street with its
// width; elsewhere the road as drawn, joined into one shape about each corner, the old corner patches under the walk
// drawn back to the kerb lines. Written once beside the shapes (roads.json), a few minutes.
//
//   node tools/dev/trial_roads.mjs <shapes folder>
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { bulbRings } from "../../docs/street-outline.mjs";
import clip from "../../docs/vendor/polygon-clipping-0.15.7/index.mjs";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../.."), from = process.argv[2], R = 44, D = JSON.parse(gunzipSync(readFileSync(resolve(from, "corners.json.gz"))));
const ground = JSON.parse(gunzipSync(readFileSync(resolve(ROOT, "server/live/ground/marina.json.gz")))), [gx0, gz0, gx1, gz1] = ground.box;
const roads = [], ends = new Map(), halves = new Map(ground.drawn.streets.map((s) => [`${s.id}:${s.halves?.length}`, s.halves]));
for (const w of ground.drawn.ways) {
  const h = halves.get(`${w.id}:${w.pts.length}`), pts = w.pts.map((p, i) => [p[0], p[1], h ? h[i] : w.profile.road / 2]);
  roads.push(pts);
  for (const [x, z, q] of [pts[0], pts.at(-1)]) { const k = `${Math.round(x * 2)}:${Math.round(z * 2)}`, e = ends.get(k); if (e) { e[2] = Math.min(e[2], q); e.n += 1; } else ends.set(k, Object.assign([x, z, q], { n: 1 })); }
}
const tiles = new Map(), area = (q) => Math.abs((q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0])) / 2;
function drawn(i, j) {
  const key = `${i}:${j}`; if (tiles.has(key)) return tiles.get(key);
  const f = resolve(from, `ground_${i}_${j}.bin.gz`), out = [];
  if (existsSync(f)) {
    const raw = gunzipSync(readFileSync(f)), e = raw.indexOf(10), head = JSON.parse(raw.subarray(0, e)), b = raw.subarray(e + 1), A = new Int32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    let at = 0;
    for (const p of head.parts) { if (p.surface === "road") for (let t = at; t < at + p.triangles * 9; t += 9) { const q = [0, 3, 6].map((k) => [A[t + k] / 1000 + i * 250, A[t + k + 2] / 1000 + j * 250]); if (area(q) > 0.002) out.push(q); } at += p.triangles * 9; }
  }
  if (tiles.size > 8) tiles.delete(tiles.keys().next().value);
  tiles.set(key, out); return out;
}
const places = [];
for (const c of [...D.corners].sort((a, b) => Math.floor(a.x / 250) - Math.floor(b.x / 250) || a.z - b.z)) {
  if (c.x > gx0 + R && c.x < gx1 - R && c.z > gz0 + R && c.z < gz1 - R) continue;
  if (!places.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 8)) places.push({ x: c.x, z: c.z });
}
const rings = []; let bad = 0;
for (const { x, z } of places) {
  const parts = [];
  for (let i = Math.floor((x - R) / 250); i <= Math.floor((x + R) / 250); i += 1) for (let j = Math.floor((z - R) / 250); j <= Math.floor((z + R) / 250); j += 1) for (const q of drawn(i, j)) {
    if (Math.max(q[0][0], q[1][0], q[2][0]) > x - R && Math.min(q[0][0], q[1][0], q[2][0]) < x + R && Math.max(q[0][1], q[1][1], q[2][1]) > z - R && Math.min(q[0][1], q[1][1], q[2][1]) < z + R) parts.push([q]);
  }
  if (!parts.length) continue;
  let got; try { got = clip.intersection(clip.union(...parts), [[[x - R, z - R], [x + R, z - R], [x + R, z + R], [x - R, z + R]]]); } catch { bad += 1; continue; }
  const lines = D.corners.filter((c) => Math.hypot(c.x - x, c.z - z) < R * 1.5).flatMap((c) => [c.a, c.b].map((l) => ({ c, l })));
  const snap = (p) => { for (let pass = 0; pass < 6; pass += 1) for (const { c, l } of lines) { const w = [p[0] - c.x, p[1] - c.z], along = w[0] * l.dx + w[1] * l.dz, off = -w[0] * l.dz + w[1] * l.dx; if (along > -1.2 && along < Math.min(16, l.length) && Math.abs(off) < 1.1) p = [p[0] + l.dz * off, p[1] - l.dx * off]; } return p.map((v) => Math.round(v * 1000) / 1000); };
  for (const poly of got) rings.push(poly.filter((r, k) => !k || r.length > 4).map((r) => r.slice(0, -1).map((p) => (Math.abs(p[0] - x) > R - 0.5 || Math.abs(p[1] - z) > R - 0.5 ? p : snap(p)))));
}
// Within a few steps of a corner the streets are their own legs, straight from the junction's middle: the drawn road there
// has the old corner's patches in it.
// A corner whose legs do not cover the ground the drawn road does (a bend, a leg that is no straight line) keeps the drawn.
const inside = (x, z) => x > gx0 + R && x < gx1 - R && z > gz0 + R && z < gz1 - R, round = (r) => r.map((p) => p.map((v) => Math.round(v * 1000) / 1000));
const disc = (x, z, r) => [round(Array.from({ length: 16 }, (_, i) => [x + Math.cos(i * Math.PI / 8) * r, z + Math.sin(i * Math.PI / 8) * r]))];
const ringArea = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - p[1] * q[0]; }, 0)) / 2, size = (m) => m.reduce((s, [o, ...h]) => s + ringArea(o) - h.reduce((t, r) => t + ringArea(r), 0), 0);
const box = (p) => p[0].reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [1e9, 1e9, -1e9, -1e9]), boxes = rings.map(box);
const legsOf = (c) => [[c.a, c.b], [c.b, c.a]].map(([l, o]) => {
  const side = Math.sign(-l.dz * o.dx + l.dx * o.dz) || 1, n = [l.dz * side, -l.dx * side], m = [c.x - l.dx * l.at + n[0] * l.inner, c.z - l.dz * l.at + n[1] * l.inner], far = Math.min(24, l.length);
  return [[m[0], m[1], l.inner], [m[0] + l.dx * far, m[1] + l.dz * far, l.inner]];
});
const quad = ([a, b]) => { const u = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(...u) || 1, n = [-u[1] / L * a[2], u[0] / L * a[2]]; return [round([[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]])]; };
const list = D.corners.filter((c) => !inside(c.x, c.z) && !c.island && Math.min(c.a.length, c.b.length) > 1), sure = [];
for (const c of list) {
  const about = disc(c.x, c.z, 11), mine = rings.filter((_, i) => boxes[i][0] < c.x + 11 && boxes[i][2] > c.x - 11 && boxes[i][1] < c.z + 11 && boxes[i][3] > c.z - 11), by = list.filter((d) => Math.hypot(d.x - c.x, d.z - c.z) < 40);
  try {
    const drawnHere = clip.intersection(clip.union(...mine), about), legs = by.flatMap(legsOf), made = clip.intersection(clip.union(...legs.map(quad), ...legs.map(([m]) => disc(m[0], m[1], m[2]))), about);
    if (size(clip.xor(drawnHere, made)) < 9) sure.push(c);
  } catch { /* kept as drawn */ }
}
for (const c of sure) for (const leg of legsOf(c)) { roads.push(leg); ends.set(leg[0].join(":"), Object.assign([...leg[0]], { n: 2 })); }
const clean = rings.flatMap((poly, i) => { const mine = sure.filter((c) => boxes[i][0] < c.x + 11 && boxes[i][2] > c.x - 11 && boxes[i][1] < c.z + 11 && boxes[i][3] > c.z - 11); if (!mine.length) return [poly]; try { return clip.difference(poly, ...mine.map((c) => disc(c.x, c.z, 11))).map((q) => q.map((r) => r.slice(0, -1))); } catch { return [poly]; } });
console.log(JSON.stringify({ corners: list.length, straight: sure.length }));
rings.splice(0, rings.length, ...clean);
// The kerb extensions: where a corner's own kerb line stands out over the road as drawn, and a walk was laid there.
const covers = (surface) => { const held = new Map(); return (x, z) => { const i = Math.floor(x / 250), j = Math.floor(z / 250), key = `${i}:${j}`; if (!held.has(key)) held.set(key, laid(i, j, surface)); const g = held.get(key); return (g.get(`${Math.floor(x / 2)}:${Math.floor(z / 2)}`) || []).some(([a, b, c]) => { const s = (p, q) => (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]), u = s(a, b), v = s(b, c), w = s(c, a); return (u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0); }); }; };
function laid(i, j, surface) {
  const f = resolve(from, `ground_${i}_${j}.bin.gz`), grid = new Map(); if (!existsSync(f)) return grid;
  const raw = gunzipSync(readFileSync(f)), e = raw.indexOf(10), head = JSON.parse(raw.subarray(0, e)), b = raw.subarray(e + 1), A = new Int32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); let at = 0;
  for (const p of head.parts) { if (surface.test(p.surface)) for (let t = at; t < at + p.triangles * 9; t += 9) { const q = [0, 3, 6].map((k) => [A[t + k] / 1000 + i * 250, A[t + k + 2] / 1000 + j * 250]), xs = q.map((w) => w[0]), zs = q.map((w) => w[1]); for (let u = Math.floor(Math.min(...xs) / 2); u <= Math.floor(Math.max(...xs) / 2); u += 1) for (let v = Math.floor(Math.min(...zs) / 2); v <= Math.floor(Math.max(...zs) / 2); v += 1) { const k = `${u}:${v}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(q); } } at += p.triangles * 9; }
  return grid;
}
// (As far along as a walk still lies over the road half a metre and a metre in.)
const runs = (dir, into, e) => { const [c, over] = [spot.c, (d) => [0.5, 1].every((k) => { const p = [c.x + dir[0] * d + into[0] * k, c.z + dir[1] * d + into[1] * k]; return onWalk(...p) && onRoad(...p); })]; while (e < 25 && over(e)) e += 0.25; return e; }, spot = {};
const onRoad = covers(/^road$/), onWalk = covers(/^walk(_narrow)?$/), bulbs = Object.assign([], { rings: [] });
for (const c of [...D.corners].sort((a, b) => Math.floor(a.x / 250) - Math.floor(b.x / 250) || a.z - b.z)) {
  if (c.island || !existsSync(resolve(from, `ground_${Math.floor(c.x / 250)}_${Math.floor(c.z / 250)}.bin.gz`))) continue;
  spot.c = c;
  const sides = [[c.a, c.b], [c.b, c.a]].map(([l, o]) => {
    const dir = [l.dx, l.dz], s = Math.sign(-l.dz * o.dx + l.dx * o.dz) || 1, into = [-l.dz * s, l.dx * s];
    const depth = [1.5, 2.5, 3.5].map((t) => { let d = 0; for (let k = 0.2; k < 4.5; k += 0.1) { const p = [c.x + dir[0] * t + into[0] * k, c.z + dir[1] * t + into[1] * k]; if (!onWalk(...p)) return 0; if (onRoad(...p)) d = k; else break; } return d; }).sort((a, b) => a - b)[1];
    return { dir, into, bulb: depth > 0.8 ? depth : 0, run: runs(dir, into, Math.max(4, Math.min(12, (l.laid?.cut || 0) - l.at))) };
  });
  if (sides.some((s) => s.bulb)) { bulbs.push({ K: [c.x, c.z], sides }); bulbs.rings.push(...bulbRings([c.x, c.z], sides, onRoad)); }
}
console.log(JSON.stringify({ bulbs: bulbs.length }));
writeFileSync(resolve(from, "roads.json"), JSON.stringify({ bulbs, bulb_rings: bulbs.rings, roads, nodes: [...ends.values()].filter((e) => e.n > 1).map((e) => [...e]), rings }));
console.log(JSON.stringify({ roads: roads.length, places: places.length, rings: rings.length, failed: bad }));
