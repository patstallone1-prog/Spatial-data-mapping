// A fist on a car (docs/city/car-strike.mjs): where it meets it, what part that is, and what the
// material engine says the blow does there -- the side glass goes into dice from a hard enough
// punch, the bodywork does not dent, and blows on one pane add up.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CAR_STRIKE, carBlow, carFrame, carGap, carPart, carToWorld } from "../docs/city/car-strike.mjs";
import { createMechanics } from "../docs/city/mechanics.mjs";

const catalogue = JSON.parse(readFileSync(new URL("../docs/object-catalogue.json", import.meta.url), "utf8"));
const M = createMechanics(catalogue), forms = catalogue.mechanics.forms;
const dims = [1.84, 1.45, 4.9];
// Facing north (yaw 0: forward is -z), at the origin: its right is +x, its rear +z.
const v = { x: 0, z: 0, yaw: 0 };

test("the car's frame and back again", () => {
  for (const yaw of [0, 0.7, -2.1]) {
    const car = { x: 3, z: -4, yaw };
    const p = carToWorld(car, 0.6, -1.3), f = carFrame(car, p.x, p.z);
    assert.ok(Math.abs(f.lx - 0.6) < 1e-9 && Math.abs(f.lz + 1.3) < 1e-9);
  }
  assert.ok(carFrame(v, 1, 0).lx > 0, "+x is its right");
  assert.ok(carFrame(v, 0, 1).lz > 0, "+z is its rear");
});

test("above the waist line, by the cabin, is the side glass; below it and at the ends, metal", () => {
  assert.deepEqual([carPart(dims, 0.92, 0, 1.15).part, carPart(dims, 0.92, 0, 1.15).pane], ["glass", "right"]);
  assert.equal(carPart(dims, -0.92, 0.3, 1.1).pane, "left");
  assert.equal(carPart(dims, 0.92, 0, 0.6).part, "body", "the door below the window");
  assert.equal(carPart(dims, 0.92, -2.0, 1.1).part, "body", "the front wing, ahead of the A pillar");
  assert.equal(carPart(dims, 0, -2.45, 1.1).part, "body", "the front end: the windscreen lies back over the bonnet");
});

test("the gap: outside the box, on the glass set in, and inside", () => {
  const out = carGap(v, dims, 1.5, 0, 1.15);
  assert.ok(Math.abs(out.gap - (1.5 - (0.92 - CAR_STRIKE.inset_m))) < 1e-9, "to the glass, set in from the body");
  assert.equal(out.part, "glass");
  const low = carGap(v, dims, 1.5, 0, 0.5);
  assert.ok(Math.abs(low.gap - (1.5 - 0.92)) < 1e-9, "to the door, below the glass");
  assert.ok(carGap(v, dims, 0.5, 0, 0.5).gap < 0, "inside the car");
  const corner = carGap(v, dims, 1.92, 3.45, 0.5);
  assert.ok(Math.abs(corner.gap - Math.SQRT2) < 1e-9);
});

const fist = () => M.tool("fist");
const glassAt = carGap(v, dims, 1.0, 0, 1.15);
test("a punch below what tempered glass takes bounces; a hard one breaks the pane into dice", () => {
  const soft = carBlow(M, { tool: fist(), joules: 15, part: glassAt, forms });
  assert.equal(soft.broke, false);
  const hard = carBlow(M, { tool: fist(), joules: 60, part: glassAt, forms });
  assert.equal(hard.broke, true);
  assert.ok(hard.force_n > soft.force_n);
});

test("a fist on a car's door: it holds, a hard punch leaving a shallow dent at most", () => {
  const door = carGap(v, dims, 1.2, 0, 0.6);
  assert.equal(door.part, "body");
  const r = carBlow(M, { tool: fist(), joules: 60, part: door, forms });
  assert.equal(r.broke, false);
  assert.ok(r.dent_m < 0.005, `${r.dent_m} m`);
  assert.equal(carBlow(M, { tool: fist(), joules: 10, part: door, forms }).dented, false);
});

test("a crowbar breaks the side glass where a fist of the same energy may not", () => {
  const bar = carBlow(M, { tool: M.tool("crowbar"), joules: 20, part: glassAt, forms });
  assert.equal(bar.broke, true, "a hard point cracks it, and tempered glass that cracks goes");
});

// The city keeps it (world.mjs cmd_strike_vehicle): the broken pane on the car's record, the hand
// cut, vandalism booked with the alarm of a parked car; a pane already gone is not broken twice.
import { loadRules } from "../docs/city/core.mjs";
import { CityWorld } from "../docs/city/world.mjs";
const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
test("the city keeps a broken car window and books it", () => {
  const w = new CityWorld(R, { now: Date.UTC(2026, 10, 25, 20), seed: "t" });
  w.submit("me", "join", { name: "Pat", at: { x: 0, z: 0, lon: -122.437, lat: 37.8 } });
  const car = { id: "car:1", plate: "8ABC123", x: 1.5, z: 0, yaw: 0, parked: true, owner: "npc:o" };
  const held = w.submit("me", "strike_vehicle", { vehicle: car, part: { part: "glass", pane: "left", zone: "left" }, broke: false });
  assert.ok(held.ok && !held.broke && !held.offence, JSON.stringify(held));
  const r = w.submit("me", "strike_vehicle", { vehicle: car, part: { part: "glass", pane: "left", zone: "left", at: 0.1 }, broke: true });
  assert.ok(r.ok, r.error);
  assert.ok(r.broke && r.alarm && r.hurt > 0);
  assert.equal(r.offence.crime, "vandalism");
  assert.deepEqual(w.harm.get("car:1").damage.glass, [0, 0, 1, 0]);
  assert.equal(w.harm.get("car:1").damage.left, 0, "the door is not pushed in by a fist");
  assert.equal(w.submit("me", "strike_vehicle", { vehicle: car, part: { part: "glass", pane: "left", zone: "left" }, broke: true }).ok, false);
  // The side named must be the side struck; a door is not glass.
  const door = w.submit("me", "strike_vehicle", { vehicle: { ...car, id: "car:2" }, part: { part: "body", pane: "right", zone: "right" }, broke: true });
  assert.ok(door.ok && !door.broke);
  assert.equal(w.submit("me", "strike_vehicle", { vehicle: { ...car, x: 40 }, part: { part: "glass", pane: "right", zone: "right" }, broke: true }).ok, false, "out of reach");
});
