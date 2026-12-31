// line_heights.mjs <tile.glb> <its neighbour.glb> x|z <the line>: how the ground of two squares meets there, every half metre: the top of the same surface on either side.
import { pathToFileURL } from "node:url";
import { Ground, soupOf } from "./ground_mend.mjs";
import { readTile } from "./recut_squares.mjs";

const LOOKED = /^(road|walk|plaza|parking_lot|park|yard|terrain|inferred:(paving|service|asphalt|grass)|court)$/;
//: [[surface, along, one side's height, the other's]...] where they are more than ``most`` apart.
export function apart(a, b, axis, line, [from, to], most = 0.05) {
  const out = []; for (let t = from + 0.25; t < to; t += 0.5) { const at = (g, off, want) => (axis === "z" ? g.top(t, line + off, -1e3, 1e3, want) : g.top(line + off, t, -1e3, 1e3, want)), p = at(a[0], a[1] * 0.02), q = p && at(b[0], b[1] * 0.02, (s) => s === p[1]); if (p && q && Math.abs(p[0] - q[0]) > most) out.push([p[1], t, +p[0].toFixed(2), +q[0].toFixed(2)]); } return out;
}
export function groundOf(file) { const g = new Ground(); let sum = 0, n = 0; const box = [Infinity, Infinity, -Infinity, -Infinity]; for (const node of file.doc.nodes) if (node.mesh !== undefined) { const s = String(node.extras?.surface || "").split(/[@|]/)[0]; if (!LOOKED.test(s)) continue; for (const part of file.doc.meshes[node.mesh].primitives) { if (part.indices === undefined) continue; const soup = soupOf(file, part); g.add(s, soup); for (const r of soup.V) { const x = r[soup.at], z = r[soup.at + 2]; box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], z); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], z); sum += 1; n += 1; } } } return { g, box }; }
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [one, two, axis, at] = process.argv.slice(2), a = groundOf(readTile(one)), b = groundOf(readTile(two)), line = +at, k = axis === "z" ? 1 : 0, side = (r) => ((r.box[k] + r.box[k + 2]) / 2 > line ? 1 : -1), along = [Math.max(a.box[1 - k], b.box[1 - k]), Math.min(a.box[3 - k], b.box[3 - k])];
  const l = apart([a.g, side(a)], [b.g, side(b)], axis, line, along); console.log(`${axis} = ${at}: ${l.length ? `${l.length / 2} m with more than 5 cm between them: ${l.slice(0, 12).map((r) => r.join(" ")).join("; ")}` : "both sides meet"}`);
}
