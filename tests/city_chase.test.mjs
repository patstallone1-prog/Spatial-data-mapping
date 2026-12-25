// A chase as a whole (docs/city/chase.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { armedStep, caughtStep, createChase, mayFire, partsFor, placeFor, responseTo } from "../docs/city/chase.mjs";
import { loadCity } from "../server/city/http.mjs";

const { R } = loadCity();
test("how grave it was decides the cars, the helicopter and the longest chase", () => {
  assert.equal(responseTo(R, 1), null); assert.equal(responseTo(R, 2), null);
  assert.deepEqual([3, 4, 5, 6].map((s) => { const r = responseTo(R, s); return [r.cars, r.helicopter, r.most_s]; }), [[2, false, 180], [3, false, 270], [4, true, 360], [6, true, 480]]);
});
test("time up is away; new crimes add to it, never past eight minutes", () => {
  const c = createChase(R); assert.equal(c.begin(2, { x: 0, z: 0 }), false); assert.equal(c.begin(3, { x: 0, z: 0 }), true); assert.equal(c.state.most_s, 180);
  c.crime(3, { x: 5, z: 0 }); assert.equal(c.state.most_s, 240); c.crime(5, { x: 5, z: 0 }); assert.equal(c.state.cars, 4); for (let i = 0; i < 9; i += 1) c.crime(6, { x: 0, z: 0 }); assert.equal(c.state.most_s, 480);
  let end = null, t = 0; while (!end && t < 1000) { end = c.step(1, { sees: { x: 0, z: 0 } }); t += 1; } assert.equal(end, "away"); assert.equal(t, 480);
});
test("out of sight long enough is away; seen again starts it over", () => {
  const c = createChase(R); c.begin(4, { x: 0, z: 0 }); let t = 0; for (; t < 60; t += 1) assert.equal(c.step(1), null, "no car is there yet");
  c.step(1, { sees: { x: 9, z: 9 } }); for (let i = 0; i < 39; i += 1) assert.equal(c.step(1), null); c.step(1, { sees: { x: 1, z: 1 } }); for (let i = 0; i < 39; i += 1) assert.equal(c.step(1), null); assert.equal(c.step(1), "away");
});
test("each takes its part", () => {
  assert.deepEqual(partsFor(6), ["behind", "beside", "ahead", "closing", "closing", "closing"]);
  const you = { x: 0, z: 0, yaw: 0, speed: 12, driving: true }; assert.ok(placeFor("ahead", you).z < -100); assert.ok(Math.abs(placeFor("beside", you).x) > 80); assert.deepEqual(placeFor("behind", you), { x: 0, z: 0 });
});
test("nobody unarmed is shot at; armed and grave: told, two seconds, then", () => {
  assert.equal(mayFire(R, { armed: false, severity: 6, attacked: true }), false); assert.equal(mayFire(R, { armed: true, severity: 3 }), false); assert.equal(mayFire(R, { armed: true, severity: 3, attacked: true }), true);
  const w = {}, on = { armed: true, severity: 5, sees: true, attacked: true, gap_m: 10 }; assert.equal(armedStep(R, w, 0.5, on), "warn"); assert.deepEqual([0, 0, 0, 0].map(() => armedStep(R, w, 0.5, on)), [null, null, null, "fire"]);
  armedStep(R, w, 0.5, { ...on, armed: false }); assert.equal(armedStep(R, w, 0.5, on), "warn", "put down in time, it starts over");
});
test("who has not shot at them is called to and closed in on first, and running puts it off", () => {
  const C = R.law.chase, w = {}, on = { armed: true, severity: 6, sees: true, gap_m: 20 }, run = (s, now) => { const out = []; for (let t = 0; t < s; t += 0.5) out.push(armedStep(R, w, 0.5, now)); return out.filter(Boolean); };
  assert.deepEqual(run(30, on), ["call"], "20 m off: called to, never more"); assert.deepEqual(run(1, { ...on, gap_m: 5 }), ["warn"]);
  assert.deepEqual(run(5, on), [], "off again: it is put off"); assert.deepEqual(run(C.drop_s + 1, { ...on, gap_m: 5 }), ["warn", "fire"]);
  const near = {}; let t = 0, e = null; while (e !== "warn") { e = armedStep(R, near, 0.5, { ...on, gap_m: 5 }); t += 0.5; } assert.ok(t >= C.call_s, `${t}`);
});
test("stood still is giving yourself up; running, they hold you down three seconds", () => {
  assert.equal(caughtStep(R, {}, 0.1, { gap_m: 1, still: true }), "surrender"); const w = {}; assert.equal(caughtStep(R, w, 0.1, { gap_m: 1, still: false }), "held"); let e = null, n = 0; while (!e) { e = caughtStep(R, w, 0.1, { gap_m: 1, still: false }); n += 1; } assert.equal(e, "pinned"); assert.ok(n >= 30 && n <= 31);
});
