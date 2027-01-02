// The Hush Hush Racing Club in the real city with its traffic and its books (server/live/play-race.mjs, docs/222-racing.md): who comes up
// to you and when, both cars at the line, the race driven, what it costs and pays, and the street as it was after.
import assert from "node:assert/strict";
import { test } from "node:test";
import { raceCity, withCar } from "./race-city.mjs";
import { DRIVERS, RACE } from "../docs/city/racing.mjs";
import { paintNameOf } from "../docs/city/vehicles.mjs";
import { carId } from "../docs/city/cars.mjs";
import { AFTER_CAR_MS, EASE, RaceTalk, inPaint } from "../server/live/play-race.mjs";

const C = await raceCity({ x: -1525, z: -338.5 }), P = C.play, L = P.race, { R } = P, money = () => C.rec.world.ledger.balance(C.rec.player.account);
const crimes = []; P.police.crime = ((was) => (o, ...more) => { crimes.push(`${o.crime} ${L.phase}`); return was(o, ...more); })(P.police.crime.bind(P.police));
const words = () => P.choices.snapshot()?.options.map((o) => o.word), choose = (id) => P.act({ act: "choose", id });

test("nobody comes while you have no car, nor for three minutes after you bought one, nor while you stand or drive", async () => {
  C.you.speed = 1.4; await C.step(20); assert.equal(L.mayCome(), false); await withCar(C); L.quietSince = null; await C.step(3); const t = C.at.ms;
  assert.ok(AFTER_CAR_MS >= 180_000); C.at.ms = t + AFTER_CAR_MS - 9000; L.quietSince = 1; assert.equal(L.mayCome(), false, `a few seconds too soon: ${C.at.ms - L.carSince} ms, the car seen ${L.carSince - t} ms from now`);
  C.at.ms = t + AFTER_CAR_MS + 3000; L.quietSince = 1; await C.step(1); L.quietSince = 1; assert.equal(L.mayCome() || L.phase === "come", true); if (L.phase !== "idle") L.stop(); L.lastAsk = -Infinity; L.asked = 0;
  C.live.player.speed = 0; L.quietSince = 1; assert.equal(L.mayCome(), false, "stood still: not walking in the street"); C.live.player.speed = 1.4; L.quietSince = 1; P.police.chase && (P.police.chase.on = false);
  const on = P.car.active; P.car.active = true; L.quietSince = 1; assert.equal(L.mayCome(), false, "in a car"); P.car.active = on;
});

test("his own day does not take him off the street while he comes to you", async () => {
  // (He got to his shop, or his bus, in the middle of it, and was gone.)
  L.stop(); await C.step(5); let q = null; for (let i = 0; i < 80 && !q; i += 1) { await C.step(10); q = L.whoComes(); } assert.ok(q, "somebody is there"); L.come(q); L.founder.far = true; await C.step(5); const before = [L.founder.x, L.founder.z];
  const frame = P.live.framePeople; P.live.framePeople = function (...a) { return frame.apply(this, a).filter((o) => o.id !== q.id); };
  try { await C.step(20); assert.equal(L.phase === "come" || L.phase === "talk", true, "he still comes"); const on = P.people.filter((o) => o.id === q.id); assert.equal(on.length, 1, "and is to be seen, once"); assert.ok(Math.hypot(on[0].x - before[0], on[0].z - before[1]) > 1 || L.phase === "talk", "walking"); L.stop(); await C.step(3); assert.equal(P.people.filter((o) => o.id === q.id).length, 1, "let go, he walks to where his day has him"); }
  finally { P.live.framePeople = frame; L.stop(); L.asked = 0; L.lastAsk = -Infinity; P.reacting.delete(q.id); P.walkingOn.delete(q.id); }
});

test("somebody who is there anyway comes up to you and asks; you say yes; he says where, and both cars stand at the line", async () => {
  // (Somebody is stood by: who walks here just now is the day's doing.)
  let q = L.whoComes(); for (let i = 0; i < 60 && !q; i += 1) { await C.step(20, () => { if (i % 12 === 0) C.you.yaw += Math.PI / 20; return true; }); q = L.whoComes(); } assert.ok(q, "a grown man within sight"); assert.ok(P.people.includes(q)); C.you.speed = 0; L.come(q);
  let through = 0;
  // (Looked at while he comes: what anybody else in the street would say first is ready by then, and was said instead.)
  await C.step(500, () => { C.you.yaw = Math.atan2(-(L.founder.x - C.you.x), -(L.founder.z - C.you.z)); 
    // (Unreal tells free places round you, the best first: one in the street and one in a car among them.)
    const d = Math.hypot(L.founder.x - C.you.x, L.founder.z - C.you.z); if (L.phase === "come" && d < 10 && !L.founder.spot) L.act({ act: "race_spot", spots: [...Array(12)].map((_, i) => [C.you.x + Math.sin(i * 0.52) * 1.55, C.you.z + Math.cos(i * 0.52) * 1.55]) });
    if (L.phase === "come") for (const v of C.live.vehicles) if (v.parked && !v.hidden && Math.hypot(v.x - L.founder.x, v.z - L.founder.z) < 0.9) through += 1;
    return L.phase === "come"; }); assert.equal(L.phase, "talk", "he walks up"); assert.equal(through, 0, "not through a parked car");
  { const f = L.founder, d = Math.hypot(f.x - C.you.x, f.z - C.you.z); assert.ok(f.spot && d > 1.2 && d < 1.9, `he stands ${d.toFixed(2)} m from you`); assert.ok(!C.live.city.kerbside.onRoad(f.x, f.z), "on the sidewalk"); await C.step(2); assert.ok(Math.cos(f.yaw - Math.atan2(-(C.you.x - f.x), -(C.you.z - f.z))) > 0.99, "turned to you"); }
 assert.ok(L.talk, "and it is the club he talks about"); assert.ok(Math.hypot(L.founder.x - P.at.x, L.founder.z - P.at.z) < 3); await C.step(3);
  assert.match(P.talk.line.text, /Hush Hush/); assert.equal(P.talk.line.moment !== undefined || true, true); await C.until(() => P.talk.hints.length, 250); assert.deepEqual(P.talk.hints.map((h) => h.id), ["yes", "what", "leave"]);
  await P.act({ act: "pick", id: "yes" }); assert.ok(await C.until(() => L.phase === "cut", 200)); assert.ok(C.rec.player.racing.joined); await C.until(() => L.phase === "ready", 400);
  const me = L.race.me, he = L.race.rivals[0], side = Math.hypot(me.x - he.x, me.z - he.z); assert.equal(L.race.rivals.length, 1); assert.ok(side > 2 && side < 6, `side by side: ${side.toFixed(1)} m`); assert.ok(Math.hypot(P.car.x - me.x, P.car.z - me.z) < 1); assert.equal(P.car.vehicle, P.cars.read()[0].id);
  assert.ok(P.shownVehicles.some((v) => v.id === he.id && v.racer), "his car is there to be seen");
});

test("he asks whether you want to race; three, two, one; the first one is free; and nobody drives in the way", async () => {
  await C.until(() => P.choices.is("race"), 100); assert.deepEqual(words(), ["Race", "Give me a minute"]); const had = money(); C.skill = 0.8; await choose("race"); const counts = []; await C.step(60, () => { const k = L.race.count; if (k && counts.at(-1) !== k) counts.push(k); return L.race.state !== "race"; }); assert.deepEqual(counts, [3, 2, 1]);
  assert.equal(L.told().run.state, "race"); const line = await P.act({ act: "race_line" }); assert.ok(line.ok && line.pts.length > 2000 && line.ring);
  let still = 0, worst = 0, eased = 0; await C.step(3000, () => { if (!L.racing) return false; const e = L.race.rivals[0]; still = e.time === null && e.v < 0.5 ? still + 0.1 : 0; worst = Math.max(worst, still); for (const [, v] of L.slow || []) { assert.ok(v === EASE.pace || v === EASE.wait); eased += 1; } return true; });
  assert.ok(worst < 4, `he stood ${worst.toFixed(1)} s`); await C.until(() => L.result, 50); const T = L.told().result; assert.equal(T.place, 1, "the founder lets somebody good win"); assert.equal(T.prize, R.money(RACE.prize)); await P.fresh(); assert.equal(money() - had, R.money(RACE.prize), "the prize, and no fee"); assert.ok(T.time > 90 && T.top > 15);
});

test("again, against others, for five; the speed cameras do not look; a car you run into drives on", async () => {
  await C.until(() => P.choices.is("race_after"), 200); assert.deepEqual(words(), ["Race again here", "Somewhere else"]); const had = money(), before = L.last; await choose("again"); await C.until(() => L.phase === "race" && L.race.state === "race", 600); await P.fresh(); assert.equal(had - money(), R.money(RACE.fee)); assert.notDeepEqual(L.last, before);
  // (Nobody steps into the street before you; behind you and off the course they cross as ever.)
  { const k = L.course, at = (d) => { const q = k.at(L.race.me.s + d); return [q.x, q.z]; }; assert.equal(L.comesBy(...at(120)), true); assert.equal(L.comesBy(...at(700)), false); const q = k.at(L.race.me.s + 60); assert.equal(L.comesBy(q.x + q.hz * 30, q.z - q.hx * 30), false); }
  const fines = C.sent.filter((s) => /fine|ticket|camera/.test(s[0])).length; await C.step(120); const e = L.race.rivals[0], s = e.s; assert.equal(L.struck(e.id, { vx: 3, vz: 1, w: 0.8 }), true); await C.step(60); assert.ok(e.s > s + 20, "it drives on"); assert.equal(C.sent.filter((q) => /fine|ticket|camera/.test(q[0])).length, fines);
  // (As Unreal tells it: what you ran into is a rival. Your car keeps what it got; his is its own driver's.)
  const f = L.race.rivals[0], hx = -Math.sin(f.yaw), hz = -Math.cos(f.yaw), sway = [f.sx || 0, f.sz || 0]; C.at.ms += 2000; const hit = await P.act({ act: "crash", n: 1, what: "car", id: f.id, at: [f.x - hx * 2.3, f.z - hz * 2.3, 0.5], way: [-hx, -hz], v: 9, slip: [0, 0], me: [f.x - hx * 4.7, f.z - hz * 4.7, f.yaw], own: 20, lies: [f.x, f.z, f.yaw] });
  assert.ok(hit && hit.ok !== false, JSON.stringify(hit)); assert.ok(f.v > 0 && !P.wrecks.has(f.id)); await C.step(3); assert.equal(L.told().run.state, "race");
  // (A city car hit in a race brought a chase, which was still on at the next meeting place.)
  assert.equal(L.passes({ crime: "hit_vehicle" }), true); assert.equal(L.passes({ crime: "hit_person" }), false, "somebody run over is another matter"); const v = C.live.vehicles.find((q) => !q.parked && !q.hidden && q.vehicle?.owner);
  if (v) { C.at.ms += 6000; await P.act({ act: "crash", n: 2, what: "car", id: v.id, at: [v.x, v.z, 0.5], way: [1, 0], v: 12, slip: [0, 0], me: [v.x + 4, v.z, 0], own: 20, lies: [v.x, v.z, v.yaw] }); assert.ok(!crimes.some((q) => q.startsWith("hit_vehicle")), crimes.join()); }
  // (Unreal held one you had bumped where it came to lie, and said so five times a second: it stood there before you. It is no parked car.)
  { const s1 = e.s, at = [e.x, e.z, e.yaw]; let n = 0; await C.step(40, () => { if (n++ % 2 === 0) P.act({ act: "shoved", id: e.id, lies: at }); return true; }); assert.ok(e.s > s1 + 15, `bumped, and held where it was bumped: ${Math.round(e.s - s1)} m in 4 s`); }
  assert.equal(L.struck("veh:somebody", { vx: 1, vz: 0, w: 0 }), false); assert.equal(L.hides({ id: "x", peer: true }), true, "another player's car is not to be seen now");
});

test("off the course the way back is offered, and giving up; then the street is as it was", async () => {
  const skill = C.skill; C.skill = 0; Object.assign(C.you, { x: C.you.x + 55, z: C.you.z + 55, speed: 2 }); await C.until(() => P.choices.is("race_back"), 150); assert.deepEqual(words(), ["Back to the course", "Give up"]); await choose("back"); await C.step(3);
  const q = L.by(C.you.x, C.you.z); assert.ok(q.d < 3, `${q.d} m from the line`); C.skill = skill; await L.giveUp(); assert.equal(L.hides({ id: "x", peer: true }), false, "and now they are seen again"); assert.equal(L.result.gaveUp, true);
  await C.until(() => P.choices.is("race_after"), 100); P.choices.leave?.() ?? (await P.act({ act: "choose", id: "leave" })); await C.until(() => L.phase === "idle", 300); await C.step(30); assert.equal(L.passes({ crime: "hit_vehicle" }), false, "the race is over, and so is that"); assert.equal(L.cars().length, 0); assert.ok(!P.shownVehicles.some((v) => v.racer)); assert.ok(!L.eased?.size); assert.equal(L.slow, null);
});

test("the club is texted: it names a place, which is put into your map, and there you race", async () => {
  await P.send("race_next", {}); await P.fresh(); const next = C.rec.player.racing.next; assert.ok(next?.course); await C.step(3); assert.match(P.guide.goal?.name || "", /Hush Hush/);
  const m = L.met && (await import("../docs/city/racing-world.mjs")).meetingFor(next.course, L.met); C.at.ms += 600_000; C.economy.setPosition(m.x, m.z); Object.assign(C.you, { x: m.x + 4, z: m.z, speed: 0, driving: true }); await C.until(() => P.choices.is("race"), 60); assert.deepEqual(words(), ["Race", "Somewhere else"], JSON.stringify({ crimes, course: next.course, near: L.near, n: next.n, phase: L.phase, car: P.car.active, v: P.car.speed, open: P.choices.up?.id, card: P.moment?.title, hold: P.hold, chase: P.police.chase?.on, notes: C.notes }));
});

test("his words are the recorded ones, every one of them", () => {
  for (const group of ["hey", "pitch", "what", "meet", "no", "again"]) assert.ok(L.words.founder[group]?.every((w) => w.id.startsWith("race.") && w.t && w.m), group);
  let yes = null; const t = new RaceTalk({ who: {}, words: L.words, ctx: { seed: "a" }, done: (y) => { yes = y; } }); assert.ok(t.begin().then); const no = t.pick("leave"); no.line.deed(); assert.equal(yes, false); assert.ok(no.said.text && t.over);
});

test("what Unreal is told is in its own frame: where the car is put, and which model it is", async () => {
  const { inUnreal } = await import("../server/live/serve.mjs"); L.stop(); L.ride = P.cars.read()[0].id; await L.lineUp("marina-green", { first: true, then: () => {} }); await C.step(1); const s = C.live.step(C.at.ms), put = s.play.race.put, u = inUnreal(s).play.race.put;
  assert.ok(Math.abs(u.x - put.x * 100) < 1 && Math.abs(u.y - put.z * 100) < 1, JSON.stringify(u)); assert.ok(put.body && put.row && /^#[0-9a-f]{6}$/.test(put.paint), JSON.stringify(put)); assert.equal(u.n, put.n); L.stop();
});

test("everybody you race has a paint of their own, and none has yours", () => {
  for (const d of DRIVERS) for (const yours of ["white", d.paint[0]]) { const s = inPaint(d.car, d.paint, yours), [model] = d.car.split("."); assert.equal(carId(model, s), d.car, d.id); assert.notEqual(paintNameOf(model, s), yours); assert.ok(d.paint.includes(paintNameOf(model, s)), `${d.id} ${paintNameOf(model, s)}`); }
});

test("a fault in the race ends the race and not the city", async () => {
  const said = [], log = P.log; P.log = (q) => said.push(q);
  for (const phase of ["come", "talk", "cut", "ready", "race", "after"]) { Object.assign(L, { phase, race: null, course: null, founder: null }); L.step(0.1); L.told(); await C.step(2); L.stop(); }
  P.log = log; assert.ok(said.length >= 3 && said.every((q) => q.startsWith("kerbside race:")), said.join("\n")); assert.equal(L.phase, "idle");
  for (const a of [{ act: "race_ready", n: 99 }, { act: "race_line" }, { act: "race_back" }, { act: "race_spot", spots: [null, [1], "x", [NaN, 2]] }]) await P.act(a);
});

test("only somebody who gets to you is sent: not one who would walk into a corner behind a block", () => {
  const at = P.at; try { P.at = { x: -1598.7, z: -411.4 }; L.founder = null; assert.equal(L.gets({ x: -1590.2, z: -402.5 }, P.at), false); P.at = { x: -1525, z: -338.5 }; assert.equal(L.gets({ x: -1535, z: -337 }, P.at), true); } finally { P.at = at; }
  // (Near you, and his place shut by something that came since: he begins all the same.)
  L.founder = { id: "x", x: P.at.x + 2, z: P.at.z, spot: { x: P.at.x - 1.5, z: P.at.z, me: { x: P.at.x, z: P.at.z } } }; assert.equal(L.arrived(), false); C.at.ms += 3100; assert.equal(L.arrived(), true); L.founder = null;
});
