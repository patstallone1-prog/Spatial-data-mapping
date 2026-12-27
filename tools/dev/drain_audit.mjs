// The city's storm drains held to the rule (docs/183): node tools/dev/drain_audit.mjs <shapes folder> [tiles "ix:iz;..."]
// Counts, of the drains as drawn (corners.json.gz): on a ramp's kerb, before a driveway, on a crossing, within a
// corner's turn, within 3 m of another on the same side, and with no kerb. ``places``: where each kind is.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { inConvex, edgeDist } from "../../docs/crossing-ramps.mjs";

const HALF = 0.45, TURN_M = 3;
export function auditDrains(d, keep = () => true) {
  const out = { drains: 0, ramp: [], driveway: [], crossing: [], turn: [], pair: [], no_kerb: [] }, seen = [];
  for (const q of d.drains) {
    if (!keep(q.x, q.z)) continue;
    out.drains += 1;
    const say = (k) => out[k].push([q.x, q.z, q.form]);
    if (q.form === "round_grate" || q.form === "trench") continue;
    if (q.kerb === null) say("no_kerb");
    if (d.ramps.some((r) => Math.hypot(r.kerb[0] - q.x, r.kerb[1] - q.z) < 9 && (inConvex(q.x, q.z, r.shape) || edgeDist(q.x, q.z, r.shape) < HALF))) say("ramp");
    if (d.drops.some(([x, z, ox, oz, half]) => { const a = q.x - x, b = q.z - z; return Math.abs(-a * oz + b * ox) < half + HALF && Math.abs(a * ox + b * oz) < 1.2; })) say("driveway");
    if (d.crossings.some((c) => { const t = c.bearing * Math.PI / 180, a = q.x - c.x, b = q.z - c.z, along = Math.abs(a * Math.sin(t) - b * Math.cos(t)), across = Math.abs(a * Math.cos(t) + b * Math.sin(t)); return across < c.width / 2 + HALF && along < c.length / 2 + 0.6; })) say("crossing");
    if (d.corners.some((c) => c.turn < 150 && !c.island && Math.hypot(c.x - q.x, c.z - q.z) < TURN_M)) say("turn");
    if (seen.some((s) => Math.hypot(s.x - q.x, s.z - q.z) < 3)) say("pair");
    seen.push(q);
  }
  return out;
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const d = JSON.parse(gunzipSync(readFileSync(resolve(process.argv[2], "corners.json.gz")))), tiles = process.argv[3] ? new Set(process.argv[3].split(";")) : null;
  const got = auditDrains(d, (x, z) => !tiles || tiles.has(`${Math.floor(x / 250)}:${Math.floor(z / 250)}`));
  console.log(JSON.stringify(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, Array.isArray(v) ? v.length : v]))));
  for (const [k, v] of Object.entries(got)) if (Array.isArray(v) && v.length) console.log(k, JSON.stringify(v.slice(0, 5)));
}
