// Compare a new tile export with a baseline: quality (z-fighting left in Unreal's main pass) and
// load (bytes, meshes, triangles drawn), tile by tile, and fail when the new one is worse.
//
//   node tools/unreal/compare_exports.mjs <baseline manifest.json> <new manifest.json> [--json out.json] [--allow-added]
//
// --allow-added: surfaces the baseline did not export at all (a layer it missed) are listed as
// added, with their triangles, meshes and bytes, and the load checks are made without them;
// without it a new surface fails.
//
// Checks, for every tile both exports have:
//   * geometry is kept: every surface other than paint has exactly the baseline's triangles, and
//     paint plus its "<paint>:geometry" remainder has them too (nothing dropped or invented);
//   * quality: the main-pass coplanar area (surfaces within 2 cm of each other, which fight) is
//     no larger than the baseline's -- the baseline drew every layer in the main pass;
//   * load: bytes within LIMIT.bytes of the baseline, meshes (draw calls) within LIMIT.meshes,
//     and triangles drawn in the main pass no more than the baseline's.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { auditManifest } from "./audit_tiles.mjs";
import { GEOMETRY_SUFFIX } from "./ground_layers.mjs";

export const LIMIT = { bytes: 1.25, meshes: 1.25 };

export function compareTiles(base, next, roles, { allowAdded = false } = {}) {
  const byFile = new Map(base.map((t) => [t.file, t]));
  const tiles = [], failures = [];
  for (const n of next) {
    const b = byFile.get(n.file);
    if (!b) continue;
    const paint = (s) => roles[s]?.layer === "paint" || s.endsWith(GEOMETRY_SUFFIX);
    const origin = (s) => (s.endsWith(GEOMETRY_SUFFIX) ? s.slice(0, -GEOMETRY_SUFFIX.length) : s);
    const kept = {};
    for (const [s, v] of Object.entries(n.surfaces)) kept[origin(s)] = (kept[origin(s)] || 0) + v.triangles;
    for (const [s, v] of Object.entries(b.surfaces)) {
      if ((kept[s] || 0) !== v.triangles)
        failures.push(`${n.file}: ${s} has ${kept[s] || 0} triangles, baseline ${v.triangles}`);
    }
    const added = {};
    for (const s of Object.keys(kept)) {
      if (b.surfaces[s]) continue;
      if (!allowAdded) { failures.push(`${n.file}: new surface ${s}`); continue; }
      for (const [name, v] of Object.entries(n.surfaces)) if (origin(name) === s) {
        const a = added[s] || (added[s] = { triangles: 0, meshes: 0, bytes: 0 });
        a.triangles += v.triangles; a.meshes += v.meshes || 0; a.bytes += v.bytes || 0;
      }
    }
    const extra = (key) => Object.values(added).reduce((sum, a) => sum + a[key], 0);
    const rvtOnly = Object.entries(n.surfaces).filter(([s]) => roles[s]?.layer === "paint").reduce((sum, [, v]) => sum + v.triangles, 0);
    const row = {
      file: n.file,
      bytes: [b.bytes, n.bytes], meshes: [b.meshes, n.meshes],
      main_pass_triangles: [b.triangles, n.triangles - rvtOnly - extra("triangles")], rvt_only_triangles: rvtOnly,
      added_surfaces: added, added_totals: { triangles: extra("triangles"), meshes: extra("meshes"), bytes: extra("bytes") },
      coplanar_risk_m2: [b.coplanar?.risk_m2 ?? null, n.coplanar?.risk_m2 ?? null],
      coplanar_resolved_by_rvt_m2: n.coplanar?.resolved_m2 ?? null,
      worst_remaining: n.coplanar?.top?.filter((p) => !p.resolved_by_rvt).slice(0, 5) ?? [],
      paint_surfaces: Object.keys(n.surfaces).filter(paint),
    };
    const bytes = n.bytes - extra("bytes"), meshes = n.meshes - extra("meshes");
    if (bytes > b.bytes * LIMIT.bytes) failures.push(`${n.file}: ${bytes} bytes, over ${LIMIT.bytes}x baseline ${b.bytes}`);
    if (meshes > Math.ceil(b.meshes * LIMIT.meshes)) failures.push(`${n.file}: ${n.meshes} meshes, over ${LIMIT.meshes}x baseline ${b.meshes}`);
    if (row.main_pass_triangles[1] > row.main_pass_triangles[0]) failures.push(`${n.file}: more triangles in the main pass than the baseline`);
    if (row.coplanar_risk_m2[0] !== null && row.coplanar_risk_m2[1] > row.coplanar_risk_m2[0] + 1e-6)
      failures.push(`${n.file}: coplanar risk ${row.coplanar_risk_m2[1]} m2 over baseline ${row.coplanar_risk_m2[0]} m2`);
    tiles.push(row);
  }
  if (!tiles.length) failures.push("no tile in both exports");
  return { tiles, failures };
}

async function main() {
  const [basePath, nextPath] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const out = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;
  const { readFileSync } = await import("node:fs");
  const roles = JSON.parse(readFileSync(nextPath, "utf8")).ground_layers?.surfaces || {};
  const result = compareTiles(await auditManifest(basePath), await auditManifest(nextPath), roles,
                              { allowAdded: process.argv.includes("--allow-added") });
  const sum = (key, i) => result.tiles.reduce((s, t) => s + (Array.isArray(t[key]) ? t[key][i] : t[key]), 0);
  result.totals = {
    bytes: [sum("bytes", 0), sum("bytes", 1)], meshes: [sum("meshes", 0), sum("meshes", 1)],
    main_pass_triangles: [sum("main_pass_triangles", 0), sum("main_pass_triangles", 1)],
    coplanar_risk_m2: [+sum("coplanar_risk_m2", 0).toFixed(3), +sum("coplanar_risk_m2", 1).toFixed(3)],
  };
  if (out) writeFileSync(out, JSON.stringify(result, null, 1));
  console.log(JSON.stringify({ totals: result.totals, failures: result.failures, tiles: result.tiles.length }, null, 1));
  if (result.failures.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e) => { console.error(e); process.exitCode = 1; });
}
