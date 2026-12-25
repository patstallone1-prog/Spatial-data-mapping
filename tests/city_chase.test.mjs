// A chase as a whole (docs/city/chase.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { armedStep, caughtStep, createChase, cutAt, mayFire, partsFor, placeFor, responseTo, runPace } from "../docs/city/chase.mjs";
import { loadCity } from "../server/city/http.mjs";

const { R } = loadCity();
test("the clock of a chase ends when the chase does, and there is none while it is not known", () => {
  for (const found of [false, true]) {
    const c = createChase(R); c.begin(5, { x: 0, z: 0 }); let at = null, said = null;
    for (let t = 0; t < 400; t += 0.5) {
      const sees = found && t < 100 ? { x: 0, z: 0 } : null, out = c.step(0.5, { sees, there: t > 20 });
      if (out) { at = t; break; }
      if (sees) assert.equal(c.left(), null, "none while they see you"); else if (t > 110) { said ??= t + c.left(); assert.ok(Math.abs(t + c.left() - said) < 1.1, `${t}: ${c.left()}, not ${said - t}`); }
    }
    assert.ok(at >= 179 && Math.abs(at - said) < 1.6, `over at ${at}, said ${said}`);
  }
});
test("how grave it was decides the cars, the helicopter and the longest chase", () => {
  assert.equal(responseTo(R, 1), null); assert.equal(responseTo(R, 2), null);
  assert.deepEqual([3, 4, 5, 6].map((s) => { const r = responseTo(R, s); return [r.cars, r.helicopter, r.most_s]; }), [[2, false, 180], [3, false, 270], [4, true, 360], [6, true, 480]]);
});
test("time up is away; new crimes add to it, never past eight minutes", () => {
  const c = createChase(R); assert.equal(c.begin(2, { x: 0, z: 0 }), false); assert.equal(c.begin(3, { x: 0, z: 0 }), true); assert.equal(c.state.most_s, 180);
  c.crime(3, { x: 5, z: 0 }); assert.equal(c.state.most_s, 240); c.crime(5, { x: 5, z: 0 }); assert.equal(c.state.cars, 4); for (let i = 0; i < 9; i += 1) c.crime(6, { x: 0, z: 0 }); assert.equal(c.state.most_s, 480);
  let end = null, t = 0; while (!end && t < 1000) { end = c.step(1, { sees: { x: 0, z: 0 } }); t += 1; } assert.equal(end, "away"); assert.equal(t, 480);
});
test("out of sight long enough is away, but nobody is let go inside three minutes; seen again starts it over", () => {
  const C = R.law.chase, c = createChase(R); c.begin(4, { x: 0, z: 0 }); let t = 0; for (; t < 60; t += 1) assert.equal(c.step(1), null, "no car is there yet");
  c.step(1, { sees: { x: 9, z: 9 } }); t += 1; for (; t < C.least_s - 1; t += 1) assert.equal(c.step(1), null, `${t} s`); assert.equal(c.step(1), "away", "three minutes, and long out of sight");
  const d = createChase(R); d.begin(6, { x: 0, z: 0 }); for (let k = 0; k < 200; k += 1) d.step(1, { sees: { x: 9, z: 9 } }); for (let k = 0; k < C.unseen_s - 1; k += 1) assert.equal(d.step(1), null); d.step(1, { sees: { x: 1, z: 1 } }); for (let k = 0; k < C.unseen_s - 1; k += 1) assert.equal(d.step(1), null); assert.equal(d.step(1), "away");
});
test("they are called in one after another, faster once you are seen, and never more than it is worth", () => {
  const c = createChase(R), C = R.law.chase; c.begin(6, { x: 0, z: 0 }); assert.equal(c.due(), C.first_cars); for (let k = 0; k < 21; k += 1) c.step(1); assert.equal(c.due(), C.first_cars + 1);
  c.step(1, { sees: { x: 0, z: 0 } }); assert.equal(c.due(), C.first_cars + 2); for (let k = 0; k < 200; k += 1) c.step(1, { sees: { x: 0, z: 0 } }); assert.equal(c.due(), 6);
});
test("a chase starts clean: what was done to them in the last one is not held against you", () => { const c = createChase(R); c.begin(5, { x: 0, z: 0 }); c.state.attacked = true; c.end(); c.begin(5, { x: 0, z: 0 }); assert.equal(c.state.attacked, false); });
test("in front of you in your car: a corner down your road, and one round each turn, that they can be at first", () => {
  // Streets every 100 m, both ways: node (i, j) at (100 i, 100 j).
  const N = 12, id = (i, j) => i * N + j, nodes = [], edges = []; for (let i = 0; i < N; i += 1) for (let j = 0; j < N; j += 1) { nodes.push({ x: i * 100, z: j * 100, drive: true }); edges.push([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [i + a, j + b]).filter(([a, b]) => a >= 0 && b >= 0 && a < N && b < N).map(([a, b]) => ({ to: id(a, b), length: 100, drive: true, cls: "residential" }))); }
  const S = { nodes, edges, nearest: (x, z) => id(Math.round(x / 100), Math.round(z / 100)) }, you = { x: 500, z: 900, yaw: 0, speed: 18, driving: true };
  const a = cutAt(R, S, "ahead", you, { x: 500, z: 600 }), b = cutAt(R, S, "beside", you, { x: 700, z: 700 }), c = cutAt(R, S, "closing", you, { x: 300, z: 700 });
  assert.equal(a.x, 500); assert.ok(a.z < 860); assert.ok(b.x > 500, "round the right"); assert.ok(c.x < 500, "round the left"); assert.equal(cutAt(R, S, "ahead", { ...you, driving: false }, you), null);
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
test("a hand kept on you holds, at a run only if it is kept there longer; and then it is three seconds", () => {
  const C = R.law.chase, w = {}, on = { gap_m: 1, pace: 0 }; let n = 0, e = null; while (!e && n < 99) { e = caughtStep(R, w, 0.1, on); n += 1; } assert.equal(e, "held", "stood still too: only your hands up is giving up"); assert.ok(Math.abs(n * 0.1 - C.grab_s) < 0.11, `${n}`);
  e = null; n = 0; while (!e) { e = caughtStep(R, w, 0.1, on); n += 1; } assert.equal(e, "pinned"); assert.ok(Math.abs(n * 0.1 - 3) < 0.11, `${n}`);
  const r = {}; for (let k = 0; k < 7; k += 1) assert.equal(caughtStep(R, r, 0.1, { gap_m: 1, pace: 5 }), null, "run by: it slips"); caughtStep(R, r, 0.1, { gap_m: 3, pace: 5 }); assert.equal(r.on, 0);
  assert.ok(runPace(R, 1) > 5.36 && runPace(R, 30) < 5.36, "quicker than a sprint for a moment, slower after");
});
