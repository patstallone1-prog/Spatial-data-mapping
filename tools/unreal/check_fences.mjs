#!/usr/bin/env node
// The fences of mended squares (ground_mend.mjs) against what stood before, all squares TOGETHER (docs/202):
//   node tools/unreal/check_fences.mjs --holes fence-holes.json <the ones that are holes here too> <list of "before<tab>after" folders>      (before mending)
//   node tools/unreal/check_fences.mjs <list of "before<tab>after" folders> [--dump places.json out.json]
// It knows nothing of the list of holes. New is what stands where no fence stood within a hand. Each new piece must join a fence that stood
// before, or a house, at BOTH its ends; and nowhere may two pieces stand in one place that did not before.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Ground, housesFrom } from "./ground_mend.mjs";
import { readTile } from "./recut_squares.mjs";

const NEW_M = 0.25, JOIN_M = 0.65, CELL = 4, { hypot, min, max, floor, round } = Math;
const FENCE = /^(fence:(chainlink|board|board_tall|picket|wall|court|gate)|park:(garden|playground)_fence)$/;
//: Upright faces as seen from above: [ax, az, bx, bz, low, high, surface].
export const faces = (file) => facesOf(readTile(file));
function facesOf({ doc, data }) {
  const out = [];
  for (const n of doc.nodes) { const s = String(n.extras?.surface || "").split("|")[0]; if (n.mesh === undefined || !FENCE.test(s)) continue;
    for (const p of doc.meshes[n.mesh].primitives) { const P = data[p.attributes.POSITION], I = data[p.indices];
      for (let i = 0; i < I.length; i += 3) { const v = [0, 1, 2].map((q) => [P[I[i + q] * 3], P[I[i + q] * 3 + 1], P[I[i + q] * 3 + 2]]); let best = [0];
        for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const d = hypot(v[a][0] - v[b][0], v[a][2] - v[b][2]); if (d > best[0]) best = [d, v[a], v[b]]; }
        if (best[0] > 0.04) out.push([best[1][0], best[1][2], best[2][0], best[2][2], min(...v.map((q) => q[1])), max(...v.map((q) => q[1])), s]); } } }
  return out;
}
//: The ground of a square, to ask how high something stands over it.
function groundOf({ doc, data }) { const g = new Ground(); for (const n of doc.nodes) { const s = String(n.extras?.surface || "").split("|")[0]; if (n.mesh === undefined || !/^(terrain|tile|yard|park|plaza|walk|walk_underlay|walk_fill_underlay|service_yard|neutral_ground|parking_lot|road|court|inferred:(paving|service|asphalt|grass))$/.test(s)) continue; for (const p of doc.meshes[n.mesh].primitives) { const P = data[p.attributes.POSITION], I = data[p.indices], V = [], T = []; for (let i = 0; i < P.length; i += 3) V.push([P[i], P[i + 1], P[i + 2]]); for (let i = 0; i < I.length; i += 3) T.push([I[i], I[i + 1], I[i + 2]]); g.add(s, { V, T, at: 0 }); } } return g; }
export const away = (x, z, [ax, az, bx, bz]) => { const dx = bx - ax, dz = bz - az, t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); return hypot(ax + dx * t - x, az + dz * t - z); };
export class Near {
  constructor(list) { this.cells = new Map(); for (const f of list) for (let i = floor((min(f[0], f[2]) - 1) / CELL); i <= floor((max(f[0], f[2]) + 1) / CELL); i += 1) for (let j = floor((min(f[1], f[3]) - 1) / CELL); j <= floor((max(f[1], f[3]) + 1) / CELL); j += 1) { const k = i * 1048576 + j; if (!this.cells.has(k)) this.cells.set(k, []); this.cells.get(k).push(f); } }
  at(x, z, m) { return (this.cells.get(floor(x / CELL) * 1048576 + floor(z / CELL)) || []).filter((f) => away(x, z, f) <= m); }
}
//: (x, z) -> whether a house's wall is there.
export function houseNear() { const house = housesFrom(new URL("../../docs/sf-corridor-3d.json", import.meta.url).pathname, [-4000, -4000, 4000, 4000]); return (x, z) => { for (let k = 0; k < 12; k += 1) if (house(x + Math.cos(k * Math.PI / 6) * 0.8, z + Math.sin(k * Math.PI / 6) * 0.8)) return true; return Boolean(house(x, z)); }; }
//: The page's holes that are holes in these squares too: a fence or a house at both ends as they stand, not closed already, each once.
export function holesHere(holes, standing) {
  const near = new Near(standing), house = houseNear(), kept = [], left = [], joined = ([x, z]) => near.at(x, z, JOIN_M).length > 0 || house(x, z);
  const along = (h, t) => [h.a[0] + (h.b[0] - h.a[0]) * t, h.a[1] + (h.b[1] - h.a[1]) * t], closed = (h) => [0.25, 0.5, 0.75].filter((t) => { const [x, z] = along(h, t); return near.at(x, z, 0.2).length || near.at(x, z, 0.7).some((k) => { const K = (k[2] - k[0]) ** 2 + (k[3] - k[1]) ** 2 || 1, u = ((x - k[0]) * (k[2] - k[0]) + (z - k[1]) * (k[3] - k[1])) / K; return u > 0 && u < 1 && Math.abs((k[2] - k[0]) * (h.b[0] - h.a[0]) + (k[3] - k[1]) * (h.b[1] - h.a[1])) / (hypot(k[2] - k[0], k[3] - k[1]) * hypot(h.b[0] - h.a[0], h.b[1] - h.a[1]) || 1) > 0.95; }) ||   // (beside it, not going on from its end)
     kept.some((k) => away(x, z, [...k.a, ...k.b]) < 0.3); }).length > 1;
  // (Of a hole that another panel closes in part, the rest.)
  const inLine = (h, x, z) => { const L = hypot(h.b[0] - h.a[0], h.b[1] - h.a[1]) || 1, ux = (h.b[0] - h.a[0]) / L, uz = (h.b[1] - h.a[1]) / L; return [...near.at(x, z, 0.06), ...kept.map((k) => [...k.a, ...k.b]).filter((k) => away(x, z, k) < 0.06)].some((k) => { const K = hypot(k[2] - k[0], k[3] - k[1]) || 1; return Math.abs((k[2] - k[0]) * ux + (k[3] - k[1]) * uz) / K > 0.97; }); };
  const rest = (h) => { const L = hypot(h.b[0] - h.a[0], h.b[1] - h.a[1]), n = max(2, Math.ceil(L / 0.05)), on = Array.from({ length: n + 1 }, (_, i) => inLine(h, ...along(h, i / n))); let i = 0, j = n; while (i < n && on[i + 1]) i += 1; while (j > i && on[j - 1]) j -= 1; return j - i < 2 ? null : on.slice(i + 1, j).some(Boolean) ? h : { ...h, a: i ? along(h, i / n) : h.a, b: j < n ? along(h, j / n) : h.b }; };
  for (const h of [...holes].sort((a, b) => hypot(a.a[0] - a.b[0], a.a[1] - a.b[1]) - hypot(b.a[0] - b.b[0], b.a[1] - b.b[1]))) { const why = closed(h) ? "closed already" : !near.at(...h.a, JOIN_M).length && !near.at(...h.b, JOIN_M).length ? "no fence there" : !joined(h.a) || !joined(h.b) ? "one end only" : null; if (why) left.push({ ...h, why }); else { const r = rest(h); if (r) kept.push({ ...r, sure: true }); else left.push({ ...h, why: "closed already" }); } }
  return { kept, left };
}
function main() {
  if (process.argv[2] === "--holes") {
    const [from, to, list] = process.argv.slice(3), standing = readFileSync(list, "utf8").trim().split("\n").flatMap((l) => { const d = l.split("\t")[0]; return JSON.parse(readFileSync(`${d}/manifest.json`)).tiles.flatMap((t) => faces(`${d}/${t.file}`)); });
    const tiles = readFileSync(list, "utf8").trim().split("\n").flatMap((l) => JSON.parse(readFileSync(`${l.split("\t")[0]}/manifest.json`)).tiles), all = JSON.parse(readFileSync(from)), mine = all.holes.filter((h) => { const x = (h.a[0] + h.b[0]) / 2, z = (h.a[1] + h.b[1]) / 2; return tiles.some((t) => x >= t.x0 && x < t.x1 && z >= t.z0 && z < t.z1); });
    const { kept, left } = holesHere(mine, standing), by = {}; for (const h of left) { const k = `${h.net ? "net" : "other"}: ${h.why}`; by[k] = (by[k] || 0) + 1; }
    writeFileSync(to, JSON.stringify({ ...all, holes: kept, left })); console.log(JSON.stringify({ asked: mine.length, holes_here: kept.length, nets: kept.filter((h) => h.net).length, left_out: by })); return;
  }
const args = process.argv.slice(2), at = args.indexOf("--dump"), dump = at < 0 ? null : args.splice(at, 3), pairs = readFileSync(args[0], "utf8").trim().split("\n").map((l) => l.split("\t"));
const was = [], is = [], hung = []; let squares = 0;
for (const [before, after] of pairs) for (const [dir, list] of [[before, was], [after, is]]) for (const t of JSON.parse(readFileSync(`${dir}/manifest.json`)).tiles) { const file = readTile(`${dir}/${t.file}`), mine = facesOf(file); list.push(...mine); if (list === is) { squares += 1; continue; } const g = groundOf(file); for (const f of mine) { const x = (f[0] + f[2]) / 2, z = (f[1] + f[3]) / 2, h = f[6] === "fence:court" && hypot(f[2] - f[0], f[3] - f[1]) > 0.5 && f[5] - f[4] > 0.5 && g.top(x, z, f[4] - 6, f[4] + 0.3); if (h && f[4] - h[0] > 1.6) hung.push([x, z, f[4]]); } }
const old = new Near(was), now = new Near(is), byHouse = houseNear();
// New faces, gathered into pieces by the ends they share.
const fresh = is.filter((f) => [0.15, 0.5, 0.85].filter((t) => !old.at(f[0] + (f[2] - f[0]) * t, f[1] + (f[3] - f[1]) * t, NEW_M).length).length >= 2), key = (x, z) => `${round(x * 20)},${round(z * 20)}`, whose = new Map(), up = fresh.map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i]; return i; };
fresh.forEach((f, i) => { for (const k of [key(f[0], f[1]), key(f[2], f[3])]) { if (whose.has(k)) up[root(i)] = root(whose.get(k)); else whose.set(k, i); } });
const pieces = new Map(); fresh.forEach((f, i) => { const r = root(i); if (!pieces.has(r)) pieces.set(r, []); pieces.get(r).push(f); });
const alone = [];
for (const list of pieces.values()) { const pts = list.flatMap((f) => [[f[0], f[1]], [f[2], f[3]]]); let far = [-1]; const o = pts[0], a = pts.reduce((m, p) => (hypot(p[0] - o[0], p[1] - o[1]) > hypot(m[0] - o[0], m[1] - o[1]) ? p : m)); for (const p of pts) { const d = hypot(p[0] - a[0], p[1] - a[1]); if (d > far[0]) far = [d, p]; }
  const joined = [a, far[1]].map(([x, z]) => (old.at(x, z, JOIN_M).length ? "fence" : byHouse(x, z) ? "house" : null)); if (joined.includes(null)) alone.push({ surface: list[0][6], at: a.map((v) => +v.toFixed(1)), to: far[1].map((v) => +v.toFixed(1)), m: +far[0].toFixed(1), ends: joined }); }
// Two in one place: faces over one point at one height, nearly in line, more than there were.
const layers = (near, x, z, y, f) => near.at(x, z, 0.03).filter((g) => { const L = hypot(g[2] - g[0], g[3] - g[1]), M = hypot(f[2] - f[0], f[3] - f[1]); return g[4] < y && g[5] > y && Math.abs((g[2] - g[0]) * (f[2] - f[0]) + (g[3] - g[1]) * (f[3] - f[1])) / L / M > 0.97 && away(x, z, g) < 0.03; });
const twice = new Map(); let posts = 0; for (const f of is) { if (f[5] - f[4] < 0.2) continue; const x = (f[0] + f[2]) / 2, z = (f[1] + f[3]) / 2, y = f[5] - min(0.3, (f[5] - f[4]) / 2) + 0.011, n = layers(now, x, z, y, f).length; if (n > 2 && n > max(2, layers(old, x, z, y, f).length)) { if (hypot(f[2] - f[0], f[3] - f[1]) < 0.12) posts += 1; else twice.set(`${round(x)},${round(z)}`, [f[6], n, hypot(f[2] - f[0], f[3] - f[1]).toFixed(2)]); } }   // (narrower: the side of a round post, standing in one that was there)
// A court's net over its way in (its foot 1.6 m or more over the ground, nothing under it) must not have come down.
const low = (near, x, z) => near.at(x, z, 0.1).reduce((m, f) => min(m, f[4]), Infinity), down = new Set(); for (const [x, z, y] of hung) if (low(old, x, z) > y - 0.05 && low(now, x, z) < y - 0.3) down.add(`${round(x)},${round(z)}`);
console.log(JSON.stringify({ nets_come_down_over_a_way_in: down.size, squares, faces_before: was.length, faces_after: is.length, new_pieces: pieces.size, not_joined_at_both_ends: alone.length, twice_in_one_place: twice.size, post_sides_in_a_post: posts }));
for (const q of alone.slice(0, 40)) console.log("ALONE", JSON.stringify(q)); for (const k of [...down].slice(0, 20)) console.log("DOWN", k); for (const [k, v] of [...twice].slice(0, 20)) console.log("TWICE", k, v.join(" "));
  if (dump) { const spots = JSON.parse(readFileSync(dump[1])); writeFileSync(dump[2], JSON.stringify(spots.map(([x, z]) => ({ x, z, was: was.filter((f) => away(x, z, f) < 25), is: is.filter((f) => away(x, z, f) < 25) })))); }
console.log(alone.length || twice.size || down.size ? "WRONG" : "ALL RIGHT"); process.exitCode = alone.length || twice.size || down.size ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
