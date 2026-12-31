// house_faces.mjs <export> [ix:iz ...]: the houses that have a room or a door in a square's doors file, and whether walls and a roof are drawn for them, in that
// square or in another one of the folder (a house on a line goes whole to one square). Ends with 1 where one has none (docs/202: the Safeway, 30 December).
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { readTile } from "./recut_squares.mjs";

const HOUSE = /^(building|inferred_storefront|house|hero|roof|parapet)/, X = (p) => [(p[0] + 122.41975) * 87962.735, -(p[1] - 37.79775) * 111320];
const inside = (r, x, z) => { let q = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) q = !q; return q; };
const near = (r, x, z) => { let m = Infinity; for (let i = 0; i < r.length; i += 1) { const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(x - ax - dx * t, z - az - dz * t)); } return m; };
//: The share of a house's outline with a wall standing at it (looked at every metre), and of its inside with something lying over it. ``faces``: [[a, b, c]...].
export function covered(ring, faces) {
  const box = [0, 1].flatMap((k) => [Math.min(...ring.map((p) => p[k])) - 1.5, Math.max(...ring.map((p) => p[k])) + 1.5]), mine = faces.filter((f) => Math.max(...f.map((p) => p[0])) > box[0] && Math.min(...f.map((p) => p[0])) < box[1] && Math.max(...f.map((p) => p[2])) > box[2] && Math.min(...f.map((p) => p[2])) < box[3]);
  const plan = (f) => Math.abs((f[1][0] - f[0][0]) * (f[2][2] - f[0][2]) - (f[1][2] - f[0][2]) * (f[2][0] - f[0][0])) / 2, up = mine.filter((f) => plan(f) < 0.05 && Math.max(...f.map((p) => p[1])) - Math.min(...f.map((p) => p[1])) > 0.5), flat = mine.filter((f) => plan(f) >= 0.05);
  let all = 0, walls = 0; for (let i = 0; i < ring.length; i += 1) { const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let d = 0.5; d < L; d += 1) { const x = a[0] + (b[0] - a[0]) * d / L, z = a[1] + (b[1] - a[1]) * d / L; all += 1; if (up.some((f) => near(f.map((p) => [p[0], p[2]]), x, z) < 1.2)) walls += 1; } }
  let inner = 0, roof = 0; const s = Math.max(0.5, Math.sqrt((box[1] - box[0]) * (box[3] - box[2])) / 25); for (let x = box[0]; x < box[1]; x += s) for (let z = box[2]; z < box[3]; z += s) if (inside(ring, x, z)) { inner += 1; if (flat.some((f) => inside(f.map((p) => [p[0], p[2]]), x, z))) roof += 1; }
  return { walls: all ? walls / all : 1, roof: inner ? roof / inner : 1 };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [folder, ...only] = process.argv.slice(2), tiles = JSON.parse(readFileSync(`${folder}/manifest.json`)).tiles, rings = new Map(JSON.parse(readFileSync(new URL("../../docs/sf-corridor-3d.json", import.meta.url))).ways.filter((w) => w.kind === "building" && w.points?.length > 2).map((w) => [String(w.osm_id), w.points.map(X)])), faces = [];
  for (const t of tiles) { const { doc, data } = readTile(`${folder}/${t.file}`); for (const n of doc.nodes) if (n.mesh !== undefined && HOUSE.test(n.extras?.surface || "")) for (const p of doc.meshes[n.mesh].primitives) { if (p.indices === undefined) continue; const P = data[p.attributes.POSITION], I = data[p.indices]; for (let k = 0; k < I.length; k += 3) faces.push([0, 1, 2].map((q) => [P[I[k + q] * 3], P[I[k + q] * 3 + 1], P[I[k + q] * 3 + 2]])); } }
  let bad = 0, all = 0; for (const t of tiles) { const key = `${t.ix}:${t.iz}`, file = `${folder}/doors/tile_${t.ix}_${t.iz}.json`; if ((only.length && !only.includes(key)) || !existsSync(file)) continue; const d = JSON.parse(readFileSync(file)), ids = new Set([...Object.keys(d.rooms || {}), ...d.doors.map((q) => String(q.building))]);
    for (const id of ids) { const r = rings.get(id); if (!r) continue; all += 1; const c = covered(r, faces); if (c.walls < 0.8 || c.roof < 0.5) { bad += 1; const x = r.reduce((m, p) => m + p[0], 0) / r.length, z = r.reduce((m, p) => m + p[1], 0) / r.length; console.log(`OPEN ${key} ${id} at ${x.toFixed(0)},${z.toFixed(0)}: walls ${(c.walls * 100).toFixed(0)} %, roof ${(c.roof * 100).toFixed(0)} %`); } } }
  console.log(bad ? `${bad} of ${all} houses open (one on the folder's rim may be whole in a square outside it)` : `all ${all} houses have walls and a roof`); process.exit(bad ? 1 : 0);
}
