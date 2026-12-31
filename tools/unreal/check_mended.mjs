#!/usr/bin/env node
// A mended export (ground_mend.mjs) against the one it was made from, in numbers, before it goes to Unreal (docs/202):
//   node tools/unreal/check_mended.mjs <before> <after>
// Every piece has a material and whole numbers; no face of the ground is turned over or lies in a line; the manifest counts what
// is there; no two pieces share a name that did not before; the other files came along; and wherever there was ground to stand
// on outside a house there still is, no more than a step (RULES.level_m's paving comes up a kerb's height, a way out goes down one).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { Ground, housesFrom } from "./ground_mend.mjs";
import { readTile } from "./recut_squares.mjs";

const HOUSES = new URL("../../docs/sf-corridor-3d.json", import.meta.url).pathname, SOLID = /^(court|park:play_surface|road|walk|walk_narrow|kerb|terrain|tile|yard|park|plaza|front_walk|service_yard|neutral_ground|parking_lot|walk_underlay|walk_fill_underlay|median|transit_island|court|inferred:(paving|service|asphalt|grass|stairs))$/;
const [before, after] = process.argv.slice(2), base = (s) => String(s || "").split("|")[0]; let wrong = 0;
const say = (key, what, bad) => { if (bad) wrong += 1; console.log(`${bad ? "WRONG" : "ok   "} ${key} ${what}`); };
function look(file) {
  const { doc, data } = readTile(file), g = new Ground(), by = {}, names = new Map(), out = { materials: 0, broken: 0, thin: 0, up: {}, down: {}, by, names, g };
  for (const n of doc.nodes) { if (n.mesh === undefined) continue; names.set(n.name, (names.get(n.name) || 0) + 1);
    for (const p of doc.meshes[n.mesh].primitives) {
      const s = n.extras?.surface, P = data[p.attributes.POSITION], I = data[p.indices], count = P.length / 3; if (!doc.materials[p.material] || !s) out.materials += 1;
      for (const a of Object.values(p.attributes)) { const d = data[a]; if (doc.accessors[a].count !== count) out.broken += 1; for (let i = 0; i < d.length; i += 1) if (!Number.isFinite(d[i])) { out.broken += 1; break; } }
      by[s] = (by[s] || 0) + I.length / 3; const V = [], T = [], flat = SOLID.test(base(s)); if (flat) for (let i = 0; i < P.length; i += 3) V.push([P[i], P[i + 1], P[i + 2]]);
      for (let t = 0; t < I.length; t += 3) { if (I[t] >= count || I[t + 1] >= count || I[t + 2] >= count) { out.broken += 1; continue; } if (!flat) continue;
        const [a, b, c] = [V[I[t]], V[I[t + 1]], V[I[t + 2]]], ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), L = Math.hypot(nx, ny, nz);
        if (L < 1e-9) out.thin += 1; else if (Math.abs(ny) / L > 0.5) { const w = ny > 0 ? out.up : out.down; w[base(s)] = (w[base(s)] || 0) + L / 2; } T.push([I[t], I[t + 1], I[t + 2]]); }
      if (flat) g.add(base(s), { V, T, at: 0 });
    } }
  return out;
}
const was = JSON.parse(readFileSync(`${before}/manifest.json`)), is = JSON.parse(readFileSync(`${after}/manifest.json`));
for (const t of is.tiles) {
  const key = `${t.ix}:${t.iz}`, o = was.tiles.find((q) => q.ix === t.ix && q.iz === t.iz), A = look(`${before}/${o.file}`), B = look(`${after}/${t.file}`);
  say(key, `pieces without a material or surface ${B.materials}, with broken numbers ${B.broken} (before ${A.materials}, ${A.broken})`, B.materials > A.materials || B.broken > A.broken);
  say(key, `faces in a line ${B.thin} (before ${A.thin})`, B.thin > A.thin + 0.0005 * Object.values(B.by).reduce((a, b) => a + b, 0));
  const turned = Object.keys(B.up).concat(Object.keys(B.down)).filter((s, i, l) => l.indexOf(s) === i).map((s) => { const major = (A.up[s] || 0) >= (A.down[s] || 0) ? "down" : "up"; return [s, B[major][s] || 0, A[major][s] || 0]; }).filter(([, b, a]) => b > a * 1.6 + 2);
  say(key, `ground turned over: ${turned.map((q) => `${q[0]} ${q[1].toFixed(1)} m2 (before ${q[2].toFixed(1)})`).join(", ") || "none"}`, turned.length);
  const miscounted = Object.keys({ ...B.by, ...t.surfaces }).filter((s) => (t.surfaces[s] || 0) !== (B.by[s] || 0)); say(key, `counts that differ from the manifest: ${miscounted.join(", ") || "none"}`, miscounted.length);
  const twice = [...B.names].filter(([n, c]) => c > Math.max(1, A.names.get(n) || 0)).map(([n]) => n); say(key, `names used twice that were not: ${twice.join(", ") || "none"}`, twice.length);
  const inHouse = housesFrom(HOUSES, [t.x0 - 5, t.z0 - 5, t.x1 + 5, t.z1 + 5]), seen = {}, at = []; let spots = 0, lost = 0, moved = 0, pits = 0;
  for (let x = t.x0 + 0.25; x < t.x1; x += 0.5) for (let z = t.z0 + 0.25; z < t.z1; z += 0.5) { if (inHouse(x, z)) continue; const a = A.g.top(x, z, -100, 400); if (!a) continue; spots += 1; const b = B.g.top(x, z, -100, 400);
    if (!b) { lost += 1; at.push([x, z, a[1]]); continue; } const d = b[0] - a[0]; if (Math.abs(d) > 0.02) { moved += 1; const k = d > 0 ? "up" : "down"; (seen[k] ||= []).push(Math.abs(d)); if (Math.abs(d) > 0.45) { pits += 1; if (at.length < 6) at.push([x, z, a[1], +d.toFixed(2)]); } } }
  const mid = (l) => (l ? `${(l.length / 4).toFixed(0)} m2, most ${Math.max(...l).toFixed(2)} m` : "none");
  say(key, `ground to stand on: ${(spots / 4).toFixed(0)} m2 outside houses; gone ${lost / 4}; higher ${mid(seen.up)}; lower ${mid(seen.down)}; by over 0.45 m ${pits / 4} m2 ${at.length ? JSON.stringify(at.slice(0, 5)) : ""}`, lost > 4 || pits > 40);
}
const missing = readdirSync(before).filter((d) => !d.startsWith(".") && (!existsSync(`${after}/${d}`) || (d !== "manifest.json" && d !== "tiles" && !d.includes(".") && readdirSync(`${before}/${d}`).filter((f) => !f.startsWith(".")).length > readdirSync(`${after}/${d}`).length)));
say("all", `folders or files that did not come along: ${missing.join(", ") || "none"}`, missing.length && is.tiles.length === was.tiles.length);
console.log(wrong ? `${wrong} WRONG` : "ALL RIGHT"); process.exitCode = wrong ? 1 : 0;
