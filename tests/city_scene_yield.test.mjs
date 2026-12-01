// The traffic at a crash scene (fleet.mjs sceneHold, Drivers; crash-scene.mjs holds; the owner,
// 2026-12-01): once the ambulance has pulled up, every driver coming up to it brakes and waits
// short of it until it drives off -- nobody drives through; someone lying hurt in the road is
// approached and passed slowly, in another lane, or waited for where there is no way past.
import test from "node:test";
import assert from "node:assert/strict";
import { Drivers, SCENE_CRAWL_MS, TRAFFIC, sceneHold } from "../docs/city/fleet.mjs";
import { Streets, alongRoute } from "../docs/city/people.mjs";

function road(width = 10) {
  const S = new Streets([{ kind: "street", id: "road", pts: [[0, 0], [0, 300]], road_m: width }]);
  const route = S.route(S.nearest(0, 0, "drive"), S.nearest(0, 300, "drive"), "drive");
  const car = (id) => ({ id, key: `leg:${id}`, route, sched: () => 30, unsched: (d) => d / 12, limit: 12, cruise: 12, length: 4.6, width: 1.9 });
  return { S, route, car };
}
//: A car driven from ``d0`` at ``v0`` for ``secs`` with these holds (and blockers): its states.
function drive(D, c, holds, blockers, { d0 = 40, v0 = 12, secs = 20, dt = 0.05, t0 = 10, change = null } = {}) {
  D.step(dt, t0, [c], []);
  const st = D.stateOf(c.id); st.d = d0; st.v = v0;
  const out = [];
  for (let t = t0; t < t0 + secs; t += dt) {
    if (change) change(t - t0, D);
    else D.holds = holds;
    const r = D.step(dt, t, [c], [], blockers).cars[0];
    const p = alongRoute(c.route, r.d, D.stateOf(c.id).side);
    out.push({ t: t - t0, d: r.d, v: r.v, x: p.x, z: p.z, reason: r.reason });
  }
  return out;
}

test("an ambulance at work: those coming up to it stop short and wait; those leaving it go on", () => {
  const h = [{ x: 0, z: 120, r: 9, kind: "ambulance" }];
  const at = alongRoute(road().route, 100);
  // Coming up to it: slowed to a stop before the circle.
  const slow = sceneHold(h, road().route, 100, at, 0, 1, 4.6);
  assert.ok(slow && slow.v < 12 && slow.reason === "the ambulance at work");
  // In it, going out of it: nothing holds it.
  const out = alongRoute(road().route, 125);
  assert.equal(sceneHold(h, road().route, 125, out, 0, 1, 4.6), null);
  // Driven: it stops before z = 120 - 9 and stays stopped while the ambulance works...
  const { car } = road(), D = new Drivers(road().S), c = car("a");
  const states = drive(D, c, h, [], { secs: 25, change: (t, D2) => { D2.holds = t < 18 ? h : []; } });
  const held = states.filter((s) => s.t > 8 && s.t < 18);
  assert.ok(held.every((s) => s.v < 0.1), "stood while it works");
  assert.ok(Math.max(...states.filter((s) => s.t < 18).map((s) => s.z)) < 120 - 9, "never into the scene");
  assert.ok(held.some((s) => s.reason === "the ambulance at work"));
  // ... and goes on once it has gone.
  assert.ok(states[states.length - 1].z > 125, "on its way when the ambulance has gone");
});

test("someone hurt in the road: slowed for, passed wide or waited for, never driven over", () => {
  const { S, route, car } = road(14);
  // Lying in this car's own lane, at z = 110.
  const probe = new Drivers(S); probe.step(0.05, 1, [car("probe")], []);
  const p = alongRoute(route, 110, probe.stateOf("probe").side);
  const hurt = [{ x: p.x, z: p.z, r: 1.3, kind: "hurt" }], blockers = [{ x: p.x, z: p.z, yaw: 0, v: 0, length: 1.8, width: 1.8 }];
  const D = new Drivers(S), c = car("b");
  const states = drive(D, c, hurt, blockers, { secs: 40 });
  let closest = Infinity, fastNear = 0, wide = Infinity;
  for (const s of states) {
    const d = Math.hypot(s.x - p.x, s.z - p.z);
    closest = Math.min(closest, d);
    if (Math.abs(s.z - p.z) < 1) wide = Math.min(wide, Math.abs(s.x - p.x));
    if (Math.abs(s.z - p.z) < 4) fastNear = Math.max(fastNear, s.v);
  }
  assert.ok(closest > 0.9 + 1.9 / 2 - 0.05, `kept clear of them (closest ${closest.toFixed(2)} m)`);
  assert.ok(fastNear <= SCENE_CRAWL_MS + 1.5, `slowly past them (${fastNear.toFixed(1)} m/s)`);
  const passed = states.some((s) => s.z > p.z + 6);
  assert.ok(!passed || wide > 1.9, `went by in another lane, wide of them (${wide.toFixed(2)} m)`);
  const waited = states.filter((s) => s.z < p.z && s.v < 0.1).length > 20;
  assert.ok(passed || waited, "it either went by them or waited");
  // Coming up to them it was already slowing, well before it was beside them.
  const at15 = states.find((s) => p.z - s.z < 15 && p.z - s.z > 13);
  assert.ok(at15 && at15.v < 10, "slowing as it comes up to them");
});

test("a hurt walker on the far side of the road slows a car down without stopping it", () => {
  const { route } = road(14);
  const at = alongRoute(route, 80);
  const h = sceneHold([{ x: at.x - 5, z: at.z + 10, r: 1.3, kind: "hurt" }], route, 80, at, 0, 1, 4.6, TRAFFIC);
  assert.ok(h && h.v > SCENE_CRAWL_MS && h.v < 12);
});
