// The hill under each landmark (docs/heroes.json, docs/162): where it came up through a yard, a terrace or the foot of a wall,
// it is let down out of sight. The city's ground is a grid of heights, two metres apart, measured with the real building
// there; a model has its own floors. Under the model nothing of the grid is seen, so it may lie as low as it must.
//
//   node tools/spawn-kit/hero_ground.mjs [--write]      writes ``ground`` ([[column, row, cm], ...]) for each hero, and
//                                                       ``floor_y``, the height its floor stood at on the ground as measured
// Run after place_heroes.py, which writes docs/heroes.json anew.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, THREE, modelLoader } from "../dev/raster.mjs";
import { fillLevels, fillPieces, layers } from "./hero_terraces.mjs";

//: The plan is looked at in cells this wide (m); the ground lies this far under what covers it; and a grid point under a
//: hero is no higher than the open ground within this reach of it, so that no bank leans out through a wall.
const CELL = 0.5, UNDER = 0.35, REACH = 6;
//: The page's ground mesh takes a point of the grid this far apart at the most (module 02 TERRAIN_MESH_STRIDE), corner to corner.
//: HEM: that many points of the grid beside a street stay as measured, for the same reason.
const STRIDE_M = 5.7, HEM = 2;
//: A surface looked down on (its normal's rise), and finishes that cover nothing: a tree's shade is not a floor.
const FACES_UP = 0.35, AIRY = /^hero:(leaf|glass|cloth|lamp)$/;

export function heightsOf(meta, bytes) {
  const f = meta.frame, cm = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + f.cols * f.rows * 2));
  const node = (c, r) => (c < 0 || r < 0 || c >= f.cols || r >= f.rows || cm[r * f.cols + c] === f.nodata ? NaN : f.base_m + cm[r * f.cols + c] / 100);
  const at = (x, z, get = node) => {
    const c = (x - f.x0) / f.step_m, r = (-z - f.y0) / f.step_m, i = Math.floor(c), j = Math.floor(r), u = c - i, v = r - j;
    return (get(i, j) * (1 - u) + get(i + 1, j) * u) * (1 - v) + (get(i, j + 1) * (1 - u) + get(i + 1, j + 1) * u) * v;
  };
  return { f, node, at };
}

//: What covers the ground, seen from above: "i,j" of a CELL to the highest surface there (m).
export function cover(scene, frame) {
  const top = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh || AIRY.test(o.material?.name || "")) return;
    const p = o.geometry.getAttribute("position"), ix = o.geometry.index, m = frame.clone().multiply(o.matrixWorld);
    for (let t = 0; t + 2 < (ix ? ix.count : p.count); t += 3) {
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, ix ? ix.getX(t + k) : t + k).applyMatrix4(m));
      n.subVectors(b, a).cross(e.subVectors(c, a)); if (Math.abs(n.y) < FACES_UP * n.length() || n.length() < 1e-9) continue;
      const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z); if (Math.abs(d) < 1e-9) continue;
      for (let i = Math.ceil(Math.min(a.x, b.x, c.x) / CELL); i * CELL <= Math.max(a.x, b.x, c.x); i += 1) for (let j = Math.ceil(Math.min(a.z, b.z, c.z) / CELL); j * CELL <= Math.max(a.z, b.z, c.z); j += 1) {
        const x = i * CELL - c.x, z = j * CELL - c.z, u = ((b.z - c.z) * x + (c.x - b.x) * z) / d, v = ((c.z - a.z) * x + (a.x - c.x) * z) / d;
        if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
        const y = u * a.y + v * b.y + (1 - u - v) * c.y, key = `${i},${j}`;
        if (!(top.get(key) >= y)) top.set(key, y);
      }
    }
  });
  return top;
}

//: The grid points to let down: [[column, row, cm over the grid's base]].
export function letDown(ground, top) {
  const { f, node } = ground, out = [], covered = new Map();
  const of = (c, r) => {
    const key = `${c},${r}`; if (covered.has(key)) return covered.get(key);
    // Covered: most of the square metre and a half about the point is, and the point: the open ground beside a wall stays as measured.
    const i = Math.round((f.x0 + c * f.step_m) / CELL), j = Math.round(-(f.y0 + r * f.step_m) / CELL); let low = top.has(`${i},${j}`) ? Infinity : null, n = 0;
    for (let u = -1; u <= 1 && low !== null; u += 1) for (let v = -1; v <= 1; v += 1) { const y = top.get(`${i + u},${j + v}`); if (y !== undefined) { low = Math.min(low, y); n += 1; } }
    if (n < 5) low = null;
    covered.set(key, low); return low;
  };
  const points = new Set([...top.keys()].map((k) => { const [i, j] = k.split(",").map(Number); return `${Math.round((i * CELL - f.x0) / f.step_m)},${Math.round((-j * CELL - f.y0) / f.step_m)}`; }));
  const reach = Math.ceil(REACH / f.step_m);
  // (Only near where the hill comes through: the rest of the ground under a hero is not seen, and is left alone.)
  const through = new Set();
  for (const [k, y] of top) {
    const [i, j] = k.split(",").map(Number); if (!(ground.at(i * CELL, j * CELL) > y - 0.05)) continue;
    const c = Math.round((i * CELL - f.x0) / f.step_m), r = Math.round((-j * CELL - f.y0) / f.step_m);
    for (let u = -reach; u <= reach; u += 1) for (let v = -reach; v <= reach; v += 1) through.add(`${c + u},${r + v}`);
  }
  for (const key of points) {
    if (!through.has(key)) continue;
    const [c, r] = key.split(",").map(Number), low = of(c, r), now = node(c, r); if (low === null || Number.isNaN(now)) continue;
    let y = Math.min(now, low - UNDER);
    for (let u = -reach; u <= reach; u += 1) for (let v = -reach; v <= reach; v += 1) if (Math.hypot(u, v) <= reach && of(c + u, r + v) === null) { const o = node(c + u, r + v); if (o < y) y = o; }
    if (y < now - 0.02) out.push([c, r, Math.round((y - f.base_m) * 100)]);
  }
  return out.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
}

//: The ground a hero leaves in the open, made even (the owner, 2026-12-25: lumps, and a hill that rose oddly at a landmark's foot).
//: ``get`` is the ground as let down. Within its outline, where the model has nothing, the old hill stood up between its floors
//: in spikes: it lies a hand under the floors beside it. Round it, a bump is taken off: what stands off the slope its own
//: neighbourhood makes by less than ``lump`` m. A slope, a bank and a step taller than that are the hill's own and stay, as does
//: every point ``kept`` (a street's, a flight of steps'). [[column, row, cm]].
export const EVEN = { band: 14, reach: 4, spread: 3.2, lump: 0.9, under: 0.12, floor: 3.5, near: 12, least: 0.03 };
export function evenGround(ground, top, rings, get, kept = () => false, K = EVEN) {
  const { f, node } = ground, out = [], key = (c, r) => `${c},${r}`, xs = [], zs = [];
  const covers = (c, r) => top.get(`${Math.round((f.x0 + c * f.step_m) / CELL)},${Math.round(-(f.y0 + r * f.step_m) / CELL)}`);
  for (const k of top.keys()) { const [i, j] = k.split(",").map(Number); xs.push(i * CELL); zs.push(j * CELL); }
  for (const ring of rings) for (const [x, z] of ring) { xs.push(x); zs.push(z); }
  if (!xs.length) return out;
  const low = (list) => list.reduce((a, b) => Math.min(a, b)), high = (list) => list.reduce((a, b) => Math.max(a, b)), n = Math.ceil(K.band / f.step_m);
  const c0 = Math.floor((low(xs) - f.x0) / f.step_m) - n, c1 = Math.ceil((high(xs) - f.x0) / f.step_m) + n;
  const r0 = Math.floor((-high(zs) - f.y0) / f.step_m) - n, r1 = Math.ceil((-low(zs) - f.y0) / f.step_m) + n;
  const inside = (x, z) => rings.some((ring) => { let is = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [a, b] = ring[i], [p, q] = ring[j]; if ((b > z) !== (q > z) && x < ((p - a) * (z - b)) / (q - b) + a) is = !is; } return is; });
  const under = new Map(), own = new Map(), floors = [];
  for (let c = c0; c <= c1; c += 1) for (let r = r0; r <= r1; r += 1) {
    const y = covers(c, r), now = get(c, r); if (Number.isNaN(now)) continue;
    if (y !== undefined) { under.set(key(c, r), y); if (y < node(c, r) + K.floor) floors.push([c, r, y]); }
    else if (inside(f.x0 + c * f.step_m, -(f.y0 + r * f.step_m))) own.set(key(c, r), now);
  }
  const made = new Map(), at = (c, r) => made.get(key(c, r)) ?? get(c, r);
  // In the outline: as high as the three nearest floors, or lower.
  for (const [k, now] of own) {
    const [c, r] = k.split(",").map(Number); if (kept(c, r)) continue;
    const near = floors.map(([p, q, y]) => [Math.hypot(p - c, q - r) * f.step_m, y]).filter(([d]) => d <= K.near).sort((a, b) => a[0] - b[0]).slice(0, 3);
    if (!near.length) continue;
    const y = near.reduce((t, [d, v]) => t + v / d, 0) / near.reduce((t, [d]) => t + 1 / d, 0) - K.under;
    if (y < now) made.set(k, y);
  }
  // A point hidden in a building, still as high as the hill, pulled the ground up into the yard beside it: wherever the ground
  // comes through a floor, the points about it that are the landmark's own go under that floor.
  for (const [k, y] of top) {
    const [i, j] = k.split(",").map(Number), x = i * CELL, z = j * CELL; if (!(ground.at(x, z, at) > y - 0.05)) continue;
    const c = Math.floor((x - f.x0) / f.step_m), r = Math.floor((-z - f.y0) / f.step_m);
    for (const [p, q] of [[c, r], [c + 1, r], [c, r + 1], [c + 1, r + 1]]) if ((under.has(key(p, q)) || own.has(key(p, q))) && at(p, q) > y - K.under) made.set(key(p, q), y - K.under);
  }
  // Outside: each open point against the plane of the open points about it, lumps among them counting for little.
  const open = (c, r) => !under.has(key(c, r)) && !own.has(key(c, r)) && !Number.isNaN(node(c, r)), outside = [];
  const edge = new Set([...under.keys(), ...own.keys()]);
  for (let c = c0; c <= c1; c += 1) for (let r = r0; r <= r1; r += 1) if (open(c, r) && !kept(c, r)) {
    let far = Infinity; for (let u = -n; u <= n; u += 1) for (let v = -n; v <= n; v += 1) if (edge.has(key(c + u, r + v))) far = Math.min(far, Math.hypot(u, v) * f.step_m);
    if (far <= K.band) outside.push([c, r, Math.min(1, (K.band - far) / (K.band / 2))]);
  }
  for (let pass = 0; pass < 2; pass += 1) {
    const next = [];
    for (const [c, r, share] of outside) {
      const here = at(c, r), points = [];
      for (let u = -K.reach; u <= K.reach; u += 1) for (let v = -K.reach; v <= K.reach; v += 1) if (Math.hypot(u, v) <= K.reach && open(c + u, r + v)) points.push([u, v, at(c + u, r + v), Math.exp(-((u * u + v * v) * f.step_m ** 2) / (2 * K.spread ** 2))]);
      if (points.length < 12) continue;
      let plane = null, weigh = points.map((p) => p[3]);
      for (let k = 0; k < 3; k += 1) {
        plane = fitPlane(points, weigh); if (!plane) break;
        weigh = points.map(([u, v, y, w]) => { const d = (y - plane[0] * u - plane[1] * v - plane[2]) / 0.35; return w / (1 + d * d); });
      }
      if (!plane) continue;
      const off = plane[2] - here; if (Math.abs(off) >= K.lump) continue;
      next.push([c, r, here + off * share * Math.min(1, (K.lump - Math.abs(off)) / (K.lump / 3))]);
    }
    for (const [c, r, y] of next) made.set(key(c, r), y);
  }
  for (const [k, y] of made) { const [c, r] = k.split(",").map(Number); if (Math.abs(y - get(c, r)) >= K.least) out.push([c, r, Math.round((y - f.base_m) * 100)]); }
  return out.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
}
function fitPlane(points, weigh) {
  let [a, b, c, d, e, n, p, q, s] = new Array(9).fill(0);
  points.forEach(([u, v, y], i) => { const w = weigh[i]; a += w * u * u; b += w * u * v; c += w * u; d += w * v * v; e += w * v; n += w; p += w * u * y; q += w * v * y; s += w * y; });
  const D = a * (d * n - e * e) - b * (b * n - e * c) + c * (b * e - d * c); if (Math.abs(D) < 1e-6) return null;
  return [(p * (d * n - e * e) - b * (q * n - e * s) + c * (q * e - d * s)) / D, (a * (q * n - e * s) - p * (b * n - e * c) + c * (b * s - q * c)) / D, (a * (d * s - q * e) - b * (b * s - q * c) + p * (b * e - d * c)) / D];
}

export function placed(hero, frame, y) {
  const x = (hero.at[0] - frame.mid_lon) * frame.metres_per_lon, z = -(hero.at[1] - frame.mid_lat) * frame.metres_per_lat;
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -hero.turn * Math.PI / 180), new THREE.Vector3(1, 1, 1));
}

async function main() {
  const file = resolve(ROOT, "docs/heroes.json"), list = JSON.parse(readFileSync(file)), load = modelLoader();
  const ground = heightsOf(JSON.parse(readFileSync(resolve(ROOT, "docs/sf-corridor-terrain.json"))), readFileSync(resolve(ROOT, "docs/sf-corridor-terrain.bin"))), f = ground.f;
  // A street and its pavement keep the ground they were measured on, and a mapped flight of steps its own.
  // (Not those of a terraced landmark: the page takes them out, its model has its own.)
  const hers = list.heroes.filter((h) => h.terraced).flatMap((h) => h.rings), inRing = (ring, [x, y]) => { let is = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) { const [a, b] = ring[i], [p, q] = ring[j]; if ((b > y) !== (q > y) && x < ((p - a) * (y - b)) / (q - b) + a) is = !is; } return is; };
  const ofHers = (points) => hers.some((ring) => points.filter((p) => inRing(ring, p)).length * 2 > points.length);
  const stairs = JSON.parse(readFileSync(resolve(ROOT, "docs/sf-corridor-stairs.json"))).stairs.filter((s) => !ofHers(s.points)).map((s) => ({ kind: "stairs", points: s.points }));
  const kept = new Set(), city = JSON.parse(readFileSync(resolve(ROOT, "docs/sf-corridor-3d.json")));
  for (const way of [...city.ways, ...stairs]) {
    const wide = way.kind === "street" ? (way.road_m || 9) / 2 + 3.5 : way.kind === "sidewalk" || way.kind === "crossing" ? 2 : way.kind === "stairs" ? 3 : 0; if (!wide) continue;
    const p = way.points.map(([lon, lat]) => [(lon - f.mid_lon) * f.metres_per_lon, (lat - f.mid_lat) * f.metres_per_lat]), n = Math.ceil(wide / f.step_m);
    for (let i = 1; i < p.length; i += 1) for (let d = 0, L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); d <= L + 1; d += 1) {
      const t = Math.min(1, d / (L || 1)), x = p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, y = p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t, c = Math.round((x - f.x0) / f.step_m), r = Math.round((y - f.y0) / f.step_m);
      for (let u = -n; u <= n; u += 1) for (let v = -n; v <= n; v += 1) if (Math.hypot(f.x0 + (c + u) * f.step_m - x, f.y0 + (r + v) * f.step_m - y) <= wide) kept.add(`${c + u},${r + v}`);
    }
  }
  // Another building stands on the ground it was given: under it and a step out from it.
  const gone = new Set(list.heroes.flatMap((h) => h.replaces || []).map(String));
  for (const way of city.ways) {
    if (way.kind !== "building" || gone.has(String(way.osm_id))) continue;
    const p = way.points.map(([lon, lat]) => [((lon - f.mid_lon) * f.metres_per_lon - f.x0) / f.step_m, ((lat - f.mid_lat) * f.metres_per_lat - f.y0) / f.step_m]), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
    for (let c = Math.floor(Math.min(...xs)); c <= Math.ceil(Math.max(...xs)); c += 1) for (let r = Math.floor(Math.min(...ys)); r <= Math.ceil(Math.max(...ys)); r += 1) kept.add(`${c},${r}`);
  }
  for (const hero of list.heroes) {
    delete hero.ground; delete hero.even; delete hero.floor_y; delete hero.fill; if (hero.drape) continue;
    const [fx, fz] = [(hero.front[0] - f.mid_lon) * f.metres_per_lon, -(hero.front[1] - f.mid_lat) * f.metres_per_lat];
    const floor = Number.isFinite(hero.level_y) ? hero.level_y : ground.at(fx, fz) + (hero.over_m || 0);
    // (A pier's shed stands on its own deck over the bay: no hill there.)
    const model = (await load(`city/models/heroes/${hero.id}.glb`)).scene, top = cover(model, placed(hero, f, floor));
    if (hero.terraced) {
      // The gaps between its floors, paved (hero_terraces.mjs); the ground goes under them as under every floor.
      const over = layers(model, placed(hero, f, floor)), cells = hero.rings.flat().map(([lon, lat]) => [(lon - f.mid_lon) * f.metres_per_lon / CELL, -(lat - f.mid_lat) * f.metres_per_lat / CELL]), xs = cells.map((p) => p[0]), zs = cells.map((p) => p[1]);
      const lonlat = (i, j) => [f.mid_lon + i * CELL / f.metres_per_lon, f.mid_lat - j * CELL / f.metres_per_lat], street = (i, j) => kept.has(`${Math.round((i * CELL - f.x0) / f.step_m)},${Math.round((-j * CELL - f.y0) / f.step_m)}`);
      const level = fillLevels(over, (i, j) => !top.has(`${i},${j}`) && !street(i, j) && hero.rings.some((ring) => inRing(ring, lonlat(i, j))), (x, z) => ground.at(x, z), [Math.floor(Math.min(...xs)), Math.ceil(Math.max(...xs)), Math.floor(Math.min(...zs)), Math.ceil(Math.max(...zs))], floor, top);
      hero.fill = fillPieces(over, level, floor);
      for (const [k, l] of level) top.set(k, l[0]);
      // (An open pavilion's roof hides no hill: the ground goes under the court there.)
      const court = [...level.values()].find((l) => Math.abs(l[0] - floor) <= 1.2)?.[0];
      for (const [k, list] of over) { const l = list.find((q) => Math.abs(q[0] - court) < 0.4); if (l && l[0] < top.get(k)) top.set(k, l[0]); }
      console.log(`${hero.id.padEnd(18)} paved between its floors: ${Math.round(level.size * CELL * CELL)} m2, ${hero.fill.pave.length} pieces, ${hero.fill.walls.length} walls`);
    }
    const down = hero.deck ? [] : letDown(ground, top);
    const through = [...top].filter(([k, y]) => { const [i, j] = k.split(",").map(Number); return ground.at(i * CELL, j * CELL) > y + 0.05; }).length;
    const cut = new Map(down.map(([c, r, cm]) => [`${c},${r}`, f.base_m + cm / 100])), get = (c, r) => cut.get(`${c},${r}`) ?? ground.node(c, r);
    const still = [...top].filter(([k, y]) => { const [i, j] = k.split(",").map(Number); return ground.at(i * CELL, j * CELL, get) > y + 0.05; }).length;
    const most = Math.max(0, ...down.map(([c, r, cm]) => ground.node(c, r) - f.base_m - cm / 100));
    console.log(`${hero.id.padEnd(18)} floor ${floor.toFixed(1).padStart(6)}  hill over it on ${String(Math.round(through * CELL * CELL)).padStart(5)} of ${String(Math.round(top.size * CELL * CELL)).padStart(6)} m2, after ${String(Math.round(still * CELL * CELL)).padStart(4)};  ${String(down.length).padStart(4)} points down, at most ${most.toFixed(1)} m`);
    const rings = hero.rings.map((ring) => ring.map(([lon, lat]) => [(lon - f.mid_lon) * f.metres_per_lon, -(lat - f.mid_lat) * f.metres_per_lat]));
    const before = new Map(cut);
    const even = hero.deck ? [] : evenGround(ground, top, rings, get, (c, r) => kept.has(`${c},${r}`));
    for (const [c, r, cm] of even) cut.set(`${c},${r}`, f.base_m + cm / 100);
    // Between paved floors nothing of the hill may show. The page draws the ground on every second point of the grid, so a slope
    // from one level to another cut across the lower floor: each point under a floor lies below every floor within a stride.
    // (And as far from a street or its pavement the ground stays as measured: a drop at the wall bent the pavement down with it.)
    if (hero.terraced || hero.stepped) {
      const hem = new Set(); for (const k of kept) { const [c, r] = k.split(",").map(Number); for (let u = -HEM; u <= HEM; u += 1) for (let v = -HEM; v <= HEM; v += 1) hem.add(`${c + u},${r + v}`); }
      for (const list of [down, even]) for (let q = list.length - 1; q >= 0; q -= 1) { const k = `${list[q][0]},${list[q][1]}`; if (hem.has(k)) { list.splice(q, 1); cut.delete(k); } }
      const lowest = new Map(), R = Math.ceil(STRIDE_M / CELL);
      for (const [k, y] of top) { const [i, j] = k.split(",").map(Number), c = Math.round((i * CELL - f.x0) / f.step_m), r = Math.round((-j * CELL - f.y0) / f.step_m), at = `${c},${r}`; if (!(lowest.get(at) <= y)) lowest.set(at, y); }
      const n = Math.ceil(R * CELL / f.step_m), at = new Map(even.map((e, q) => [`${e[0]},${e[1]}`, q]));
      for (const k of lowest.keys()) {
        if (hem.has(k)) continue; const [c, r] = k.split(",").map(Number); let low = Infinity;
        for (let u = -n; u <= n; u += 1) for (let v = -n; v <= n; v += 1) if (Math.hypot(u, v) * f.step_m <= STRIDE_M + 1) low = Math.min(low, lowest.get(`${c + u},${r + v}`) ?? Infinity);
        const y = low - 0.2; if (!(get(c, r) > y)) continue;
        cut.set(k, y); const row = [c, r, Math.round((y - f.base_m) * 100)]; if (at.has(k)) even[at.get(k)] = row; else { at.set(k, even.length); even.push(row); }
      }
    }
    const showing = [...top].filter(([k, y]) => { const [i, j] = k.split(",").map(Number); return ground.at(i * CELL, j * CELL, get) > y + 0.05; }).length;
    const moves = even.map(([c, r, cm]) => Math.abs(f.base_m + cm / 100 - (before.get(`${c},${r}`) ?? ground.node(c, r))));
    console.log(`${"".padEnd(18)} made even: ${even.length} points, ${moves.filter((m) => m > 0.25).length} by over 25 cm, at most ${Math.max(0, ...moves).toFixed(1)} m; hill still over a floor on ${Math.round(showing * CELL * CELL)} m2`);
    hero.floor_y = +floor.toFixed(3); if (down.length) hero.ground = down; if (even.length) hero.even = even;
  }
  list.ground_frame = { x0: f.x0, y0: f.y0, step_m: f.step_m, cols: f.cols, rows: f.rows };
  if (process.argv.includes("--write")) writeFileSync(file, JSON.stringify(list) + "\n");
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) await main();
