// What stands in the rooms as boxes, from tiles already exported: no new export for it (docs/193).
//
// A tile's rooms file keeps walls and floors ("room_structure") apart from what is furniture ("interior",
// "furnishing:..."), but its houses are merged by finish. They are told apart by the houses' outlines.
//
//   node tools/unreal/solids_from_tiles.mjs <out folder of an export> [ix:iz ...]
//
// writes <folder>/stands/tile_ix_iz.json: the tile's doors file with ``stands`` in it, as export_tiles.mjs has it, and its
// doors walked in at again where the tile itself is there too (check_doors.mjs: today's body and catalogue).
import { readFileSync, writeFileSync, mkdirSync, existsSync, openSync, readSync, closeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { roomSolids } from "./room_solids.mjs";
import { checkDoors, settle } from "./check_doors.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
//: A wall's outer face may stand this far over the outline (m); outlines are sorted into squares of this side (m).
const OVER_M = 0.35, SQUARE = 8;
//: What hangs from a ceiling or is a thing on a table is nobody's obstacle.
const LOOSE = /^furnishing:(ceiling_lamp|bottle)$/;

const insideRing = (ring, x, z) => { let s = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if ((b > z) !== (d > z) && x < ((c - a) * (z - b)) / (d - b) + a) s = !s; } return s; };
const awayFrom = (ring, x, z) => { let best = Infinity; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[j], [c, d] = ring[i], l = (c - a) ** 2 + (d - b) ** 2, t = l ? Math.max(0, Math.min(1, ((x - a) * (c - a) + (z - b) * (d - b)) / l)) : 0; best = Math.min(best, Math.hypot(x - a - t * (c - a), z - b - t * (d - b))); } return best; };

/** Whose a point is: its house's id, or null. ``rings``: Map(id -> [[x, z]]). */
export function owners(rings) {
  const squares = new Map(), key = (a, b) => `${a}:${b}`;
  for (const [id, ring] of rings) {
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]), lo = (v) => Math.floor((Math.min(...v) - OVER_M) / SQUARE), hi = (v) => Math.floor((Math.max(...v) + OVER_M) / SQUARE);
    for (let a = lo(xs); a <= hi(xs); a += 1) for (let b = lo(zs); b <= hi(zs); b += 1) { const k = key(a, b); if (!squares.has(k)) squares.set(k, []); squares.get(k).push(id); }
  }
  return (x, z) => {
    const near = squares.get(key(Math.floor(x / SQUARE), Math.floor(z / SQUARE))); if (!near) return null;
    for (const id of near) if (insideRing(rings.get(id), x, z)) return id;
    let best = OVER_M, whose = null;
    for (const id of near) { const d = awayFrom(rings.get(id), x, z); if (d < best) { best = d; whose = id; } }
    return whose;
  };
}

/** Every triangle of a tile's .glb: calls ``each(surface, seeThrough, nine numbers)``. */
export function trianglesOf(path, wanted, each) {
  const f = openSync(path, "r"), head = Buffer.alloc(20); readSync(f, head, 0, 20, 0);
  const size = head.readUInt32LE(12), text = Buffer.alloc(size); readSync(f, text, 0, size, 20);
  const g = JSON.parse(text.toString("utf8")), body = 28 + size;
  const get = (i, A, n) => { const a = g.accessors[i], v = g.bufferViews[a.bufferView], b = Buffer.alloc(a.count * n * A.BYTES_PER_ELEMENT); readSync(f, b, 0, b.length, body + (v.byteOffset || 0) + (a.byteOffset || 0)); return new A(b.buffer, b.byteOffset, a.count * n); };
  for (const node of g.nodes) {
    const surface = node.extras?.surface || node.name, see = String(node.extras?.material_key || "").split("|")[2] === "t";
    if (node.mesh === undefined || !wanted(surface, see)) continue;
    for (const p of g.meshes[node.mesh].primitives) {
      const at = get(p.attributes.POSITION, Float32Array, 3), kind = { 5123: Uint16Array, 5125: Uint32Array }[g.accessors[p.indices].componentType], index = get(p.indices, kind, 1);
      for (let k = 0; k + 2 < index.length; k += 3) { const t = []; for (let c = 0; c < 3; c += 1) { const q = index[k + c] * 3; t.push(at[q], at[q + 1], at[q + 2]); } each(surface, see, t); }
    }
  }
  closeSync(f);
}

/** A tile's doors judged again from the start. Returns how many are in each state, and why the shut ones are. */
export function judgeAgain(doors, tile, rooms, catalogue) {
  for (const d of doors.doors) { if (d.state === "no_way") d.state = "opens"; delete d.why; delete d.ramp; }
  const found = checkDoors(doors, tile, rooms, catalogue), why = {};
  for (const f of found) if (f.ok === false) why[f.why] = (why[f.why] || 0) + 1;
  return { states: settle(found), why };
}

/** ``stands`` of a tile: {id: {yaw, boxes, cleared?}}. ``doors``: its doors file. */
export function standsOf(path, doors, rings) {
  const whose = owners(new Map(Object.keys(doors.rooms).filter((id) => rings.has(id)).map((id) => [id, rings.get(id)]))), of = new Map();
  let lost = 0;
  trianglesOf(path, (s) => s === "room_structure" || s === "interior" || (s.startsWith("furnishing:") && !LOOSE.test(s)), (surface, _see, t) => {
    const id = whose((t[0] + t[3] + t[6]) / 3, (t[2] + t[5] + t[8]) / 3); if (id === null) { lost += 1; return; }
    if (!of.has(id)) of.set(id, { structure: [], furniture: [] });
    const list = of.get(id)[surface === "room_structure" ? "structure" : "furniture"]; for (const v of t) list.push(v);
  });
  const stands = {};
  for (const [id, { structure, furniture }] of of) {
    const hung = doors.doors.filter((d) => d.building === id && d.kind !== "gate" && d.into && d.state !== "at_grade").map((d) => ({ x: d.at[0], z: d.at[2], y: doors.rooms[id].floor, nx: d.into[0], nz: d.into[1] })), first = hung[0];
    const got = roomSolids({ structure, furniture, doors: hung, yaw: first ? Math.atan2(first.nx, -first.nz) : 0 });
    if (got.boxes.length) stands[id] = { yaw: got.yaw, boxes: got.boxes, ...(got.cleared ? { cleared: got.cleared } : {}) };
  }
  return { stands, lost };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [folder, ...only] = process.argv.slice(2), manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8")), F = manifest.frame;
  const rings = new Map();
  for (const w of JSON.parse(readFileSync(join(ROOT, "docs/sf-corridor-3d.json"), "utf8")).ways) if (w.kind === "building" && w.points?.length > 3) rings.set(String(w.osm_id), w.points.map(([lon, lat]) => [(lon - F.mid_lon) * F.metres_per_lon, -(lat - F.mid_lat) * F.metres_per_lat]));
  mkdirSync(join(folder, "stands"), { recursive: true });
  const catalogue = JSON.parse(readFileSync(join(ROOT, "docs/object-catalogue.json"), "utf8"));
  for (const { ix, iz } of manifest.tiles) {
    const rooms = join(folder, "rooms", `tile_${ix}_${iz}.glb`);
    if ((only.length && !only.includes(`${ix}:${iz}`)) || !existsSync(rooms)) continue;
    const from = performance.now(), doors = JSON.parse(readFileSync(join(folder, "doors", `tile_${ix}_${iz}.json`), "utf8")), { stands, lost } = standsOf(rooms, doors, rings), n = Object.values(stands).map((s) => s.boxes.length);
    const tile = join(folder, "tiles", `tile_${ix}_${iz}.glb`), before = doors.doors.filter((d) => d.state === "opens").length;
    const again = existsSync(tile) ? judgeAgain(doors, readFileSync(tile), readFileSync(rooms), catalogue) : null;
    writeFileSync(join(folder, "stands", `tile_${ix}_${iz}.json`), JSON.stringify({ ...doors, stands }));
    if (again) console.log(`${ix}:${iz}: doors that open ${before} -> ${again.states.opens || 0}; ${JSON.stringify(again.states)}; shut by ${JSON.stringify(again.why)}`);
    console.log(`${ix}:${iz}: ${n.length} of ${Object.keys(doors.rooms).length} houses, ${n.reduce((a, b) => a + b, 0)} boxes, at most ${Math.max(0, ...n)}; ${Object.values(stands).filter((s) => s.cleared).length} with a way opened; ${lost} triangles nobody's; ${Math.round((performance.now() - from) / 1000)} s`);
  }
}
