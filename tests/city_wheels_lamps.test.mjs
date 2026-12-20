// Cars' wheels turn and steer, their bodies ride on springs, and their lamps are on the body
// (docs/city/vehicles.mjs wheelRig, carMotion, swayMatrix, withWheels, LAMPS, vehicleLampAnchors).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import {
  BLINKER, CAR_MODELS, FLEET_FOR, LAMPS, PLATE, SUSPENSION, WHEEL_GLSL, carMotion, plateCell, plateOf, plateText, runningGear, swayMatrix, vehicleLampAnchors,
  wheelMotionAttributes, wheelRig, withMotion, withWheels,
} from "../docs/city/vehicles.mjs";

// A made-up car: a box of a body over four tyres (radius 0.32, 2.7 m between axles), front -z.
function testCar() {
  const body = new THREE.BoxGeometry(1.8, 0.9, 4.4).translate(0, 0.95, 0);
  const tyres = [];
  for (const z of [-1.35, 1.35]) for (const x of [-0.8, 0.8]) tyres.push(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 24).rotateZ(Math.PI / 2).translate(x, 0.32, z));
  const merge = (list) => {
    const pos = [], idx = [];
    for (const g of list) { const base = pos.length / 3; pos.push(...g.attributes.position.array); for (const i of g.index.array) idx.push(base + i); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
  };
  return [{ name: "body", geometry: body.toNonIndexed(), glass: false }, { name: "tyre", geometry: merge(tyres), glass: false }];
}

test("the wheels are found and every tyre vertex told its hub; the body is not a wheel", () => {
  const parts = testCar();
  const rig = wheelRig(parts);
  assert.equal(rig.discs.length, 4);
  assert.ok(Math.abs(rig.radius - 0.32) < 0.02, String(rig.radius));
  assert.ok(Math.abs(rig.wheelbase - 2.7) < 0.05, String(rig.wheelbase));
  const tyre = parts[1].geometry, hub = tyre.attributes.kWheel.array, pos = tyre.attributes.position.array;
  for (let i = 0; i < pos.length / 3; i += 1) {
    assert.ok(hub[i * 4 + 3] > 0, `tyre vertex ${i} untold`);
    // Its hub is its own wheel's, and the front ones steer (2), the rear do not (1).
    assert.ok(Math.abs(hub[i * 4 + 2] - (pos[i * 3 + 2] < 0 ? -1.35 : 1.35)) < 0.05);
    assert.equal(hub[i * 4 + 3], pos[i * 3 + 2] < 0 ? 2 : 1);
  }
  assert.equal(parts[0].geometry.attributes.kWheel, undefined, "the body does not turn");
});

test("a car's wheels roll as far as it goes, steer into a turn, and its body pitches and rolls the right way", () => {
  const rig = { radius: 0.32, wheelbase: 2.7 };
  const s = {};
  let t = 0, z = 0;
  for (let i = 0; i < 120; i += 1) { t += 1 / 60; z -= 10 / 60; carMotion(s, 0, z, 0, t, rig); }
  assert.ok(Math.abs(s.speed - 10) < 0.2);
  // Rolled: as far round as it has gone (a forward roll is a negative turn about +x).
  assert.ok(Math.abs(((s.spin + (s.odo / 0.32)) % (2 * Math.PI))) < 1e-6);
  // Braking: the nose goes down (pitch < 0).
  for (let i = 0; i < 30; i += 1) { t += 1 / 60; z -= (Math.max(0, 10 - i) / 60) * 0.6; carMotion(s, 0, z, 0, t, rig); }
  assert.ok(s.pitch < -0.02, String(s.pitch));
  // A left turn of 20 m radius at 8 m/s: the front wheels to the left by the wheelbase's angle, the
  // body rolled out of the turn (its right side down).
  const u = {};
  let x = 0, w = 0, yaw = 0;
  t = 0; z = 0;
  for (let i = 0; i < 240; i += 1) { t += 1 / 60; yaw += 0.4 / 60; x += -Math.sin(yaw) * 8 / 60; z += -Math.cos(yaw) * 8 / 60; carMotion(u, x, z, yaw, t, rig); }
  assert.ok(Math.abs(u.steer - Math.atan(2.7 / 20)) < 0.01, String(u.steer));
  assert.ok(u.roll < -0.02 && u.roll >= -SUSPENSION.max_roll * 1.3, String(u.roll));
  w = u.spin;
  // Parked: at rest on its springs; put somewhere far away: it starts again at rest.
  for (let i = 0; i < 120; i += 1) { t += 1 / 60; carMotion(u, x, z, yaw, t, rig, true); }
  assert.ok(Math.abs(u.roll) < 0.002 && Math.abs(u.pitch) < 0.002);
  carMotion(u, x + 100, z, yaw, t + 1 / 60, rig);
  assert.equal(u.speed, 0);
  assert.equal(u.spin, w);
});

test("the body's sway is T(pivot + heave) Rx(pitch) Rz(roll) T(-pivot), made with no matrices", () => {
  const m = swayMatrix({ pitch: 0.05, roll: -0.03, heave: 0.01 }, new THREE.Matrix4());
  const p = SUSPENSION.pivot_m;
  const ref = new THREE.Matrix4().makeTranslation(0, p + 0.01, 0).multiply(new THREE.Matrix4().makeRotationX(0.05)).multiply(new THREE.Matrix4().makeRotationZ(-0.03)).multiply(new THREE.Matrix4().makeTranslation(0, -p, 0));
  m.elements.forEach((e, i) => assert.ok(Math.abs(e - ref.elements[i]) < 1e-12));
});

test("a car's material turns its wheels in its vertex shader, after what else patches it", () => {
  const parts = testCar();
  wheelRig(parts);
  const m = new THREE.MeshLambertMaterial();
  let before = 0;
  m.onBeforeCompile = () => { before += 1; };
  withWheels(m);
  const shader = { vertexShader: "#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>", fragmentShader: "" };
  m.onBeforeCompile(shader, null);
  assert.equal(before, 1);
  assert.match(shader.vertexShader, /attribute vec4 kWheel;/);
  assert.match(shader.vertexShader, /transformed = kWheelPlace\(transformed\);/);
  assert.match(shader.vertexShader, /objectNormal = kWheelNormal\(objectNormal\);/);
  assert.match(m.customProgramCacheKey(), /wheels-1/);
  // Each use of a model draws it with its own numbers; the model's geometry is not copied.
  const motion = wheelMotionAttributes(THREE, 8), view = withMotion(THREE, parts[1].geometry, motion);
  assert.equal(view.attributes.position, parts[1].geometry.attributes.position);
  assert.equal(view.attributes.kSpin, motion.spin);
  assert.equal(withMotion(THREE, parts[0].geometry, motion), parts[0].geometry, "a part with no wheels is drawn as it is");
});

test("every body the city draws has its lamps placed", () => {
  for (const id of [...Object.keys(CAR_MODELS), ...Object.values(FLEET_FOR)]) {
    assert.ok(LAMPS[id], id);
    for (const end of ["head", "tail"]) {
      const [x, y, w, h] = LAMPS[id][end];
      assert.ok(x > 0.3 && x < 1.3 && y > 0.3 && y < 1.6 && w > 0.05 && w < 0.7 && h > 0.05 && h < 0.7, `${id} ${end}`);
    }
  }
});

test("lamps are moulded onto the body where they are, and the turn signals are at their outer edges", () => {
  const parts = testCar();
  const lamps = vehicleLampAnchors(THREE, parts.map((p) => p.geometry), [1.8, 1.4, 4.4], "civic");
  assert.equal(lamps.length, 4);
  assert.ok(lamps.head.attributes.position.count >= 30 && lamps.tail.attributes.position.count >= 30);
  // On the body's ends (2.2 m out), a few millimetres off them; at the lamps' height.
  const a = lamps.head.attributes.position.array;
  for (let i = 0; i < a.length; i += 3) {
    assert.ok(Math.abs(a[i + 2] + 2.2) < 0.02, `head shell at z ${a[i + 2]}`);
    assert.ok(Math.abs(a[i + 1] - LAMPS.civic.head[1]) <= LAMPS.civic.head[3] / 2 + 1e-6);
  }
  const p = new THREE.Vector3();
  for (const lamp of lamps) {
    p.setFromMatrixPosition(lamp.blink);
    const [x, , w] = LAMPS.civic[lamp.head ? "head" : "tail"];
    assert.ok(Math.abs(Math.abs(p.x) - (x + w / 2 - BLINKER.in_m)) < 1e-6 && Math.sign(p.x) === lamp.side);
    assert.ok(Math.abs(Math.abs(p.z) - 2.2) < 0.03, "on the body, not out in the air beside it");
    assert.ok(Math.abs(lamp.blink.determinant() - 1) < 1e-9, "not mirrored");
  }
  // A body not in LAMPS keeps a card where its lamps were, and no shells.
  const plain = vehicleLampAnchors(THREE, parts.map((q) => q.geometry), [1.8, 1.4, 4.4], "nonesuch");
  assert.equal(plain.head, null);
  assert.ok(plain.every((lamp) => lamp.blink === null));
});

test("the running gear holds each wheel on: liners over the tyres, brakes, springs from the knuckle into the body", () => {
  const parts = testCar();
  const rig = wheelRig(parts);
  const gear = runningGear(THREE, rig);
  assert.equal(gear.name, "running-gear");
  assert.equal(gear.tint, false, "not painted with the body");
  const g = gear.geometry, hub = g.attributes.kWheel.array, pos = g.attributes.position.array;
  const flags = new Set(); for (let i = 3; i < hub.length; i += 4) flags.add(hub[i]);
  // Body (0), the discs that roll (1 rear, 2 front) and the knuckles that do not (3 rear, 4 front).
  assert.deepEqual([...flags].sort(), [0, 1, 2, 3, 4]);
  // A spring is part body, part knuckle: it stretches as the body moves over its wheel.
  let top = -Infinity, knuckleTop = -Infinity;
  for (let i = 0; i < pos.length / 3; i += 1) {
    if (hub[i * 4 + 3] >= 3) knuckleTop = Math.max(knuckleTop, pos[i * 3 + 1]);
    if (hub[i * 4 + 3] === 0) top = Math.max(top, pos[i * 3 + 1]);
  }
  assert.ok(top > 0.32 + 0.32 && knuckleTop < top, `${knuckleTop} ${top}`);
  // Every vertex has a colour, nothing hangs below the tyres' feet.
  assert.equal(g.attributes.color.count, g.attributes.position.count);
  for (let i = 1; i < pos.length; i += 3) assert.ok(pos[i] > -0.01);
  // The shader rolls 1 and 2, steers 2 and 4, takes the sway off all of them.
  assert.match(WHEEL_GLSL, /f < 2\.5 \? kRotX/);
  assert.match(WHEEL_GLSL, /abs\(f - 2\.0\) < 0\.5 \|\| f > 3\.5/);
});

test("every car has its number plate, front and back, upright on its ends; its lamps' lenses know where they are", () => {
  const parts = testCar();
  const lamps = vehicleLampAnchors(THREE, parts.map((p) => p.geometry), [1.8, 1.4, 4.4], "civic");
  assert.equal(lamps.plates.length, 2);
  const p = new THREE.Vector3();
  for (const plate of lamps.plates) {
    p.setFromMatrixPosition(plate.matrix);
    assert.equal(p.x, 0);
    assert.ok(Math.abs(Math.abs(p.z) - 2.2 - PLATE.out_m) < 0.002, String(p.z));
    assert.ok(Math.abs(plate.matrix.determinant() - 1) < 1e-9);
  }
  const lens = lamps.head.attributes.kLamp.array;
  for (let i = 0; i < lens.length; i += 4) assert.ok(lens[i] >= 0 && lens[i] <= 1 && lens[i + 1] >= 0 && lens[i + 1] <= 1 && Math.abs(lens[i + 2] - LAMPS.civic.head[2]) < 1e-6);
});

test("plates: seven characters as California's are, three designs, each car keeping its own", () => {
  for (let seed = 0; seed < 200; seed += 1) assert.match(plateText(seed), /^[1-9][A-HJ-NPR-Z]{3}[0-9]{3}$/);
  assert.equal(plateText(42), plateText(42));
  const seen = [0, 0, 0], cells = new Set();
  for (let id = 0; id < 3000; id += 1) {
    const a = plateOf(id), b = plateOf(id);
    assert.deepEqual(a, b, "the same car, the same plate");
    seen[a.design] += 1;
    const cell = plateCell(id);
    assert.ok(cell >= 0 && cell < PLATE.cols * PLATE.rows);
    cells.add(cell);
  }
  // Mostly today's white plate; some of each of the others.
  assert.ok(seen[0] > 1800 && seen[1] > 200 && seen[2] > 150, seen.join(","));
  assert.ok(cells.size > 80, "many different plates");
  assert.ok(PLATE.designs.length * PLATE.per_design <= PLATE.cols * PLATE.rows);
});
