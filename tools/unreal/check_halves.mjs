// check_halves.mjs <patch folder> <squares.json: { "ix:iz": "uncut tile" }>: a patch of house_halves.mjs, house by house (docs/202). Ends with 1 where one is wrong.
//   whole    walls and roof of the uncut export, of what the squares hold when cut at their lines, and of that with the patch
//   double   added faces that lie where a face of a square already lies
//   looks    material, picture and vertex colour of the added faces found on the standing half of the same house
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { covered } from "./house_faces.mjs";
import { HOUSE, houseAt, outline } from "./house_halves.mjs";
import { readTile } from "./recut_squares.mjs";

const [folder, list] = process.argv.slice(2), where = JSON.parse(readFileSync(list)), X = (p) => [(p[0] + 122.41975) * 87962.735, -(p[1] - 37.79775) * 111320], patch = JSON.parse(readFileSync(`${folder}/manifest.json`)).tiles;
const all = JSON.parse(readFileSync(new URL("../../docs/sf-corridor-3d.json", import.meta.url))).ways.filter((w) => w.kind === "building" && w.points?.length > 2).map((w) => [String(w.osm_id), outline(w.points.map(X))]);
//: Every house face of a tile near one of ``boxes``: { h, v: its three corners, look, s: surface }.
function faces(path, boxes) {
  const file = readTile(path), { doc, data } = file, out = [], hash = new Map(), pic = (m) => { const l = []; const walk = (o) => { for (const [k, v] of Object.entries(o || {})) if (v && typeof v === "object") { if (/Texture$/.test(k) && v.index !== undefined) { const i = doc.textures[v.index].source; if (!hash.has(i)) hash.set(i, createHash("sha1").update(file.view(doc.images[i].bufferView)).digest("hex").slice(0, 8)); l.push(hash.get(i)); } walk(v); } }; walk(m); return l.join("+"); };
  const bx = [Math.min(...boxes.map((b) => b[0])) - 4, Math.max(...boxes.map((b) => b[1])) + 4, Math.min(...boxes.map((b) => b[2])) - 4, Math.max(...boxes.map((b) => b[3])) + 4], rings = new Map(all.filter(([, h]) => h.b[1] > bx[0] && h.b[0] < bx[1] && h.b[3] > bx[2] && h.b[2] < bx[3]));
  for (const n of doc.nodes) { if (n.mesh === undefined || !HOUSE.test(n.extras?.surface || "")) continue; for (const p of doc.meshes[n.mesh].primitives) { if (p.indices === undefined) continue; const P = data[p.attributes.POSITION], C = data[p.attributes.COLOR_0], I = data[p.indices], w = C ? C.length / (P.length / 3) : 0, m = doc.materials?.[p.material], look = `${n.extras.surface} ${n.extras.material_key || ""} ${m?.name} ${pic(m)}`;
    for (let k = 0; k < I.length; k += 3) { const v = [0, 1, 2].map((q) => [P[I[k + q] * 3], P[I[k + q] * 3 + 1], P[I[k + q] * 3 + 2]]), x = (v[0][0] + v[1][0] + v[2][0]) / 3, z = (v[0][2] + v[1][2] + v[2][2]) / 3; if (!boxes.some((b) => x > b[0] - 2 && x < b[1] + 2 && z > b[2] - 2 && z < b[3] + 2)) continue; out.push({ h: houseAt(rings, x, z), v, x, z, look, s: n.extras.surface, c: C ? [...C.slice(I[k] * w, I[k] * w + 3)].map((q) => Math.round(q * (C instanceof Float32Array ? 100 : 1))).join() : "" }); } } }
  return out;
}
const added = new Map(); for (const t of patch) for (const f of faces(`${folder}/${t.file}`, [[t.x0 - 300, t.x1 + 300, t.z0 - 300, t.z1 + 300]])) { f.from = `${t.ix}:${t.iz}`; if (!added.has(f.h)) added.set(f.h, []); added.get(f.h).push(f); }
const rings = new Map(all), boxes = [...added.keys()].map((h) => rings.get(h).b), key = (f) => `${Math.floor(f.x)},${Math.floor(f.z)}`, area = (v) => { const u = [0, 1, 2].map((q) => v[1][q] - v[0][q]), w = [0, 1, 2].map((q) => v[2][q] - v[0][q]); return Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2; }, mid = (f) => (f.v[0][1] + f.v[1][1] + f.v[2][1]) / 3;
const stand = [], uncut = []; for (const [k, path] of Object.entries(where)) { const [ix, iz] = k.split(":").map(Number), near = boxes.filter((b) => b[1] > ix * 250 - 5 && b[0] < ix * 250 + 255 && b[3] > iz * 250 - 5 && b[2] < iz * 250 + 255); if (!near.length) continue; for (const f of faces(path, near)) { f.from = k; uncut.push(f); if (f.x >= ix * 250 && f.x < ix * 250 + 250 && f.z >= iz * 250 && f.z < iz * 250 + 250) stand.push(f); } }
const cells = new Map(); for (const f of stand) { const k = key(f); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(f); }
let bad = 0; for (const [h, L] of added) {
  const of = (F) => covered(rings.get(h).r, F.map((f) => f.v)), b = rings.get(h).b, near = (F) => F.filter((f) => f.x > b[0] - 2 && f.x < b[1] + 2 && f.z > b[2] - 2 && f.z < b[3] + 2 && !/^window|sign/.test(f.s)), S = near(stand), raw = of(near(uncut)), cut = of(S), now = of([...S, ...near(L)]), pc = (c) => `${Math.round(c.walls * 100)}/${Math.round(c.roof * 100)}`;
  let twice = 0; for (const f of L) { let hit = false; for (let i = -1; i <= 1 && !hit; i += 1) for (let j = -1; j <= 1 && !hit; j += 1) for (const g of cells.get(`${Math.floor(f.x) + i},${Math.floor(f.z) + j}`) || []) if (Math.hypot(f.x - g.x, f.z - g.z, mid(f) - mid(g)) < 0.02 && Math.abs(area(f.v) - area(g.v)) < 0.02 * area(f.v) + 1e-4) { hit = true; break; } if (hit) twice += 1; }
  const mine = stand.filter((f) => f.h === h && L[0].from === f.from), looks = new Set(mine.map((f) => f.look)), tints = new Set(mine.map((f) => `${f.s} ${f.c}`)), strange = L.filter((f) => !looks.has(f.look)), tint = L.filter((f) => !tints.has(`${f.s} ${f.c}`)), count = (F, g) => { const c = {}; for (const f of F) c[g(f)] = (c[g(f)] || 0) + 1; return JSON.stringify(c).slice(0, 260); };
  const outside = L.filter((f) => !(`${Math.floor(f.x / 250)}:${Math.floor(f.z / 250)}` in where)).length;
  const same = Math.round(now.walls * 100) >= Math.round(raw.walls * 100) && Math.round(now.roof * 100) >= Math.round(raw.roof * 100), ok = same && !twice && !outside; if (!ok) bad += 1;
  console.log(`${ok ? "ok   " : "WRONG"} ${h} from ${[...new Set(L.map((f) => f.from))]}: walls/roof raw ${pc(raw)} cut ${pc(cut)} now ${pc(now)}; ${L.length} added, ${twice} double, ${outside} outside our squares; other look ${strange.length}${strange.length ? ` ${count(strange, (f) => f.look)}` : ""}; other tint ${tint.length}${tint.length ? ` ${count(tint, (f) => `${f.s} ${f.c}`)}` : ""}`);
}
console.log(bad ? `${bad} WRONG` : `ALL ${added.size} RIGHT`); process.exit(bad ? 1 : 0);
