// Whether you could walk in at every door of an export, before Unreal is asked to try:
//   node --max-old-space-size=6000 tools/unreal/check_doors.mjs <export dir> [--tile ix:iz] [--list] [--write]
// For each door that opens (doors/tile_x_z.json) a walker the size of Unreal's (AKerbsideWalker: a
// capsule 0.24 m round, 1.75 m tall, that steps up 0.2 m) goes from the doorstep to a metre and a half
// inside, through everything the import makes solid. Says what stood in the way, by surface, and
// where there was no floor. The exporter runs it on each tile as it is written; ``--write`` settles
// the doors of an export made before it did.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cutDoorway, INNER_WAY, waysIn } from "./doors.mjs";
import { archetypeOf } from "./ground_layers.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const WALKER = { radius: 0.24, tall: 1.75, step: 0.2, slack: 0.03 };

//: A GLB's triangles by surface: [{surface, position: Float32Array, index}].
export function trianglesOf(buffer) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength), jsonLength = view.getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(buffer.subarray(20, 20 + jsonLength))), base = 20 + jsonLength + 8;
  const read = (i) => {
    const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView], at = base + (v.byteOffset || 0) + (a.byteOffset || 0);
    const Kind = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[a.componentType], n = a.count * (a.type === "VEC3" ? 3 : 1);
    return new Kind(buffer.buffer.slice(buffer.byteOffset + at, buffer.byteOffset + at + n * Kind.BYTES_PER_ELEMENT));
  };
  return gltf.meshes.flatMap((mesh) => mesh.primitives.map((p) => ({ surface: String(gltf.materials[p.material]?.name || mesh.name).split("|")[0].split("__k")[0].replace(/:geometry$/, ""), position: read(p.attributes.POSITION), index: read(p.indices) })));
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

//: The highest thing to stand on at (x, z), at ``under`` or lower.
function floorAt(near, x, z, under) {
  let y = -Infinity, surface = null;
  for (const t of near) { const h = heightAt(x, z, t.a, t.b, t.c); if (h !== null && h <= under && h > y) { y = h; surface = t.surface; } }
  return { y, surface };
}

//: The ramp nobody sees at a doorway higher over the pavement than a walker steps (a floor laid level
//: behind a door on a hill; a gate over a lower bed): the page sets you down on the floor, Unreal's
//: walker walks up it (AKerbsideDoors). {out: how far out it starts, y: the ground there, top}, or null.
export const RAMP = { out: 0.95, least: 0.16, most: 0.8 };
export function rampFor(door, near) {
  const top = door.kind === "gate" ? door.at[1] : door.floor, [nx, nz] = door.into;
  const ground = floorAt(near, door.at[0] - nx * RAMP.out, door.at[2] - nz * RAMP.out, Math.max(top, door.at[1]) + 0.3).y;
  const rise = top - ground;
  // (Steps of its own up to the sill: nothing to add where the sill is the floor.)
  const sill = floorAt(near, door.at[0] - nx * 0.45, door.at[2] - nz * 0.45, top + 0.3).y;
  if (!(rise > RAMP.least && rise <= RAMP.most) || top - sill <= RAMP.least) return null;
  return { out: RAMP.out, y: Math.round(ground * 1000) / 1000, top: Math.round(top * 1000) / 1000 };
}
const rampTriangles = (door, ramp) => {
  const [nx, nz] = door.into, [x, , z] = door.at, h = door.width / 2 + 0.2, p = (u, v, y) => [x + nx * u - nz * v, y, z + nz * u + nx * v];
  const a = p(-ramp.out, -h, ramp.y), b = p(-ramp.out, h, ramp.y), c = p(0.12, h, ramp.top), d = p(0.12, -h, ramp.top);
  return [{ surface: "ramp", a, b, c }, { surface: "ramp", a, b: c, c: d }];
};

//: One door walked in at. ``near``: [{surface, a, b, c}] about it. The walker starts on the doorstep and
//: goes wherever there is room to stand (a tenth of a metre at a time), up or down by a step at most:
//: in where it gets to the rooms' own floor, clear of the door (a gate: past it). Says else what
//: was in the way of the straightest try, the furthest in.
export function walkIn(door, near, W = WALKER) {
  const ramp = door.ramp === undefined ? rampFor(door, near) : door.ramp;
  if (ramp) near = [...near, ...rampTriangles(door, ramp)];
  const [nx, nz] = door.into, y0 = door.at[1], D = 0.1, gate = door.kind === "gate", enough = gate ? 0.6 : 0.75;
  const spot = (i, j) => [door.at[0] + nx * i * D - nz * j * D, door.at[2] + nz * i * D + nx * j * D];
  // What a walker standing at (i, j) came to from ``from``: {feet} or {why}.
  const stand = (i, j, from, first) => {
    const [x, z] = spot(i, j), { y: floor, surface } = floorAt(near, x, z, from + W.step + 0.01);
    if (floor < from - (first ? 1.2 : 0.5)) return { why: "no floor" };
    for (const t of near) {     // over a step's height and under the head, nearer than the walker is round
      if (t.surface === "ramp" || Math.min(t.a[1], t.b[1], t.c[1]) > floor + W.tall || Math.max(t.a[1], t.b[1], t.c[1]) < floor + W.step + 0.02) continue;
      for (let y = floor + W.radius + W.step; y <= floor + W.tall - W.radius + 1e-9; y += 0.12)
        if (pointTriangle2([x, y, z], t.a, t.b, t.c) < (W.radius - W.slack) ** 2) return { why: t.surface };
    }
    return { feet: floor, on: surface };
  };
  const seen = new Set(), queue = [];
  let best = { why: "nowhere to stand at the door", at: -0.8 };
  for (const j of [0, 1, -1, 2, -2, 3, -3]) {
    const got = stand(-7, j, gate ? y0 : Math.max(y0, door.floor ?? y0), true);   // (a gate stands on the walk; its house's floor may be a storey up)
    if (got.why) { if (!j) best = { why: got.why, at: -0.7 }; continue; }
    seen.add(`-7:${j}`); queue.push([-7, j, got.feet]);
  }
  while (queue.length) {
    const [i, j, feet] = queue.shift();
    for (const [di, dj] of [[1, 0], [0, 1], [0, -1], [-1, 0]]) {
      const a = i + di, b = j + dj, k = `${a}:${b}`;
      // (Through the doorway, not round it: outside, within its width.)
      if (seen.has(k) || a < -8 || a > 16 || Math.abs(b) > (a <= 1 ? door.width / 2 / D : 14)) continue;
      const got = stand(a, b, feet, false);
      if (got.why) { if (a * D > best.at) best = { why: got.why, at: +(a * D).toFixed(2) }; continue; }
      if (a * D >= enough - 1e-9 && (gate || got.on === "room_structure")) return { ok: true, why: got.on, at: +(a * D).toFixed(2), ramp };
      if (a * D >= enough && a * D > best.at) best = { why: `on ${got.on}, not its rooms' floor`, at: +(a * D).toFixed(2) };
      seen.add(k); queue.push([a, b, got.feet]);
    }
  }
  return { ok: false, ...best, ramp };
}

/**
 * The rooms' own walls opened for a street door nobody gets in at because of them: {ways, tris}, ``ways`` for cutDoorway and
 * ``tris`` (the rooms' structure, nine numbers a triangle) with them cut. No way where one walks in as it is, or not even then.
 */
export function openWays(tris, door) {
  const near = (list) => { const out = []; for (let t = 0; t + 9 <= list.length; t += 9) { const xs = [list[t], list[t + 3], list[t + 6]], zs = [list[t + 2], list[t + 5], list[t + 8]]; if (Math.min(...xs) < door.at[0] + 5 && Math.max(...xs) > door.at[0] - 5 && Math.min(...zs) < door.at[2] + 5 && Math.max(...zs) > door.at[2] - 5) out.push(...list.slice(t, t + 9)); } return out; };
  const walks = (list) => { const got = []; for (let t = 0; t < list.length; t += 9) got.push({ surface: "room_structure", a: list.slice(t, t + 3), b: list.slice(t + 3, t + 6), c: list.slice(t + 6, t + 9) }); return walkIn(door, got).ok; };
  const here = near(tris); if (walks(here)) return { ways: [], tris };
  const ways = waysIn(here, { x: door.at[0], y: door.floor, z: door.at[2], nx: door.into[0], nz: door.into[1] }), cut = (list) => ways.reduce((l, w) => cutDoorway(Float64Array.from(l), 3, w, { thick: INNER_WAY.thick / 2 + 0.02 }) || l, list);
  return ways.length && walks(cut(here)) ? { ways, tris: cut(tris) } : { ways: [], tris };
}

//: What was found, put on the doors themselves: one nobody gets in at stays shut (state no_way).
//: Returns how many are in each state.
export function settle(found) {
  const states = {};
  for (const { door, ok, why, ramp } of found) {
    if (ok === false) { door.state = "no_way"; door.why = why; }
    if (ok && ramp) door.ramp = ramp;
    states[door.state] = (states[door.state] || 0) + 1;
  }
  return states;
}
//: Every door of a tile (its doors file's ``data``) walked in at: [{door, ok, why, at, ramp}], ok null
//: for one shut anyway. ``glb``, ``rooms``: the tile's two files.
export function checkDoors(data, glb, rooms, catalogue, parts = [...trianglesOf(glb), ...(rooms ? trianglesOf(rooms).filter((p) => p.surface === "room_structure") : [])]) {
  const cell = 4, grid = new Map();
  const solid = (s) => {
    const a = catalogue.archetypes[archetypeOf(s, catalogue)];
    return a && a.collision.blocks.includes("character") && a.collision.source !== "host";
  };
  const wanted = new Set();
  for (const d of data.doors) for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) wanted.add(`${Math.floor(d.at[0] / cell) + i}:${Math.floor(d.at[2] / cell) + j}`);
  // (And the middle of every room at the door's floor: the hill must not come up through it.)
  const middles = Object.entries(data.rooms).flatMap(([id, r]) => r.lights.filter((l) => l[1] - r.floor < 3.2 && l[1] > r.floor).map((l) => ({ id, floor: r.floor, at: l })));
  for (const m of middles) wanted.add(`${Math.floor(m.at[0] / cell)}:${Math.floor(m.at[2] / cell)}`);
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
  for (const part of parts) if (part.surface === "room_structure" || solid(part.surface)) put(part);
  const through = new Map();
  for (const m of middles) for (const t of grid.get(`${Math.floor(m.at[0] / cell)}:${Math.floor(m.at[2] / cell)}`) || []) {
    if (!/^(terrain|yard|park|walk|kerb|road|canonical|building|roof)/.test(t.surface)) continue;
    const y = heightAt(m.at[0], m.at[2], t.a, t.b, t.c);
    if (y !== null && y > m.floor + 0.03 && y < m.at[1]) through.set(m.id, `${t.surface} ${(y - m.floor).toFixed(2)} m over its floor`);
  }
  return data.doors.map((d) => {
    if (d.state === "opens" && through.has(d.building)) return { door: d, ok: false, why: through.get(d.building).split(" ")[0] + " up through the floor", at: through.get(d.building) };
    if (d.state !== "opens") return { door: d, ok: null, why: d.state };
    const near = new Set();
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const t of grid.get(`${Math.floor(d.at[0] / cell) + i}:${Math.floor(d.at[2] / cell) + j}`) || [])
      if (Math.min(t.a[1], t.b[1], t.c[1]) < d.at[1] + 2.2 && Math.max(t.a[1], t.b[1], t.c[1]) > d.at[1] - 1) near.add(t);
    return { door: d, ...walkIn(d, [...near]) };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const dir = resolve(process.argv[2]), tileAt = process.argv.indexOf("--tile"), only = tileAt > 0 ? process.argv[tileAt + 1] : null;
  const named = resolve(dir, "manifest.json"), manifest = JSON.parse(readFileSync(existsSync(named) ? named : resolve(dir, "manifest.partial.json"), "utf8")), catalogue = JSON.parse(readFileSync(resolve(ROOT, "docs/object-catalogue.json"), "utf8"));
  const total = {};
  for (const tile of manifest.tiles) {
    if (only && `${tile.ix}:${tile.iz}` !== only) continue;
    if (!tile.doors) continue;
    const read = (part) => (part ? readFileSync(resolve(dir, part.file)) : null);
    const data = JSON.parse(read(tile.doors).toString("utf8")), got = checkDoors(data, read(tile), read(tile.rooms), catalogue), why = {};
    for (const g of got) {
      const k = g.ok === null ? `shut: ${g.why}` : g.ok ? `walked in (${g.door.kind})` : `blocked (${g.door.kind}): ${g.why}`;
      why[k] = (why[k] || 0) + 1; total[k] = (total[k] || 0) + 1;
      if (process.argv.includes("--list") && g.ok === false) console.log("   ", g.door.id, g.door.kind, g.why, `at ${g.at} m`, g.door.at.join(","));
    }
    if (process.argv.includes("--write")) {
      tile.doors.states = settle(got);
      const text = JSON.stringify(data);
      writeFileSync(resolve(dir, tile.doors.file), text);
      tile.doors.sha256 = createHash("sha256").update(text).digest("hex");
      tile.doors.leaves ||= Object.values(data.leaves).map((l) => l.file);
      writeFileSync(named, JSON.stringify(manifest, null, 1));
    }
    console.log(`${tile.ix}:${tile.iz}`, JSON.stringify(why));
  }
  console.log("all", JSON.stringify(total, null, 1));
}
