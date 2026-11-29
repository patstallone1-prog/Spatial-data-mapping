// What a crash leaves for the page (docs/city/crash-effects.mjs): the car's marks from the two
// bodies' meeting, the fate of the thing struck, and fragments -- never parts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { createMechanics } from "../docs/city/mechanics.mjs";
import { createCollisions } from "../docs/city/mechanics-collide.mjs";
import { createWork } from "../docs/city/mechanics-work.mjs";
import { createBodies } from "../docs/city/bodies.mjs";
import { carMeets, crashHarm, createShards } from "../docs/city/crash-effects.mjs";
import { damageLevel, impactOn } from "../docs/city/crash.mjs";
import { VEHICLE_DIMS } from "../docs/city/vehicles.mjs";
import { crashYield } from "../docs/city/outcomes.mjs";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const CAT = read("../docs/object-catalogue.json"), R = read("../docs/city/rules.json");
const M = createMechanics(CAT), B = createBodies(M, createCollisions(M, CAT), CAT, R, createWork(M));
const MPH = 0.44704, hit = (target, mph, more = {}) => carMeets(B, { model: "sedan", dims: VEHICLE_DIMS.sedan, speed: mph * MPH, target, ...more });

test("a driven car into a pole, a fence and a wall: three fates, three sets of marks on the car", () => {
  const pole = hit("furniture:street_light", 22), fence = hit("fence:board", 22), wall = hit("wall:concrete", 22);
  assert.equal(pole.fate, "leans"); assert.ok(pole.tilt_deg > 5 && pole.tilt_deg < 70);
  assert.equal(fence.fate, "down"); assert.equal(wall.fate, "stands");
  // The pole: a notch its own width; the wall: the whole front; the fence: hardly a mark.
  assert.ok(pole.where.wide < 0.5 && wall.where.wide === 1);
  assert.ok(pole.where.level > 0.15 && wall.where.level > 0.15 && fence.where.level < 0.02);
  assert.equal(damageLevel(impactOn(null, pole.where)), "crumpled"); assert.equal(damageLevel(impactOn(null, wall.where)), "crumpled");
  assert.notEqual(damageLevel(impactOn(null, fence.where)), "crumpled");
  // The fence does not stop the car; the wall does; the people in it feel the difference.
  assert.ok(fence.after_mps > 0.9 * 22 * MPH && Math.abs(wall.after_mps) < 1);
  assert.equal(crashHarm(fence.dv_mps, 6, 2.2), 0); assert.ok(crashHarm(wall.dv_mps, 6, 2.2) > 5);
  // Faster, the pole goes down and the car goes on, slower.
  const fast = hit("furniture:street_light", 35);
  assert.equal(fast.fate, "down"); assert.ok(fast.after_mps > 3 && fast.after_mps < 35 * MPH);
});

test("what comes off in a crash is small stuff of what broke -- glass dice, chips, splinters -- and nothing to pick up", () => {
  const kinds = (o) => o.bits.map((b) => b.kind).sort().join(",");
  assert.equal(kinds(hit("wall:concrete", 15)), "", "a dented front sheds nothing");
  assert.equal(kinds(hit("fence:board", 20)), "splinter");
  assert.ok(kinds(hit("wall:stucco_render", 30)).includes("chip"));
  assert.equal(kinds(hit("window", 10)), "glass");
  const side = carMeets(B, { model: "sedan", dims: VEHICLE_DIMS.sedan, speed: 12, zone: "left", target: "wall:concrete" });
  assert.deepEqual(side.where.glass, ["left"]); assert.ok(side.bits.some((b) => b.kind === "glass" && b.from === "car"));
  for (const t of ["wall:concrete", "fence:board", "furniture:street_light", "vehicle:sedan", "furniture:parking_meter", "tree_near"]) for (const mph of [5, 20, 40]) for (const b of hit(t, mph).bits) assert.ok(["glass", "chip", "splinter", "plastic"].includes(b.kind), `${t}: ${b.kind}`);
  // The books agree: a crash yields no items (outcomes.mjs), and the rules name no crash loot.
  assert.deepEqual(crashYield().items, []); assert.equal(R.found.debris, undefined);
  for (const [id, it] of Object.entries(R.items)) if (it && typeof it === "object") assert.ok(!it.crash_drop, id);
});

test("the fragments: one mesh, one material, a fixed number of them; they fall, land and lie still", () => {
  const parent = new THREE.Group();
  const sh = createShards(THREE, { parent, groundAt: () => 0, max: 64 });
  assert.equal(parent.children.length, 1); assert.equal(sh.mesh.count, 0);
  sh.burst("glass", 0, 1, 0, 0, 1, 6, 40);
  assert.equal(sh.count(), 40); assert.equal(sh.mesh.count, 40);
  let moving = 40;
  for (let i = 0; i < 600 && moving; i += 1) moving = sh.step(1 / 60);
  assert.equal(moving, 0, "all at rest within ten seconds"); assert.equal(sh.awake(), 0);
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  for (let i = 0; i < 40; i += 1) { sh.mesh.getMatrixAt(i, m); v.setFromMatrixPosition(m); assert.ok(v.y >= 0 && v.y < 0.05, `on the road: ${v.y}`); assert.ok(Math.hypot(v.x, v.z) < 12); }
  // More than it holds: never more than its number, never a second mesh or material.
  sh.burst("chip", 0, 1, 0, 1, 0, 8, 200);
  assert.equal(sh.count(), 64); assert.equal(parent.children.length, 1); assert.equal(sh.mesh.material, sh.material);
  sh.clear(); assert.equal(sh.mesh.count, 0);
});
