// Whether you could walk in at every door of an export, before Unreal is asked to try:
//   node --max-old-space-size=6000 tools/unreal/check_doors.mjs <export dir> [--tile ix:iz] [--list]
// For each door that opens (doors/tile_x_z.json) a walker the size of Unreal's (AKerbsideWalker: a
// capsule 0.32 m round, 1.75 m tall, that steps up 0.2 m) goes from the doorstep to a metre and a half
// inside, through everything the import makes solid. Says what stood in the way, by surface, and
// where there was no floor.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { archetypeOf } from "./ground_layers.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const WALKER = { radius: 0.32, tall: 1.75, step: 0.2, slack: 0.03 };

//: A GLB's triangles by surface: [{surface, position: Float32Array, index}].
export function trianglesOf(buffer) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength), jsonLength = view.getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(buffer.subarray(20, 20 + jsonLength))), base = 20 + jsonLength + 8;
  const read = (i) => {
    const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView], at = base + (v.byteOffset || 0) + (a.byteOffset || 0);
    const Kind = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[a.componentType], n = a.count * (a.type === "VEC3" ? 3 : 1);
    return new Kind(buffer.buffer.slice(buffer.byteOffset + at, buffer.byteOffset + at + n * Kind.BYTES_PER_ELEMENT));
  };
  return gltf.meshes.flatMap((mesh) => mesh.primitives.map((p) => ({ surface: String(gltf.materials[p.material]?.name || mesh.name).split("|")[0], position: read(p.attributes.POSITION), index: read(p.indices) })));
}

//: Squared distance from a point to a triangle (Ericson, Real-Time Collision Detection 5.1.5).
export function pointTriangle2(p, a, b, c) {
  const sub = (x, y) => [x[0] - y[0], x[1] - y[1], x[2] - y[2]], dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const to = (q) => { const d = sub(p, q); return dot(d, d); }, on = (q, d, t) => [q[0] + d[0] * t, q[1] + d[1] * t, q[2] + d[2] * t];
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return to(a);
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return to(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return to(on(a, ab, d1 / (d1 - d3)));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return to(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return to(on(a, ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return to(on(b, sub(c, b), (d4 - d3) / (d4 - d3 + d5 - d6)));
  const k = 1 / (va + vb + vc);
  return to([a[0] + ab[0] * vb * k + ac[0] * vc * k, a[1] + ab[1] * vb * k + ac[1] * vc * k, a[2] + ab[2] * vb * k + ac[2] * vc * k]);
}

//: The height a triangle is at (x, z), or null.
function heightAt(x, z, a, b, c) {
  const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  if (Math.abs(d) < 1e-10) return null;
  const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
  return u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6 ? u * a[1] + v * b[1] + (1 - u - v) * c[1] : null;
}

//: One door walked in at. ``near``: [{surface, a, b, c}] about it. The walker keeps to the middle of
//: the doorway, stepping up or down on whatever it stands on.
export function walkIn(door, near, W = WALKER) {
  const [x0, y0, z0] = door.at, [nx, nz] = door.into;
  let feet = null, last = "";
  const start = door.kind === "gate" ? -0.5 : -0.45, end = door.kind === "gate" ? 0.6 : 1.5;
  for (let s = start; s <= end + 1e-9; s += 0.15) {
    const x = x0 + nx * s, z = z0 + nz * s, from = feet ?? y0;
    let floor = -Infinity;
    for (const t of near) { const y = heightAt(x, z, t.a, t.b, t.c); if (y !== null && y <= from + W.step + 0.01 && y > floor) { floor = y; last = t.surface; } }
    if (floor < from - 0.5) return { ok: false, why: "no floor", at: +s.toFixed(2) };
    feet = floor;
    // What is over a step's height and under the head, nearer than the walker is round.
    for (const t of near) {
      if (Math.min(t.a[1], t.b[1], t.c[1]) > feet + W.tall || Math.max(t.a[1], t.b[1], t.c[1]) < feet + W.step + 0.02) continue;
      for (let y = feet + W.radius + W.step; y <= feet + W.tall - W.radius + 1e-9; y += 0.12)
        if (pointTriangle2([x, y, z], t.a, t.b, t.c) < (W.radius - W.slack) ** 2) return { ok: false, why: t.surface, at: +s.toFixed(2) };
    }
  }
  return { ok: true, why: last, at: end };
}

export function checkTile(dir, tile, catalogue) {
  if (!tile.doors) return [];
  const data = JSON.parse(readFileSync(resolve(dir, tile.doors.file), "utf8")), cell = 4, grid = new Map();
  const solid = (s) => {
    const a = catalogue.archetypes[archetypeOf(s.replace(/:geometry$/, ""), catalogue)];
    return a && a.collision.blocks.includes("character") && a.collision.source !== "host";
  };
  const wanted = new Set();
  for (const d of data.doors) for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) wanted.add(`${Math.floor(d.at[0] / cell) + i}:${Math.floor(d.at[2] / cell) + j}`);
  const put = (part) => {
    const { position: p, index: ix, surface } = part, at = (i) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
    for (let t = 0; t + 2 < ix.length; t += 3) {
      const a = at(ix[t]), b = at(ix[t + 1]), c = at(ix[t + 2]);
      const i0 = Math.floor(Math.min(a[0], b[0], c[0]) / cell), i1 = Math.floor(Math.max(a[0], b[0], c[0]) / cell), j0 = Math.floor(Math.min(a[2], b[2], c[2]) / cell), j1 = Math.floor(Math.max(a[2], b[2], c[2]) / cell);
      for (let i = i0; i <= i1; i += 1) for (let j = j0; j <= j1; j += 1) {
        const k = `${i}:${j}`; if (!wanted.has(k)) continue;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push({ surface, a, b, c });
      }
    }
  };
  for (const part of trianglesOf(readFileSync(resolve(dir, tile.file)))) if (solid(part.surface)) put(part);
  if (tile.rooms) for (const part of trianglesOf(readFileSync(resolve(dir, tile.rooms.file)))) if (part.surface === "room_structure") put(part);
  return data.doors.map((d) => {
    if (d.state !== "opens") return { door: d, ok: null, why: d.state };
    const near = new Set();
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const t of grid.get(`${Math.floor(d.at[0] / cell) + i}:${Math.floor(d.at[2] / cell) + j}`) || [])
      if (Math.min(t.a[1], t.b[1], t.c[1]) < d.at[1] + 2.2 && Math.max(t.a[1], t.b[1], t.c[1]) > d.at[1] - 1) near.add(t);
    return { door: d, ...walkIn(d, [...near]) };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const dir = resolve(process.argv[2]), tileAt = process.argv.indexOf("--tile"), only = tileAt > 0 ? process.argv[tileAt + 1] : null;
  const manifest = JSON.parse(readFileSync(resolve(dir, "manifest.json"), "utf8")), catalogue = JSON.parse(readFileSync(resolve(ROOT, "docs/object-catalogue.json"), "utf8"));
  const total = {};
  for (const tile of manifest.tiles) {
    if (only && `${tile.ix}:${tile.iz}` !== only) continue;
    const got = checkTile(dir, tile, catalogue), why = {};
    for (const g of got) {
      const k = g.ok === null ? `shut: ${g.why}` : g.ok ? `walked in (${g.door.kind})` : `blocked (${g.door.kind}): ${g.why}`;
      why[k] = (why[k] || 0) + 1; total[k] = (total[k] || 0) + 1;
      if (process.argv.includes("--list") && g.ok === false) console.log("   ", g.door.id, g.door.kind, g.why, `at ${g.at} m`, g.door.at.join(","));
    }
    console.log(`${tile.ix}:${tile.iz}`, JSON.stringify(why));
  }
  console.log("all", JSON.stringify(total, null, 1));
}
