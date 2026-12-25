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

//: The plan is looked at in cells this wide (m); the ground lies this far under what covers it; and a grid point under a
//: hero is no higher than the open ground within this reach of it, so that no bank leans out through a wall.
const CELL = 0.5, UNDER = 0.35, REACH = 6;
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

export function placed(hero, frame, y) {
  const x = (hero.at[0] - frame.mid_lon) * frame.metres_per_lon, z = -(hero.at[1] - frame.mid_lat) * frame.metres_per_lat;
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -hero.turn * Math.PI / 180), new THREE.Vector3(1, 1, 1));
}

async function main() {
  const file = resolve(ROOT, "docs/heroes.json"), list = JSON.parse(readFileSync(file)), load = modelLoader();
  const ground = heightsOf(JSON.parse(readFileSync(resolve(ROOT, "docs/sf-corridor-terrain.json"))), readFileSync(resolve(ROOT, "docs/sf-corridor-terrain.bin"))), f = ground.f;
  for (const hero of list.heroes) {
    delete hero.ground; delete hero.floor_y; if (hero.drape) continue;
    const [fx, fz] = [(hero.front[0] - f.mid_lon) * f.metres_per_lon, -(hero.front[1] - f.mid_lat) * f.metres_per_lat];
    const floor = Number.isFinite(hero.level_y) ? hero.level_y : ground.at(fx, fz) + (hero.over_m || 0);
    // (A pier's shed stands on its own deck over the bay: no hill there.)
    const top = cover((await load(`city/models/heroes/${hero.id}.glb`)).scene, placed(hero, f, floor)), down = hero.deck ? [] : letDown(ground, top);
    const through = [...top].filter(([k, y]) => { const [i, j] = k.split(",").map(Number); return ground.at(i * CELL, j * CELL) > y + 0.05; }).length;
    const cut = new Map(down.map(([c, r, cm]) => [`${c},${r}`, f.base_m + cm / 100])), get = (c, r) => cut.get(`${c},${r}`) ?? ground.node(c, r);
    const still = [...top].filter(([k, y]) => { const [i, j] = k.split(",").map(Number); return ground.at(i * CELL, j * CELL, get) > y + 0.05; }).length;
    const most = Math.max(0, ...down.map(([c, r, cm]) => ground.node(c, r) - f.base_m - cm / 100));
    console.log(`${hero.id.padEnd(18)} floor ${floor.toFixed(1).padStart(6)}  hill over it on ${String(Math.round(through * CELL * CELL)).padStart(5)} of ${String(Math.round(top.size * CELL * CELL)).padStart(6)} m2, after ${String(Math.round(still * CELL * CELL)).padStart(4)};  ${String(down.length).padStart(4)} points down, at most ${most.toFixed(1)} m`);
    hero.floor_y = +floor.toFixed(3); if (down.length) hero.ground = down;
  }
  list.ground_frame = { x0: f.x0, y0: f.y0, step_m: f.step_m, cols: f.cols, rows: f.rows };
  if (process.argv.includes("--write")) writeFileSync(file, JSON.stringify(list) + "\n");
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) await main();
