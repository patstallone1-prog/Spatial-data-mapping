// The racing club's courses and the rivals on them, without the city round them (docs/city/racing.mjs, docs/222-racing.md): every course
// driven by somebody slow, somebody good and somebody fast.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadCity } from "../server/city/http.mjs";
import { Course, DRIVERS, Practice, Race, carFor, field, profile } from "../docs/city/racing.mjs";
import { RACE_PLACES } from "../docs/city/race-places.mjs";
import { BUILT } from "../server/live/squares.mjs";

const { R } = loadCity(), cars = R.vehicles.cars, mine = cars["sedan.sonata"], { courses } = JSON.parse(readFileSync(new URL("../docs/city/race-courses.json", import.meta.url)));
const C = new Map(courses.map((d) => [d.id, new Course(d)])), rand = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
//: One race to the end: {race, still (the longest anybody stood), ahead (how far a rival got away from you)}.
function drive(ids, skill, drivers, seed = 7) {
  const race = new Race({ courses: ids.map((id) => C.get(id)), me: { id: "me", name: "You", car: mine }, rivals: drivers.map((d) => ({ ...d, car: carFor(d, mine, cars) })), common: mine, u: rand(seed) }); race.go();
  let P = new Practice(race, skill, seed), leg = 0, still = 0, ahead = 0; const since = new Map();
  for (let i = 0; i < 9000 && race.state !== "done"; i += 1) {
    if (race.state === "between") { race.next(); race.go(); } if (race.leg !== leg) { leg = race.leg; P = new Practice(race, skill, seed); }
    race.step(0.1, { me: P.step(0.1) });
    for (const e of race.rivals) { const n = race.state === "race" && race.clock > 3 && e.time === null && e.v < 0.5 ? (since.get(e.id) || 0) + 0.1 : 0; since.set(e.id, n); still = Math.max(still, n); if (e.time === null && race.me.time === null) ahead = Math.max(ahead, e.s - race.me.s); }
  }
  return { race, still, ahead, told: race.told() };
}

test("every place has its courses, a fit length, and no corner a car cannot take", () => {
  for (const p of RACE_PLACES) {
    assert.ok(p.legs.every((l) => C.has(l)), p.id); const long = p.legs.reduce((a, l) => a + C.get(l).length, 0); assert.ok(Math.abs(long - p.length) < 5, p.id);
    assert.ok(p.wins ? long > 4000 && long < 5200 : long > 1400 && long < 3000, `${p.id} ${long}`); assert.ok(p.sights.length >= 2, `${p.id} goes past something`);
  }
  for (const c of C.values()) for (let s = 0; s < c.length; s += 4) {
    const q = c.at(s); assert.ok(BUILT.has(`${Math.floor(q.x / 250)}:${Math.floor(q.z / 250)}`), `${c.id} at ${s} is in the built city`); assert.ok(Math.abs(q.k) < 1 / 3.5, `${c.id} at ${s}: bend of ${(1 / Math.abs(q.k)).toFixed(1)} m`);
  }
});

test("where the street turns at the map's end, the car is not braked for it", () => {
  const holds = (x, z) => [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]].every(([a, b]) => BUILT.has(`${Math.floor((x + a) / 250)}:${Math.floor((z + b) / 250)}`));
  for (const c of C.values()) { const P = profile(c, mine, 0.9); let braked = 0; for (let s = 0; s < c.length; s += c.step) { const t = c.at(s), v = P.v[Math.round(s / c.step)], f = 0.8 + v * v / 19; if (!holds(t.x + t.hx * f, t.z + t.hz * f)) braked += c.step; } assert.ok(braked < (/lombard/.test(c.id) ? 60 : 1), `${c.id}: ${braked} m`); }
});

test("driven slowly, well and fast: nobody is stuck, all come in, and a race is a minute and a half to three and a half", () => {
  for (const p of RACE_PLACES) for (const skill of [0.6, 0.75, 0.9]) {
    const who = p.duel ? [DRIVERS[4]] : [DRIVERS[1], DRIVERS[4], DRIVERS[7]], { race, still, ahead, told } = drive(p.legs, skill, who), name = `${p.id} at ${skill}`;
    assert.equal(race.state, "done", name); assert.ok(still < 3, `${name}: somebody stood ${still.toFixed(1)} s`); assert.ok(ahead < 130, `${name}: ${ahead.toFixed(0)} m away`);
    if (!p.wins) assert.ok(told.time > 85 && told.time < 215, `${name}: ${told.time} s`); else assert.ok(told.time > 180 && told.time < 400, `${name}: ${told.time} s`);
  }
});

test("who wins is how fast you were: under a rival's own speed it beats you, over it you beat it, and a better one asks more", () => {
  const needs = {};
  for (const [k, d] of DRIVERS.entries()) for (const skill of [0.5, 0.62, 0.75, 0.95]) {
    const { race } = drive(["marina-green"], skill, [d]), e = race.rivals[0], you = race.me.time, lost = e.time !== null && e.time < you; needs[d.id] = race.par && e.beats;
    if (you < e.beats * 0.96) assert.ok(!lost, `${d.id} beat somebody who was fast enough (${you.toFixed(0)} s, asks ${e.beats.toFixed(0)})`);
    if (you > e.beats * 1.06) assert.ok(lost, `${d.id} let somebody by who was too slow (${you.toFixed(0)} s, asks ${e.beats.toFixed(0)})`);
  }
  const by = [...DRIVERS].sort((a, b) => a.level - b.level).map((d) => needs[d.id]); assert.deepEqual(by, [...by].sort((a, b) => b - a), "the better one asks for a faster time");
});

test("one that lets you by does not creep through a bend before you", () => {
  // (It is to come in behind you, and is before you in the bend: it went at a quarter of what the bend takes, and you behind it.)
  const race = new Race({ courses: [C.get("marina-green")], me: { id: "me", name: "You", car: mine }, rivals: [{ ...DRIVERS[0], car: carFor(DRIVERS[0], mine, cars) }], common: mine, u: rand(7) }); race.go(); const c = race.course, e = race.rivals[0], P = profile(c, mine, 0.9);
  let at = 0, slow = 99; for (let s = c.length * 0.6; s < c.length * 0.95; s += c.step) if (P.v[Math.round(s / c.step)] < slow) { slow = P.v[Math.round(s / c.step)]; at = s; }
  race.clock = 90; const put = (q, s, v) => { const b = c.beside(s, 0); Object.assign(q, { s, good: s, x: b.x, z: b.z, yaw: b.yaw, v, off: 0, free: 0 }); }; put(e, at - 30, slow); let me = at - 38, least = 99; put(race.me, me, slow);
  for (let i = 0; i < 90; i += 1) { me = Math.min(me + 0.1 * Math.min(slow * 0.9, e.v), e.s - 7); const b = c.beside(me, 0); race.step(0.1, { me: { x: b.x, z: b.z, yaw: b.yaw, v: Math.min(slow * 0.9, e.v) } }); if (Math.abs(e.s - at) < 12) least = Math.min(least, e.v); }
  assert.ok(least < 99, "it came through it"); assert.ok(least > slow * 0.6, `the bend takes ${slow.toFixed(1)} m/s, it went ${least.toFixed(1)}`);
});

test("against the founder alone at first, then more of them and better ones; never the same lot twice running", () => {
  const u = rand(5); let last = []; for (let i = 1; i < 14; i += 1) { const f = field({ races: i, wins: i, last, u }), ids = f.map((d) => d.id); assert.ok(f.length >= 1 && f.length <= 3); assert.equal(new Set(ids).size, ids.length); if (i > 1) assert.notDeepEqual(ids, last); last = ids; }
  const level = (w) => { let a = 0; const v = rand(9); for (let i = 0; i < 40; i += 1) { const f = field({ races: w + 1, wins: w, last: [], u: v }); a += Math.max(...f.map((d) => d.level)) / 40; } return a; }; assert.ok(level(12) > level(1));
});

test("one that is run into is pushed and swings, and drives on", () => {
  const race = new Race({ course: C.get("marina-green"), me: { id: "me", name: "You", car: mine }, rivals: [{ ...DRIVERS[1], car: carFor(DRIVERS[1], mine, cars) }], common: mine, u: rand(3) }), P = new Practice(race, 0.7, 3); race.go();
  for (let i = 0; i < 180; i += 1) race.step(0.1, { me: P.step(0.1) }); const e = race.rivals[0], s = e.s, yaw = e.yaw; race.knock(e.id, 3, 2, 1.2); race.step(0.1, { me: P.step(0.1) }); assert.ok(Math.abs(e.yaw - yaw) > 0.02);
  for (let i = 0; i < 60; i += 1) race.step(0.1, { me: P.step(0.1) }); assert.ok(e.s > s + 25 && e.v > 5, `${(e.s - s).toFixed(0)} m on`);
});

test("off the course you are told, and put back where you left it, standing and facing along it", () => {
  const c = C.get("moscone"), race = new Race({ course: c, me: { id: "me", name: "You", car: mine }, rivals: [{ ...DRIVERS[1], car: carFor(DRIVERS[1], mine, cars) }], common: mine, u: rand(3) }), P = new Practice(race, 0.7, 3); race.go(); for (let i = 0; i < 200; i += 1) race.step(0.1, { me: P.step(0.1) });
  const t = c.at(race.me.s), off = { x: t.x + 60, z: t.z + 60, yaw: 0, v: 6 }; for (let i = 0; i < 60; i += 1) race.step(0.1, { me: off }); assert.ok(race.told().lost); const q = race.back("me"), d = c.near(q.x, q.z, race.me.s, 60, 60); assert.ok(d.d < 2.5); race.step(0.1, { me: { ...q, v: 0 } }); race.step(0.1, { me: { ...q, v: 1 } }); assert.ok(!race.told().lost);
});
