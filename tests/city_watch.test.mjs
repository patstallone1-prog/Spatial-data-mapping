// Which cars are followed, and how closely: by distance, by where their way goes, and by speed (docs/city/watch.mjs, docs/182).
import assert from "node:assert/strict";
import { test } from "node:test";
import { WATCH, Watch } from "../docs/city/watch.mjs";

//: A straight way from (x0, 0) along x.
const way = (x0, x1, z = 0) => { const n = 20, pts = Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, z]), s = pts.map(([x]) => Math.abs(x - x0)); return { pts, s, length: Math.abs(x1 - x0) }; };
// (With the ring let out by 100 m for those that come: early_m.)
const EARLY = { ...WATCH, early_m: 100 }, stood = (yaw = 0) => { const w = new Watch(EARLY); w.setYou(0, 0, 0, yaw); w.setYou(0, 0, 100, yaw); return w; };

test("one whose way brings it to you is driven before it is here; one that goes by far off is not", () => {
  const w = stood();
  assert.equal(w.wants("a", way(320, -320), 0, 12, 320), true);
  assert.equal(w.wants("b", way(320, -320, 260), 0, 12, Math.hypot(320, 260)), false);
  assert.equal(w.wants("c", way(300, 900), 0, 12, 300), false, "going away");
  assert.equal(w.wants("d", way(330, -330), 0, 1, 330), false, "so slow that it is a long time off");
});

test("a fast one is taken on further out than a slow one", () => {
  const w = stood(), at = (v) => { let far = 0; for (let x = 245; x < 420; x += 5) if (w.wants("a", way(x, -x), 0, v, x)) far = x; return far; };
  assert.ok(at(14) > at(5), `${at(14)} and ${at(5)}`);
  assert.ok(at(14) <= EARLY.near_m + EARLY.early_m);
});

test("you coming to it counts as it coming to you", () => {
  const w = new Watch(EARLY); for (let t = 0; t <= 2000; t += 100) w.setYou((14 * t) / 1000, 0, t);
  assert.equal(w.wants("a", way(28 + 330, 28 + 340), 0, 0.1, 330), true);
  assert.equal(stood().wants("a", way(330, 340), 0, 0.1, 330), false);
});

test("one going away is let go of soon after it has left, one that turns back is kept", () => {
  const w = stood();
  assert.equal(w.wants("a", way(200, 900), 90, 10, 290, true), true, "not at the line itself: it would go in and out");
  assert.equal(w.wants("a", way(200, 900), 110, 10, 310, true), false);
  assert.equal(w.wants("a", way(310, -310), 0, 10, 310, true), true);
});

test("as it is set, the ring is the ring for whoever is not driven yet; one that is and comes back is kept past it", () => {
  const w = new Watch(); w.setYou(0, 0, 0); w.setYou(0, 0, 100);
  assert.equal(w.wants("a", way(260, -260), 0, 12, 260), false);
  assert.equal(w.wants("a", way(239, -239), 0, 12, 239), true);
  assert.equal(w.wants("a", way(310, -310), 0, 12, 310, true), true);
});

test("a far one rests as long as it could not be here, one near the edge is looked at soon", () => {
  const w = stood(), rests = (off) => { w.setRest("a", "leg", {}, 10, off, 1000, 295); let ms = 1000; while (w.rest("a", "leg", ms)) ms += 50; return ms - 1000; };
  assert.equal(rests(290), 0);
  assert.ok(rests(320) < rests(600), `${rests(320)} ${rests(600)}`);
  assert.ok(rests(5000) <= WATCH.look_ms[1] + 50);
  w.setRest("a", "leg", {}, 10, 600, 1000, 295);
  assert.equal(w.rest("a", "another leg", 1050), null);
  w.setYou(400, 0, 200);
  assert.equal(w.rest("a", "leg", 1050), null, "you were set down somewhere else");
});

test("a car only kept track of is looked at again sooner when it is on its way to you", () => {
  const w = stood();
  assert.ok(w.nextMs(way(300, -300), 0, 12, 300) < 600);
  assert.ok(w.nextMs(way(900, 1500), 0, 12, 900) > 2000);
});

test("those you may see and the fast are thought about every step", () => {
  const w = stood(0);   // (facing -z)
  assert.equal(w.light(0, -100, 5), false, "in front of you");
  assert.equal(w.light(0, 100, 5), true, "behind you");
  assert.equal(w.light(0, 100, 12), false, "behind you, and fast");
  assert.equal(w.light(0, 30, 5), false, "behind you, and close");
  assert.equal(w.light(0, -100, 5, true), true, "in front, behind a building");
  assert.equal(w.light(0, -200, 5), true, "too far to make out");
});

// ---- the rules (fleet.mjs Drivers) --------------------------------------------------------------------------------
const { Drivers, TRAFFIC } = await import("../docs/city/fleet.mjs"), { Streets, alongRoute, DRIVE_LANE } = await import("../docs/city/people.mjs");
const dt = 0.1, street = () => new Streets([{ kind: "street", pts: Array.from({ length: 13 }, (_, i) => [i * 50, 0]), lanes: 2, oneway: 0, id: "h", highway: "residential", road_m: 12 }]);
const car = (id, route, d, more = {}) => ({ id, key: `${id}:1`, route, sched: () => d, unsched: () => 1e9, limit: 13, cruise: 13, length: 4.6, width: 1.85, ...more });
const overlap = (route, a, b) => { const p = alongRoute(route, a.d, DRIVE_LANE), q = alongRoute(route, b.d, DRIVE_LANE); return Math.hypot(p.x - q.x, p.z - q.z) < 4.6; };

test("one that comes in at speed a few metres behind a queue stops behind it", () => {
  const s = street(), route = s.route(s.nearest(0, 0, "drive", 30), s.nearest(600, 0, "drive", 30), "drive");
  for (const gap of [7, 9, 12, 18, 25]) {
    const D = new Drivers(s), queue = car("q", route, 200, { limit: 0.001, cruise: 0.001 }); let hits = 0;
    for (let t = 0; t < 12; t += dt) D.step(dt, t, [queue], []);
    const p = alongRoute(route, 200 - gap, DRIVE_LANE), late = car("a", route, 260, { drawn: { x: p.x, z: p.z, yaw: p.yaw, v: 13, off_m: 1.5 } });
    let v = null;
    for (let t = 12; t < 24; t += dt) {
      hits += D.step(dt, t, [queue, late], []).hits.length; const a = D.stateOf("a"); assert.ok(!overlap(route, a, D.stateOf("q")), `into it from ${gap} m`);
      // (Nor stopped dead by the last check, from 28 mph to nothing in a tenth of a second: no brakes do that.)
      if (v !== null) assert.ok(v - a.v <= TRAFFIC.emergency * dt + 0.7, `from ${v.toFixed(1)} to ${a.v.toFixed(1)} m/s at once, from ${gap} m`); v = a.v;
    }
    assert.equal(hits, 0, `hit from ${gap} m`);
  }
});

test("one that had gone into a queue by its timetable comes in behind it, where that is far from you", () => {
  const s = street(), route = s.route(s.nearest(0, 0, "drive", 30), s.nearest(600, 0, "drive", 30), "drive");
  const D = new Drivers(s), queue = car("q", route, 200, { limit: 0.001, cruise: 0.001 });
  for (let t = 0; t < 12; t += dt) D.step(dt, t, [queue], []);
  const p = alongRoute(route, 199, DRIVE_LANE), late = car("a", route, 260, { setBack: true, drawn: { x: p.x, z: p.z, yaw: p.yaw, v: 3, off_m: 1.5 } });
  for (let t = 12; t < 15; t += dt) { D.step(dt, t, [queue, late], []); if (D.stateOf("a")) assert.ok(!overlap(route, D.stateOf("a"), D.stateOf("q"))); }
  assert.ok(D.stateOf("a").d < D.stateOf("q").d);
});

test("thought about less often, a line of cars drives as it would, and never into one another", () => {
  const s = street(), route = s.route(s.nearest(0, 0, "drive", 30), s.nearest(600, 0, "drive", 30), "drive");
  const run = (light) => {
    const D = new Drivers(s), cars = [0, 1, 2, 3].map((i) => car(`c${i}`, route, 100 - i * 16, { light })); let hits = 0;
    for (let t = 0; t < 50; t += dt) {
      cars[0].limit = cars[0].cruise = t > 15 && t < 25 ? 0.001 : 8;   // (the first stands for ten seconds, and goes on)
      hits += D.step(dt, t, cars, []).hits.length;
      for (let i = 1; i < 4; i += 1) assert.ok(D.stateOf(`c${i - 1}`).d - D.stateOf(`c${i}`).d > 4.6, `${light ? "light" : "full"} at ${t.toFixed(1)}: ${i}`);
    }
    return { D, hits, d: cars.map((c) => D.stateOf(c.id).d) };
  };
  const full = run(false), light = run(true);
  assert.equal(full.hits + light.hits, 0);
  assert.ok(light.D.tally.coasted > 200, `coasted ${light.D.tally.coasted}`);
  assert.equal(full.D.tally.coasted || 0, 0);
  for (let i = 0; i < 4; i += 1) assert.ok(Math.abs(full.d[i] - light.d[i]) < 12, `${full.d.map(Math.round)} and ${light.d.map(Math.round)}`);
});

test("one going on without thinking still sees someone step out", () => {
  const s = street(), route = s.route(s.nearest(0, 0, "drive", 30), s.nearest(600, 0, "drive", 30), "drive");
  const D = new Drivers(s), a = car("a", route, 60, { limit: 8, cruise: 8, light: true }); let hits = 0;
  for (let t = 0; t < 12; t += dt) { const p = alongRoute(route, 150, DRIVE_LANE); hits += D.step(dt, t, [a], t > 7 ? [{ id: "w", x: p.x, z: p.z }] : []).hits.length; }
  assert.equal(hits, 0); assert.ok(D.stateOf("a").d < 148, String(D.stateOf("a").d));
});

test("a car's rest that is past its time is let go of, and one that is not is kept", () => {
  const w = new Watch(); w.setYou(0, 0, 1000, 0);
  w.setRest("a", "k", { x: 900 }, 10, 900, 1000, 100); w.setRest("b", "k", { x: 900 }, 10, 900, 12000, 100);
  assert.deepEqual([...w.far.keys()], ["b"]); assert.deepEqual(w.rest("b", "k", 12100), { x: 900 }); assert.equal(w.rest("a", "k", 12100), null);
});
