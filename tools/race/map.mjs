// What tools/race/draw.py draws the courses on: the roadway at half a metre round each course, the streets and the landmarks.
//     node tools/race/map.mjs <folder>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { theCity } from "./courses.mjs";

//: The roadway round one course ({px: a byte for each ``R`` metres, 150 roadway and 238 none; info: where that is, and the streets' names}).
export function mapOf(live, c, R = 0.5) {
  const xs = c.pts.map((q) => q[0]), zs = c.pts.map((q) => q[1]), x0 = Math.min(...xs) - 50, z0 = Math.min(...zs) - 50, w = Math.ceil((Math.max(...xs) + 50 - x0) / R), h = Math.ceil((Math.max(...zs) + 50 - z0) / R), px = Buffer.alloc(w * h);
  for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) px[j * w + i] = live.city.kerbside.onRoad(x0 + (i + 0.5) * R, z0 + (j + 0.5) * R) === true ? 150 : 238;
  const names = new Map(); live.streets.edges.forEach((E, i) => { for (const e of E) if (e.drive && e.name) { const a = live.streets.nodes[i], b = live.streets.nodes[e.to]; if (Math.hypot(a.x - b.x, a.z - b.z) > 40) names.set(`${e.name} ${Math.round(a.x / 250)} ${Math.round(a.z / 250)}`, [e.name, a.x, a.z, b.x, b.z]); } });
  return { px, info: { x0, z0, w, h, R, course: c, names: [...names.values()] } };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const to = process.argv[2], live = theCity(), { courses } = JSON.parse(readFileSync(process.argv[3] || fileURLToPath(new URL("../../docs/city/race-courses.json", import.meta.url)), "utf8")); mkdirSync(to, { recursive: true });
  for (const c of courses) { const { px, info } = mapOf(live, c); writeFileSync(`${to}/${c.id}.gray`, px); writeFileSync(`${to}/${c.id}.json`, JSON.stringify(info)); }
}
