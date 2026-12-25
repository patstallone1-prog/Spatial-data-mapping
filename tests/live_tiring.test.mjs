// How tired you are in Unreal: the web game's own rules and numbers, and only for what you run yourself (server/live/tiring.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { applyExertion } from "../docs/city/core.mjs";
import { press, todoOf } from "../server/live/phone.mjs";
import { Tiring } from "../server/live/tiring.mjs";

const R = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url), "utf8")), S = R.vitals.stamina;
function body(stamina = R.vitals.start.stamina) {
  const p = { vitals: { health: 100, stamina, strength: 20 } }, sent = [], me = { x: 0, z: 0 };
  const T = new Tiring(R, { self: () => p, send: async (k, a) => { sent.push([k, a]); p.vitals = applyExertion(R, p.vitals, a); } });
  return { p, T, sent, go: async (speed, seconds, more = {}) => { for (let t = 0; t < seconds; t += 0.1) { me.x += (more.moved ?? speed) * 0.1; T.step(0.1, { ...me, speed, ...more }); await null; await null; } } };
}
test("a sprint costs what the web's does, and run out you go at its slower share and cannot sprint", async () => {
  const b = body(), lasts = (R.vitals.start.stamina - S.low) / S.sprint_per_second;
  await b.go(5.36, lasts - 5); assert.equal(b.T.shown().spent, false); assert.equal(b.T.shown().slow, 1);
  const before = b.T.shown().stamina; assert.ok(before > S.low && before < S.low + 5, `seen coming: ${before}`);
  await b.go(5.36, 10); assert.deepEqual([b.T.shown().spent, b.T.shown().slow], [true, S.slow_factor]); assert.ok(b.sent.every(([k]) => k === "exert"));
});
test("a walk costs nothing; nor does being driven, held, carried or set down", async () => {
  for (const [v, more] of [[4.02, {}], [12, { free: false }], [5.36, { free: false }], [5.36, { moved: 400 }]]) { const b = body(); await b.go(v, 30, more); assert.equal(b.T.shown().stamina, R.vitals.start.stamina, `${v} ${JSON.stringify(more)}`); }
});
test("fed again you run again; nobody there says nothing", async () => {
  const b = body(S.low - 5); assert.equal(b.T.shown().spent, true); b.p.vitals.stamina += R.items.sandwich.use.stamina; assert.equal(b.T.shown().spent, false);
  assert.equal(new Tiring(R, { self: () => null, send: async () => ({}) }).shown(), null);
});
test("the phone says so, and at home lets you lie down", () => {
  const o = (resting) => ({ R, player: { vitals: { health: 100, stamina: 5 } }, resting, world: null, toXZ: () => ({}) }), row = (r) => todoOf(o(r)).find((q) => q.text === "You are tired");
  assert.equal(row(false).press, undefined); assert.equal(row(true).press, "rest");
  assert.deepEqual(press({ app: "todo" }, "rest", o(true)).send, ["rest", { on: true, bed: { home: true } }]); assert.equal(press({ app: "todo" }, "rest", o(false)), null);
});
