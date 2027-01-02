// What you do in Unreal told to the city's books, the breath, and "Swimming +1" (server/live/able.mjs, docs/221-abilities.md).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { link } from "../server/live/phone-parts.mjs";
import { tiredPage } from "../server/live/phone-work.mjs";
import { press, todoOf } from "../server/live/phone.mjs";
import { LiveAble, UP_MS } from "../server/live/able.mjs";
import { HoopsHost } from "../server/live/hoops-host.mjs";
import { loadRules } from "../docs/city/core.mjs";
import { CityWorld } from "../docs/city/world.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url), "utf8"))), S = R.vitals.stamina, T0 = Date.UTC(2026, 11, 17, 21, 0);
function body(stamina = R.vitals.start.stamina) {
  const w = new CityWorld(R, { now: T0, seed: "live able" }), sent = [], heard = []; let t = 0, me = { x: 0, z: 0 }; w.submit("me", "join", { name: "Sam Lee", at: { x: 0, z: 0, lon: -122.4346, lat: 37.8003, county: "county:san-francisco" } });
  const p = w.player("me"), real0 = w.clock.real(T0); p.vitals.stamina = stamina;
  const A = new LiveAble({ R, self: () => p, now: () => t, hear: (k) => heard.push(k), send: async (k, a) => { w.step(w.clock.game(real0 + t)); sent.push([k, a]); return w.submit("me", k, a); } });
  const go = async (speed, seconds, more = {}) => { for (let s = 0; s < seconds; s += 0.1) { t += 100; me = { x: me.x + (more.moved ?? speed) * 0.1, z: 0 }; A.step(0.1, { ...me, speed, ...more }); await null; await null; } };
  return { w, p, A, sent, heard, go };
}
test("a sprint costs breath, back in under a minute, and little of the day's energy", async () => {
  const b = body(); await b.go(4.29, 205); assert.ok(b.A.tired().stamina < 10 && !b.A.tired().spent); await b.go(4.29, 15); const out = b.A.tired();
  assert.equal(out.spent, true); assert.equal(out.slow, 1, "out of breath nobody walks slower"); assert.ok(out.energy > R.vitals.start.stamina - 20);
  await b.go(0, 20); assert.equal(b.A.tired().spent, false); await b.go(0, 40); assert.ok(b.A.tired().stamina > 99);
  assert.ok(b.sent.length > 30 && b.sent.every(([k]) => k === "exert")); assert.ok(b.p.abilities.skill.sprinting > 11 && b.p.abilities.attr.agility > 20);
});
test("out of energy: no sprint, and slower, as before there were three bars; fed again you run again", async () => {
  const b = body(S.low - 5); await b.go(0, 1); assert.deepEqual([b.A.tired().spent, b.A.tired().slow], [true, S.slow_factor]); b.p.vitals.stamina += R.items.sandwich.use.stamina; await b.go(0, 1); assert.deepEqual([b.A.tired().spent, b.A.tired().slow], [false, 1]);
  assert.equal(new LiveAble({ R, self: () => null, send: async () => ({}) }).tired(), null);
});
test("nothing is learned from being driven, held, carried or set down", async () => {
  for (const [v, more] of [[12, { free: false }], [4.29, { free: false }], [4.29, { moved: 400 }]]) { const b = body(); await b.go(v, 30, more); assert.equal(b.A.tired().stamina, 100); assert.ok(!b.p.abilities || b.p.abilities.skill.running === 10); }
});
test("swimming, diving, riding, driving, jumping and climbing each to its own", async () => {
  const on = async (speed, s, more) => { const b = body(); await b.go(speed, s, more); return b.p.abilities.skill; };
  assert.ok((await on(1.5, 40, { how: "swim" })).swimming > 10.4); assert.ok((await on(1.5, 40, { how: "dive" })).swimming > (await on(1.5, 40, { how: "swim" })).swimming); assert.ok((await on(8, 60, { ride: "bike", free: false })).cycling > 10.2);
  const drove = await on(13, 90, { ride: "car", free: false }); assert.ok(drove.driving > 10.3); assert.equal(drove.running, 10);
  const b = body(), did = { jumps: 7, leaps: 3, climbs: 2, rise: 1.8 }; await b.go(3, 1, { did }); const more = { did: { jumps: 9, leaps: 4, climbs: 3, rise: 1.8 } }; await b.go(3, 0.3, more); assert.ok(b.A.tired().stamina < 96, "a climb costs breath"); await b.go(3, 9, more); assert.ok(b.p.abilities.skill.jumping > 10.1, `${b.p.abilities.skill.jumping}`); assert.ok(b.p.abilities.skill.climbing > 10.2, `${b.p.abilities.skill.climbing}`);
});
test("\"+1\": once each, at most two at once, two seconds; not over something important; an unlock longer, with a sound", async () => {
  const b = body(); await b.go(0, 1); assert.deepEqual(b.A.gained(), []); const a = b.p.abilities, say = (...l) => { for (const q of l) a.news.push({ n: (a.n += 1), ...q }); };
  say({ id: "swimming", up: 1, value: 11 }); await b.go(0, 0.5, { busy: true }); assert.deepEqual(b.A.gained(), []); await b.go(0, 0.2); assert.deepEqual(b.A.gained().map((q) => q.text), ["Swimming +1"]); await b.go(0, UP_MS / 1000 + 0.2); assert.deepEqual(b.A.gained(), []);
  say({ id: "running", up: 1 }, { id: "running", up: 1 }, { id: "endurance", up: 1 }, { id: "climbing", unlock: "high_reach" }); await b.go(0, 0.1); assert.deepEqual(b.A.gained().map((q) => q.text), ["Running +2", "Endurance +1"]); await b.go(0, 2.2); const [u] = b.A.gained(); assert.deepEqual([u.text, u.big], ["High reach", true]); assert.ok(u.sub); assert.deepEqual(b.heard, ["phone"]);
  const c = new LiveAble({ R, self: () => b.p, send: async () => ({}) }); c.step(0.1, { x: 0, z: 0 }); assert.deepEqual(c.gained(), [], "what was learned yesterday is not said again");
});
test("what Unreal goes by: all at one for a beginner, more for the practiced, less out of breath in the water", async () => {
  const b = body(); await b.go(0, 0.2); const t = b.A.told(); assert.equal(t.sink, true); for (const k of ["run", "sprint", "start", "turn", "jump", "climb", "swim", "dive", "bike", "bike_turn", "bike_brake", "rough", "brake", "steer"]) assert.equal(t[k], 1, k); assert.equal(t.keeps, 0.75); assert.equal(t.reach, 0);
  for (const k of Object.keys(b.p.abilities.skill)) b.p.abilities.skill[k] = 100; await b.go(0, 0.2); const m = b.A.told(); assert.ok(m.sprint > 1.15 && m.swim > 1.2 && m.keeps === 1 && m.reach === 22); await b.go(2, 400, { how: "dive" }); assert.ok(b.A.told().swim < m.swim && !b.A.told().sink);
});
test("basketball: as good as before at the start, better with practice, and every other game a strong one", () => {
  const h = new HoopsHost({ M: null, courts: [] }); assert.deepEqual(h.skill(), { shoot: 0.62, handle: 0.66, pass: 0.76, defend: 0.6, speed: 0.6, jump: 0.6 });
  h.able = { shoot: 0.26, handle: 0.24, strong: true }; assert.ok(h.skill().shoot > 0.87); const me = { human: true, team: 0 }, foe = { team: 1, skill: { shoot: 0.5 } }, mate = { team: 0, skill: { shoot: 0.5 } }, site = { g: { me, players: [me, foe, mate] } };
  h.on = site; h.level(site); assert.ok(foe.skill.shoot > mate.skill.shoot && mate.skill.shoot > 0.5); h.counts(site, { kind: "score", by: me, speed: 2 }); h.counts(site, { kind: "score", by: foe, speed: 2 }); h.counts(site, { kind: "win", by: foe, speed: 0 });
  const d = h.done(); assert.deepEqual([d.made, d.threes, d.won, d.strong, d.on, d.began], [1, 1, 1, true, true, true]); assert.equal(h.done().began, undefined); h.level(site); assert.equal(foe.skill.shoot, 0.5); h.on = null; assert.equal(h.done().on, false); assert.equal(h.done(), null);
});
test("the phone says you are tired, and at home lets you lie down", () => {
  const o = (resting) => ({ R, player: { vitals: { health: 100, stamina: 5 }, inventory: {} }, resting, world: null, toXZ: () => ({}) });
  assert.equal(todoOf(o(false)).find((q) => q.text === "You are tired").go, link("tired"));
  const beds = (at) => tiredPage({}, at).rows.filter((r) => r.id === "rest").length; assert.deepEqual([beds(o(true)), beds(o(false))], [1, 0]);
  assert.deepEqual(press({ app: "tired" }, "rest", o(true)).send, ["rest", { on: true, bed: { home: true } }]); const away = press({ app: "tired" }, "rest", o(false)); assert.equal(away.send, undefined); assert.match(away.error, /home/);
});
