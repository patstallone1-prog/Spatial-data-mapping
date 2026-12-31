// The ground as the page draws it, for the sidecar's city: where the roadway is, where its kerbs
// run and which way they face, where a car may not stand at them (driveways, painted kerb) and the
// stalls painted in the car parks. The page gives its own city these from the world it has built
// (view.mjs setKerbside, setLots, Streets.calibrate); the sidecar builds no world, and without
// them every street was as wide as its lane count says, a car was put beside its middle line
// wherever that came -- on the pavement, behind a bus shelter -- and nobody on foot could tell the
// road from the walk (2026-12-22).
//
// And the lanes as they are painted (docs/city/drawn-nav.mjs, docs/137a): the page's cars drive on
// its lines, stop bars and crossings, not on the map's centre lines. Without them a car going
// straight on over an offset junction went from one street's guessed lane to the next's across two
// corners of the pavement (Chestnut Street, 2026-12-22).
//
// ``sampleGround`` runs in the page (tools/unreal/export_tiles.mjs --city-ground) and
// ``packGround`` writes what it found; ``readGround`` gives it back as the functions the city asks.

import { gunzipSync, gzipSync } from "node:zlib";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const GROUND_SCHEMA = "kerbside.live_ground/2";
export const GROUND_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "ground");
export const DEFAULT_GROUND = resolve(GROUND_DIR, "marina.json.gz");
//: A roadway sample's side (m), and how far apart kerb points are kept along a kerb (m).
export const ROAD_M = 0.5, KERB_M = 0.5;
//: Why a car may not stand at a kerb (the page's kerbParking), by number.
export const REASONS = [null, "driveway", "red kerb", "blue kerb", "yellow kerb (loading)", "white kerb (passengers)"];
//: A kerb runs the way asked for within this much (module 19 CURB_ALIGN_DEG).
const ALIGN = Math.cos((38 * Math.PI) / 180);
const CELL_M = 4;

//: The ground in ``box`` ([x0, z0, x1, z1], page metres), asked of the page: ``onRoad(x, z)``,
//: ``kerbAt(x, z, reach)`` -> {x, z, nx, nz}, ``parking(x, z, ax, az)`` -> why not, or null.
//: ``drawn``: the makings of the page's navigation map (module 30 ctx.drawnNav: ways, lines,
//: bikeBands, bars, crossings, walkAt, junctionAt), with ``islands`` (rings) and ``streets``
//: ([{id, halves, lane_blocks, parking_sides, lanes}]: how wide each is drawn, point by point).
export function sampleGround({ box, onRoad, kerbAt, parking, stalls = [], drawn = null }) {
  const [x0, z0, x1, z1] = box, w = Math.ceil((x1 - x0) / ROAD_M), h = Math.ceil((z1 - z0) / ROAD_M);
  const road = new Uint8Array(w * h), kerbs = [], seen = new Set();
  for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) road[j * w + i] = onRoad(x0 + (i + 0.5) * ROAD_M, z0 + (j + 0.5) * ROAD_M) ? 1 : 0;
  const ask = (x, z) => {
    const k = kerbAt(x, z, 1.2);
    // (Where the roadway stops: road a step in from it, none a step out.)
    if (!k || !onRoad(k.x - k.nx * 0.3, k.z - k.nz * 0.3) || onRoad(k.x + k.nx * 0.3, k.z + k.nz * 0.3)) return;
    const face = Math.round(Math.atan2(k.nz, k.nx) * 4), key = `${Math.round(k.x / KERB_M)}:${Math.round(k.z / KERB_M)}:${face}`;
    if (seen.has(key)) return;
    seen.add(key);
    kerbs.push({ x: k.x, z: k.z, nx: k.nx, nz: k.nz, why: Math.max(0, REASONS.indexOf(parking(k.x, k.z, -k.nz, k.nx) || null)) });
  };
  for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) {
    const here = road[j * w + i], x = x0 + (i + 0.5) * ROAD_M, z = z0 + (j + 0.5) * ROAD_M;
    if (i + 1 < w && road[j * w + i + 1] !== here) ask(x + ROAD_M / 2, z);
    if (j + 1 < h && road[(j + 1) * w + i] !== here) ask(x, z + ROAD_M / 2);
  }
  const inside = stalls.filter((q) => q.x >= x0 && q.x <= x1 && q.z >= z0 && q.z <= z1);
  return { box, w, h, road, kerbs, stalls: inside, drawn: drawn && clipDrawn(drawn, box, w, h) };
}

const cm = (v) => Math.round(v * 100) / 100;
//: What of the navigation map's makings is in the box, in centimetres; its two ground tests asked
//: every ROAD_M as the roadway's is.
function clipDrawn(d, [x0, z0, x1, z1], w, h) {
  const M = 30, inside = (x, z) => x > x0 - M && x < x1 + M && z > z0 - M && z < z1 + M;
  const raster = (ask) => { const out = new Uint8Array(w * h); if (ask) for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) out[j * w + i] = ask(x0 + (i + 0.5) * ROAD_M, z0 + (j + 0.5) * ROAD_M) ? 1 : 0; return out; };
  const flat = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v]));
  const ways = (d.ways || []).filter((q) => q.pts.some(([x, z]) => inside(x, z))), ids = new Set(ways.map((q) => String(q.id)));
  return {
    ways: ways.map((q) => ({ id: q.id, pts: q.pts.map(([x, z]) => [cm(x), cm(z)]), profile: flat(q.profile), oneway: q.oneway || 0 })),
    lines: (d.lines || []).map((q) => ({ kind: q.kind, xz: Array.from(q.xz, cm) })).filter((q) => q.xz.some((v, i) => i % 2 === 0 && inside(v, q.xz[i + 1]))),
    bikeBands: (d.bikeBands || []).filter((q) => inside(q.x, q.z)).map(flat), bars: (d.bars || []).filter((q) => inside(q.x, q.z)).map(flat),
    crossings: (d.crossings || []).filter((q) => inside(q.x, q.z)).map(flat),
    islands: (d.islands || []).filter((r) => r.some(([x, z]) => inside(x, z))).map((r) => r.map(([x, z]) => [cm(x), cm(z)])),
    streets: (d.streets || []).filter((q) => ids.has(String(q.id))).map((q) => ({ ...q, halves: q.halves?.map(cm) ?? null })),
    walk: raster(d.walkAt), junction: raster(d.junctionAt),
  };
}

const b64 = (typed) => Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength).toString("base64");

//: What ``sampleGround`` found, as the file the sidecar reads (a gzip of JSON).
export function packGround(g, { frame, page = null } = {}) {
  const packed = (flags) => { const bits = new Uint8Array(Math.ceil(flags.length / 8)); for (let i = 0; i < flags.length; i += 1) if (flags[i]) bits[i >> 3] |= 1 << (i & 7); return b64(bits); };
  const at = new Int32Array(g.kerbs.length * 2), face = new Int16Array(g.kerbs.length), why = new Uint8Array(g.kerbs.length);
  g.kerbs.forEach((k, i) => { at[i * 2] = Math.round((k.x - g.box[0]) * 100); at[i * 2 + 1] = Math.round((k.z - g.box[1]) * 100); face[i] = Math.round(Math.atan2(k.nz, k.nx) * 1e4); why[i] = k.why; });
  return gzipSync(Buffer.from(JSON.stringify({ schema: GROUND_SCHEMA, about: "The Marina's roadway, kerbs and parking as the page draws them; written by export_tiles.mjs --city-ground, read by server/live.",
    frame, page, box: g.box, road_m: ROAD_M, w: g.w, h: g.h, reasons: REASONS, road: packed(g.road), drawn: g.drawn ? { ...g.drawn, walk: packed(g.drawn.walk), junction: packed(g.drawn.junction) } : null, kerb_at: b64(at), kerb_face: b64(face), kerb_why: b64(why), stalls: g.stalls })), { level: 9, mtime: 0 });
}

//: The city's kerbside (fleet.mjs setKerbside) and its car park stalls from the file at ``path``, or from every one in it where it is a
//: folder (a block of the built city each: ground/, squares.mjs); null when there is none, or none made in ``frame``.
export function readGround(path = DEFAULT_GROUND, frame = null) {
  if (!path || !existsSync(path)) return null;
  const files = statSync(path).isDirectory() ? readdirSync(path).filter((f) => f.endsWith(".json.gz")).sort().map((f) => resolve(path, f)) : [path];
  const docs = files.map((file) => {
    const doc = JSON.parse(gunzipSync(readFileSync(file)).toString());
    if (doc.schema !== GROUND_SCHEMA) throw new Error(`${file} is not a ${GROUND_SCHEMA} file`);
    return doc;
  }).filter((doc) => !(frame && doc.frame && (Math.abs(doc.frame.mid_lon - frame.mid_lon) > 1e-6 || Math.abs(doc.frame.mid_lat - frame.mid_lat) > 1e-6)));
  if (!docs.length) return null;
  const typed = (T, text) => { const b = Buffer.from(text, "base64"); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
  const cells = new Map(), cellOf = (x, z) => (Math.floor(x / CELL_M) + 32768) * 65536 + Math.floor(z / CELL_M) + 32768;
  let n = 0;
  const blocks = docs.map((doc) => {
    const [x0, z0, x1, z1] = doc.box, { w, h, road_m: R } = doc, at = typed(Int32Array, doc.kerb_at), face = typed(Int16Array, doc.kerb_face), why = typed(Uint8Array, doc.kerb_why);
    for (let i = 0; i < face.length; i += 1) {
      const t = face[i] / 1e4, nx = Math.cos(t), nz = Math.sin(t), k = { x: x0 + at[i * 2] / 100, z: z0 + at[i * 2 + 1] / 100, nx, nz, ax: -nz, az: nx, why: why[i] }, key = cellOf(k.x, k.z);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(k);
    }
    n += face.length;
    return { x0, z0, x1, z1, w, h, R, road: typed(Uint8Array, doc.road), walk: doc.drawn ? typed(Uint8Array, doc.drawn.walk) : null, junction: doc.drawn ? typed(Uint8Array, doc.drawn.junction) : null };
  });
  //: (The block last asked is asked first: whoever asks, asks round one place.)
  let last = blocks[0];
  const blockAt = (x, z) => { if (x >= last.x0 && x < last.x1 && z >= last.z0 && z < last.z1) return last; for (const b of blocks) if (x >= b.x0 && x < b.x1 && z >= b.z0 && z < b.z1) return (last = b); return null; };
  const covers = (x, z) => blockAt(x, z) !== null;
  const each = (x, z, reach, fn) => {
    const span = Math.ceil(reach / CELL_M), key = cellOf(x, z);
    for (let i = -span; i <= span; i += 1) for (let j = -span; j <= span; j += 1) for (const k of cells.get(key + i * 65536 + j) || []) fn(k);
  };
  const kerbNear = (x, z, reach = 6, ax = null, az = null) => {
    if (!covers(x, z)) return null;
    const l = ax === null ? 1 : Math.hypot(ax, az) || 1;
    let best = null, gap = reach;
    each(x, z, reach, (k) => {
      if (ax !== null && Math.abs((k.ax * ax + k.az * az) / l) < ALIGN) return;
      const d = Math.hypot(k.x - x, k.z - z);
      if (d < gap) { gap = d; best = k; }
    });
    if (!best) return null;
    // (To the kerb's line beside the point asked for, not to the sample nearest it.)
    const s = Math.max(-KERB_M, Math.min(KERB_M, (x - best.x) * best.ax + (z - best.z) * best.az));
    return { x: best.x + best.ax * s, z: best.z + best.az * s, nx: best.nx, nz: best.nz, ax: best.ax, az: best.az };
  };
  const flagAt = (which) => (x, z) => { const b = blockAt(x, z); if (!b || !b[which]) return null; const i = Math.floor((z - b.z0) / b.R) * b.w + Math.floor((x - b.x0) / b.R); return i < b.w * b.h && Boolean(b[which][i >> 3] & (1 << (i & 7))); };
  // What two blocks both have (a street, a line of paint over their edge) is taken once.
  const drawn = docs.map((d) => d.drawn).filter(Boolean), once = (list, key) => (docs.length === 1 ? list : [...new Map(list.map((q) => [key(q), q])).values()]);
  const all = (name, key) => once(drawn.flatMap((d) => d[name] || []), key), spot = (q) => `${q.x},${q.z}`, onRoad = flagAt("road");
  return {
    covers, kerbs: n, stalls: docs.flatMap((d) => d.stalls || []), box: [0, 1, 2, 3].map((i) => (i < 2 ? Math.min : Math.max)(...docs.map((d) => d.box[i]))),
    //: The navigation map's makings (drawn-nav.mjs DrawnNav), the islands' rings, and each street as
    //: drawn by its id; null where the file has none.
    drawn: drawn.length ? { ways: all("ways", (q) => String(q.id)), lines: all("lines", (q) => `${q.kind} ${q.xz}`), bikeBands: all("bikeBands", spot), bars: all("bars", spot), crossings: all("crossings", spot),
      roadAt: onRoad, walkAt: flagAt("walk"), junctionAt: flagAt("junction") } : null,
    islands: all("islands", (r) => JSON.stringify(r)), streets: new Map(drawn.flatMap((d) => d.streets || []).map((q) => [String(q.id), q])),
    //: Null past the ground that was drawn: not known, not "no".
    onRoad,
    kerbAt: (x, z, ax = null, az = null) => kerbNear(x, z, 6, ax, az),
    kerbNear,
    //: Why a car of ``halfLen`` may not stand at (x, z) along (ax, az), or null (module 19 kerbParking).
    kerbParking: (x, z, ax, az, halfLen = 2.4, kind = null) => {
      let found = 0;
      each(x, z, halfLen + 1, (k) => {
        if (!k.why || Math.abs(k.ax * ax + k.az * az) < ALIGN) return;
        const dx = k.x - x, dz = k.z - z;
        if (Math.abs(dx * ax + dz * az) > halfLen || Math.abs(dx * az - dz * ax) > 1.2) return;
        if ((k.why === 4 && kind === "delivery") || (k.why === 5 && kind === "passenger")) return;
        if (!found || k.why < found) found = k.why;
      });
      return REASONS[found];
    },
  };
}
