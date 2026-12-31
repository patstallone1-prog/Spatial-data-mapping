#!/usr/bin/env node
// What the street grades (docs/199) do to every street of San Francisco's corridor, from the city's own files: no browser.
//     node tools/dev/street_grades/audit.mjs [--off]        (--off: also the places left as surveyed, one a line)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GRADES, layGrades, tiledGrades, wallCells } from "../../../docs/street-grades.mjs";
import { layWalks, OWN_TURN, quarter, TURN } from "../../../docs/walk-turns.mjs";

const D = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../docs"), json = (f) => JSON.parse(fs.readFileSync(path.join(D, f), "utf8"));
const f = json("sf-corridor-terrain.json").frame, bin = fs.readFileSync(path.join(D, "sf-corridor-terrain.bin")), grid = new Int16Array(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));
const xy = ([lon, lat]) => [(lon - f.mid_lon) * f.metres_per_lon, -(lat - f.mid_lat) * f.metres_per_lat];
const survey = (x, z) => {
  const fx = (x - f.x0) / f.step_m - 0.5, fy = (-z - f.y0) / f.step_m - 0.5, c = Math.floor(fx), r = Math.floor(fy);
  if (c < 0 || r < 0 || c > f.cols - 2 || r > f.rows - 2) return NaN;
  const k = r * f.cols + c, u = fx - c, v = fy - r, q = [grid[k], grid[k + 1], grid[k + f.cols], grid[k + f.cols + 1]];
  return q.includes(f.nodata) ? NaN : f.base_m + ((q[0] * (1 - u) + q[1] * u) * (1 - v) + (q[2] * (1 - u) + q[3] * u) * v) / 100;
};
const at = (list, p) => { const v = list.filter(Number.isFinite).sort((a, b) => a - b); return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * p))] : NaN; };
const row = (name, list, unit = "cm", by = 100) => console.log(`  ${name.padEnd(46)} median ${(at(list, 0.5) * by).toFixed(1)}  90 % under ${(at(list, 0.9) * by).toFixed(1)}  99 % under ${(at(list, 0.99) * by).toFixed(1)} ${unit}`);

const ways = json("sf-corridor-3d.json").ways.filter((w) => w.kind === "street" && w.road_m > 0 && w.points?.length > 1 && !w.tunnel && !w.tunnel_kind && !w.tunnel_approach && !w.bridge && !w.layer && !w.service);
const streets = ways.map((w) => ({ points: w.points.map(xy), half: w.road_m / 2, walk: w.walk_m || w.walk_fallback_m, name: w.name }));
const walls = wallCells(json("sf-corridor-3d.json").ways.filter((w) => w.kind === "building" && w.points?.length > 3).map((w) => w.points.map(xy)));
const from = performance.now(), g = layGrades(streets, survey, GRADES, walls), ms = performance.now() - from, T = tiledGrades(g), R = g.report;
console.log(`${ways.length} ways, ${g.chains.length} streets, ${R.nodes} crossings, ${R.corners} kerb corners, laid in ${ms.toFixed(0)} ms`);
console.log(`left as surveyed: ${R.off.length} places off their street's line, ${R.apart.length} pairs of streets that do not meet`);
if (process.argv.includes("--off")) for (const o of R.off.sort((a, b) => Math.abs(b.off_m) - Math.abs(a.off_m))) console.log(`    ${o.name || "(no name)"} at ${o.x.toFixed(0)}, ${o.z.toFixed(0)}: ${o.off_m.toFixed(2)} m`);

const ground = (x, z) => T.at(x, z, survey(x, z)), miss = [], crown = [], bend = [[], []], kerb = [[], []], lean = [[], []], setback = [[], []];
for (const c of g.chains) {
  if (!c.ok) continue;
  for (let i = 2; i + 2 < c.n; i += 1) {
    if (c.half[i] < 3 || c.say[i] < 0.99) continue;
    miss.push(Math.abs(c.readC[i] - c.C[i])); crown.push(c.crown[i]);
    const place = (o, k = i) => [c.x[k] - c.tz[k] * o, c.z[k] + c.tx[k] * o], h = c.half[i];
    [survey, ground].forEach((y, q) => {
      // Before a house near the walk: the ground's slope from the walk's back to its wall.
      for (const [w, s] of [[0, 1], [1, -1]]) if (c.bench[w][i] > 1.2) { const b = h + c.walk[i], d = c.bench[w][i] - 0.4; setback[q].push(Math.abs(y(...place(s * (b + d))) - y(...place(s * b))) / d); }
      for (const s of [1, -1]) {
        // Along the kerb: how far a place is off the straight line between its neighbours, 2 m either side.
        const o = s * (h - 0.3); bend[q].push(Math.abs(y(...place(o)) - (y(...place(o, i - 1)) + y(...place(o, i + 1))) / 2));
        // The ground under the walk's edge against that under the road's, 0.4 m either side of the kerb: what is added to its height.
        kerb[q].push(Math.abs(y(...place(s * (h + 0.4))) - y(...place(s * (h - 0.4)))));
        // Across the walk: its fall to the street (- : away from it).
        if (c.walk[i] >= 2.6) lean[q].push((y(...place(s * (h + 2.2))) - y(...place(s * (h + 0.4)))) / 1.8);
      }
    });
  }
}
console.log("the streets");
row("the middle, off the survey", miss); row("the crown, over the two gutters", crown);
row("along the kerb, off its neighbours: surveyed", bend[0]); row("                                    graded", bend[1]);
row("ground across the kerb's line: surveyed", kerb[0]); row("                               graded", kerb[1]);
for (const [q, n] of [[0, "surveyed"], [1, "graded"]]) console.log(`  walks that fall to the street at 0.5 to 5 %: ${n.padEnd(9)} ${(100 * lean[q].filter((v) => v >= 0.005 && v <= 0.05).length / lean[q].filter(Number.isFinite).length).toFixed(0)} %`);

for (const [q, n] of [[0, "surveyed"], [1, "graded"]]) console.log(`  setbacks before a near house steeper than 1 in 12: ${n.padEnd(9)} ${(100 * setback[q].filter((v) => v > 1 / 12).length / setback[q].length).toFixed(1)} %`);

// The squares: each side of each block, its walk between the corners.
const met = new Map(), lines = [];
for (const w of ways) for (const p of w.points) met.set(p.join(), (met.get(p.join()) || 0) + 1);
for (const w of ways) {
  if (w.road_m <= 5) continue;
  const P = w.points.map(xy), h = w.road_m / 2, W = w.walk_m || w.walk_fallback_m || 3;
  for (let i = 0, j = 1; j < P.length; j += 1) {
    if (met.get(w.points[j].join()) < 2 && j < P.length - 1) continue;
    const Q = P.slice(i, j + 1), D2 = [0]; i = j;
    for (let k = 1; k < Q.length; k += 1) D2.push(D2[k - 1] + Math.hypot(Q[k][0] - Q[k - 1][0], Q[k][1] - Q[k - 1][1]));
    const L = D2.at(-1);
    if (L < 24) continue;
    const n = Math.max(1, Math.round((L - 18) / 5)), S = Array.from({ length: n + 1 }, (_, q) => { const s = 9 + (L - 18) * q / n; let k = 1; while (k + 1 < D2.length && D2[k] < s) k += 1; const l = D2[k] - D2[k - 1], t = (s - D2[k - 1]) / l, a = Q[k - 1], b = Q[k]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / l, (b[1] - a[1]) / l]; });
    for (const s of [1, -1]) { const e = (o) => S.map(([x, z, u, v]) => [x - v * o * s, z + u * o * s]), near = e(h), far = e(h + W); lines.push({ c: e(h + W / 2), left: s > 0 ? far : near, right: s > 0 ? near : far, street: s > 0 ? -1 : 1 }); }
  }
}
const bins = new Float64Array(90), ways90 = []; let total = 0;
for (const { c } of lines) for (let i = 1; i < c.length; i += 1) { const dx = c[i][0] - c[i - 1][0], dz = c[i][1] - c[i - 1][1], l = Math.hypot(dx, dz); bins[Math.floor(((Math.atan2(dz, dx) * 180 / Math.PI) % 90 + 90) % 90) % 90] += l; total += l; }
while (ways90.length < 8) { let b = -1; for (let i = 0; i < 90; i += 1) if (!ways90.some((p) => Math.min(Math.abs(p - i), 90 - Math.abs(p - i)) < 5) && (b < 0 || bins[i] > bins[b])) b = i; if (b < 0 || bins[b] < total * 0.02) break; ways90.push(b + 0.5); }
console.log(`the squares: ${lines.length} walks, ${(total / 1000).toFixed(0)} km`);
for (const [name, K] of [["as they were", TURN], ["graded", { ...OWN_TURN, height: ground }]]) {
  const { runs, turns } = layWalks(lines, ways90, K), off = [], drift = [], drawn = [];
  for (const r of runs) {
    const l = lines[r.line], E = l.street < 0 ? l.right : l.left, a = E[r.i0], b = E[r.i1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 8) continue;
    const e = Math.abs(quarter(r.F.way - Math.atan2(b[1] - a[1], b[0] - a[0]))); off.push(e * 180 / Math.PI); drift.push(Math.sin(e) * L); drawn.push(Math.abs(r.F.a));
  }
  console.log(`  ${name}: ${turns.length} triangles`); row("  a run's squares off its own kerb", off, "degrees", 1); row("  a row's way off its kerb by the run's end", drift);
}
