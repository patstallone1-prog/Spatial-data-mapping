// line_same.mjs <tile before> <tile after> <ix> <iz>: whether the walk's top on the four lines of a square stands where it stood (every 5 cm; a closing face in a gap there, with the old one still under it, is no move). Ends with 1 if not.
import { Ground } from "./ground_mend.mjs";
import { readTile } from "./recut_squares.mjs";
import { walksOf } from "./walk_gaps.mjs";
const [a, b, ix, iz] = process.argv.slice(2), top = (f) => { const g = new Ground(0.5); for (const s of walksOf(readTile(f))) g.add("walk", s); return g; }, A = top(a), B = top(b), x0 = ix * 250, z0 = iz * 250; let n = 0, off = 0, most = 0;
for (let t = 0.025; t < 250; t += 0.05) for (const [x, z] of [[x0 + 0.001, z0 + t], [x0 + 249.999, z0 + t], [x0 + t, z0 + 0.001], [x0 + t, z0 + 249.999]]) { const p = A.top(x, z, -1e3, 1e3), q = B.top(x, z, -1e3, 1e3); if (!p) continue; n += 1; const d = p && q ? Math.abs(p[0] - q[0]) : 9; if (d > 0.001 && !B.top(x, z, p[0] - 0.001, p[0] + 0.001)) { off += 1; most = Math.max(most, d); } }
console.log(`line of ${ix}:${iz}: ${n} places, ${off} moved${off ? `, up to ${most.toFixed(3)} m` : ""}`); process.exit(off ? 1 : 0);
