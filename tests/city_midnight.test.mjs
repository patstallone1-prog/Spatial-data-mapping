import test from "node:test";
import assert from "node:assert/strict";
import { stillOnTheWay } from "../docs/city/fleet.mjs";

const stay = (t0, t1, place) => ({ kind: "stay", t0, t1, place }), go = (t0, t1, from, to, more = {}) => ({ kind: "go", mode: "walk", t0, t1, from, to, vehicle: null, ...more });
const night = { segs: [stay(0, 40, "home"), stay(41, 69, "bar"), go(69, 77, "bar", "home"), stay(77, 72.05, "home")] };
const today = () => ({ segs: [stay(0, 20, "home"), stay(20, 23, "home"), go(23, 30, "home", "work"), stay(30, 60, "work")], drives: [], start: null });

test("a walk begun before midnight goes on after it", () => {
  const p = stillOnTheWay({ segs: night.segs.slice(0, 3) }, today(), 72);
  assert.deepEqual([p.segs[0].kind, p.segs[0].t0, p.segs[0].t1], ["go", -3, 5]);
  assert.deepEqual([p.segs[1].place, p.segs[1].t0, p.segs[1].t1], ["home", 5, 20]);
  for (let i = 1; i < p.segs.length; i += 1) assert.ok(p.segs[i].t0 >= p.segs[i - 1].t0 && p.segs[i].t0 <= p.segs[i - 1].t1 + 1e-9);
  assert.equal(p.segs.length, 5);
});
test("a long one takes the sleep it runs into, never the way to work", () => {
  const long = { segs: [go(60, 94, "far", "home")] }, p = stillOnTheWay(long, today(), 72);
  assert.deepEqual(p.segs.map((s) => [s.kind, s.t0]), [["go", -12], ["stay", 22], ["go", 23], ["stay", 30]]);
  const t = today(); assert.equal(stillOnTheWay({ segs: [go(60, 98, "far", "home")] }, t, 72), t);
});
test("no yesterday, a car, a cab or another place: today is as it was", () => {
  const t = today();
  assert.equal(stillOnTheWay(undefined, t, 72), t);
  assert.equal(stillOnTheWay({ segs: [go(60, 71, "bar", "home")] }, t, 72), t);
  assert.equal(stillOnTheWay({ segs: [go(69, 77, "bar", "home", { mode: "drive", vehicle: "v1" })] }, t, 72), t);
  assert.equal(stillOnTheWay({ segs: [go(69, 77, "bar", "home", { mode: "ride", bus: "30" })] }, t, 72), t);
  assert.equal(stillOnTheWay({ segs: [go(69, 77, "bar", "friend")] }, t, 72), t);
});
