// How a police car, a tow truck and an ambulance get through the street (docs/city/way-through.mjs,
// docs/172): round what stands in it, behind what goes in it, never into either, and from where they are.
import assert from "node:assert/strict";
import { test } from "node:test";

import { LANE, Streets, alongRoute } from "../docs/city/people.mjs";
import { VEHICLE_DIMS as DIMS } from "../docs/city/vehicles.mjs";
import { WAY, along, goOn, into, round, wayFrom } from "../docs/city/way-through.mjs";

const lane = LANE;
const S = () => new Streets([0, 1, 2, 3].flatMap((k) => [
  { kind: "street", pts: [0, 100, 200, 300].map((v) => [v, k * 100]), lanes: 2, oneway: 0, id: `h${k}`, highway: "residential", road_m: 12 },
  { kind: "street", pts: [0, 100, 200, 300].map((v) => [k * 100, v]), lanes: 2, oneway: 0, id: `v${k}`, highway: "residential", road_m: 12 }]));

//: ``u`` along its way among ``others`` (moved on at their own speed): the deepest it was in one, how far it
//: went at most in a frame, and how long it took to come to the end (null: it did not).
function drive(u, way, others, { want = 12, secs = 60 } = {}) {
  let deep = -Infinity, hop = 0, turned = 0, took = null; const dt = 0.05;
  for (let t = 0; t < secs; t += dt) {
    const was = { x: u.x, z: u.z, yaw: u.yaw };
    for (const o of others) if (o.speed) { o.x -= Math.sin(o.yaw) * o.speed * dt; o.z -= Math.cos(o.yaw) * o.speed * dt; }
    goOn(u, dt, { poseAt: (d) => along(way, Math.min(d, way.length), lane), want, near: round(u, others, DIMS), dims: DIMS, ends: way.length });
    hop = Math.max(hop, Math.hypot(u.x - was.x, u.z - was.z)); turned = Math.max(turned, Math.abs(Math.atan2(Math.sin(u.yaw - was.yaw), Math.cos(u.yaw - was.yaw))));
    for (const o of others) deep = Math.max(deep, into(u, o, DIMS));
    if (way.length - u.d < 1) { took = t; break; }
  }
  return { deep, hop, turned, took };
}
const police = (p) => ({ id: "p", model: "police", x: p.x, z: p.z, yaw: p.yaw, d: 0, v: 0 });
const start = (streets, from, to) => { const r = streets.search(streets.nearest(...from, "drive", 30), streets.nearest(...to, "drive", 30), "drive", {}); return { r, p: alongRoute(r, 8, lane) }; };

test("its way begins where it stands and as it faces: it is never set down at a corner", () => {
  const streets = S(), u = police({ x: 140, z: 103, yaw: -Math.PI / 2 }), way = wayFrom(streets, u, streets.nearest(300, 300, "drive", 30), { lane }), p = along(way, 0, lane);
  assert.ok(Math.hypot(p.x - u.x, p.z - u.z) < 0.01 && Math.abs(p.yaw - u.yaw) < 0.02, JSON.stringify(p));
  let q = p; for (let d = 0.25; d < way.length; d += 0.25) { const n = along(way, d, lane); assert.ok(Math.hypot(n.x - q.x, n.z - q.z) < 3, `a step of ${Math.hypot(n.x - q.x, n.z - q.z).toFixed(1)} m at ${d}`); q = n; }
  assert.ok(Math.hypot(q.x - 300, q.z - 300) < 12, "and ends at the goal");
});

test("a car stood in its lane: round it, and never into it", () => {
  const streets = S(), { p } = start(streets, [0, 0], [300, 0]), u = police(p), way = wayFrom(streets, u, streets.nearest(300, 0, "drive", 30), { lane }), at = along(way, 70, lane);
  const r = drive(u, way, [{ id: "c", model: "sedan", x: at.x, z: at.z, yaw: at.yaw, speed: 0 }]);
  assert.ok(r.took !== null, "through"); assert.ok(r.deep <= WAY.touch_m + 1e-6, `${r.deep.toFixed(2)} m in`); assert.ok(r.hop < 12 * 0.05 * 1.3, `${r.hop.toFixed(2)} m in one frame`);
});

test("a street full from kerb to kerb: it stands short of it, and is in nothing", () => {
  const streets = S(), { p } = start(streets, [0, 0], [300, 0]), u = police(p), way = wayFrom(streets, u, streets.nearest(300, 0, "drive", 30), { lane });
  const wall = [-9, -6.5, -4, -1.5, 1, 3.5, 6, 8.5].map((z, k) => ({ id: `w${k}`, model: "sedan", x: 90, z, yaw: Math.PI / 2, speed: 0 }));
  const r = drive(u, way, wall, { secs: 25 });
  assert.equal(r.took, null); assert.ok(r.deep <= WAY.touch_m + 1e-6, `${r.deep.toFixed(2)} m in`); assert.ok(u.x > 60, `it came up to it: ${u.x.toFixed(0)}`);
});

test("one slow ahead and one coming the other way: not through either", () => {
  const streets = S(), { p } = start(streets, [0, 0], [300, 0]), u = police(p), way = wayFrom(streets, u, streets.nearest(300, 0, "drive", 30), { lane }), a = along(way, 25, lane), b = along(way, 160, lane);
  const over = { x: b.x, z: -b.z, yaw: b.yaw + Math.PI };
  const r = drive(u, way, [{ id: "slow", model: "delivery_van", ...a, speed: 4 }, { id: "coming", model: "sedan", ...over, speed: 9 }]);
  assert.ok(r.took !== null); assert.ok(r.deep <= WAY.touch_m + 1e-6, `${r.deep.toFixed(2)} m in`);
});
