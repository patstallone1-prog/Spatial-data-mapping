// Several cars after you, and how it ends (docs/city/police.mjs with chase.mjs createChase).
import assert from "node:assert/strict";
import test from "node:test";

import { caughtStep, createChase, runPace } from "../docs/city/chase.mjs";
import { createPolice } from "../docs/city/police.mjs";
import { THREE } from "../server/live/boxes.mjs";
import { loadCity } from "../server/city/http.mjs";

const { R } = loadCity();
//: Streets every 100 m both ways: a node is its corner.
const near = (x, z) => ({ x: Math.round(x / 100) * 100, z: Math.round(z / 100) * 100 });
const streets = { nearest: near, route: (a, b) => (a.x === b.x && a.z === b.z ? null : { a, b, mid: { x: b.x, z: a.z }, length: Math.abs(b.x - a.x) + Math.abs(b.z - a.z) }) };
const alongRoute = (r, d) => {
  const first = Math.abs(r.b.x - r.a.x);
  if (d < first) { const s = Math.sign(r.b.x - r.a.x); return { x: r.a.x + s * d, z: r.a.z, yaw: -s * Math.PI / 2 }; }
  const s = Math.sign(r.b.z - r.a.z) || 1; return { x: r.b.x, z: r.a.z + s * Math.min(d - first, Math.abs(r.b.z - r.a.z)), yaw: s < 0 ? 0 : Math.PI };
};

function city({ blocked = () => false, armed = () => false, pace = () => 0, severity = 5, beat = () => [], patrols = [{ id: "p1", x: 300, z: 300, yaw: 0 }, { id: "p2", x: -400, z: 200, yaw: 0 }] } = {}) {
  const you = { x: 6, z: 4, yaw: 0 }, said = [], sent = [], cuts = [], shots = [], car = { active: false, speed: 0 };
  const police = createPolice({ THREE, R, group: new THREE.Group(), notify: (t) => said.push(t), send: async (what) => { sent.push(what); return { ok: true, fines: [], named: [], dispatch: what === "report_crime" }; }, me: () => you, car, fmt: String, speedLimitAt: () => 11,
    streets: () => streets, alongRoute, lane: () => 0, patrolCars: () => patrols, stationAt: () => ({ x: 0, z: 500 }), arrestCut: (b, home, done) => { cuts.push(b); done(); }, exitCar() {}, entering: () => false,
    placeAvatar: (x, y, z) => { you.x = x; you.z = z; }, avatarVisible() {}, faceYaw() {}, hasMove: () => false, playMove: () => null, stopMove() {}, sightBlocked: blocked, incident() {}, wallNear: () => null, kerbNear: () => null, groundAt: () => 0, homeAt: () => ({ x: 900, z: 900, yaw: 0, label: "home" }),
    chase: createChase(R), armed, pace, beat, fired: (u) => shots.push(u.officer ? u.id : "a car") });
  const calm = { courage: 0.9, anger: 0.1, empathy: 0.9, lawful: 1 };
  const step = async (seconds, each = () => {}, until = () => false) => { for (let t = 0; t < seconds; t += 0.1) { each(t); police.frame(0.1); await null; if (until()) return t; } return null; };
  const report = async () => {
    police.crime({ id: "o1", crime: severity >= 5 ? "robbery" : "battery", severity }, { x: you.x, z: you.z }, { victim: { id: "v", name: "Ana", phone: true } });
    for (let k = 0; k < 900 && !police.vehicles().length; k += 1) { for (let w = 0; w < 9; w += 1) police.personFrame(`w${w}`, { x: you.x + 5, z: you.z + w, yaw: Math.PI / 2, person: { name: "Ana" } }, calm, 0.1, false, true); police.frame(0.1); await null; }
  };
  return { you, said, sent, cuts, shots, car, police, step, report };
}

test("reported: you are told, and as many cars as it is grave set off, each with its part", async () => {
  const c = city(); await c.report();
  assert.ok(c.said.includes("You have been reported to the police.")); assert.equal(c.police.vehicles().length, 2, "two at first");
  let four = null; await c.step(60, (t) => { if (four === null && c.police.vehicles().length === 4) four = t; }, () => c.cuts.length > 0); assert.ok(four > 5, `the rest after them: ${four}`); assert.equal(new Set(c.police.vehicles().map((v) => v.id)).size, c.police.vehicles().length);
});
test("they come, and stood still or swaying about you have not given up: they take hold, three seconds, the cut at the cuffs", async () => {
  const c = city(); await c.report(); let held = null; const at = await c.step(200, (t) => { if (!c.police.locked) c.you.x += Math.sin(t * 3) * 0.04; else held ??= t; }, () => c.cuts.length > 0);
  assert.ok(at !== null, c.said.join(" | ")); assert.ok(c.said.includes("They have seen you.")); assert.ok(at - held > 2.8, `${at - held}`); assert.ok(!c.said.some((s) => s.includes("Hands where I can see them"))); assert.equal(c.shots.length, 0); assert.equal(c.police.chase.on, false);
});
test("your hands up is giving up, at once", async () => {
  const c = city(); await c.report(); await c.step(200, () => {}, () => c.police.units().some((u) => u.officer)); assert.equal(c.police.surrender(), true); await c.step(60, () => {}, () => c.cuts.length > 0); assert.equal(c.cuts.length, 1);
});
test("running, they catch you up and hold you down three seconds: the arrested shot", async () => {
  const c = city({ pace: () => 3 }); await c.report(); let held = null; const at = await c.step(240, (t) => { if (!held) c.you.z -= 0.2; if (held === null && c.police.locked) held = t; }, () => c.cuts.length > 0);
  assert.ok(at !== null && held !== null, c.said.join(" | ")); assert.ok(at - held > 2.8 && at - held < 4, `${at - held}`); assert.equal(c.shots.length, 0);
});
test("armed and it was grave: told to drop it, two seconds, then they fire", async () => {
  const c = city({ armed: () => true, pace: () => 3 }); await c.report(); let told = null; const at = await c.step(240, (t) => { if (told === null && c.said.some((s) => s.includes("Drop it!"))) told = t; }, () => c.shots.length > 0);
  assert.notEqual(c.shots[0], "a car"); const say = (w) => c.said.findIndex((q) => q.includes(w)); assert.ok(say("Put it down!") >= 0 && say("Put it down!") < say("Drop it!"), "called to first");
  assert.ok(at !== null && told !== null, c.said.join(" | ")); assert.ok(at - told > 1.8 && at - told < 2.4, `${at - told}`); assert.equal(c.cuts.length, 0);
});
test("never found: you got away, they leave, and what they know goes by post", async () => {
  let hidden = false; const c = city({ blocked: () => hidden }); await c.report(); hidden = true; const at = await c.step(400, () => {}, () => c.said.includes("You got away."));
  assert.ok(at !== null && at < 200, `${at}`); assert.ok(c.sent.includes("police_lost")); await c.step(90); assert.equal(c.police.vehicles().length, 0, "they went");
});
test("as many cars as docs/171 says for how grave it was, and never one more", async () => {
  for (const [severity, cars] of [[1, 0], [2, 0], [3, 2], [4, 3], [5, 4], [6, 6]]) {
    const c = city({ blocked: () => true }); c.police.wanted({ offence: "o1", crime: "robbery", severity }, { x: 6, z: 4 }); let most = c.police.vehicles().length;
    await c.step(170, () => { most = Math.max(most, c.police.vehicles().length); }); assert.equal(most, cars, `gravity ${severity}`);
  }
});
test("run off with a witness's phone out, and they still get through; knocked down, they do not", async () => {
  for (const down of [false, true]) {
    const c = city(); c.police.crime({ id: "o1", crime: "robbery", severity: 5 }, { x: 6, z: 4 }, {}); const seen = (d) => { for (let w = 0; w < 9; w += 1) c.police.personFrame(`w${w}`, { x: 14, z: 4 + w, yaw: Math.PI / 2, person: { name: "Ana" } }, { courage: 0.9, anger: 0.1, empathy: 0.9, lawful: 1 }, 0.1, d, true); };
    for (let k = 0; k < 200 && !c.said.some((s) => s.includes("phone out")); k += 1) { seen(false); c.police.frame(0.1); await null; } assert.ok(c.said.some((s) => s.includes("phone out")), c.said.join(" | "));
    if (down) seen(true); c.you.x = 900; await new Promise((r) => setTimeout(r, 1600)); await c.step(40); assert.equal(c.said.includes("You have been reported to the police."), !down);
  }
});
test("an officer on their beat who sees it says so, and the cars come", async () => {
  const c = city({ beat: () => [{ id: "npc:9", x: 9, z: 4, yaw: Math.PI / 2, name: "Diaz", foot: true }] }); c.police.crime({ id: "o1", crime: "robbery", severity: 5 }, { x: 6, z: 4 }, {});
  await new Promise((r) => setTimeout(r, 2700)); await c.step(1); assert.ok(c.said.includes("Officer Diaz saw that."), c.said.join(" | ")); assert.equal(c.police.vehicles().length, 2);
});
test("two patrols called from the same street set off from where they are, one behind the other, never in one place; every car its own", async () => {
  let hid = false; const c = city({ patrols: [{ id: "p1", x: 300, z: 324, yaw: 0 }, { id: "p2", x: 300, z: 331, yaw: 0 }], blocked: () => hid }); await c.report(); hid = true; const first = c.police.vehicles().map((v) => ({ id: v.id, x: v.x, z: v.z })); assert.equal(first.length, 2);
  let least = Infinity; const ids = new Set(); await c.step(70, () => { const v = c.police.vehicles(); for (const q of v) ids.add(q.id); assert.equal(new Set(v.map((q) => q.id)).size, v.length); for (let i = 0; i < v.length; i += 1) for (let j = i + 1; j < v.length; j += 1) if ((v[i].speed || 0) > 1 && (v[j].speed || 0) > 1 && Math.cos(v[i].yaw - v[j].yaw) > 0.9) least = Math.min(least, Math.hypot(v[i].x - v[j].x, v[i].z - v[j].z)); });
  assert.equal(ids.size, 4, [...ids].join(" ")); assert.ok(least > 3.5, `${least} m apart`);
});
test("an officer is a little slower than you over distance, however fast you really get along", () => {
  const C = R.law.chase; assert.ok(runPace(R, 10) < 5.36); assert.ok(runPace(R, 1) > runPace(R, 10)); assert.ok(runPace(R, 10, 4.4) < 4.4 && runPace(R, 10, 4.4) > 3.5, "held up, they are too"); assert.ok(runPace(R, 10, 1) >= C.run_ms * C.your_least - 1e-9, "but never a stroll"); assert.equal(runPace(R, 10, 9), C.run_ms);
});
test("an officer on you: in the first three minutes a shout and four seconds of standing, and at a run it slips; later it holds sooner", () => {
  const long = (opt) => { const w = {}; let said = null; for (let t = 0; t < 8; t += 0.1) { const r = caughtStep(R, w, 0.1, { gap_m: 0.5, ...opt }); if (r === "shout") said = t; if (r === "held") return { t, said }; } return { t: null, said }; };
  const early = long({ early: true, pace: 0 }); assert.ok(early.said === 0 && early.t > 7.5 && early.t < 8.3, JSON.stringify(early)); assert.equal(long({ early: true, pace: 4 }).t, null);
  assert.ok(long({ past: 0, pace: 0 }).t > 3.5); const late = long({ past: 200, pace: 0 }); assert.ok(late.t < 0.7 && late.said === null); assert.ok(long({ past: 200, pace: 4 }).t < 1.2, "and a run is no use for ever");
});
