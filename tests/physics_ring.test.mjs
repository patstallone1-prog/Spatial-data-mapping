// The browser's moving-body ring (docs/city/physics-ring.mjs) against the shared scenarios
// (docs/city/physics-scenarios.json, docs/89 P-6): slides go their friction distance, pushes
// chain, walls and fixed posts stop things, a high blow tips a tall case.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { RING, createPhysicsRing, rectOf, slideSpeed, tipSpeed } from "../docs/city/physics-ring.mjs";
import { loadJolt } from "../docs/city/physics-jolt.mjs";

const S = JSON.parse(readFileSync(new URL("../docs/city/physics-scenarios.json", import.meta.url), "utf8"));
const SOLVER = globalThis.__SOLVER || await loadJolt(new URL("../docs/vendor/jolt-physics-1.1.2/jolt-physics.mjs", import.meta.url).href);

function run(sc) {
  const scene = new THREE.Group(), holders = new Map();
  for (const t of sc.things) if (!t.fixed) { const o = new THREE.Object3D(); o.position.set(t.x, 0, t.z); scene.add(o); holders.set(t.key, o); }
  scene.updateMatrixWorld(true);
  let settled = [];
  const ring = createPhysicsRing(SOLVER, THREE, {
    ground: () => 0,
    walls: () => sc.walls || [],
    solids: () => sc.things.map((t) => (t.fixed ? { key: t.key, pts: t.fixed, low: 0, high: t.high } : { key: t.key, movable: { object: holders.get(t.key), box: t.box, kg: t.kg, mu: t.mu } })),
    onSettle: (out) => { settled = out; },
  });
  const t = sc.things.find((x) => x.key === sc.push.key);
  const speed = sc.push.slide_m ? slideSpeed(sc.push.slide_m, t.mu ?? RING.mu) : 0;
  ring.push({ key: t.key, x: t.x, z: t.z, movable: { object: holders.get(t.key), box: t.box, kg: t.kg, mu: t.mu } }, { ux: sc.push.ux, uz: sc.push.uz, speed, tip: Boolean(sc.push.tip) });
  for (let i = 0; i < 600 && ring.active; i += 1) ring.step(1 / 60);
  return { ring, settled: new Map(settled.map((s) => [s.key, s])), holders };
}

for (const sc of S.scenarios) {
  test(`scenario: ${sc.name}`, () => {
    const { ring, settled, holders } = run(sc);
    assert.equal(ring.active, false, "the ring lets go once everything is at rest");
    for (const [key, want] of Object.entries(sc.expect)) {
      const got = settled.get(key) || { moved_m: 0, tilt_deg: 0 };
      if (want.moved_m) assert.ok(got.moved_m >= want.moved_m[0] && got.moved_m <= want.moved_m[1], `${key} moved ${got.moved_m.toFixed(2)} m, wanted ${want.moved_m}`);
      if (want.tilt_deg) assert.ok(got.tilt_deg >= want.tilt_deg[0] && got.tilt_deg <= want.tilt_deg[1], `${key} tilted ${got.tilt_deg.toFixed(0)} deg, wanted ${want.tilt_deg}`);
      if (got.moved_m > 0.05) assert.ok(Math.abs(holders.get(key).position.x - got.pose.x) < 1e-3 || Math.abs(holders.get(key).position.z - got.pose.z) < 1e-3, "the holder is put where the body is");
    }
  });
}

test("the ring's laws: a slide speed for a distance, a tip speed for a shape", () => {
  assert.ok(Math.abs(slideSpeed(1, 0.5) - Math.sqrt(9.81)) < 1e-9);
  assert.ok(tipSpeed(1.9, 0.3) > 0 && tipSpeed(1.9, 0.3) < tipSpeed(0.6, 0.6) * 3);
  assert.equal(RING.hz, 30); assert.equal(RING.max_static, 2000); assert.equal(RING.max_dynamic, 100);
});

test("a full ring of fixed things steps inside the frame budget", () => {
  const scene = new THREE.Group(), things = [];
  for (let i = 0; i < 60; i += 1) { const o = new THREE.Object3D(); o.position.set((i % 10) * 0.8 - 4, 0, Math.floor(i / 10) * 0.8 - 2.4); scene.add(o); things.push({ key: `m${i}`, movable: { object: o, box: [-0.25, 0, -0.25, 0.25, 0.5, 0.25], kg: 8 } }); }
  for (let i = 0; i < 1900; i += 1) { const x = (i % 50) * 0.32 - 8, z = Math.floor(i / 50) * 0.42 - 8; things.push({ key: `f${i}`, pts: [x, z, x + 0.1, z, x + 0.1, z + 0.1, x, z + 0.1], low: 0, high: 1 }); }
  scene.updateMatrixWorld(true);
  // Building the ring (once per push far from the last) is a hitch the walker may feel: kept short.
  // (The best of three: the first build also pays for warming the engine, and a shared CI runner
  // stalls now and then.)
  let ring, built = Infinity;
  for (let k = 0; k < 3; k += 1) {
    ring = createPhysicsRing(SOLVER, THREE, { ground: () => 0, solids: () => things });
    const b0 = performance.now();
    ring.push({ key: "m0", x: things[0].movable.object.position.x, z: things[0].movable.object.position.z, movable: things[0].movable }, { ux: 1, uz: 0, speed: 3 });
    built = Math.min(built, performance.now() - b0);
    if (k < 2) ring.clear();
  }
  assert.ok(built < 40, `building the ring took ${built.toFixed(1)} ms`);
  const t0 = performance.now();
  let n = 0;
  for (let i = 0; i < 60 && ring.active; i += 1) { ring.step(1 / 30); n += 1; }
  const per = (performance.now() - t0) / n;
  assert.ok(ring.stats.fixed >= 1900, `fixed ${ring.stats.fixed}`);
  assert.ok(per < 8, `a step took ${per.toFixed(2)} ms`);
});


test("a rectangular outline is a turned box; any other is a hull", () => {
  const c = Math.cos(0.5), s = Math.sin(0.5), pt = (u, v) => [2 + u * c - v * s, 3 + u * s + v * c];
  const r = rectOf([...pt(-1, -0.25), ...pt(1, -0.25), ...pt(1, 0.25), ...pt(-1, 0.25)]);
  assert.ok(r && Math.abs(r.x - 2) < 1e-9 && Math.abs(r.z - 3) < 1e-9 && Math.abs(r.hx - 1) < 1e-9 && Math.abs(r.hz - 0.25) < 1e-9);
  assert.ok(Math.abs(r.yaw - 0.5) < 1e-9);
  assert.equal(rectOf([0, 0, 2, 0, 2.5, 1, 0, 1]), null);
  assert.equal(rectOf([0, 0, 1, 0, 0.5, 1]), null);
});

test("the vendored solver is the one its manifest names, with its licence", async () => {
  const { readFileSync } = await import("node:fs"), { createHash } = await import("node:crypto");
  const at = (p) => new URL(`../docs/vendor/${p}`, import.meta.url), M = JSON.parse(readFileSync(at("manifest.json")))["jolt-physics"];
  const sha = (p) => createHash("sha256").update(readFileSync(at(p))).digest("hex");
  assert.equal(sha(M.file), M.sha256); assert.equal(sha(M.wasm_file), M.wasm_sha256);
  assert.match(readFileSync(at(M.license_file), "utf8"), /MIT|Permission is hereby granted/);
});

test("a thing let go of comes to rest on what is under it: a table's top, the slope it is on", () => {
  // A table's top as its own box (parts), and ground that falls one in five.
  const slope = (x) => -0.2 * x;
  const scene = new THREE.Group(), table = new THREE.Group(); table.position.set(0, 0, 0);
  const ring = createPhysicsRing(SOLVER, THREE, { ground: (x) => (x > 3 ? slope(x - 3) : 0), walls: () => [], onSettle: (list) => out.push(...list),
    solids: () => [{ key: "table", x: 0, z: 0, low: 0, high: 0.75, pts: [-0.6, -0.4, 0.6, -0.4, 0.6, 0.4, -0.6, 0.4], object: table, parts: [[-0.6, 0.72, -0.4, 0.6, 0.75, 0.4]] }] });
  const out = [];
  const let_go = (key, x, y, z, v) => { const o = new THREE.Group(); scene.add(o); o.position.set(x, y, z); o.updateMatrixWorld(true); assert.ok(ring.release({ key, x, z, movable: { object: o, box: [-0.1, 0, -0.1, 0.1, 0.15, 0.1], kg: 0.5 } }, { v })); return o; };
  const run = () => { for (let i = 0; i < 400 && !out.length; i += 1) ring.step(1 / 30); };
  const a = let_go("a", 0, 0.95, 0, [0, 0, 0]); run();
  assert.ok(Math.abs(a.position.y - 0.75) < 0.02, `on the table: ${a.position.y}`); assert.equal(out[0].dropped, true);
  out.length = 0;
  const b = let_go("b", 0, 0.3, 0, [0, 0, 0]); run();
  assert.ok(Math.abs(b.position.y) < 0.02, `under it, on the floor: ${b.position.y}`);
  out.length = 0;
  const c = let_go("c", 7, slope(4) + 0.4, 0, [0, 0, 0]); run();
  // (Whichever way it lies: its lowest corner is on the slope.)
  let gap = Infinity;
  for (const x of [-0.1, 0.1]) for (const y of [0, 0.15]) for (const z of [-0.1, 0.1]) { const p = new THREE.Vector3(x, y, z).applyMatrix4(c.matrixWorld); gap = Math.min(gap, p.y - slope(p.x - 3)); }
  assert.ok(Math.abs(gap) < 0.02, `on the slope: ${gap}`);
});
