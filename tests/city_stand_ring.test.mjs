// Someone standing on things, carried out by the moving-body ring (docs/city/physics-ring.mjs
// stand / walkLoad / footing / unload / wake) against the shared scenarios
// (docs/city/physics-scenarios.json "stand"; docs/131): a table holds, a stool is kicked along by a
// running landing, a tall narrow case comes over when hung on, a tower stood on square holds and
// landed on at a run goes over, a stack's overhanging box falls alone and pushes what it strikes,
// what falls into a box with sides lands on its floor, walking off drops you, pushing off kicks
// a light thing back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { RING, createPhysicsRing } from "../docs/city/physics-ring.mjs";
import { loadJolt } from "../docs/city/physics-jolt.mjs";
import { fieldOfParts, partsOf, pushOff, shapeOf, stackState } from "../docs/city/stand-on.mjs";

const S = JSON.parse(readFileSync(new URL("../docs/city/physics-scenarios.json", import.meta.url), "utf8"));
const SOLVER = globalThis.__SOLVER || await loadJolt(new URL("../docs/vendor/jolt-physics-1.1.2/jolt-physics.mjs", import.meta.url).href);

const hollowParts = (b, { wall, floor }) => partsOf(shapeOf(b, fieldOfParts(b, [[b[0], b[1], b[2], b[3], b[1] + floor, b[5]], [b[0], b[1], b[2], b[0] + wall, b[4], b[5]], [b[3] - wall, b[1], b[2], b[3], b[4], b[5]], [b[0], b[1], b[2], b[3], b[4], b[2] + wall], [b[0], b[1], b[5] - wall, b[3], b[4], b[5]]])));

export function runStand(sc) {
  const scene = new THREE.Group(), things = new Map();
  for (const t of sc.things) {
    const o = new THREE.Object3D(); o.position.set(t.x, t.y || 0, t.z || 0); scene.add(o);
    things.set(t.key, { key: t.key, x: t.x, z: t.z || 0, start: o.position.clone(), movable: { object: o, box: t.box, kg: t.kg, mu: t.mu, parts: t.hollow ? hollowParts(t.box, t.hollow) : undefined } });
  }
  scene.updateMatrixWorld(true);
  const ring = createPhysicsRing(SOLVER, THREE, { ground: () => 0, solids: () => [...things.values()].map((t) => ({ key: t.key, movable: t.movable })) });
  let foot = null, worst = 0;
  for (const act of sc.acts) {
    if (act.wake) ring.wake(0, 0, 4, [...things.values()]);
    if (act.stand) { const a = act.stand, v = a.v || [0, 0, 0]; assert.ok(ring.stand(things.get(a.key), { kg: 75, x: a.at[0], y: a.at[1], z: a.at[2], vx: v[0], vy: v[1], vz: v[2], hang: Boolean(a.hang) })); }
    if ("walk" in act) ring.walkLoad(act.walk ? act.walk[0] : null, act.walk ? act.walk[1] : null);
    if (act.push_off) {
      const key = ring.loaded, t = sc.things.find((x) => x.key === key);
      const p = pushOff({ kg: 75, v: act.push_off, thing_kg: t.kg, mu: t.mu ?? RING.mu });
      ring.unload({ ix: p.impulse[0], iy: p.impulse[1], iz: p.impulse[2] });
    }
    if (act.run_s) for (let i = 0; i < act.run_s * 60; i += 1) { ring.step(1 / 60); worst = Math.max(worst, ring.stats.ms); const f = ring.footing(); foot = f ? { x: f.x, y: f.y, z: f.z, up: f.up } : foot; }
  }
  const out = new Map();
  for (const [key, t] of things) { const o = t.movable.object; out.set(key, { moved_m: Math.hypot(o.position.x - t.start.x, o.position.z - t.start.z), x: o.position.x, y: o.position.y, tilt_deg: (new THREE.Vector3(0, 1, 0).applyQuaternion(o.quaternion).angleTo(new THREE.Vector3(0, 1, 0)) * 180) / Math.PI }); }
  return { ring, out, foot, worst };
}

const within = (v, [a, b], what) => assert.ok(v >= a && v <= b, `${what}: ${v.toFixed(3)}, wanted ${a} to ${b}`);
for (const sc of S.stand) {
  test(`stand: ${sc.name}`, () => {
    const { out, foot } = runStand(sc);
    for (const [key, want] of Object.entries(sc.expect)) for (const [k, range] of Object.entries(want)) within(out.get(key)[k], range, `${key} ${k}`);
    if (sc.foot) for (const [k, range] of Object.entries(sc.foot)) within(foot[k], range, `feet ${k}`);
  });
}

test("the rules say beforehand what the ring then does: which of a stack goes", () => {
  // The same stacks as the scenarios, asked of stackState first (the cheap rule that decides
  // whether the ring is needed at all).
  const asThings = (sc) => sc.things.map((t) => ({ key: t.key, kg: t.kg, x: t.x + (t.box[0] + t.box[3]) / 2, z: (t.z || 0) + (t.box[2] + t.box[5]) / 2, hx: (t.box[3] - t.box[0]) / 2, hz: (t.box[5] - t.box[2]) / 2, yaw: 0, base: (t.y || 0) + t.box[1], top: (t.y || 0) + t.box[4] }));
  const over = S.stand.find((s) => s.name.startsWith("a stack's overhanging box"));
  assert.deepEqual(stackState(asThings(over)).unstable, ["d"]);
  const tower = S.stand.find((s) => s.name.startsWith("a tower of crates holds"));
  assert.ok(stackState(asThings(tower), { kg: 75, x: 0.03, z: 0, key: "c3" }).stable);
  const cas = S.stand.find((s) => s.name.startsWith("a tall narrow bookcase"));
  assert.ok(!stackState(asThings(cas), { kg: 75, x: 0.45, z: 0, key: "case" }).stable);
});

test("a load keeps the ring; with it gone and all at rest the ring is let go", () => {
  const sc = S.stand[0], { ring } = runStand(sc);
  assert.ok(ring.active && ring.loaded === "table" && ring.footing().on === "table", "stood on, it is kept");
  for (let i = 0; i < 600; i += 1) ring.step(1 / 60);
  assert.ok(ring.active, "however long");
  ring.unload();
  for (let i = 0; i < 120 && ring.active; i += 1) ring.step(1 / 60);
  assert.equal(ring.active, false);
});

test("cost: a stood-on tower among a room's furniture steps inside the frame budget", () => {
  const tower = S.stand.find((s) => s.name.startsWith("a tower of crates holds"));
  const room = { ...tower, things: [...tower.things] };
  for (let i = 0; i < 60; i += 1) room.things.push({ key: `f${i}`, x: 2 + (i % 10) * 0.9, y: 0, z: -4 + Math.floor(i / 10) * 0.9, box: [-0.3, 0, -0.3, 0.3, 0.7, 0.3], kg: 15 });
  const { worst, ring } = runStand(room);
  assert.ok(ring.stats.moving <= RING.max_dynamic);
  assert.ok(worst < 8, `the worst step took ${worst.toFixed(2)} ms`);
});
