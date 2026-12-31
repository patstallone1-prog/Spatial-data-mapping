// mouth_heights.mjs <folder of a finished area, or a list of "before<tab>after" folders> <lot-mouths.json> [--all x,z]: whether the kerb is really down where a car park's way out
// crosses it, from the tiles, in Unreal's heights. Every half metre along the opening: the street before the kerb, the kerb's own edge, and the highest step, up or
// down, between two places 10 cm apart from there to a metre behind the walk. "down": the kerb no more than 3 cm over the street, "low": no more than 6, over 3 m of it. --all prints every line of the way out nearest to x,z.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { LIFTS_M } from "./check_layers.mjs";
import { Ground, soupOf } from "./ground_mend.mjs";
import { readTile } from "./recut_squares.mjs";

const STREET = /^(road|marking|crossing|bike|gutter|waterworks:gutter|median)/, UP = /^(walk|kerb|plaza|tactile|yard|park$|parking_|inferred:|front_walk|neutral|service_yard|road|marking|crossing|bike|gutter|waterworks:gutter|terrain)/, NO = /(underlay|_post|_rail|sign|fence|storefront|stairs|wheel_stop)/;
export const DOWN_M = 0.03, LOW_M = 0.06;
//: [{ u, street, kerb, over, step, what }...] along a way out ``m``: over is the kerb's height over the street, u the way along it from the middle.
export function kerbAlong(m, top, wide = 2) {
  const rows = []; for (let u = -m.w / 2 - wide; u <= m.w / 2 + wide + 1e-9; u += 0.5) {
    const at = (d) => top(m.x - m.oz * u + m.ox * d, m.z + m.ox * u + m.oz * d); let front = null; for (let d = -2; d < 1.6; d += 0.05) { const t = at(d); if (t && !STREET.test(t[1])) { front = d; break; } }
    if (front === null) { rows.push({ u, street: null }); continue; } const street = at(front - 0.06)?.[0] ?? null; let kerb = -Infinity, what = "", step = 0, where = 0, before = street;
    for (let d = front; d < front + m.depth + 1; d += 0.1) { const t = at(d); if (!t) continue; if (d < front + 0.12 && t[0] > kerb) [kerb, what] = t; if (before !== null && Math.abs(t[0] - before) > Math.abs(step)) { step = t[0] - before; where = d; } before = t[0]; }
    rows.push({ u, front, street, kerb, over: street === null ? null : kerb - street, step, where, what }); }
  return rows;
}
//: What of it is down: [from, to, its width] of the longest stretch.
export function downPart(rows, most = DOWN_M) { let best = [0, 0, 0], from = null; for (const r of [...rows, { over: 9 }]) { if (r.over !== null && r.over !== undefined && r.over <= most + 5e-4) { from ??= r.u; best = r.u - from + 0.5 > best[2] ? [from, r.u, r.u - from + 0.5] : best; } else from = null; } return best; }
export function topOf(file) { const g = new Ground(1); for (const node of file.doc.nodes) { if (node.mesh === undefined) continue; const s = String(node.extras?.surface || "").split(/[@|]/)[0]; if (!UP.test(s) || NO.test(s)) continue; for (const part of file.doc.meshes[node.mesh].primitives) { if (part.indices === undefined) continue; const soup = soupOf(file, part), up = LIFTS_M[s] || 0; if (up) for (const r of soup.V) r[soup.at + 1] += up; g.add(s, soup); } } return (x, z) => g.top(x, z, -1e3, 1e3); }
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), i = args.indexOf("--all"), one = i < 0 ? null : args.splice(i, 2)[1].split(",").map(Number), [from, list] = args, folders = statSync(from).isDirectory() ? [from] : readFileSync(from, "utf8").trim().split("\n").map((l) => resolve(dirname(from), l.split("\t")[1])), mouths = JSON.parse(readFileSync(list)).mouths, seen = new Set(); const count = {}; let all = 0, edges = 0;
  for (const f of folders) for (const t of JSON.parse(readFileSync(`${f}/manifest.json`)).tiles) {
    const mine = mouths.filter((m) => m.x >= t.ix * 250 && m.x < t.ix * 250 + 250 && m.z >= t.iz * 250 && m.z < t.iz * 250 + 250 && (!one || Math.hypot(m.x - one[0], m.z - one[1]) < 15) && !seen.has(m)); if (!mine.length || !existsSync(`${f}/${t.file}`)) continue; const top = topOf(readTile(`${f}/${t.file}`));
    for (const m of mine) { seen.add(m); all += 1; const rows = kerbAlong(m, top), d = downPart(rows), inner = rows.filter((r) => Math.abs(r.u) <= m.w / 2 - 0.5), part = downPart(rows, LOW_M), told = inner.filter((r) => r.over !== null && r.over !== undefined).length, grade = told < inner.length / 2 ? "no kerb found" : d[2] >= Math.min(3, m.w - 1) ? "down" : part[2] >= Math.min(3, m.w - 1) ? "low" : "HIGH"; count[grade] = (count[grade] || 0) + 1; const high = Math.max(...inner.map((r) => r.over ?? -9)), worst = inner.reduce((m, r) => (Math.abs(r.step || 0) > Math.abs(m.step || 0) ? r : m), inner[0]); edges += Math.abs(worst.step || 0) > 0.05;
      console.log(`${grade} ${t.ix}:${t.iz} ${m.x.toFixed(1)},${m.z.toFixed(1)} opening ${m.w} m; down over ${d[2]} m (${d[0]} to ${d[1]}); highest kerb inside ${(high * 100).toFixed(0)} cm, highest step ${((worst.step || 0) * 100).toFixed(0)} cm, ${(worst.where || 0).toFixed(1)} m in`);
      if (one) for (const r of rows) console.log(`  ${r.u.toFixed(1).padStart(5)}  ${(m.x - m.oz * r.u).toFixed(1)},${(m.z + m.ox * r.u).toFixed(1)}  street ${r.street?.toFixed(3)}  kerb ${r.kerb?.toFixed(3)} (${r.what}, from ${r.front?.toFixed(2)})  over ${((r.over ?? 0) * 100).toFixed(1)} cm  step ${((r.step || 0) * 100).toFixed(1)} cm at ${(r.where || 0).toFixed(1)}`); } }
  console.log(`${all} ways out: ${Object.entries(count).map(([k, n]) => `${n} ${k}`).join(", ")}; ${edges} have a step of more than 5 cm further in`);
}
