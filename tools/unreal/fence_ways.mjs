#!/usr/bin/env node
// Which ways in through finished squares' fences are shut, for open_ways.mjs (docs/206-ways-in.md):
//
//   node tools/unreal/fence_ways.mjs <folder of .solid files> <folders.tsv: "ix:iz<tab>folder with doors/"> <fence-holes-here.json> <ways.json> [--drop-courts ix:iz,...] [--more more.json]
//
// more     { "ix:iz": [{a, b}] }: panels found by hand (check_ways.mjs names what shuts a door).
// holes    closed on 30 December in front of a house's door or in a garden's gate (docs/202's list was made before the doors were hung);
// gates    a court's, where another fence stands in it;
// drop     (--drop-courts) a square whose courts have a property's whole fence a step beside their own: the property's stays, with its framed ways
//          in, and the courts' own goes with every short piece that was laid to join the two.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { cutAtWay, doorWay, gateWay, standsInWay } from "../../docs/fence-net.mjs";
import { courtGatesIn } from "./court_ways.mjs";
import { load } from "./world_solids.mjs";

const args = process.argv.slice(2), d = args.indexOf("--drop-courts"), drop = d < 0 ? [] : args.splice(d, 2)[1].split(","), m0 = args.indexOf("--more"), more = m0 < 0 ? {} : JSON.parse(readFileSync(args.splice(m0, 2)[1])), [folder, list, holesFile, to] = args, root = resolve(list, ".."), doors = [], ways = {};
for (const line of readFileSync(list, "utf8").trim().split("\n")) { const [key, dir] = line.split("\t"), f = resolve(root, dir, "doors", `tile_${key.replace(":", "_")}.json`); if (existsSync(f)) doors.push(...JSON.parse(readFileSync(f)).doors); }
const through = doors.map((q) => { const [nx, nz] = q.into, h = q.width / 2; return q.kind === "gate" ? gateWay([q.at[0] - nz * -h, q.at[2] + nx * -h], [q.at[0] - nz * h, q.at[2] + nx * h]) : doorWay(q); });
const faces = (l) => Array.from({ length: l.T.length / 9 }, (_, i) => l.T.subarray(i * 9, i * 9 + 9)), near = (t, x, z, r) => Math.abs(t[0] - x) < r && Math.abs(t[2] - z) < r, squareAt = (x, z) => `${Math.floor(x / 250)}:${Math.floor(z / 250)}`;
const holes = JSON.parse(readFileSync(holesFile)).holes, of = (key) => (ways[key] ||= { holes: [], gates: [] });
for (const h of holes) if (through.some((w) => Math.hypot(w.x - h.a[0], w.z - h.a[1]) < 16 && standsInWay(h.a, h.b, w))) of(squareAt((h.a[0] + h.b[0]) / 2, (h.a[1] + h.b[1]) / 2)).holes.push({ a: h.a, b: h.b, net: h.net });
for (const f of readdirSync(folder)) { const m = /^tile_(-?\d+)_(-?\d+)\.solid$/.exec(f); if (!m) continue; const key = `${m[1]}:${m[2]}`, L = load(resolve(folder, f)), court = L.filter((l) => l.surface === "fence:court").flatMap(faces);
  if (drop.includes(key)) { const e = of(key), touches = ([x, z]) => court.some((t) => { for (const [i, j] of [[0, 3], [3, 6], [6, 0]]) { const vx = t[j] - t[i], vz = t[j + 2] - t[i + 2], L2 = vx * vx + vz * vz; if (L2 < 1e-6) continue; const q = Math.max(0, Math.min(1, ((x - t[i]) * vx + (z - t[i + 2]) * vz) / L2)); if (Math.hypot(t[i] + vx * q - x, t[i + 2] + vz * q - z) < 0.35) return true; } return false; }); e.drop = ["fence:court"]; for (const h of holes) if (squareAt(...h.a) === key && (touches(h.a) || touches(h.b))) { const m = Math.hypot(h.b[0] - h.a[0], h.b[1] - h.a[1]), out = (p, q) => (touches(p) ? p.map((v, i) => v + (v - q[i]) / m * 0.15) : p); e.holes.push({ a: out(h.a, h.b), b: out(h.b, h.a), net: h.net }); } continue; }   // (the post it stood on at the court's fence goes too)
  for (const g of courtGatesIn(court)) { const w = gateWay(g.a, g.b); if (L.some((l) => /^(fence:(?!court|gate)|park:.*_fence)/.test(l.surface) && faces(l).some((t) => near(t, w.x, w.z, 4) && Math.min(t[1], t[4], t[7]) < g.y - 0.1 && cutAtWay([[...t.subarray(0, 3)], [...t.subarray(3, 6)], [...t.subarray(6, 9)]], w)))) of(key).gates.push({ a: g.a, b: g.b }); } }
for (const [k, l] of Object.entries(more)) of(k).holes.push(...l);
writeFileSync(to, JSON.stringify(ways, null, 1)); for (const [k, v] of Object.entries(ways)) console.log(k, "holes", v.holes.length, "gates", v.gates.length, v.drop ? "courts' own fences dropped" : "");
