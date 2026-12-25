// Two vehicles in one place (docs/172): places at the kerb are given clear of garages and bus stops, and half a minute of
// the Marina's own street, by day with nobody after you, has none standing in another and next to none passing through.
import assert from "node:assert/strict";
import { test } from "node:test";

import { City } from "../docs/city/fleet.mjs";
import { into, overlaps } from "../scripts/vehicle_overlaps.mjs";

test("a car is not given a place across a garage that a home's car is driven in and out of", () => {
  const home = { id: "h", front: { x: 0, z: 9 } }, roster = { vehicles: new Map([["veh:a", { id: "veh:a", home: "h", garage: true }], ["veh:b", { id: "veh:b", home: "far", garage: false }]]), places: new Map([["h", home], ["far", { front: { x: 30, z: 9 } }]]) };
  const at = (x) => City.prototype.atGarage.call({ roster }, x, 4, 1, 0, 2.3, 0, 1);
  assert.equal(at(0), true); assert.equal(at(3), true, "nor half across it"); assert.equal(at(4), false, "beside it, it is"); assert.equal(at(30), false, "a home whose car stands in the street has no garage to keep clear");
  assert.equal(City.prototype.atGarage.call({ roster }, 0, 4, 1, 0, 2.3, 0, -1), false, "nor does the other side of the street matter");
});

test("a car is not given a place in a bus's stop, nor in its way in to it", () => {
  const lines = [{ timeline: [{ kind: "dwell", at: { x: 0, z: 0, yaw: -Math.PI / 2 } }, { kind: "move" }] }], at = (x, z = 0) => City.prototype.atStop.call({ lines }, x, z, 1, 0, 2.3);
  assert.equal(at(0), true); assert.equal(at(-15), true, "where it comes in"); assert.equal(at(12), true, "where it goes out"); assert.equal(at(14.5), false); assert.equal(at(-18.5), false); assert.equal(at(0, 9), false, "over the street");
});

test("outlines: side by side is not in one another, corner in side is", () => {
  const a = { model: "sedan", x: 0, z: 0, yaw: 0 };
  assert.ok(into(a, { model: "sedan", x: 2.4, z: 0, yaw: 0 }) <= 0); assert.ok(into(a, { model: "sedan", x: 1.2, z: 0, yaw: 0 }) > 0.3); assert.ok(into(a, { model: "sedan", x: 2.4, z: 2, yaw: 0.6 }) > 0);
});

test("a morning in the Marina: nobody stands in anybody, and next to nobody drives through one", { timeout: 240_000 }, async () => {
  const q = await overlaps({ minutes: 0.7, seed: 0, how: "quiet" }), near = q.pairs.filter((e) => e.m < 240), said = near.filter((e) => e.s > 0.5).map((e) => `${e.what} ${e.s.toFixed(1)} s ${e.deep.toFixed(2)} m`).join("; ");
  assert.ok(near.filter((e) => e.still > 0.5).length === 0, `standing: ${said}`);
  assert.ok(near.filter((e) => e.s > 0.5).length <= 2, said);
  assert.ok(q.cars > 40 && q.mean_ms > 2, `and it still flows: ${q.cars.toFixed(0)} cars, ${q.mean_ms.toFixed(1)} m/s`);
});
