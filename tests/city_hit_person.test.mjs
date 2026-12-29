// Hitting someone with your car (rules.json law.hit_person): a fine and a day in court the first time, where
// nobody is badly hurt and you stop and wait; an arrest otherwise. The world's rules, and police.mjs watching.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createChase } from "../docs/city/chase.mjs";
import { chargeSeverity } from "../docs/city/law.mjs";
import { createPolice } from "../docs/city/police.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { THREE } from "../server/live/boxes.mjs";
import { loadCity } from "../server/city/http.mjs";

const { R } = loadCity(), H = R.law.hit_person, AT = { x: 0, z: 0, lon: -122.437, lat: 37.8 }, DAY = 86_400_000, LIGHT = 5, HARD = 9;
const world = () => { const w = new CityWorld(R, { now: Date.UTC(2026, 11, 7, 20), seed: "hits" }); assert.ok(w.submit("me", "join", { name: "Pat", at: AT }).ok); return w; };
const go = (w, command, args) => w.submit("me", command, { ...args, at: AT });
const hit = (w, id, speed) => { const r = go(w, "collision", { kind: "hit_person", speed, npc: { id, name: "Ana", x: 0, z: 0 } }); assert.ok(r.ok, r.error); return r; };
const call = (w, offence) => go(w, "report_crime", { offence, by: { kind: "witness", name: "Lou" }, call_s: 11, plate: "7ABC123" });
const caseOf = (w) => [...w.cases.values()].at(-1), arrested = (w) => (w.players.get("me").record || []).some((l) => l.outcome === "arrested");

test("the first time, nobody badly hurt, you stopped and waited: a fine and a day in court, no arrest", () => {
  const w = world(), r = hit(w, "npc:a", LIGHT); assert.ok(r.injury.severity < H.grave_injury); assert.equal(r.offence.crime, "hit_pedestrian"); assert.match(r.offence.advice, /Stop and wait/);
  const early = call(w, r.offence.id); assert.ok(early.ok && early.waiting && !early.dispatch && !early.mailed, "a call before it is known whether you stay");
  const s = go(w, "after_crash", { offence: r.offence.id, stayed: true }); assert.ok(s.ok, s.error);
  assert.equal(s.mailed, R.fines.hit_pedestrian); assert.ok(s.court > w.now); assert.match(s.advice, /₡750.*Ana.*court.*[Pp]ay.*lawyer/);
  const c = caseOf(w); assert.equal(c.class, "traffic"); assert.ok(c.court && c.summons && !c.arrested); assert.ok(!arrested(w));
  assert.ok(R.fines.hit_pedestrian > R.fines.red_light && R.fines.hit_pedestrian < R.fines.hit_and_run && R.fines.hit_pedestrian <= R.fines.vehicular_assault / 10); assert.equal(chargeSeverity(R, "hit_pedestrian"), 2);
  // Reported only after you waited, or seen by an officer: the same.
  const w2 = world(), a = hit(w2, "npc:a", LIGHT).offence.id; assert.match(go(w2, "after_crash", { offence: a, stayed: true }).advice, /no arrest/); assert.equal(call(w2, a).mailed, R.fines.hit_pedestrian);
  const w3 = world(), b = hit(w3, "npc:a", LIGHT).offence.id; assert.equal(go(w3, "police_stop", { offences: [b], outcome: "arrest" }).ok, false, "nothing to arrest you for");
  const cite = go(w3, "police_stop", { offences: [b], outcome: "cite", officer: { name: "Lee" } }); assert.equal(cite.outcome, "cite"); assert.equal(cite.total, R.fines.hit_pedestrian); assert.ok(cite.court); assert.equal(cite.custody, null); assert.ok(!arrested(w3));
});

test("badly hurt, or their health at nothing: an arrest, as before", () => {
  const w = world(), r = hit(w, "npc:a", HARD); assert.ok(r.injury.severity >= H.grave_injury); assert.equal(r.offence.crime, "vehicular_assault"); assert.match(r.offence.advice, /badly hurt/);
  assert.ok(call(w, r.offence.id).dispatch); const s = go(w, "police_stop", { offences: [r.offence.id], outcome: "arrest", officer: { name: "Lee" } }); assert.equal(s.outcome, "arrest"); assert.equal(s.total, R.fines.vehicular_assault); assert.ok(arrested(w));
  const w2 = world(); w2.harmed("npc:b", "person", "Ana").health = 5; const d = hit(w2, "npc:b", LIGHT); assert.ok(d.injury.severity < H.grave_injury); assert.equal(d.offence.crime, "vehicular_assault", "already weak: it was their death");
});

test("a second one is an arrest, within the years a record is looked back on; not when the court let you off", () => {
  const charged = () => { const w = world(), a = hit(w, "npc:a", LIGHT).offence.id; go(w, "after_crash", { offence: a, stayed: true }); assert.ok(call(w, a).mailed); return w; };
  const w = charged(), r = hit(w, "npc:b", LIGHT); assert.equal(r.offence.crime, "vehicular_assault"); assert.match(r.offence.advice, /not the first time/);
  const old = charged(); caseOf(old).opened -= (R.business.law.record_years * 365 + 1) * DAY; assert.equal(hit(old, "npc:b", LIGHT).offence.crime, "hit_pedestrian", "long ago");
  const free = charged(), c = caseOf(free); c.verdict = { outcome: "acquitted" }; c.closed = free.now; assert.equal(hit(free, "npc:b", LIGHT).offence.crime, "hit_pedestrian");
  const never = world(); hit(never, "npc:a", LIGHT); assert.equal(hit(never, "npc:b", LIGHT).offence.crime, "hit_pedestrian", "nobody knows of the first");
});

test("driving off, or while the police are after you: it becomes the graver one", () => {
  const w = world(), a = hit(w, "npc:a", LIGHT).offence.id; call(w, a); const l = go(w, "after_crash", { offence: a, stayed: false });
  assert.ok(l.left && l.dispatch, "called in already: they come"); assert.equal(l.offence.crime, "vehicular_assault"); assert.match(l.advice, /You left/);
  const s = go(w, "police_stop", { offences: [a], outcome: "arrest" }); assert.equal(s.fines[0].kind, "vehicular_assault"); assert.match(s.fines[0].memo, /driving off/);
  const w2 = world(), b = hit(w2, "npc:a", LIGHT).offence.id, m = go(w2, "after_crash", { offence: b, chased: true }); assert.equal(m.offence.crime, "vehicular_assault"); assert.match(m.advice, /police were after you/); assert.equal(m.dispatch, false);
  const w3 = world(), c = hit(w3, "npc:a", LIGHT).offence.id, run = go(w3, "police_stop", { offences: [c], outcome: "arrest", resisting: true }); assert.equal(run.fines[0].kind, "vehicular_assault", "pulled away from the officer");
});

//: You at the wheel, with a real world behind the police: ``drive(t)`` moves you.
async function street({ pursued = false } = {}) {
  const w = world(), car = { active: true, x: 0, z: 0, yaw: 0, speed: LIGHT, plate: "7ABC123" }, said = [], chase = createChase(R);
  const police = createPolice({ THREE, R, group: new THREE.Group(), notify: (t) => said.push(t), send: async (command, args) => go(w, command, args), me: () => car, car, fmt: R.fmt, speedLimitAt: () => 11, streets: () => null, alongRoute: () => null, lane: () => 0,
    patrolCars: () => [], stationAt: () => null, exitCar() {}, entering: () => false, placeAvatar() {}, avatarVisible() {}, sightBlocked: () => false, groundAt: () => 0, homeAt: () => ({ x: 0, z: 0 }), chase });
  if (pursued) chase.begin(4, { x: 0, z: 0 });
  const o = hit(w, "npc:a", LIGHT).offence; police.crime(o, { x: 0, z: 0 }, { plate: car.plate });
  const step = async (seconds) => { for (let t = 0; t < seconds; t += 0.1) { car.x += car.speed * 0.1; police.frame(0.1); await new Promise((r) => setImmediate(r)); } };
  return { w, car, said, step, offence: () => w.players.get("me").offences.find((q) => q.id === o.id) };
}
test("watched from the wheel: stopping near them and waiting is staying, and then you may go", async () => {
  const c = await street(); await c.step(2); c.car.speed = 0; await c.step(H.stay_s - 2); assert.ok(!c.offence().stayed, "not yet"); await c.step(3);
  assert.ok(c.offence().stayed); assert.ok(c.said.some((t) => /no arrest/.test(t))); c.car.speed = 12; await c.step(20); assert.equal(c.offence().crime, "hit_pedestrian", "gone after waiting");
});
test("watched from the wheel: gone without stopping, or stopped too short a time, is driving off; time to come back first", async () => {
  const c = await street(); c.car.speed = 14; await c.step(H.go_s - 2); assert.equal(c.offence().crime, "hit_pedestrian", "far off, but it has only just happened"); await c.step(4);
  assert.equal(c.offence().crime, "vehicular_assault"); assert.ok(c.said.some((t) => /You left/.test(t)));
  const d = await street(); d.car.speed = 0; await d.step(6); d.car.speed = 10; await d.step(9); assert.equal(d.offence().crime, "vehicular_assault");
});
test("watched from the wheel: during a chase it is an arrest at once", async () => {
  const c = await street({ pursued: true }); await c.step(0.3); assert.equal(c.offence().crime, "vehicular_assault"); assert.ok(c.said.some((t) => /police were after you/.test(t)));
});
